#!/usr/bin/env node
// Pose-guided loop-closure candidates for video captures.
// From a first-pass model (neighbour pairs only, so no symmetric false pairs), pick pairs of
// frames far apart in time (gap > OVERLAP) but taken from a similar place and direction:
// those are where different orbits overlap. All limits are relative to the capture itself.
//
//   node loop_candidates.js <model dir> <out pairs.txt> [overlap] [per frame] [max view deg]
// Output: "name1 name2" per line (colmap matches_importer --match_type pairs).
'use strict';
const fs = require('fs');

const [modelDir, outFile, ovArg, kArg, angArg] = process.argv.slice(2);
const OVERLAP = +(ovArg || 15), PER_FRAME = +(kArg || 3), MAX_ANG = +(angArg || 30);
if (!modelDir || !outFile) { console.error('usage: loop_candidates.js <model dir> <out pairs.txt> [overlap] [per frame] [max view deg]'); process.exit(2); }

const buf = fs.readFileSync(`${modelDir}/images.bin`);
let o = 0;
const n = Number(buf.readBigUInt64LE(o)); o += 8;
const cams = [];
for (let i = 0; i < n; i++) {
  o += 4;
  const [w, x, y, z] = [0, 1, 2, 3].map((k) => buf.readDoubleLE(o + 8 * k)); o += 32;
  const t = [0, 1, 2].map((k) => buf.readDoubleLE(o + 8 * k)); o += 24 + 4;
  const e = buf.indexOf(0, o); const name = buf.toString('utf8', o, e); o = e + 1;
  const np = Number(buf.readBigUInt64LE(o)); o += 8 + np * 24;
  const R = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
  const C = [0, 1, 2].map((j) => -(R[0][j] * t[0] + R[1][j] * t[1] + R[2][j] * t[2]));
  const m = name.match(/(\d+)(?!.*\d)/);
  cams.push({ name, n: m ? +m[1] : i, C, dir: R[2] });
}
cams.sort((a, b) => a.n - b.n);

// Scale of the capture: median distance between consecutive frames.
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const steps = [];
for (let i = 1; i < cams.length; i++) steps.push(dist(cams[i].C, cams[i - 1].C) / Math.max(1, cams[i].n - cams[i - 1].n));
steps.sort((a, b) => a - b);
const step = steps[steps.length >> 1];
// A loop partner must be within the distance the camera covers in OVERLAP frames.
const MAX_DIST = OVERLAP * step;

const cosMax = Math.cos(MAX_ANG * Math.PI / 180);
const pairs = new Set();
for (const a of cams) {
  const cand = [];
  for (const b of cams) {
    if (Math.abs(a.n - b.n) <= OVERLAP) continue;
    const d = dist(a.C, b.C);
    const c = a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] + a.dir[2] * b.dir[2];
    if (d <= MAX_DIST && c >= cosMax) cand.push({ b, score: d / MAX_DIST + (1 - c) / (1 - cosMax) });
  }
  cand.sort((p, q) => p.score - q.score);
  for (const { b } of cand.slice(0, PER_FRAME)) pairs.add(a.n < b.n ? `${a.name} ${b.name}` : `${b.name} ${a.name}`);
}
fs.writeFileSync(outFile, [...pairs].join('\n') + '\n');
const gaps = [...pairs].map((p) => { const [x, y] = p.split(' ').map((s) => +s.match(/(\d+)(?!.*\d)/)[1]); return Math.abs(y - x); });
console.log(`[loop candidates] ${pairs.size} pairs (gap > ${OVERLAP}, within ${MAX_DIST.toFixed(3)} = ${OVERLAP} median steps, view < ${MAX_ANG} deg)`);
if (gaps.length) console.log(`  frame gaps: min ${Math.min(...gaps)}, median ${gaps.sort((p, q) => p - q)[gaps.length >> 1]}, max ${Math.max(...gaps)}`);
