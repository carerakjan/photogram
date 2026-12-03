"""Find the frames that show the object (YOLO, COCO class) and describe them with numbers only.

    python3 detect_object_frames.py --images <dir> --out <frames.csv> [--cls 8] [--model yolo11l.pt] [--conf 0.25]

COCO class 8 = boat. For every frame: the largest detection of the class (bbox in pixels), confidence,
share of the frame it covers, whether it touches the frame border (object cut off), and sharpness
(variance of the Laplacian; low = motion blur). The CSV is what the operator / the next step uses to pick
frames and to prompt SAM 2 with a box, without anybody having to look at the images.
"""
import argparse, csv, os, sys
import cv2
import numpy as np


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--cls", type=int, default=8, help="COCO class id (8 = boat)")
    ap.add_argument("--model", default="yolo11l.pt")
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--border", type=int, default=8, help="px from the edge that counts as touching it")
    a = ap.parse_args()

    from ultralytics import YOLO
    model = YOLO(a.model)
    names = sorted(f for f in os.listdir(a.images) if f.lower().endswith((".jpg", ".jpeg", ".png")))
    rows = []
    for i in range(0, len(names), 16):
        batch = names[i:i + 16]
        paths = [os.path.join(a.images, n) for n in batch]
        res = model.predict(paths, classes=[a.cls], conf=a.conf, verbose=False)
        for n, p, r in zip(batch, paths, res):
            img = cv2.imread(p, cv2.IMREAD_GRAYSCALE)
            h, w = img.shape
            sharp = float(cv2.Laplacian(img, cv2.CV_64F).var())
            row = dict(frame=n, n_det=0, conf=0.0, x1=0, y1=0, x2=0, y2=0, area_pct=0.0, touches_border=0,
                       sharpness=round(sharp, 1), w=w, h=h)
            if r.boxes is not None and len(r.boxes):
                b = r.boxes.xyxy.cpu().numpy()
                c = r.boxes.conf.cpu().numpy()
                areas = (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1])
                k = int(np.argmax(areas))
                x1, y1, x2, y2 = b[k]
                row.update(n_det=len(b), conf=round(float(c[k]), 3), x1=int(x1), y1=int(y1), x2=int(x2), y2=int(y2),
                           area_pct=round(100 * float(areas[k]) / (w * h), 2),
                           touches_border=int(x1 <= a.border or y1 <= a.border or x2 >= w - a.border or y2 >= h - a.border))
            rows.append(row)
        print(f"[detect] {min(i + 16, len(names))}/{len(names)}", file=sys.stderr)

    with open(a.out, "w", newline="") as fh:
        wr = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        wr.writeheader()
        wr.writerows(rows)
    det = [r for r in rows if r["n_det"]]
    print(f"[detect] {len(rows)} frames, object found in {len(det)}; csv: {a.out}")


if __name__ == "__main__":
    main()
