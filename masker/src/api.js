// Mask server API (scripts/masks/mask_server.py). Same origin: the dev server proxies /api.
async function check(r) {
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).error || msg; } catch (e) { /* not JSON */ }
    throw new Error(msg);
  }
  return r;
}

const post = (url, body) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
    .then(check);

const json = (p) => p.then((r) => r.json());

export const api = {
  info: () => json(fetch("/api/info").then(check)),
  coverage: () => json(fetch("/api/coverage").then(check)),
  job: () => json(fetch("/api/job").then(check)),
  frameUrl: (i, w) => `/api/frame?i=${i}${w ? `&w=${w}` : ""}`,
  // Draft mask of a frame as an ImageBitmap, or null if there is none yet.
  mask: async (i, v) => {
    const r = await fetch(`/api/mask?i=${i}&v=${v}`);
    if (r.status === 204 || r.status === 404) return null;
    await check(r);
    return createImageBitmap(await r.blob());
  },
  preview: async (i, parts) => createImageBitmap(await (await post("/api/preview", { i, parts })).blob()),
  // Write the preview mask of frame i into the draft (no tracking).
  apply: (i, parts, mode) => json(post("/api/apply", { i, parts, mode })),
  track: (req) => json(post("/api/track", req)),
  stop: () => json(post("/api/stop")),
  yolo: (i) => json(post("/api/yolo", { i })),
  importMasks: () => json(post("/api/import")),
  reset: () => json(post("/api/reset")),
  save: () => json(post("/api/save")),
};
