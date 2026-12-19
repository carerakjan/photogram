import React, { useEffect, useState } from "react";
import { Paper, Group, Button, Text, Select, NumberInput, Table, Badge, SegmentedControl } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";
import { useI18n } from "../i18n";

/**
 * Scale calibration from a rectangle of known size.
 *  - Edges (default): 2+ clicks on each straight side; corners = intersections of the fitted
 *    lines, so rounded / chipped / blurred corners do not bias the scale.
 *  - Corners: the 4 corners.
 * The panel shows how well the clicks match the reference and the scale uncertainty before Apply.
 */
const PRESETS = (t) => [
    { value: "ua_plate", label: t("calib.presetUa"), w: 520, h: 112 },
    { value: "eu_plate", label: t("calib.presetEu"), w: 520, h: 110 },
    { value: "us_plate", label: t("calib.presetUs"), w: 305, h: 152 },
    { value: "a4", label: t("calib.presetA4"), w: 297, h: 210 },
    { value: "custom", label: t("calib.presetCustom") }
];

function quality(pct, t) {
    if (pct == null) return null;
    if (pct <= 0.5) return { color: "green", text: t("calib.good") };
    if (pct <= 1.5) return { color: "yellow", text: t("calib.fair") };
    return { color: "red", text: t("calib.poor") };
}

export function CalibratePanel() {
    const { t } = useI18n();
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
        const p = PRESETS(t).find(x => x.value === v);
        if (p?.w) viewerCore.calibSetReference(p.w, p.h);
        else viewerCore.calibSetReference(custom.w, custom.h);
    };
    const setCustomDim = (key, val) => {
        const next = { ...custom, [key]: Number(val) || 0 };
        setCustom(next);
        if (next.w > 0 && next.h > 0) viewerCore.calibSetReference(next.w, next.h);
    };

    const r = state.result;
    const q = quality(r?.scaleUncPct, t);
    const f1 = (x) => (x == null ? "—" : x.toFixed(1));
    const edges = (state.mode || "edges") === "edges";
    const sc = state.sideCounts;

    return (
        <Paper shadow="md" p="sm" radius="md" withBorder
            style={{ position: "fixed", top: 72, right: 16, width: 320, zIndex: 300 }}>
            <Text size="sm" fw={600}>{t("calib.title")}</Text>
            <SegmentedControl size="xs" fullWidth my={6}
                value={edges ? "edges" : "corners"}
                onChange={(m) => viewerCore.calibSetMode(m)}
                data={[{ value: "edges", label: t("calib.byEdges") }, { value: "corners", label: t("calib.byCorners") }]} />
            <Text size="xs" c="dimmed" mb={6}>
                {edges
                    ? t("calib.hintEdges")
                    : t("calib.hintCorners")}
            </Text>

            <Select size="xs" data={PRESETS(t).map(({ value, label }) => ({ value, label }))}
                value={preset} onChange={choose} allowDeselect={false} mb={6} />
            {preset === "custom" && (
                <Group grow gap="xs" mb={6}>
                    <NumberInput size="xs" label={t("calib.widthMm")} min={1} value={custom.w} onChange={(v) => setCustomDim("w", v)} />
                    <NumberInput size="xs" label={t("calib.heightMm")} min={1} value={custom.h} onChange={(v) => setCustomDim("h", v)} />
                </Group>
            )}

            <Group justify="space-between" mb={4}>
                {edges ? (
                    <Text size="xs">
                        {t("calib.points")} <b>{state.count}</b>
                        {sc ? t("calib.perSide", { sides: sc.join(" / ") }) : state.count < 8 ? t("calib.needMore") : ""}
                        {sc && sc.some(x => x < 2) && <Text span c="red" size="xs">{t("calib.sideLess")}</Text>}
                    </Text>
                ) : (
                    <Text size="xs">{t("calib.corners")} <b>{state.count} / 4</b></Text>
                )}
                {q && <Badge size="sm" color={q.color} variant="light">{q.text}</Badge>}
            </Group>

            {r && (
                <>
                    <Table withRowBorders={false} verticalSpacing={1} fz="xs" mb={6}>
                        <Table.Tbody>
                            <Table.Tr>
                                <Table.Td>{t("calib.refUsed")}</Table.Td>
                                <Table.Td ta="right">{state.ref ? `${state.ref.long} × ${state.ref.short}` : "—"}</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td>{t("calib.sides")}</Table.Td>
                                <Table.Td ta="right">{r.sidesMM.map(f1).join(" / ")}</Table.Td>
                            </Table.Tr>
                            {r.mode === "edges" ? (
                                <>
                                    <Table.Tr>
                                        <Table.Td>{t("calib.offEdges")}</Table.Td>
                                        <Table.Td ta="right">{t("calib.rmsMax", { rms: f1(r.lineRmsMM), max: f1(r.lineMaxMM) })}</Table.Td>
                                    </Table.Tr>
                                    <Table.Tr>
                                        <Table.Td>{t("calib.scatter")}</Table.Td>
                                        <Table.Td ta="right">±{r.statPct.toFixed(2)}%</Table.Td>
                                    </Table.Tr>
                                    <Table.Tr>
                                        <Table.Td>{t("calib.sidesDisagree")}</Table.Td>
                                        <Table.Td ta="right">±{r.aspectPct.toFixed(2)}%</Table.Td>
                                    </Table.Tr>
                                </>
                            ) : (
                                <>
                                    <Table.Tr>
                                        <Table.Td>{t("calib.sideMismatch")}</Table.Td>
                                        <Table.Td ta="right">{f1(r.rmsMM)} {t("unit.mm")}</Table.Td>
                                    </Table.Tr>
                                    <Table.Tr>
                                        <Table.Td>{t("calib.cornerAngles")}</Table.Td>
                                        <Table.Td ta="right">{t("calib.maxAngle", { deg: f1(r.maxAngleErr) })}</Table.Td>
                                    </Table.Tr>
                                </>
                            )}
                            <Table.Tr>
                                <Table.Td>{t("calib.aspect")}</Table.Td>
                                <Table.Td ta="right">{t("calib.aspectValue", { model: r.aspectModel.toFixed(2), ref: r.aspectRef.toFixed(2), err: (r.aspectErrPct >= 0 ? "+" : "") + f1(r.aspectErrPct) })}</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td>{t("calib.offPlane")}</Table.Td>
                                <Table.Td ta="right">{f1(r.offPlaneMM)} {t("unit.mm")}</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                                <Table.Td fw={600}>{t("calib.scaleUnc")}</Table.Td>
                                <Table.Td ta="right" fw={600}>
                                    ±{r.scaleUncPct.toFixed(2)}%
                                    {r.objectUncMM != null && t("calib.onObject", { unc: Math.round(r.objectUncMM), len: Math.round(r.objectMM) })}
                                </Table.Td>
                            </Table.Tr>
                        </Table.Tbody>
                    </Table>
                </>
            )}

            <Group justify="space-between">
                <Group gap={4}>
                    <Button size="compact-xs" variant="subtle" disabled={!state.count} onClick={() => viewerCore.calibUndoPoint()}>
                        {t("calib.undoPoint")}
                    </Button>
                    <Button size="compact-xs" variant="subtle" disabled={!state.count} onClick={() => viewerCore.calibReset()}>
                        {t("common.reset")}
                    </Button>
                </Group>
                <Group gap="xs">
                    <Button variant="default" size="xs" onClick={() => viewerCore.calibCancel()}>{t("common.cancel")}</Button>
                    <Button size="xs" disabled={!r} onClick={() => viewerCore.calibApply()}>{t("common.apply")}</Button>
                </Group>
            </Group>
        </Paper>
    );
}
