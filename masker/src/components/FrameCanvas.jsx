import React, { useEffect, useRef, useState } from "react";

import { PART_COLORS } from "../parts";

// White image whose alpha = mask value (masks are opaque grayscale PNGs: 255 = object).
function alphaMask(bitmap) {
  if (!bitmap) return null;
  const c = document.createElement("canvas");
  c.width = bitmap.width;
  c.height = bitmap.height;
  const g = c.getContext("2d");
  g.drawImage(bitmap, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  for (let k = 0; k < p.length; k += 4) {
    const a = p[k];
    p[k] = p[k + 1] = p[k + 2] = 255;
    p[k + 3] = a;
  }
  g.putImageData(d, 0, 0);
  return c;
}

function tinted(alpha, color) {
  const c = document.createElement("canvas");
  c.width = alpha.width;
  c.height = alpha.height;
  const g = c.getContext("2d");
  g.drawImage(alpha, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * Frame with the draft mask (dimmed background + teal tint), the live preview (orange), and the prompt
 * of every part. Points tool: left click = object, right click = background. Box tool: drag.
 */
export default function FrameCanvas({ src, width, height, mask, preview, showMask, showPreview, dim,
                                      parts, activePart, showPrompt, tool, onPoint, onBox }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const [img, setImg] = useState(null);
  const [size, setSize] = useState({ w: 800, h: 450 });
  const [drag, setDrag] = useState(null);
  const maskA = useRef(null);
  const prevA = useRef(null);

  useEffect(() => {
    const im = new Image();
    im.onload = () => setImg(im);
    im.src = src;
  }, [src]);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(size.w / width, size.h / height) || 1;
  const cw = Math.max(1, Math.floor(width * scale));
  const ch = Math.max(1, Math.floor(height * scale));

  useEffect(() => { maskA.current = alphaMask(mask); draw(); }, [mask]);
  useEffect(() => { prevA.current = alphaMask(preview); draw(); }, [preview]);
  useEffect(() => { draw(); });

  function draw() {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    if (img) g.drawImage(img, 0, 0, cw, ch);
    if (showMask && maskA.current) {
      if (dim) {
        const o = document.createElement("canvas");
        o.width = maskA.current.width;
        o.height = maskA.current.height;
        const og = o.getContext("2d");
        og.fillStyle = "rgba(0,0,0,0.6)";
        og.fillRect(0, 0, o.width, o.height);
        og.globalCompositeOperation = "destination-out";
        og.drawImage(maskA.current, 0, 0);
        g.drawImage(o, 0, 0, cw, ch);
      }
      g.globalAlpha = 0.25;
      g.drawImage(tinted(maskA.current, "#20c997"), 0, 0, cw, ch);
      g.globalAlpha = 1;
    }
    if (showPreview && prevA.current) {
      g.globalAlpha = 0.45;
      g.drawImage(tinted(prevA.current, "#ff922b"), 0, 0, cw, ch);
      g.globalAlpha = 1;
    }
    if (showPrompt) {
      parts.forEach((p, k) => {
        const col = PART_COLORS[k % PART_COLORS.length];
        const lw = k === activePart ? 3 : 1.5;
        if (p.box) {
          const [x1, y1, x2, y2] = p.box;
          g.strokeStyle = col;
          g.lineWidth = lw;
          g.setLineDash([8, 4]);
          g.strokeRect(x1 * scale, y1 * scale, (x2 - x1) * scale, (y2 - y1) * scale);
          g.setLineDash([]);
        }
        p.points.forEach(([x, y, l]) => {
          const px = x * scale, py = y * scale;
          g.beginPath();
          g.arc(px, py, k === activePart ? 8 : 6, 0, 2 * Math.PI);
          g.fillStyle = l ? "#40c057" : "#fa5252";
          g.fill();
          g.lineWidth = lw;
          g.strokeStyle = col;
          g.stroke();
          g.fillStyle = "#fff";
          g.font = "bold 12px sans-serif";
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(l ? "+" : "−", px, py + 0.5);
        });
      });
    }
    if (drag) {
      g.strokeStyle = PART_COLORS[activePart % PART_COLORS.length];
      g.lineWidth = 2;
      g.strokeRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0);
    }
  }

  const local = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return { x: Math.min(cw, Math.max(0, e.clientX - r.left)), y: Math.min(ch, Math.max(0, e.clientY - r.top)) };
  };

  const onDown = (e) => {
    const { x, y } = local(e);
    if (tool === "box" && e.button === 0) { setDrag({ x0: x, y0: y, x1: x, y1: y }); return; }
    if (tool === "points" && (e.button === 0 || e.button === 2)) onPoint([x / scale, y / scale, e.button === 0 ? 1 : 0]);
  };
  const onMove = (e) => { if (drag) { const { x, y } = local(e); setDrag({ ...drag, x1: x, y1: y }); } };
  const onUp = () => {
    if (!drag) return;
    const { x0, y0, x1, y1 } = drag;
    setDrag(null);
    if (Math.abs(x1 - x0) > 4 && Math.abs(y1 - y0) > 4) onBox([x0 / scale, y0 / scale, x1 / scale, y1 / scale]);
  };

  return (
    <div ref={wrap} style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center",
                             overflow: "hidden" }}>
      <canvas ref={canvas} width={cw} height={ch}
              style={{ cursor: tool === "box" ? "crosshair" : "cell", display: "block" }}
              onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
              onContextMenu={(e) => e.preventDefault()} />
    </div>
  );
}
