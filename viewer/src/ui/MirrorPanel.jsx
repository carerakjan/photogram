import React, { useEffect, useState } from "react";
import { Paper, Slider, Group, Button, Text, Badge } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";

/**
 * Complete a one-sided capture by symmetry. The symmetry plane (orange sheet) is found
 * automatically; the reflected half is previewed in blue. Angle / offset sliders adjust it.
 * Apply adds the reflected half to the model, so Measure Box includes it. The width across
 * the plane is an estimate (assumes a symmetric object; asymmetric parts are reflected too).
 */
export function MirrorPanel() {
    const [st, setSt] = useState(null);   // { angleDeg, d, score, dRange }
    const [adj, setAdj] = useState({ a: 0, d: 0 });

    useEffect(() => {
        const onOpen = (info) => { setSt(info); setAdj({ a: 0, d: 0 }); };
        const onUpdate = (info) => setSt(info);
        const onClose = () => setSt(null);
        viewerEvents.on("mirror:open", onOpen);
        viewerEvents.on("mirror:update", onUpdate);
        viewerEvents.on("mirror:close", onClose);
        return () => {
            viewerEvents.off("mirror:open", onOpen);
            viewerEvents.off("mirror:update", onUpdate);
            viewerEvents.off("mirror:close", onClose);
        };
    }, []);

    if (!st) return null;

    const set = (next) => { setAdj(next); viewerCore.mirrorSet(next.a, next.d); };
    const span = st.dRange || 1;
    const pct = Math.round(100 * st.score);
    const q = pct >= 60 ? { c: "green", t: "good match" } : pct >= 35 ? { c: "yellow", t: "fair" } : { c: "red", t: "weak — adjust" };

    return (
        <Paper shadow="md" p="sm" radius="md" withBorder
            style={{ position: "fixed", top: 72, right: 16, width: 300, zIndex: 300 }}>
            <Text size="sm" fw={600}>Mirror by symmetry</Text>
            <Text size="xs" c="dimmed" mb={6}>
                Orange = symmetry plane (found automatically), blue = reflected half. Check from the
                top view that the plane runs along the centre line (keel / deck axis).
            </Text>
            <Group justify="space-between" mb={4}>
                <Text size="xs">Reflected points landing on the model: <b>{pct}%</b></Text>
                <Badge size="sm" color={q.c} variant="light">{q.t}</Badge>
            </Group>

            <Group justify="space-between" mb={2}>
                <Text size="xs" fw={600}>Angle</Text>
                <Text size="xs" c="dimmed">{adj.a >= 0 ? "+" : ""}{adj.a.toFixed(1)}°</Text>
            </Group>
            <Slider size="sm" min={-15} max={15} step={0.1} value={adj.a} label={(v) => `${v.toFixed(1)}°`}
                onChange={(v) => set({ ...adj, a: v })} mb={8} />

            <Group justify="space-between" mb={2}>
                <Text size="xs" fw={600}>Offset</Text>
                <Text size="xs" c="dimmed">{(100 * adj.d / span).toFixed(1)}% of width</Text>
            </Group>
            <Slider size="sm" min={-0.25 * span} max={0.25 * span} step={span / 1000} value={adj.d}
                label={(v) => `${(100 * v / span).toFixed(1)}%`}
                onChange={(v) => set({ ...adj, d: v })} mb={8} />

            <Group gap={4} mb={8}>
                <Button size="compact-xs" variant="subtle" onClick={() => set({ a: 0, d: 0 })}>Auto result</Button>
            </Group>
            <Text size="xs" c="orange" mb={6}>
                Size across the plane after Apply is an ESTIMATE (assumes symmetry).
            </Text>
            <Group justify="flex-end" gap="xs">
                <Button variant="default" size="xs" onClick={() => viewerCore.mirrorCancel()}>Cancel</Button>
                <Button size="xs" onClick={() => viewerCore.mirrorApply()}>Apply</Button>
            </Group>
        </Paper>
    );
}
