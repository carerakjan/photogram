#!/usr/bin/env node
// COLMAP trajectory QA for video captures. Object-independent checks (all relative to the
// capture itself, no scene-size constants):
//   - registered share and how frames split between sparse models
//   - position jumps between consecutive frames (vs the median step)
//   - orientation jumps between consecutive frames (flips show up as ~180 deg)
//   - "up" consistency (mean camera up vs +Y after step 3b)
//   - long-range verified pairs (gap > SEQ_OVERLAP): how many the model actually fused into
//     shared 3D points (loop closure) vs left apart
//   - sparse points: count, mean reprojection error, mean track length
// Usage: node --no-warnings scripts/qa/colmap_qa.js [workspace dir] [seq overlap]
// Writes <workspace>/qa_colmap.json. Read-only otherwise.
'use strict';
const fs = require('fs');
const path = require('path');

const WS = path.resolve(process.argv[2] || 'workspace');
const OVERLAP = +(process.argv[3] || process.env.SEQ_OVERLAP || 15);

// ---------- COLMAP binary readers ----------
function reader(buf) {
  let o = 0;
  return {
    u8() { return buf[o++]; },
    u32() { const v = buf.readUInt32LE(o); o += 4; return v; },
    i32() { const v = buf.readInt32LE(o); o += 4; return v; },
    u64() { const v = buf.readBigUInt64LE(o); o += 8; return v; },
    f64() { const v = buf.readDoubleLE(o); o += 8; return v; },
    str() { const e = buf.indexOf(0, o); const s = buf.toString('utf8', o, e); o = e + 1; return s; },
    skip(n) { o += n; },
  };
}

const frameNo = (name) => { const m = name.match(/(\d+)(?!.*\d)/); return m ? +m[1] : NaN; };

function readImages(file, withPoints) {
  const r = reader(fs.readFileSync(file));
  const n = Number(r.u64());
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = r.u32();
    const q = [r.f64(), r.f64(), r.f64(), r.f64()]; // qw qx qy qz (cam_from_world)
    const t = [r.f64(), r.f64(), r.f64()];
    r.u32(); // camera_id
    const name = r.str();
    const np = Number(r.u64());
    let p3d = null;
    if (withPoints) {
      p3d = new Array(np);
      for (let k = 0; k < np; k++) { r.skip(16); p3d[k] = r.u64(); }
    } else r.skip(np * 24);
    out.push({ id, q, t, name, n: frameNo(name), p3d });
  }
  return out;
}

function readPointsStats(file) {
  const r = reader(fs.readFileSync(file));
  const n = Number(r.u64());
  let err = 0, track = 0;
  for (let i = 0; i < n; i++) {
    r.skip(8 + 24 + 3);
    err += r.f64();
    const tl = Number(r.u64());
    track += tl;
    r.skip(tl * 8);
  }
  return { points: n, meanReprojErrorPx: n ? err / n : 0, meanTrackLength: n ? track / n : 0 };
}

// ---------- geometry ----------
function rotMat([w, x, y, z]) {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const deg = (r) => r * 180 / Math.PI;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const quatAngle = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)); };

function ranges(nums) {
  const s = [...nums].sort((a, b) => a - b), out = [];
  for (const v of s) {
    const last = out[out.length - 1];
    if (last && v === last[1] + 1) last[1] = v; else out.push([v, v]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`));
}

// ---------- locate models ----------
const sparseDir = path.join(WS, 'sparse');
const models = fs.existsSync(sparseDir)
  ? fs.readdirSync(sparseDir).filter((d) => fs.existsSync(path.join(sparseDir, d, 'images.bin')))
      .map((d) => ({ dir: d, images: readImages(path.join(sparseDir, d, 'images.bin'), false) }))
      .sort((a, b) => b.images.length - a.images.length)
  : [];
if (!models.length) { console.error(`[QA] No sparse models in ${sparseDir}`); process.exit(1); }

// Final model = what OpenMVS gets (undistorted, oriented); fall back to the biggest sparse model.
const finalDir = fs.existsSync(path.join(WS, 'dense', 'sparse', 'images.bin'))
  ? path.join(WS, 'dense', 'sparse') : path.join(sparseDir, models[0].dir);
const cams = readImages(path.join(finalDir, 'images.bin'), true).sort((a, b) => a.n - b.n);

// ---------- all frames (from the database) ----------
let dbNames = null, db = null;
const dbFile = path.join(WS, 'database.db');
try {
  const { DatabaseSync } = require('node:sqlite');
  if (fs.existsSync(dbFile)) {
    db = new DatabaseSync(dbFile, { readOnly: true });
    dbNames = Object.fromEntries(db.prepare('SELECT image_id, name FROM images').all().map((r) => [r.image_id, r.name]));
  }
} catch (e) { /* node without sqlite: skip database checks */ }
const totalFrames = dbNames ? Object.keys(dbNames).length : null;

// ---------- trajectory ----------
for (const c of cams) {
  const R = rotMat(c.q);
  c.R = R;
  c.C = [0, 1, 2].map((j) => -(R[0][j] * c.t[0] + R[1][j] * c.t[1] + R[2][j] * c.t[2]));
  c.up = [-R[1][0], -R[1][1], -R[1][2]]; // camera -Y in world
}
const steps = [], turns = [];
for (let i = 1; i < cams.length; i++) {
  const a = cams[i - 1], b = cams[i];
  const gap = b.n - a.n; // missing frames in between make a longer step legit
  steps.push({ a: a.n, b: b.n, d: norm(sub(b.C, a.C)) / gap, rot: deg(quatAngle(a.q, b.q)) / gap });
}
const medStep = median(steps.map((s) => s.d));
const medRot = median(steps.map((s) => s.rot));
const JUMP = 5; // x median: a frame-to-frame change this large is not camera motion
const posJumps = steps.filter((s) => medStep > 0 && s.d > JUMP * medStep);
const rotJumps = steps.filter((s) => s.rot > Math.max(JUMP * medRot, 10));

let upSum = [0, 0, 0];
for (const c of cams) upSum = upSum.map((v, k) => v + c.up[k]);
const upLen = norm(upSum);
const upMean = upSum.map((v) => v / upLen);
const upTiltDeg = deg(Math.acos(Math.max(-1, Math.min(1, upMean[1]))));
const upSpread = upLen / cams.length; // 1 = all cameras agree on "up"

// ---------- long-range verified pairs vs the model ----------
let loop = null;
if (db) {
  const byId = new Map(cams.map((c) => [c.name, c]));
  const rows = db.prepare('SELECT pair_id, rows, data FROM two_view_geometries WHERE rows > 0').all();
  const far = [];
  for (const r of rows) {
    const pid = BigInt(r.pair_id);
    const id2 = Number(pid % 2147483647n), id1 = Number(pid / 2147483647n);
    const n1 = frameNo(dbNames[id1]), n2 = frameNo(dbNames[id2]);
    if (Math.abs(n2 - n1) <= OVERLAP) continue;
    const c1 = byId.get(dbNames[id1]), c2 = byId.get(dbNames[id2]);
    let fused = 0, inModel = !!(c1 && c2);
    if (inModel && r.data) {
      const buf = Buffer.from(r.data);
      for (let k = 0; k + 8 <= buf.length; k += 8) {
        const p1 = c1.p3d[buf.readUInt32LE(k)], p2 = c2.p3d[buf.readUInt32LE(k + 4)];
        if (p1 !== undefined && p1 === p2 && p1 !== 0xFFFFFFFFFFFFFFFFn) fused++;
      }
    }
    far.push({ a: Math.min(n1, n2), b: Math.max(n1, n2), inliers: r.rows, inModel, fused, share: r.rows ? fused / r.rows : 0 });
  }
  const FUSED = 0.25; // share of the pair's inliers that ended up as the same 3D points
  const fusedPairs = far.filter((p) => p.inModel && p.share >= FUSED);
  loop = {
    gapOver: OVERLAP,
    verified: far.length,
    bothInModel: far.filter((p) => p.inModel).length,
    fused: fusedPairs.length,
    fusedExamples: fusedPairs.sort((x, y) => y.inliers - x.inliers).slice(0, 8).map((p) => `${p.a}-${p.b} (${p.inliers} inl, ${(p.share * 100).toFixed(0)}% fused)`),
    notFusedStrong: far.filter((p) => p.inModel && p.share < FUSED).sort((x, y) => y.inliers - x.inliers).slice(0, 5)
      .map((p) => `${p.a}-${p.b} (${p.inliers} inl, ${(p.share * 100).toFixed(0)}% fused)`),
  };
}

const pts = fs.existsSync(path.join(finalDir, 'points3D.bin')) ? readPointsStats(path.join(finalDir, 'points3D.bin')) : null;

// ---------- report ----------
const regNums = new Set(cams.map((c) => c.n));
const allNums = dbNames ? Object.values(dbNames).map(frameNo) : [];
const missing = allNums.filter((n) => !regNums.has(n));
const warnings = [];
const share = totalFrames ? cams.length / totalFrames : null;
if (share !== null && share < 0.9) warnings.push(`only ${(share * 100).toFixed(0)}% of frames in the final model`);
if (models.length > 1 && models[1].images.length >= 0.1 * cams.length) warnings.push(`trajectory split: ${models.length} models`);
if (posJumps.length) warnings.push(`${posJumps.length} position jump(s)`);
if (rotJumps.length) warnings.push(`${rotJumps.length} orientation jump(s) (possible flipped segment)`);
if (upTiltDeg > 15) warnings.push(`mean camera up is ${upTiltDeg.toFixed(0)} deg off +Y`);
if (loop && !loop.verified) warnings.push('no long-range pairs at all: no loop closure, orbits may drift apart');
else if (loop && !loop.fused) warnings.push('no long-range pair fused: no loop closure, orbits may drift apart');

const report = {
  workspace: WS, finalModel: path.relative(WS, finalDir),
  frames: { total: totalFrames, registered: cams.length, share, missing: ranges(missing) },
  models: models.map((m) => ({ dir: m.dir, images: m.images.length, frames: ranges(m.images.map((i) => i.n)).join(',') })),
  trajectory: {
    medianStep: medStep, medianTurnDeg: medRot,
    positionJumps: posJumps.map((s) => `${s.a}->${s.b} (${(s.d / medStep).toFixed(0)}x)`),
    orientationJumps: rotJumps.map((s) => `${s.a}->${s.b} (${s.rot.toFixed(0)} deg/frame)`),
  },
  up: { mean: upMean, tiltFromYDeg: upTiltDeg, agreement: upSpread },
  longRangePairs: loop, sparsePoints: pts, warnings,
};
fs.writeFileSync(path.join(WS, 'qa_colmap.json'), JSON.stringify(report, null, 2));

const f = (v, d = 2) => (v === null || v === undefined ? '-' : v.toFixed(d));
console.log('');
console.log('=== COLMAP QA ===');
console.log(`Final model:   ${report.finalModel}`);
console.log(`Registered:    ${cams.length}${totalFrames ? ` / ${totalFrames} (${f(share * 100, 0)}%)` : ''}`);
if (missing.length) console.log(`Missing:       ${ranges(missing).join(', ')}`);
console.log(`Models:        ${report.models.map((m) => `${m.dir}: ${m.images} [${m.frames}]`).join('; ')}`);
console.log(`Steps:         median turn ${f(medRot, 1)} deg/frame; position jumps: ${report.trajectory.positionJumps.join(', ') || 'none'}`);
console.log(`Orientation:   jumps: ${report.trajectory.orientationJumps.join(', ') || 'none'}`);
console.log(`Up:            (${upMean.map((v) => f(v, 3)).join(', ')}), ${f(upTiltDeg, 1)} deg from +Y, agreement ${f(upSpread, 2)}`);
if (loop) {
  console.log(`Long pairs:    ${loop.verified} verified (gap > ${OVERLAP}), ${loop.bothInModel} in model, ${loop.fused} fused`);
  if (loop.fusedExamples.length) console.log(`  fused:       ${loop.fusedExamples.join(', ')}`);
  if (loop.notFusedStrong.length) console.log(`  not fused:   ${loop.notFusedStrong.join(', ')}`);
} else console.log('Long pairs:    skipped (no database or node:sqlite)');
if (pts) console.log(`Points:        ${pts.points}, reproj ${f(pts.meanReprojErrorPx, 3)} px, track ${f(pts.meanTrackLength, 1)}`);
console.log(warnings.length ? `WARN:          ${warnings.join('; ')}` : 'OK:            no warnings');
console.log(`Report:        ${path.join(WS, 'qa_colmap.json')}`);
