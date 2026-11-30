// Prototype QA check: long-range verified pairs in database.db (false symmetric pairs, loop closure).
// Usage: node --no-warnings scripts/qa/far.js workspace/database.db
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[2], { readOnly: true });
const name = Object.fromEntries(db.prepare('SELECT image_id, name FROM images').all().map(r => [r.image_id, +r.name.match(/\d+/)[0]]));
const rows = db.prepare('SELECT pair_id, rows FROM two_view_geometries WHERE rows >= 15').all();
const out = [];
for (const r of rows) {
  const id2 = Number(BigInt(r.pair_id) % 2147483647n), id1 = Number((BigInt(r.pair_id) - BigInt(id2)) / 2147483647n);
  const a = Math.min(name[id1], name[id2]), b = Math.max(name[id1], name[id2]);
  if (b - a > 15) out.push([a, b, r.rows]);
}
out.sort((x, y) => y[2] - x[2]);
console.log('verified pairs with gap > 15 frames:', out.length);
console.log('involving frames 90-100:', out.filter(p => (p[0] >= 90 && p[0] <= 100) || (p[1] >= 90 && p[1] <= 100)).map(p => p.join('-') + ' (' + p[2] + ' inl)').join(', '));
console.log('top 10 overall:', out.slice(0, 10).map(p => p[0] + '-' + p[1] + ' (' + p[2] + ')').join(', '));
