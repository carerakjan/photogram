#!/usr/bin/env python3
"""Mask UI server: SAM 2 behind a small HTTP API for the browser app in masker/ (offline, local only).

Runs inside the ultralytics/ultralytics container (GPU), started by `photogram.ps1 masks`:
  python3 mask_server.py --images /data/workspace/dense/images --work /data/workspace/masks_ui \
      --out /data/workspace/masks --static /data/masker/public [--port 8765]

The operator prompts in the browser; the masks are drafted in --work and only written to --out
(the folder OpenMVS reads) on Save, with params.txt describing every prompt, so a run can be
reproduced. The existing masks in --out are moved to <out>_prev_<time> first, never overwritten.

API (JSON unless noted):
  GET  /api/info                      frames, size, folders, job state
  GET  /api/frame?i=N[&w=W]           frame N as JPEG (optionally resized to width W)
  GET  /api/mask?i=N[&v=..]           draft mask of frame N (PNG, 255 = object), 204 if none
  GET  /api/coverage                  per-frame mask coverage of the draft (null = no mask)
  POST /api/preview  {i, parts}       mask of frame N only (PNG), SAM 2 image mode, ~0.1-1 s
  POST /api/apply    {i, parts, mode} write that preview mask into the draft of frame N (no tracking)
  POST /api/track    {start, end, parts, mode[, prompt]}  track a range in the background; every part
                                      has its own "frame" (or the common "prompt" frame); parts are
                                      tracked from their frame, one pass per prompt frame, then joined
  GET  /api/job                       progress of the running track
  POST /api/stop                      stop the running track after the current frame
  POST /api/yolo     {i}              object boxes on frame N (COCO classes), largest first
  POST /api/import                    load the masks from --out into the draft
  POST /api/reset                     clear the draft
  POST /api/save                      write the draft to --out (+ params.txt, contact sheet)
parts = [{"points": [[x, y, 1|0], ...], "box": [x1, y1, x2, y2] | null}, ...] in frame pixels.
"""
import argparse
import json
import mimetypes
import os
import shutil
import sys
import threading
import time
import traceback
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sam2_core as core  # noqa: E402

A = None              # parsed args
NAMES = []            # frame file names, sorted
W = H = 0
STATE = {"runs": [], "coverage": {}, "imported": None}
STATE_LOCK = threading.Lock()
GPU_LOCK = threading.Lock()
# phase / message are English text for the console log; the UI uses stage, phase_args and result.
JOB = {"running": False, "phase": "", "stage": "", "phase_args": {}, "done": 0, "total": 0, "error": None,
       "message": "", "result": None, "stop": False, "version": 0}
_IMG_PRED = {"p": None, "frame": None}
_YOLO = {"m": None}


# ---------------------------------------------------------------------------
# Draft state
# ---------------------------------------------------------------------------
def state_path():
    return os.path.join(A.work, "state.json")


def load_state():
    os.makedirs(A.work, exist_ok=True)
    if os.path.exists(state_path()):
        with open(state_path(), encoding="utf-8") as fh:
            STATE.update(json.load(fh))
    # coverage of masks that exist but are not in the state (e.g. state lost)
    for n in NAMES:
        p = os.path.join(A.work, core.mask_name(n))
        if n not in STATE["coverage"] and os.path.exists(p):
            STATE["coverage"][n] = core.coverage(cv2.imread(p, cv2.IMREAD_GRAYSCALE))


def save_state():
    tmp = state_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(STATE, fh, indent=1)
    os.replace(tmp, state_path())


def write_draft(name, mask, mode):
    p = os.path.join(A.work, core.mask_name(name))
    if mode == "union" and os.path.exists(p):
        old = cv2.imread(p, cv2.IMREAD_GRAYSCALE)
        if old is not None and old.shape == mask.shape:
            mask = np.maximum(old, mask)
    cv2.imwrite(p, mask)
    with STATE_LOCK:
        STATE["coverage"][name] = core.coverage(mask)


def coverage_stats(names):
    """Coverage of the draft masks of these frames in % (None if none of them has a mask)."""
    cov = np.array([STATE["coverage"][n] for n in names if n in STATE["coverage"]])
    if not len(cov):
        return None
    lost = [n for n in names if STATE["coverage"].get(n, 1) < core.LOST_COVER]
    return {"min": round(float(cov.min()) * 100), "median": round(float(np.median(cov)) * 100),
            "max": round(float(cov.max()) * 100), "lost_pct": round(core.LOST_COVER * 100), "lost": len(lost),
            "lost_from": lost[0] if lost else None, "lost_to": lost[-1] if lost else None}


def coverage_summary(st):
    if not st:
        return "no masks"
    s = f"min {st['min']}% median {st['median']}% max {st['max']}%; frames < {st['lost_pct']}%: {st['lost']}"
    return s + (f" ({st['lost_from']}..{st['lost_to']})" if st["lost"] else "")


# ---------------------------------------------------------------------------
# SAM 2 / YOLO
# ---------------------------------------------------------------------------
def image_predictor():
    if _IMG_PRED["p"] is None:
        from ultralytics.models.sam import SAM2Predictor
        _IMG_PRED["p"] = SAM2Predictor(overrides=dict(conf=0.25, task="segment", mode="predict", imgsz=A.imgsz,
                                                      model=A.model, save=False, verbose=False))
    return _IMG_PRED["p"]


def preview(i, parts):
    p = image_predictor()
    if _IMG_PRED["frame"] != i:
        p.set_image(cv2.imread(os.path.join(A.images, NAMES[i])))
        _IMG_PRED["frame"] = i
    points, labels = core.sam_prompt(parts)
    r = p(points=points, labels=labels)[0]
    data = None if r.masks is None else r.masks.data
    return core.object_masks_to_mask(data, H, W, core.dilate_kernel(A.dilate))


def yolo_boxes(i):
    if _YOLO["m"] is None:
        from ultralytics import YOLO
        _YOLO["m"] = YOLO(A.yolo)
    r = _YOLO["m"].predict(os.path.join(A.images, NAMES[i]), conf=0.2, verbose=False)[0]
    out = []
    if r.boxes is not None:
        for b, c, k in zip(r.boxes.xyxy.cpu().numpy(), r.boxes.conf.cpu().numpy(), r.boxes.cls.cpu().numpy()):
            x1, y1, x2, y2 = (float(v) for v in b)
            out.append({"box": [x1, y1, x2, y2], "conf": round(float(c), 3), "cls": r.names[int(k)],
                        "area": (x2 - x1) * (y2 - y1) / (W * H)})
    out.sort(key=lambda d: d["area"], reverse=True)
    return out


def track_request(req):
    """Validate a track request -> (parts with "frame", start, end, mode, prompt frames)."""
    parts = core.clean_parts(req.get("parts"))
    if not parts:
        raise ValueError("no prompt: add points or a box")
    common = req.get("prompt")
    for p in parts:
        if p.get("frame") is None:
            if common is None:
                raise ValueError("a part has no prompt frame")
            p["frame"] = int(common)
        if not 0 <= p["frame"] < len(NAMES):
            raise ValueError(f"prompt frame out of range: {p['frame']}")
    frames = sorted({p["frame"] for p in parts})
    start = max(0, int(req.get("start", 0)))
    end = min(len(NAMES) - 1, int(req.get("end", len(NAMES) - 1)))
    start, end = min(start, frames[0]), max(end, frames[-1])
    mode = "union" if req.get("mode") == "union" else "replace"
    return parts, start, end, mode, frames


def run_track(parts, start, end, mode, frames):
    rec = {"date": time.strftime("%Y-%m-%d %H:%M:%S"), "prompt_frame": NAMES[frames[0]],
           "prompt_frames": [NAMES[f] for f in frames], "range": [NAMES[start], NAMES[end]], "mode": mode,
           "parts": [{**p, "frame": NAMES[p["frame"]]} for p in parts]}
    t0 = time.time()
    try:
        with GPU_LOCK:
            JOB.update(total=(end - start + 1) * len(frames))
            # One pass over the range per prompt frame (Ultralytics prompts the first frame of a clip only).
            # The first pass writes in the chosen mode, the next ones are joined to it.
            for g, f in enumerate(frames):
                if JOB["stop"]:
                    break
                group = [p for p in parts if p["frame"] == f]
                JOB.update(phase=f"tracking {NAMES[start]}..{NAMES[end]} from {NAMES[f]} ({g + 1}/{len(frames)})",
                           stage="tracking", phase_args={"from": NAMES[start], "to": NAMES[end], "prompt": NAMES[f],
                                                         "group": g + 1, "groups": len(frames)})
                wmode = mode if g == 0 else "union"

                def on_mask(name, mask, wmode=wmode):
                    write_draft(name, mask, wmode)
                    JOB["done"] += 1
                    JOB["version"] += 1

                core.track_range(A.images, NAMES, f, start, end, group, os.path.join(A.work, "_work"), on_mask,
                                 model=A.model, imgsz=A.imgsz, dilate=A.dilate, should_stop=lambda: JOB["stop"])
        dt = time.time() - t0
        rec["time_s"] = round(dt)
        rec["stopped"] = bool(JOB["stop"])
        rec["cov"] = coverage_stats(NAMES[start:end + 1])
        rec["coverage"] = coverage_summary(rec["cov"])
        JOB["result"] = {"stopped": rec["stopped"], "done": JOB["done"], "time_s": rec["time_s"], "cov": rec["cov"]}
        JOB["message"] = (f"{'Stopped' if JOB['stop'] else 'Done'}: {JOB['done']} frames in {dt:.0f} s; "
                          f"coverage {rec['coverage']}")
    except Exception as e:  # report to the UI, keep the server alive
        traceback.print_exc()
        JOB["error"] = f"{type(e).__name__}: {e}"
        rec["error"] = JOB["error"]
    finally:
        with STATE_LOCK:
            STATE["runs"].append(rec)
            save_state()
        JOB.update(running=False, phase="", stage="")
        JOB["version"] += 1
        print(f"[masks-ui] track {rec['range']} prompt {rec['prompt_frames']}: {JOB['message'] or JOB['error']}",
              flush=True)


def start_track(req):
    if JOB["running"]:
        raise RuntimeError("a track is already running")
    args = track_request(req)
    JOB.update(running=True, phase="loading SAM 2", stage="loading", phase_args={}, done=0, total=0, error=None,
               message="", result=None, stop=False)
    threading.Thread(target=run_track, args=args, daemon=True).start()


# ---------------------------------------------------------------------------
# Import / reset / save
# ---------------------------------------------------------------------------
def out_masks():
    if not os.path.isdir(A.out):
        return []
    return [n for n in NAMES if os.path.exists(os.path.join(A.out, core.mask_name(n)))]


def do_import():
    names = out_masks()
    for n in names:
        shutil.copyfile(os.path.join(A.out, core.mask_name(n)), os.path.join(A.work, core.mask_name(n)))
        STATE["coverage"][n] = core.coverage(cv2.imread(os.path.join(A.work, core.mask_name(n)), cv2.IMREAD_GRAYSCALE))
    params = os.path.join(A.out, "params.txt")
    STATE["imported"] = {"from": A.out, "frames": len(names), "date": time.strftime("%Y-%m-%d %H:%M:%S"),
                         "params": open(params, encoding="utf-8").read() if os.path.exists(params) else ""}
    save_state()
    return len(names)


def do_reset():
    for n in NAMES:
        p = os.path.join(A.work, core.mask_name(n))
        if os.path.exists(p):
            os.remove(p)
    STATE.update(runs=[], coverage={}, imported=None)
    save_state()


def do_save():
    names = [n for n in NAMES if os.path.exists(os.path.join(A.work, core.mask_name(n)))]
    if not names:
        raise ValueError("nothing to save: the draft has no masks")
    backup = None
    if os.path.isdir(A.out) and os.listdir(A.out):
        backup = f"{A.out.rstrip('/')}_prev_{time.strftime('%Y%m%d-%H%M%S')}"
        os.rename(A.out, backup)
    os.makedirs(A.out, exist_ok=True)
    tiles = []
    every = max(1, len(names) // 32)
    for k, n in enumerate(names):
        shutil.copyfile(os.path.join(A.work, core.mask_name(n)), os.path.join(A.out, core.mask_name(n)))
        if k % every == 0:
            img = cv2.imread(os.path.join(A.images, n))
            m = cv2.imread(os.path.join(A.out, core.mask_name(n)), cv2.IMREAD_GRAYSCALE)
            lab = f"{os.path.splitext(n)[0]} {core.coverage(m) * 100:.0f}%"
            tiles.append(cv2.resize(core.overlay(img, m, lab), (W // 4, H // 4)))
    core.contact_sheet(tiles, os.path.join(A.out, "_contact_sheet.jpg"))
    missing = [n for n in NAMES if n not in names]
    lines = [f"step:     masks (mask UI)",
             f"date:     {time.strftime('%Y-%m-%d %H:%M:%S')}",
             f"masks:    model={A.model} imgsz={A.imgsz} dilate={A.dilate} images={A.images} "
             f"frames={len(names)}/{len(NAMES)} size={W}x{H}",
             f"coverage: {coverage_summary(coverage_stats(NAMES))}"]
    if missing:
        lines.append(f"missing:  {len(missing)} frames without a mask ({missing[0]}..{missing[-1]}): used whole by OpenMVS")
    if backup:
        lines.append(f"previous: masks that were in {A.out} moved to {backup}")
    if STATE.get("imported"):
        imp = STATE["imported"]
        lines.append(f"imported: {imp['frames']} masks from {imp['from']} on {imp['date']} (their params below)")
    lines.append("prompts (x,y,label: 1 = object, 0 = background; box x1,y1,x2,y2; pixels of the prompt frame;"
                 " each part is tracked as its own object and the parts are joined):")
    for k, r in enumerate(STATE["runs"], 1):
        lines.append(f"  run {k}: {r['date']} prompt {','.join(r.get('prompt_frames') or [r['prompt_frame']])} range {r['range'][0]}..{r['range'][1]} "
                     f"mode {r['mode']} time {r.get('time_s', '?')}s{' STOPPED' if r.get('stopped') else ''}"
                     f"{' ERROR ' + r['error'] if r.get('error') else ''}")
        lines.append(f"         {core.describe_parts(r['parts'])}")
        if r.get("coverage"):
            lines.append(f"         coverage {r['coverage']}")
    text = "\n".join(lines) + "\n\n"
    if STATE.get("imported") and STATE["imported"].get("params"):
        text += "# --- params.txt of the imported masks ---\n" + STATE["imported"]["params"]
    with open(os.path.join(A.out, "params.txt"), "w", encoding="utf-8") as fh:
        fh.write(text)
    return {"saved": len(names), "missing": len(missing), "out": A.out, "backup": backup}


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------
@lru_cache(maxsize=256)
def frame_jpeg(i, w):
    img = cv2.imread(os.path.join(A.images, NAMES[i]))
    if w and w < img.shape[1]:
        img = cv2.resize(img, (w, round(img.shape[0] * w / img.shape[1])), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 88])
    return buf.tobytes()


def png(mask):
    return cv2.imencode(".png", mask)[1].tobytes()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # quiet: only errors
        pass

    def send(self, code, body, ctype="application/json", cache=False):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "max-age=3600" if cache else "no-store")
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def frame_index(self, q):
        i = int(q["i"][0])
        if not 0 <= i < len(NAMES):
            raise IndexError(f"frame {i} out of range")
        return i

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        try:
            if u.path == "/api/info":
                return self.send(200, {"frames": NAMES, "width": W, "height": H, "images": A.images, "work": A.work,
                                       "out": A.out, "out_masks": len(out_masks()), "model": A.model,
                                       "lost_cover": core.LOST_COVER, "runs": STATE["runs"],
                                       "imported": bool(STATE.get("imported")), "job": job_view()})
            if u.path == "/api/frame":
                w = int(q.get("w", ["0"])[0])
                return self.send(200, frame_jpeg(self.frame_index(q), w), "image/jpeg", cache=True)
            if u.path == "/api/mask":
                p = os.path.join(A.work, core.mask_name(NAMES[self.frame_index(q)]))
                if not os.path.exists(p):
                    return self.send(204, b"")
                with open(p, "rb") as fh:
                    return self.send(200, fh.read(), "image/png")
            if u.path == "/api/coverage":
                with STATE_LOCK:
                    cov = [STATE["coverage"].get(n) for n in NAMES]
                return self.send(200, {"coverage": cov, "lost_cover": core.LOST_COVER, "version": JOB["version"]})
            if u.path == "/api/job":
                return self.send(200, job_view())
            return self.static(u.path)
        except Exception as e:
            traceback.print_exc()
            return self.send(400, {"error": f"{type(e).__name__}: {e}"})

    def do_POST(self):
        u = urlparse(self.path)
        try:
            req = self.body()
            if u.path == "/api/preview":
                parts = core.clean_parts(req.get("parts"))
                if not parts:
                    return self.send(400, {"error": "no prompt"})
                if JOB["running"]:
                    return self.send(409, {"error": "tracking is running, preview after it ends"})
                with GPU_LOCK:
                    m = preview(int(req["i"]), parts)
                return self.send(200, png(m), "image/png")
            if u.path == "/api/apply":
                parts = core.clean_parts(req.get("parts"))
                if not parts:
                    return self.send(400, {"error": "no prompt"})
                if JOB["running"]:
                    return self.send(409, {"error": "tracking is running, try after it ends"})
                i = int(req["i"])
                mode = "union" if req.get("mode") == "union" else "replace"
                with GPU_LOCK:
                    m = preview(i, parts)
                write_draft(NAMES[i], m, mode)
                with STATE_LOCK:
                    STATE["runs"].append({"date": time.strftime("%Y-%m-%d %H:%M:%S"), "kind": "frame",
                                          "prompt_frame": NAMES[i], "prompt_frames": [NAMES[i]],
                                          "range": [NAMES[i], NAMES[i]], "mode": mode, "time_s": 0,
                                          "parts": [{**p, "frame": NAMES[i]} for p in parts],
                                          "cov": coverage_stats([NAMES[i]])})
                    STATE["runs"][-1]["coverage"] = coverage_summary(STATE["runs"][-1]["cov"])
                    save_state()
                JOB["version"] += 1
                return self.send(200, {"coverage": STATE["coverage"][NAMES[i]], "version": JOB["version"]})
            if u.path == "/api/track":
                start_track(req)
                return self.send(200, job_view())
            if u.path == "/api/stop":
                JOB["stop"] = True
                return self.send(200, job_view())
            if u.path == "/api/yolo":
                if JOB["running"]:
                    return self.send(409, {"error": "tracking is running"})
                with GPU_LOCK:
                    return self.send(200, {"boxes": yolo_boxes(int(req["i"]))})
            if JOB["running"]:
                return self.send(409, {"error": "tracking is running"})
            if u.path == "/api/import":
                with STATE_LOCK:
                    n = do_import()
                return self.send(200, {"imported": n})
            if u.path == "/api/reset":
                with STATE_LOCK:
                    do_reset()
                return self.send(200, {"ok": True})
            if u.path == "/api/save":
                with STATE_LOCK:
                    return self.send(200, do_save())
            return self.send(404, {"error": "unknown endpoint"})
        except Exception as e:
            traceback.print_exc()
            return self.send(400, {"error": f"{type(e).__name__}: {e}"})

    def static(self, path):
        if not A.static:
            return self.send(404, {"error": "no static folder (dev: use the webpack dev server)"})
        rel = path.lstrip("/") or "index.html"
        full = os.path.realpath(os.path.join(A.static, rel))
        if not full.startswith(os.path.realpath(A.static)) or not os.path.isfile(full):
            full = os.path.join(A.static, "index.html")
        with open(full, "rb") as fh:
            return self.send(200, fh.read(), mimetypes.guess_type(full)[0] or "application/octet-stream")


def job_view():
    return {k: v for k, v in JOB.items() if k != "stop"} | {"stopping": JOB["stop"] and JOB["running"]}


def main():
    global A, NAMES, W, H
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", required=True, help="undistorted frames (workspace/dense/images)")
    ap.add_argument("--work", required=True, help="draft folder (workspace/masks_ui)")
    ap.add_argument("--out", required=True, help="masks folder OpenMVS reads (workspace/masks), written on Save")
    ap.add_argument("--static", default="", help="built UI (masker/public); empty in development")
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--model", default="sam2.1_b.pt")
    ap.add_argument("--imgsz", type=int, default=1024)
    ap.add_argument("--dilate", type=int, default=6)
    ap.add_argument("--yolo", default="yolo11l.pt")
    A = ap.parse_args()
    NAMES = core.list_frames(A.images)
    if not NAMES:
        sys.exit(f"[!] no frames in {A.images}: run COLMAP first (image_undistorter writes workspace/dense/images)")
    H, W = cv2.imread(os.path.join(A.images, NAMES[0])).shape[:2]
    load_state()
    srv = ThreadingHTTPServer((A.host, A.port), Handler)
    print(f"[masks-ui] {len(NAMES)} frames {W}x{H} from {A.images}; draft {A.work}; save to {A.out}", flush=True)
    print(f"[masks-ui] open http://localhost:{A.port}  (Ctrl+C to stop)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
