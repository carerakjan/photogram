#!/usr/bin/env node
// Long-range pair filter for video captures (object-independent).
// Short-range pairs (gap <= OVERLAP frames) of a video are reliable and redundant; rotation
// averaging over them gives every frame an orientation. A long-range pair (loop closure
// candidate) must agree with those orientations; symmetric look-alikes (car front vs rear,
// same licence plate) disagree by ~90-180 deg and are removed before the mapper.
//
//   node pair_filter.js strip <database.db> <short.db> [overlap]
//        copy of the database with long-range pairs removed (input for colmap rotation_averager)
//   node pair_filter.js apply <database.db> <rotation model dir> [overlap] [max deg]
//        delete long-range pairs whose relative rotation disagrees by more than max deg
//        (needs relative poses: matcher with --TwoViewGeometry.compute_relative_pose 1)
'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const [mode, dbPath, arg3, arg4, arg5] = process.argv.slice(2);
const PAIR = 2147483647n;
const frameNo = (name) => { const m = name.match(/(\d+)(?!.*\d)/); return m ? +m[1] : NaN; };

function framesById(db) {
  return Object.fromEntries(db.prepare('SELECT image_id, name FROM images').all().map((r) => [r.image_id, frameNo(r.name)]));
}
const splitPair = (pid) => { const p = BigInt(pid); return [Number(p / PAIR), Number(p % PAIR)]; };

if (mode === 'strip') {
  const out = arg3, overlap = +(arg4 || 15);
  fs.copyFileSync(dbPath, out);
  const db = new DatabaseSync(out);
  const fr = framesById(db);
  const del = db.prepare('DELETE FROM two_view_geometries WHERE pair_id = ?');
  let n = 0;
  db.exec('BEGIN');
  for (const r of db.prepare('SELECT pair_id FROM two_view_geometries').all()) {
    const [a, b] = splitPair(r.pair_id);
    if (Math.abs(fr[a] - fr[b]) > overlap) { del.run(r.pair_id); n++; }
  }
  db.exec('COMMIT');
  db.close();
  console.log(`[pair filter] short-range graph: removed ${n} long-range pairs -> ${out}`);
} else if (mode === 'apply') {
  const rotDir = arg3, overlap = +(arg4 || 15), maxDeg = +(arg5 || 30);
  // cam_from_world rotations from the rotation averager (images.bin)
  const buf = fs.readFileSync(path.join(rotDir, 'images.bin'));
  let o = 0;
  const n = Number(buf.readBigUInt64LE(o)); o += 8;
  const Q = {};
  for (let i = 0; i < n; i++) {
    const id = buf.readUInt32LE(o); o += 4;
    Q[id] = [0, 1, 2, 3].map((k) => buf.readDoubleLE(o + 8 * k)); o += 56 + 4;
    o = buf.indexOf(0, o) + 1;
    const np = Number(buf.readBigUInt64LE(o)); o += 8 + np * 24;
  }
  const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
  const qinv = (q) => [q[0], -q[1], -q[2], -q[3]];
  const qang = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180 / Math.PI;

  const db = new DatabaseSync(dbPath);
  const fr = framesById(db);
  const del = db.prepare('DELETE FROM two_view_geometries WHERE pair_id = ?');
  const kept = [], removed = [], unchecked = [];
  db.exec('BEGIN');
  for (const r of db.prepare('SELECT pair_id, rows, qvec FROM two_view_geometries WHERE rows > 0').all()) {
    const [a, b] = splitPair(r.pair_id);
    if (Math.abs(fr[a] - fr[b]) <= overlap) continue;
    const label = `${Math.min(fr[a], fr[b])}-${Math.max(fr[a], fr[b])}`;
    if (!r.qvec || !Q[a] || !Q[b]) { unchecked.push(label); continue; } // nothing to compare with: keep
    const B = Buffer.from(r.qvec);
    const q = [0, 1, 2, 3].map((k) => B.readDoubleLE(8 * k)); // cam_b_from_cam_a
    const err = qang(qmul(Q[b], qinv(Q[a])), q);
    const item = { pair: label, inliers: r.rows, errDeg: +err.toFixed(1) };
    if (err > maxDeg) { del.run(r.pair_id); removed.push(item); } else kept.push(item);
  }
  db.exec('COMMIT');
  db.close();
  const fmt = (l) => l.sort((x, y) => y.inliers - x.inliers).slice(0, 12).map((p) => `${p.pair} (${p.inliers} inl, ${p.errDeg} deg)`).join(', ');
  console.log(`[pair filter] long-range pairs (gap > ${overlap}): kept ${kept.length}, removed ${removed.length} (> ${maxDeg} deg), unchecked ${unchecked.length}`);
  if (kept.length) console.log(`  kept:    ${fmt(kept)}`);
  if (removed.length) console.log(`  removed: ${fmt(removed)}`);
  fs.writeFileSync(path.join(path.dirname(dbPath), 'pair_filter.json'),
    JSON.stringify({ overlap, maxDeg, kept, removed, unchecked }, null, 2));
} else {
  console.error('usage: pair_filter.js strip <db> <short.db> [overlap] | apply <db> <rot dir> [overlap] [max deg]');
  process.exit(2);
}
