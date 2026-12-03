// Reference dimensions of an object from a laser-scan point cloud (Tanks and Temples GT).
//   node scripts/qa/gt_dims.js <scan.ply> <crop.json> [clearance_m=0.03]
// 1) crop with the benchmark's SelectionPolygonVolume (polygon in the plane, range along the axis);
// 2) find the ground as the dominant plane (RANSAC), keep points above it by > clearance;
// 3) height = distance above the ground plane; length/width = minimum-area rectangle of the footprint.
// Extents are given from extreme points and from 0.05%/99.95% quantiles (robust to stray points).
const fs = require("fs");

const [plyPath, cropPath, clearArg] = process.argv.slice(2);
const clearance = clearArg ? +clearArg : 0.03;

function readPly(p) {
  const buf = fs.readFileSync(p);
  const hdrEnd = buf.indexOf("end_header\n") + "end_header\n".length;
  const hdr = buf.toString("latin1", 0, hdrEnd).split("\n");
  let n = 0; const props = [];
  for (const l of hdr) {
    const t = l.trim().split(/\s+/);
    if (t[0] === "element" && t[1] === "vertex") n = +t[2];
    else if (t[0] === "property" && n && props.length >= 0) props.push({ type: t[1], name: t[2] });
  }
  const size = { double: 8, float: 4, uchar: 1, int: 4, uint: 4 };
  let stride = 0; const off = {};
  for (const pr of props) { off[pr.name] = { o: stride, t: pr.type }; stride += size[pr.type]; }
  const rd = (b, i, f) => (f.t === "double" ? b.readDoubleLE(i + f.o) : b.readFloatLE(i + f.o));
  const xyz = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const b = hdrEnd + i * stride;
    xyz[3 * i] = rd(buf, b, off.x); xyz[3 * i + 1] = rd(buf, b, off.y); xyz[3 * i + 2] = rd(buf, b, off.z);
  }
  return { n, xyz };
}

function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const { n, xyz } = readPly(plyPath);
const crop = JSON.parse(fs.readFileSync(cropPath, "utf8"));
const ax = { X: 0, Y: 1, Z: 2 }[crop.orthogonal_axis];
const pa = [0, 1, 2].filter(k => k !== ax);
const poly = crop.bounding_polygon.map(v => [v[pa[0]], v[pa[1]]]);
const pts = [];
for (let i = 0; i < n; i++) {
  const p = [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]];
  if (p[ax] < crop.axis_min || p[ax] > crop.axis_max) continue;
  if (!inPoly(p[pa[0]], p[pa[1]], poly)) continue;
  pts.push(p);
}
console.log(`scan ${n} points, inside crop ${pts.length}`);

// RANSAC ground plane (dominant plane), then least-squares refine on its inliers.
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const sub = []; for (let i = 0; i < 200000; i++) sub.push(pts[Math.floor(rnd() * pts.length)]);
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
let best = null, bestCnt = 0;
for (let it = 0; it < 2000; it++) {
  const a = sub[Math.floor(rnd() * sub.length)], b = sub[Math.floor(rnd() * sub.length)], c = sub[Math.floor(rnd() * sub.length)];
  let nrm = cross(sub3(b, a), sub3(c, a)); const L = Math.hypot(...nrm); if (L < 1e-9) continue;
  nrm = nrm.map(v => v / L); const d = -dot(nrm, a);
  let cnt = 0; for (const p of sub) if (Math.abs(dot(nrm, p) + d) < 0.01) cnt++;
  if (cnt > bestCnt) { bestCnt = cnt; best = { nrm, d }; }
}
// orient normal so that most points are above (object is on top of the ground)
let above = 0; for (const p of sub) if (dot(best.nrm, p) + best.d > 0.05) above++; else if (dot(best.nrm, p) + best.d < -0.05) above--;
if (above < 0) { best.nrm = best.nrm.map(v => -v); best.d = -best.d; }
console.log(`ground plane: ${(100 * bestCnt / sub.length).toFixed(1)}% of crop points within 1 cm`);

// plane basis
const nz = best.nrm;
const tmp = Math.abs(nz[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
let ux = cross(nz, tmp); const lx = Math.hypot(...ux); ux = ux.map(v => v / lx);
const uy = cross(nz, ux);
const obj = [];
for (const p of pts) { const h = dot(nz, p) + best.d; if (h > clearance) obj.push([dot(ux, p), dot(uy, p), h]); }
console.log(`object points (> ${clearance * 100} cm above ground): ${obj.length}`);

// Minimum-area rectangle of the footprint: convex hull + rotating edges.
function hull(P) {
  P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function minRect(P2) {
  const H = hull(P2); let bestR = null;
  for (let i = 0; i < H.length; i++) {
    const a = H[i], b = H[(i + 1) % H.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L === 0) continue;
    const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], f = [-e[1], e[0]];
    let mn1 = Infinity, mx1 = -Infinity, mn2 = Infinity, mx2 = -Infinity;
    for (const p of H) { const s = p[0] * e[0] + p[1] * e[1], t = p[0] * f[0] + p[1] * f[1]; mn1 = Math.min(mn1, s); mx1 = Math.max(mx1, s); mn2 = Math.min(mn2, t); mx2 = Math.max(mx2, t); }
    const area = (mx1 - mn1) * (mx2 - mn2);
    if (!bestR || area < bestR.area) bestR = { area, e, f, w1: mx1 - mn1, w2: mx2 - mn2 };
  }
  return bestR;
}
const q = (arr, f) => { const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.round(f * (s.length - 1))))]; };

const R = minRect(obj.map(p => [p[0], p[1]]));
const sAx = obj.map(p => p[0] * R.e[0] + p[1] * R.e[1]), tAx = obj.map(p => p[0] * R.f[0] + p[1] * R.f[1]), hAx = obj.map(p => p[2]);
const ext = (a, lo, hi) => q(a, hi) - q(a, lo);
const dims = (lo, hi) => {
  const a = ext(sAx, lo, hi), b = ext(tAx, lo, hi);
  return { L: Math.max(a, b), W: Math.min(a, b), H: q(hAx, hi) };
};
const full = dims(0, 1), rob = dims(0.0005, 0.9995);
const mm = v => (v * 1000).toFixed(0);
console.log(`\nREFERENCE DIMENSIONS (units of the scan, x1000 shown as mm if the scan is in metres)`);
console.log(`extreme points : L ${mm(full.L)}  W ${mm(full.W)}  H ${mm(full.H)}`);
console.log(`robust 0.05%   : L ${mm(rob.L)}  W ${mm(rob.W)}  H ${mm(rob.H)}`);
console.log(`ratios W/L ${(full.W / full.L).toFixed(4)}  H/L ${(full.H / full.L).toFixed(4)}`);
