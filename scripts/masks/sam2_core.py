"""Shared SAM 2 mask code for the CLI (sam2_video_masks.py) and the mask UI server (mask_server.py).

A prompt is a list of PARTS. Each part is one object for SAM 2 (its own mask) with points
(x, y, label: 1 = object, 0 = background) and/or a box (x1, y1, x2, y2) in pixels of the prompt frame.
Several parts are used when SAM 2 would otherwise pick only one piece of a composite object (frame,
cargo, bags on a close-up): every part is tracked as its own object, cleaned on its own (largest
connected component), and the parts are joined into one mask per frame.

Masks: 255 = object, 0 = background, same size as the frame (OpenMVS --mask-path, --ignore-mask-label 0).
"""
import os
import time

import cv2
import numpy as np

LOST_COVER = 0.08  # a mask smaller than this share of the frame = the tracker probably lost the object
IMAGE_EXT = (".jpg", ".jpeg", ".png")


def list_frames(images_dir):
    return sorted(f for f in os.listdir(images_dir) if f.lower().endswith(IMAGE_EXT))


def mask_name(frame_name):
    return os.path.splitext(frame_name)[0] + ".mask.png"


def largest_component(mask):
    n, lab, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if n <= 2:
        return mask
    best = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    return np.where(lab == best, 255, 0).astype(np.uint8)


def dilate_kernel(px):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * px + 1, 2 * px + 1)) if px > 0 else None


def object_masks_to_mask(data, h, w, kernel):
    """SAM 2 result masks (one per object, torch bool/float [N, h', w']) -> one cleaned uint8 mask."""
    out = np.zeros((h, w), np.uint8)
    if data is None or len(data) == 0:
        return out
    arr = data.cpu().numpy() if hasattr(data, "cpu") else np.asarray(data)
    for obj in arr:
        m = (obj > 0.5).astype(np.uint8) * 255
        if m.shape != (h, w):
            m = cv2.resize(m, (w, h), interpolation=cv2.INTER_NEAREST)
        out = np.maximum(out, largest_component(m))
    if kernel is not None and out.any():
        out = cv2.dilate(out, kernel)
    return out


def coverage(mask):
    return float(mask.mean() / 255.0)


# ---------------------------------------------------------------------------
# Prompts
# ---------------------------------------------------------------------------
def parse_points(s):
    """CLI format "x,y,label;x,y,label" -> ([[x, y], ...], [label, ...])."""
    pts, labels = [], []
    for item in s.split(";"):
        item = item.strip()
        if not item:
            continue
        x, y, lab = (float(v) for v in item.split(","))
        pts.append([x, y])
        labels.append(int(lab))
    return pts, labels


def clean_parts(parts):
    """Drop empty parts; normalise to {"points": [[x, y, l], ...], "box": [x1, y1, x2, y2] | None}.

    A part may also carry "frame" (index of the frame it was prompted on, mask UI); it is kept.
    """
    out = []
    for p in parts or []:
        pts = [[float(x), float(y), int(l)] for x, y, l in (p.get("points") or [])]
        box = p.get("box")
        if box:
            x1, y1, x2, y2 = (float(v) for v in box)
            box = [min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)]
        if pts or box:
            q = {"points": pts, "box": box}
            if p.get("frame") is not None:
                q["frame"] = int(p["frame"])
            out.append(q)
    return out


def sam_prompt(parts):
    """Parts -> SAM 2 point prompt per object: points [N, K, 2], labels [N, K].

    A box is given as its two corners with SAM's box labels 2 (top-left) and 3 (bottom-right), so
    box and points of one part are one prompt; parts with fewer points are padded with label -1
    (SAM's "not a point"), so all parts fit one array.
    """
    objs = []
    for p in parts:
        pts = [[x, y] for x, y, _ in p["points"]]
        lab = [l for _, _, l in p["points"]]
        if p["box"]:
            x1, y1, x2, y2 = p["box"]
            pts += [[x1, y1], [x2, y2]]
            lab += [2, 3]
        objs.append((pts, lab))
    k = max(len(o[0]) for o in objs)
    points = [o[0] + [[0.0, 0.0]] * (k - len(o[0])) for o in objs]
    labels = [o[1] + [-1] * (k - len(o[1])) for o in objs]
    return points, labels


def describe_parts(parts):
    s = []
    for i, p in enumerate(parts, 1):
        pts = ";".join(f"{x:.0f},{y:.0f},{l}" for x, y, l in p["points"]) or "-"
        box = ",".join(f"{v:.0f}" for v in p["box"]) if p["box"] else "-"
        at = f" frame {p['frame']}" if p.get("frame") is not None else ""
        s.append(f"part {i}{at}: points {pts} box {box}")
    return " | ".join(s)


# ---------------------------------------------------------------------------
# Tracking
# ---------------------------------------------------------------------------
def video_predictor(model="sam2.1_b.pt", imgsz=1024):
    from ultralytics.models.sam import SAM2VideoPredictor
    return SAM2VideoPredictor(overrides=dict(conf=0.25, task="segment", mode="predict",
                                             imgsz=imgsz, model=model, save=False, verbose=False))


def pack_video(images_dir, names, path):
    """The video predictor reads a video file: pack the frames (MJPG is good enough for masks)."""
    first = cv2.imread(os.path.join(images_dir, names[0]))
    h, w = first.shape[:2]
    vw = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"MJPG"), 10, (w, h))
    for n in names:
        img = cv2.imread(os.path.join(images_dir, n))
        if img.shape[:2] != (h, w):
            vw.release()
            raise ValueError(f"{n}: size {img.shape[1]}x{img.shape[0]} differs from {w}x{h}")
        vw.write(img)
    vw.release()
    return w, h


def track_sequence(images_dir, names, parts, work_dir, on_mask, model="sam2.1_b.pt", imgsz=1024,
                   dilate=6, predictor=None, should_stop=None):
    """Prompt on names[0], track through names in order; on_mask(index, name, mask) for every frame."""
    if not names:
        return
    os.makedirs(work_dir, exist_ok=True)
    video = os.path.join(work_dir, f"frames_{os.getpid()}_{int(time.time() * 1000)}.avi")
    w, h = pack_video(images_dir, names, video)
    try:
        if predictor is None:
            predictor = video_predictor(model, imgsz)
        points, labels = sam_prompt(parts)
        kernel = dilate_kernel(dilate)
        for i, r in enumerate(predictor(source=video, stream=True, points=points, labels=labels)):
            if should_stop and should_stop():
                break
            data = None if r.masks is None else r.masks.data
            on_mask(i, names[i], object_masks_to_mask(data, h, w, kernel))
    finally:
        if os.path.exists(video):
            os.remove(video)


def track_range(images_dir, names, prompt, start, end, parts, work_dir, on_mask, **kw):
    """Track forward prompt..end and backward prompt..start (two passes, both prompted on `prompt`).

    on_mask(name, mask) is called once per frame of [start, end]; the prompt frame comes from the
    forward pass.
    """
    fwd = names[prompt:end + 1]
    bwd = names[start:prompt + 1][::-1]
    track_sequence(images_dir, fwd, parts, work_dir, lambda i, n, m: on_mask(n, m), **kw)
    if len(bwd) > 1:
        track_sequence(images_dir, bwd, parts, work_dir, lambda i, n, m: i > 0 and on_mask(n, m), **kw)


# ---------------------------------------------------------------------------
# Review
# ---------------------------------------------------------------------------
def overlay(img, mask, label=None):
    over = img.copy()
    over[mask == 0] = (over[mask == 0] * 0.3).astype(np.uint8)
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(over, cnts, -1, (0, 0, 255), 3)
    if label:
        cv2.putText(over, label, (20, 60), cv2.FONT_HERSHEY_SIMPLEX, 2, (0, 255, 255), 4)
    return over


def contact_sheet(tiles, path, cols=4):
    if not tiles:
        return None
    tiles = list(tiles)
    while len(tiles) % cols:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[i:i + cols]) for i in range(0, len(tiles), cols)]
    cv2.imwrite(path, np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 85])
    return path
