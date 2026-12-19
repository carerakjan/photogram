import React, { useEffect, useState } from "react";
import { Paper, Slider, Group, Button, Text, Stack } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";
import { useI18n } from "../i18n";

/**
 * Fine alignment of the model to the measure box: three sliders rotate the model about the
 * box centre (roll = about its length, pitch = about its width, yaw = about the vertical).
 * View buttons look straight at a box face, so e.g. "Side" + Pitch levels the sills against
 * the box bottom. "Fit box" re-tightens the box around the rotated model.
 */
const ZERO = { roll: 0, pitch: 0, yaw: 0 };
const RANGE = 20;

export function AlignPanel() {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const [a, setA] = useState(ZERO);

    useEffect(() => {
        const onOpen = () => { setA(ZERO); setOpen(true); };
        const onClose = () => setOpen(false);
        viewerEvents.on("align:open", onOpen);
        viewerEvents.on("align:close", onClose);
        return () => {
            viewerEvents.off("align:open", onOpen);
            viewerEvents.off("align:close", onClose);
        };
    }, []);

    if (!open) return null;

    const set = (key, v) => {
        const next = { ...a, [key]: v };
        setA(next);
        viewerCore.alignSet(next.roll, next.pitch, next.yaw);
    };
    const fmt = (v) => `${v.toFixed(1)}°`;
    // Each slider has the view that shows its effect best.
    const row = (key, label, view, viewLabel) => (
        <div>
            <Group justify="space-between" mb={2}>
                <Group gap={6}>
                    <Text size="xs" fw={600}>{label}</Text>
                    <Button size="compact-xs" variant="subtle" px={4}
                        onClick={() => viewerCore.viewAlongMeasureBox(view)}>{viewLabel}</Button>
                </Group>
                <Text size="xs" c="dimmed">{fmt(a[key])}</Text>
            </Group>
            <Slider size="sm" min={-RANGE} max={RANGE} step={0.1} value={a[key]} label={fmt}
                onChange={(v) => set(key, v)} mb={8} />
        </div>
    );

    // Docked on the right so the model in the centre stays visible.
    return (
        <Paper shadow="md" p="sm" radius="md" withBorder
            style={{ position: "fixed", top: 72, right: 16, width: 280, zIndex: 300 }}>
            <Text size="sm" fw={600}>{t("align.title")}</Text>
            <Text size="xs" c="dimmed" mb={6}>
                {t("align.hint")}
            </Text>
            <Stack gap={0}>
                {row("pitch", t("align.pitch"), "side", t("align.sideView"))}
                {row("roll", t("align.roll"), "front", t("align.frontView"))}
                {row("yaw", t("align.yaw"), "top", t("align.topView"))}
            </Stack>
            <Group gap={4} mb={8}>
                <Button size="compact-xs" variant="default" onClick={() => viewerCore.viewAlongMeasureBox("persp")}>
                    {t("align.perspective")}
                </Button>
                <Button size="compact-xs" variant="subtle" onClick={() => { setA(ZERO); viewerCore.alignSet(0, 0, 0); }}>
                    {t("common.reset")}
                </Button>
                <Button size="compact-xs" variant="light" onClick={() => viewerCore.alignFitBox()}>
                    {t("align.fitBox")}
                </Button>
            </Group>
            <Group justify="flex-end" gap="xs">
                <Button variant="default" size="xs" onClick={() => viewerCore.alignCancel()}>{t("common.cancel")}</Button>
                <Button size="xs" onClick={() => viewerCore.alignApply()}>{t("common.apply")}</Button>
            </Group>
        </Paper>
    );
}
