import React, { useEffect, useState } from "react";
import { Paper, Group, Button, Text, Select, NumberInput, Table, Badge } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";

/**
 * Scale calibration from a rectangle of known size: click its 4 corners on the model.
 * The panel shows how well the clicked rectangle matches the reference (sides, angles,
 * aspect ratio, flatness) and the resulting scale uncertainty before Apply.
 */
const PRESETS = [
    { value: "ua_plate", label: "UA licence plate 520 × 112 mm", w: 520, h: 112 },
    { value: "eu_plate", label: "EU licence plate 520 × 110 mm", w: 520, h: 110 },
    { value: "a4", label: "A4 sheet 297 × 210 mm", w: 297, h: 210 },
    { value: "custom", label: "Custom size…" }
];

function quality(pct) {
    if (pct == null) return null;
    if (pct <= 0.5) return { color: "green", text: "good" };
    if (pct <= 1.5) return { color: "yellow", text: "fair" };
    return { color: "red", text: "poor — click again" };
}

export function CalibratePanel() {
    const [state, setState] = useState(null); // { count, ref, result }
    const [preset, setPreset] = useState("ua_plate");
    const [custom, setCustom] = useState({ w: 520, h: 112 });

    useEffect(() => {
        const onOpen = () => { setPreset("ua_plate"); setState({ count: 0, ref: null, result: null }); };
        const onUpdate = (s) => setState(s);
        const onClose = () => setState(null);
        viewerEvents.on("calib:open", onOpen);
        viewerEvents.on("calib:update", onUpdate);
        viewerEvents.on("calib:close", onClose);
        return () => {
            viewerEvents.off("calib:open", onOpen);
            viewerEvents.off("calib:update", onUpdate);
            viewerEvents.off("calib:close", onClose);
        };
    }, []);

    if (!state) return null;

    const choose = (v) => {
        setPreset(v);
        const p = PRESETS.find(x => x.value === v);
        if (p?.w) viewerCore.calibSetReference(p.w, p.h);
        else viewerCore.calibSetReference(custom.w, custom.h);
    };
    const setCustomDim = (key, val) => {
        const next = { ...custom, [key]: Number(val) || 0 };
        setCustom(next);
        if (next.w > 0 && next.h > 0) viewerCore.calibSetReference(next.w, next.h);
    };

    const r = state.result;
    const q = quality(r?.scaleUncPct);
    const f1 = (x) => (x == null ? "—" : x.toFixed(1));

    return (
        <Paper shadow="md" p="sm" radius="md" withBorder
            style={{ position: "fixed", top: 72, right: 16, width: 320, zIndex: 300 }}>
            <Text size="sm" fw={600}>Calibrate by rectangle</Text>
            <Text size="xs" c="dimmed" mb={6}>
                Click the 4 corners of the reference (any order). Zoom in and click the
                corners of the plate itself, not its frame. Drag still orbits.
            </Text>

            <Select size="xs" data={PRESETS.map(({ value, label }) => ({ value, label }))}
                value={preset} onChange={choose} allowDeselect={false} mb={6} />
            {preset === "custom" && (
                <Group grow gap="xs" mb={6}>
                    <NumberInput size="xs" label="Width, mm" min={1} value={custom.w} onChange={(v) => setCustomDim("w", v)} />
                    <NumberInput size="xs" label="Height, mm" min={1} value={custom.h} onChange={(v) => setCustomDim("h", v)} />
                </Group>
            )}

            <Group justify="space-between" mb={4}>
                <Text size="xs">Corners: <b>{state.count} / 4</b></Text>
                {q && <Badge size="sm" color={q.color} variant="light">{q.text}</Badge>}
            </Group>

            {r && (
                <>
                    <Table withRowBorders={false} verticalSpacing={1} fz="xs" mb={6}>
                        <Table.Tbody>
                            <Table.Tr>
                                <Table.Td>Sides, mm</Table.Td>
                                <Table.Td ta="right">{r.sidesMM.map(f1).join(" / ")}</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td>Side mismatch (RMS)</Table.Td>
                                <Table.Td ta="right">{f1(r.rmsMM)} mm</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td>Corner angles</Table.Td>
                                <Table.Td ta="right">max {f1(r.maxAngleErr)}° off 90°</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td>Aspect ratio</Table.Td>
                                <Table.Td ta="right">{r.aspectModel.toFixed(2)} vs {r.aspectRef.toFixed(2)} ({r.aspectErrPct >= 0 ? "+" : ""}{f1(r.aspectErrPct)}%)</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td>Off-plane clicks</Table.Td>
                                <Table.Td ta="right">{f1(r.offPlaneMM)} mm</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td fw={600}>Scale uncertainty</Table.Td>
                                <Table.Td ta="right" fw={600}>
                                    ±{r.scaleUncPct.toFixed(2)}%
                                    {r.objectUncMM != null && ` (±${Math.round(r.objectUncMM)} mm on ${Math.round(r.objectMM)} mm)`}
                                </Table.Td>
                            </Table.Tr>
                        </Table.Tbody>
                    </Table>
                </>
            )}

            <Group justify="space-between">
                <Group gap={4}>
                    <Button size="compact-xs" variant="subtle" disabled={!state.count} onClick={() => viewerCore.calibUndoPoint()}>
                        Undo point
                    </Button>
                    <Button size="compact-xs" variant="subtle" disabled={!state.count} onClick={() => viewerCore.calibReset()}>
                        Reset
                    </Button>
                </Group>
                <Group gap="xs">
                    <Button variant="default" size="xs" onClick={() => viewerCore.calibCancel()}>Cancel</Button>
                    <Button size="xs" disabled={!r} onClick={() => viewerCore.calibApply()}>Apply</Button>
                </Group>
            </Group>
        </Paper>
    );
}
