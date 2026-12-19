// A prompt = list of parts; each part is one SAM 2 object (its own mask), the parts are joined.
// Every part has its own prompt frame (part.frame, set by the first click); the server tracks the
// range once per prompt frame and joins the results.
export const PART_COLORS = ["#4dabf7", "#e599f7", "#ffd43b", "#63e6be", "#ff8787", "#a9e34b"];

export const emptyPart = () => ({ points: [], box: null, frame: null });

export const hasPart = (p) => !!(p && (p.points.length || p.box));

export const hasPrompt = (parts) => parts.some(hasPart);

// Sorted distinct prompt frames of the non-empty parts.
export const promptFrames = (parts) => [...new Set(parts.filter(hasPart).map((p) => p.frame))].sort((a, b) => a - b);

// Frames whose mask is missing, below the "lost" threshold, or a sudden drop against neighbours.
export function flagFrames(cov, lost) {
  const n = cov.length;
  const flags = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const c = cov[i];
    if (c == null) continue;
    if (c < lost) { flags[i] = "lost"; continue; }
    const nb = [];
    for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) if (k !== i && cov[k] != null) nb.push(cov[k]);
    if (nb.length >= 2) {
      nb.sort((a, b) => a - b);
      const med = nb[Math.floor(nb.length / 2)];
      if (c < 0.5 * med) flags[i] = "drop";
    }
  }
  return flags;
}

// Contiguous runs of flagged frames: [{start, end, kind}].
export function flaggedSegments(flags) {
  const segs = [];
  let s = null;
  for (let i = 0; i <= flags.length; i++) {
    const f = i < flags.length ? flags[i] : null;
    if (f && s === null) s = i;
    if (!f && s !== null) {
      const kinds = flags.slice(s, i);
      segs.push({ start: s, end: i - 1, kind: kinds.includes("lost") ? "lost" : "drop" });
      s = null;
    }
  }
  return segs;
}
