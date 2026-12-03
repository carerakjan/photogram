#!/usr/bin/env python3
"""Object masks for a frame sequence with SAM 2 (Ultralytics SAM2VideoPredictor), offline.

The operator gives a few points on the object in one frame (positive, optionally negative);
SAM 2 tracks the object through the whole sequence. Post-processing per CLAUDE.md: keep the
largest connected component and dilate a few pixels so the object's edge is not cut.

Output: <out>/<image stem>.mask.png, 255 = object, 0 = background (OpenMVS DensifyPointCloud:
--mask-path <out> --ignore-mask-label 0), same size as the input frames, plus a contact sheet
of every N-th frame for a visual check.

Usage (inside ultralytics/ultralytics container):
  python3 sam2_video_masks.py --images /data/workspace/dense/images --out /data/workspace/masks \
      --points "850,400,1;1400,400,1;200,650,1;1720,650,1" [--frame 0] [--model sam2.1_b.pt]
      [--dilate 6] [--limit N] [--sheet-every 20]
"""
import argparse
import os
import sys
import time

import cv2
import numpy as np


LOST_COVER = 0.08  # a mask smaller than this share of the frame = the tracker probably lost the object


def parse_points(s):
    pts, labels = [], []
    for item in s.split(";"):
        item = item.strip()
        if not item:
            continue
        x, y, lab = (float(v) for v in item.split(","))
        pts.append([x, y])
        labels.append(int(lab))
    return pts, labels


def largest_component(mask):
    n, lab, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if n <= 2:
        return mask
    best = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    return np.where(lab == best, 255, 0).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--points", default="", help='"x,y,label;..." in pixels of --frame, label 1/0')
    ap.add_argument("--box", default="", help='"x1,y1,x2,y2" object box in pixels of --frame (e.g. from detect_object_frames.py); instead of / with --points')
    ap.add_argument("--frame", type=int, default=0, help="index of the prompted frame (0 = first)")
    ap.add_argument("--model", default="sam2.1_b.pt")
    ap.add_argument("--imgsz", type=int, default=1024)
    ap.add_argument("--dilate", type=int, default=6, help="pixels added around the object")
    ap.add_argument("--limit", type=int, default=0, help="only the first N frames (test)")
    ap.add_argument("--sheet-every", type=int, default=20)
    a = ap.parse_args()

    names = sorted(f for f in os.listdir(a.images) if f.lower().endswith((".jpg", ".jpeg", ".png")))
    if a.limit:
        names = names[: a.limit]
    if a.frame:
        # SAM2 video prompts go on the first frame: rotate the sequence so the prompted frame is first,
        # track forward, then the remaining (earlier) frames follow.
        names = names[a.frame:] + names[: a.frame]
    first = cv2.imread(os.path.join(a.images, names[0]))
    h, w = first.shape[:2]
    os.makedirs(a.out, exist_ok=True)

    # The video predictor reads a video file: pack the frames losslessly-enough (masks only).
    work = os.path.join(a.out, "_work")
    os.makedirs(work, exist_ok=True)
    video = os.path.join(work, "frames.avi")
    vw = cv2.VideoWriter(video, cv2.VideoWriter_fourcc(*"MJPG"), 10, (w, h))
    for n in names:
        img = cv2.imread(os.path.join(a.images, n))
        if img.shape[:2] != (h, w):
            sys.exit(f"[!] {n}: size {img.shape[1]}x{img.shape[0]} differs from {w}x{h}")
        vw.write(img)
    vw.release()

    from ultralytics.models.sam import SAM2VideoPredictor

    if not a.points and not a.box:
        sys.exit("[!] give --points and/or --box")
    pts, labels = parse_points(a.points) if a.points else ([], [])
    box = [float(v) for v in a.box.split(",")] if a.box else None
    print(f"[sam2] {len(names)} frames {w}x{h}, model {a.model}, prompt {pts} labels {labels} box {box}")
    predictor = SAM2VideoPredictor(overrides=dict(conf=0.25, task="segment", mode="predict",
                                                  imgsz=a.imgsz, model=a.model, save=False, verbose=False))
    t0 = time.time()
    # One object prompted by several points: nested lists = points of the same object.
    prompt = {}
    if pts:
        prompt.update(points=[pts], labels=[labels])
    if box:
        prompt.update(bboxes=[box])
    results = predictor(source=video, stream=True, **prompt)

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * a.dilate + 1, 2 * a.dilate + 1)) if a.dilate > 0 else None
    cover, sheet = [], []
    for i, r in enumerate(results):
        if r.masks is None or len(r.masks.data) == 0:
            m = np.zeros((h, w), np.uint8)
        else:
            m = (r.masks.data.any(0).cpu().numpy().astype(np.uint8)) * 255
            if m.shape != (h, w):
                m = cv2.resize(m, (w, h), interpolation=cv2.INTER_NEAREST)
            m = largest_component(m)
            if kernel is not None:
                m = cv2.dilate(m, kernel)
        stem = os.path.splitext(names[i])[0]
        cv2.imwrite(os.path.join(a.out, f"{stem}.mask.png"), m)
        cover.append(m.mean() / 255)
        if a.sheet_every and i % a.sheet_every == 0:
            img = cv2.imread(os.path.join(a.images, names[i]))
            over = img.copy()
            over[m == 0] = (over[m == 0] * 0.3).astype(np.uint8)
            cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            cv2.drawContours(over, cnts, -1, (0, 0, 255), 3)
            cv2.putText(over, f"{stem} {cover[-1] * 100:.0f}%", (20, 60), cv2.FONT_HERSHEY_SIMPLEX, 2, (0, 255, 255), 4)
            sheet.append(cv2.resize(over, (w // 4, h // 4)))

    dt = time.time() - t0
    cover = np.array(cover)
    print(f"[sam2] done in {dt:.0f}s ({dt / max(1, len(cover)):.2f} s/frame); mask coverage "
          f"min {cover.min() * 100:.0f}% median {np.median(cover) * 100:.0f}% max {cover.max() * 100:.0f}%")
    low = [os.path.splitext(names[i])[0] for i in np.argsort(cover)[:5]]
    print(f"[sam2] lowest coverage frames: {', '.join(low)}")
    lost = [os.path.splitext(names[i])[0] for i in range(len(cover)) if cover[i] < LOST_COVER]
    if lost:
        print(f"[sam2] WARNING: {len(lost)} frames with mask < {LOST_COVER * 100:.0f}% (object lost?): "
              f"{lost[0]} .. {lost[-1]} -> re-prompt on the first of them")

    # Record how the masks were made. Appended: a re-prompt pass on some frames adds its own block
    # (and when its masks are copied into the main folder, append its params.txt there too).
    with open(os.path.join(a.out, "params.txt"), "a", encoding="utf-8") as fh:
        fh.write(f"step:     masks\n"
                 f"date:     {time.strftime('%Y-%m-%d %H:%M:%S')}\n"
                 f"command:  {' '.join(sys.argv)}\n"
                 f"masks:    model={a.model} imgsz={a.imgsz} dilate={a.dilate} prompt_frame={names[0]} "
                 f"frames={len(names)} ({names[0]}..{names[-1]}) size={w}x{h}\n"
                 f"points:   {a.points or '-'}  (x,y,label; 1 = object, 0 = background; pixels of the prompt frame)\n"
                 f"box:      {a.box or '-'}\n"
                 f"coverage: min {cover.min() * 100:.0f}% median {np.median(cover) * 100:.0f}% "
                 f"max {cover.max() * 100:.0f}%; frames < {LOST_COVER * 100:.0f}%: {len(lost)}"
                 f"{f' ({lost[0]}..{lost[-1]})' if lost else ''}; time {dt:.0f}s\n\n")
    if sheet:
        cols = 4
        while len(sheet) % cols:
            sheet.append(np.zeros_like(sheet[0]))
        rows = [np.hstack(sheet[i:i + cols]) for i in range(0, len(sheet), cols)]
        cv2.imwrite(os.path.join(a.out, "_contact_sheet.jpg"), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 85])
        print(f"[sam2] contact sheet: {os.path.join(a.out, '_contact_sheet.jpg')}")
    os.remove(video)


if __name__ == "__main__":
    main()
