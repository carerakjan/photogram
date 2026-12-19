import React, { useRef } from "react";
import { useMantineTheme } from "@mantine/core";

/** Mask coverage per frame. Red = object lost (< threshold), orange = sudden drop, grey = no mask. Click = go to frame. */
export default function CoverageChart({ coverage, flags, current, range, onPick, height = 64 }) {
  const ref = useRef(null);
  const theme = useMantineTheme();
  const n = coverage.length || 1;
  const max = Math.max(0.05, ...coverage.filter((c) => c != null));

  const pick = (e) => {
    const r = ref.current.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width) * n);
    onPick(Math.min(n - 1, Math.max(0, i)));
  };

  return (
    <svg ref={ref} width="100%" height={height} viewBox={`0 0 ${n} ${height}`} preserveAspectRatio="none"
         style={{ display: "block", cursor: "pointer" }} onMouseDown={pick}
         onMouseMove={(e) => e.buttons === 1 && pick(e)}>
      {range && (
        <rect x={range[0]} y={0} width={range[1] - range[0] + 1} height={height} fill={theme.colors.blue[8]} opacity={0.18} />
      )}
      {coverage.map((c, i) => {
        if (c == null) return <rect key={i} x={i} y={height - 3} width={1} height={3} fill={theme.colors.gray[6]} />;
        const h = Math.max(1.5, (c / max) * (height - 4));
        const col = flags[i] === "lost" ? theme.colors.red[6] : flags[i] === "drop" ? theme.colors.orange[5] : theme.colors.teal[6];
        return <rect key={i} x={i + 0.1} y={height - h} width={0.8} height={h} fill={col} />;
      })}
      <rect x={current} y={0} width={Math.max(1, n / 400)} height={height} fill={theme.colors.yellow[4]} />
    </svg>
  );
}
