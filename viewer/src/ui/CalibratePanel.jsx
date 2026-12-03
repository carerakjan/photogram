import React, { useEffect, useState } from "react";
import { Paper, Group, Button, Text, Select, NumberInput, Table, Badge, SegmentedControl } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";

/**
 * Scale calibration from a rectangle of known size.
 *  - Edges (default): 2+ clicks on each straight side; corners = intersections of the fitted
 *    lines, so rounded / chipped / blurred corners do not bias the scale.
 *  - Corners: the 4 corners.
 * The panel shows how well the clicks match the reference and the scale uncertainty before Apply.
 */
const PRESETS = [
    { value: "ua_plate", label: "UA licence plate 520 × 112 mm", w: 520, h: 112 },
    { value: "eu_plate", label: "EU licence plate 520 × 110 mm", w: 520, h: 110 },
    { value: "us_plate", label: "US licence plate 305 × 152 mm (12 × 6 in)", w: 305, h: 152 },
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
    const edges = (state.mode || "edges") === "edges";
    const sc = state.sideCounts;

    return (
        <Paper shadow="md" p="sm" radius="md" withBorder
            style={{ position: "fixed", top: 72, right: 16, width: 320, zIndex: 300 }}>
            <Text size="sm" fw={600}>Calibrate by rectangle</Text>
            <SegmentedControl size="xs" fullWidth my={6}
                value={edges ? "edges" : "corners"}
                onChange={(m) => viewerCore.calibSetMode(m)}
                data={[{ value: "edges", label: "By edges" }, { value: "corners", label: "By corners" }]} />
            <Text size="xs" c="dimmed" mb={6}>
                {edges
                    ? "Click 2–3 points on the straight part of EACH side (any order), away from the corners and from damaged spots. Dots are coloured by the side they were assigned to. Drag still orbits."
                    : "Click the 4 corners of the reference (any order). Zoom in and click the corners of the plate itself, not its frame. Drag still orbits."}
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
                {edges ? (
                    <Text size="xs">
                        Points: <b>{state.count}</b>
                        {sc ? ` (per side ${sc.join(" / ")})` : state.count < 8 ? " — need 2+ on each side (8+)" : ""}
                        {sc && sc.some(x => x < 2) && <Text span c="red" size="xs"> — a side has &lt; 2</Text>}
                    </Text>
                ) : (
                    <Text size="xs">Corners: <b>{state.count} / 4</b></Text>
                )}
                {q && <Badge size="sm" color={q.color} variant="light">{q.text}</Badge>}
            </Group>

            {r && (
                <>
                    <Table withRowBorders={false} verticalSpacing={1} fz="xs" mb={6}>
                        <Table.Tbody>
                            <Table.Tr>
                                <Table.Td>Reference used, mm</Table.Td>
                                <Table.Td ta="right">{state.ref ? `${state.ref.long} × ${state.ref.short}` : "—"}</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td>Sides, mm</Table.Td>
                                <Table.Td ta="right">{r.sidesMM.map(f1).join(" / ")}</Table.Td>
                            </Table.Tr>
                            {r.mode === "edges" ? (
                                <>
                                    <Table.Tr>
                                        <Table.Td>Clicks off the edges</Table.Td>
                                        <Table.Td ta="right">RMS {f1(r.lineRmsMM)} / max {f1(r.lineMaxMM)} mm</Table.Td>
                                    </Table.Tr>
                                    <Table.Tr>
                                        <Table.Td>From click scatter</Table.Td>
                                        <Table.Td ta="right">±{r.statPct.toFixed(2)}%</Table.Td>
                                    </Table.Tr>
                                    <Table.Tr>
                                        <Table.Td>Long vs short side disagree</Table.Td>
                                        <Table.Td ta="right">±{r.aspectPct.toFixed(2)}%</Table.Td>
                                    </Table.Tr>
                                </>
                            ) : (
                                <>
                                    <Table.Tr>
                                        <Table.Td>Side mismatch (RMS)</Table.Td>
                                        <Table.Td ta="right">{f1(r.rmsMM)} mm</Table.Td>
                                    </Table.Tr>
                                    <Table.Tr>
                                        <Table.Td>Corner angles</Table.Td>
                                        <Table.Td ta="right">max {f1(r.maxAngleErr)}° off 90°</Table.Td>
                                    </Table.Tr>
                                </>
                            )}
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
