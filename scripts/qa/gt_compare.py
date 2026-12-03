"""Compare a reconstructed mesh with a laser-scan reference (Tanks and Temples style).

    python3 gt_compare.py --model output/model.obj --gt gt/truck/Truck.ply --crop gt/truck/Truck.json
                          [--tau 0.005] [--clearance 0.03] [--out gt/truck/compare.json]

The model has arbitrary scale/pose. We fit a similarity transform (rotation, translation, SCALE):
  1. coarse: up axes (model +Y after COLMAP orientation aligner, scan = ground-plane normal) and the
     footprint minimum-area rectangles; 4 headings tried, the best after ICP wins;
  2. ICP point-to-point with scaling, coarse-to-fine.
Reported: recovered scale (true size of one model unit), mean/median distance, precision / recall /
F-score at tau (TNT metric), and dimensions of the ALIGNED model vs the scan by the same box method ->
error of the geometry alone, independent of the operator's scale calibration.
"""
import argparse, json
import numpy as np
import open3d as o3d


def crop_scan(pcd, crop_path):
    vol = o3d.visualization.read_selection_polygon_volume(crop_path)
    return vol.crop_point_cloud(pcd)


def ground_split(pcd, clearance):
    plane, inl = pcd.segment_plane(0.01, 3, 2000)
    n = np.array(plane[:3]); d = plane[3]
    pts = np.asarray(pcd.points)
    h = pts @ n + d
    if (h > 0.05).sum() < (h < -0.05).sum():
        n, d, h = -n, -d, -h
    return pts[h > clearance], n, d


def basis_from_up(up):
    up = up / np.linalg.norm(up)
    t = np.array([1.0, 0, 0]) if abs(up[0]) < 0.9 else np.array([0, 1.0, 0])
    x = np.cross(up, t); x /= np.linalg.norm(x)
    y = np.cross(up, x)
    return np.stack([x, y, up])  # rows


def min_rect(p2):
    from scipy.spatial import ConvexHull
    h = p2[ConvexHull(p2).vertices]
    best = None
    for i in range(len(h)):
        e = h[(i + 1) % len(h)] - h[i]
        L = np.linalg.norm(e)
        if L == 0:
            continue
        e /= L
        f = np.array([-e[1], e[0]])
        s, t = h @ e, h @ f
        area = (s.max() - s.min()) * (t.max() - t.min())
        if best is None or area < best[0]:
            best = (area, e, f, s.max() - s.min(), t.max() - t.min())
    _, e, f, a, b = best
    return (e, f) if a >= b else (f, e)  # first axis = long side


def frame(pts, up):
    """Rotation (rows = long, short, up), centre at footprint centre / ground, and box size."""
    B = basis_from_up(up)
    q = pts @ B.T
    e, f = min_rect(q[:, :2])
    R = np.stack([e[0] * B[0] + e[1] * B[1], f[0] * B[0] + f[1] * B[1], B[2]])
    loc = pts @ R.T
    lo, hi = loc.min(0), loc.max(0)
    c = (lo + hi) / 2
    c[2] = lo[2]
    return R, c, hi - lo


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--gt", required=True)
    ap.add_argument("--crop", required=True)
    ap.add_argument("--tau", type=float, default=0.005)
    ap.add_argument("--clearance", type=float, default=0.03)
    ap.add_argument("--out", default=None)
    a = ap.parse_args()

    gt = crop_scan(o3d.io.read_point_cloud(a.gt), a.crop)
    obj, gn, gd = ground_split(gt, a.clearance)
    gt_obj = o3d.geometry.PointCloud(o3d.utility.Vector3dVector(obj))
    print(f"[gt] {len(gt.points)} pts in crop, {len(obj)} object pts")

    mesh = o3d.io.read_triangle_mesh(a.model)
    model = mesh.sample_points_uniformly(2_000_000)
    mp = np.asarray(model.points)
    print(f"[model] {len(mesh.vertices)} vertices, sampled {len(mp)} pts")

    Rg, cg, sg = frame(obj, gn)
    cg_w = Rg.T @ cg  # footprint centre on the ground, world coords

    best = None
    # Model up is +Y or -Y (sign convention), heading 0 / 180 deg: 4 proper rotations to try.
    for k in range(4):
        up = np.array([0, 1.0 if k < 2 else -1.0, 0])
        Rm, cm, sm = frame(mp, up)
        s0 = sg[0] / sm[0]
        flip = np.eye(3) if k % 2 == 0 else np.diag([-1.0, -1.0, 1.0])
        R0 = Rg.T @ flip @ Rm
        T = np.eye(4)
        T[:3, :3] = s0 * R0
        T[:3, 3] = cg_w - s0 * R0 @ (Rm.T @ cm)
        cur = T
        if k == 0:
            print(f"[init] scan box {sg.round(3)}  model box {sm.round(4)}  scale0 {s0:.4f}")
        for vox, dist in ((0.08, 0.4), (0.04, 0.15), (0.02, 0.06)):
            src = model.voxel_down_sample(vox / s0)  # model units
            tgt = gt_obj.voxel_down_sample(vox)
            r = o3d.pipelines.registration.registration_icp(
                src, tgt, dist, cur,
                o3d.pipelines.registration.TransformationEstimationPointToPoint(with_scaling=True),
                o3d.pipelines.registration.ICPConvergenceCriteria(max_iteration=60))
            cur = r.transformation
        print(f"[icp up{"+" if k < 2 else "-"} heading {180 * (k % 2)}] fitness {r.fitness:.3f} rmse {r.inlier_rmse * 1000:.1f} mm")
        if best is None or r.fitness > best[0]:
            best = (r.fitness, cur)
    T = best[1]
    scale = np.cbrt(np.linalg.det(T[:3, :3]))
    model.transform(T)
    mp2 = np.asarray(model.points)

    d_m2g = np.asarray(model.compute_point_cloud_distance(gt_obj))
    # recall: GT points near the model (only those the model could see: all GT object points)
    d_g2m = np.asarray(gt_obj.voxel_down_sample(0.005).compute_point_cloud_distance(model))
    prec = (d_m2g < a.tau).mean()
    rec = (d_g2m < a.tau).mean()
    f = 2 * prec * rec / max(1e-9, prec + rec)

    # dims of aligned model vs scan, same box method in the scan's ground frame
    sz_gt = frame(obj, gn)[2]
    sz_m = frame(mp2, gn)[2]
    h_m = (mp2 @ gn + gd).max()
    h_g = (obj @ gn + gd).max()

    res = dict(scale_m_per_unit=float(scale), fitness=float(best[0]), tau=a.tau,
               precision=float(prec), recall=float(rec), fscore=float(f),
               model_to_gt_mm=dict(mean=float(d_m2g.mean() * 1000), median=float(np.median(d_m2g) * 1000),
                                  p90=float(np.percentile(d_m2g, 90) * 1000)),
               gt_to_model_mm=dict(median=float(np.median(d_g2m) * 1000), p90=float(np.percentile(d_g2m, 90) * 1000)),
               dims_gt_mm=dict(L=float(sz_gt[0] * 1000), W=float(sz_gt[1] * 1000), H=float(h_g * 1000)),
               dims_model_aligned_mm=dict(L=float(sz_m[0] * 1000), W=float(sz_m[1] * 1000), H=float(h_m * 1000)))
    print(json.dumps(res, indent=2))
    if a.out:
        with open(a.out, "w") as fh:
            json.dump(res, fh, indent=2)


if __name__ == "__main__":
    main()
