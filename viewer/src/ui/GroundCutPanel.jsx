import React, { useEffect, useState } from "react";
import { Paper, Slider, Group, Button, Text } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";
import { useI18n } from "../i18n";

/**
 * Operator control for the ground cut: the model is already levelled (ground at y = 0);
 * the slider sets the cut height with a live preview, Apply removes the geometry below.
 * The value is shown in % of the object height (scene units are arbitrary before Calibrate).
 */
export function GroundCutPanel() {
    const { t } = useI18n();
    const [info, setInfo] = useState(null);
    const [cutY, setCutY] = useState(0);
    const [error, setError] = useState(null);

    useEffect(() => {
        const onOpen = (i) => { setError(null); setInfo(i); setCutY(i.suggested); };
        const onClose = () => setInfo(null);
        const onError = (msg) => { setError(msg); setTimeout(() => setError(null), 4000); };
        viewerEvents.on("groundCut:open", onOpen);
        viewerEvents.on("groundCut:close", onClose);
        viewerEvents.on("groundCut:error", onError);
        return () => {
            viewerEvents.off("groundCut:open", onOpen);
            viewerEvents.off("groundCut:close", onClose);
            viewerEvents.off("groundCut:error", onError);
        };
    }, []);

    if (!info && !error) return null;

    const box = {
        position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
        width: 460, zIndex: 300
    };

    if (!info) {
        return (
            <Paper shadow="md" p="sm" radius="md" withBorder style={box}>
                <Text size="sm" c="red">{error === "noGroundPlane" ? t("ground.noGroundPlane") : error}</Text>
            </Paper>
        );
    }

    const pct = (y) => `${((100 * y) / info.objectHeight).toFixed(1)} %`;

    return (
        <Paper shadow="md" p="md" radius="md" withBorder style={box}>
            <Text size="sm" fw={600}>{t("ground.title")}</Text>
            <Text size="xs" c="dimmed" mb="xs">
                {t("ground.hint", { h: pct(cutY), s: pct(info.suggested) })}
            </Text>
            <Slider
                min={info.min}
                max={info.max}
                step={(info.max - info.min) / 1000}
                value={cutY}
                label={pct}
                onChange={(v) => { setCutY(v); viewerCore.groundCutPreview(v); }}
                marks={[{ value: 0, label: t("ground.markGround") }, { value: info.suggested, label: t("ground.markAuto") }]}
                mb="lg"
            />
            <Group justify="space-between">
                <Button variant="subtle" size="xs"
                    onClick={() => { setCutY(info.suggested); viewerCore.groundCutPreview(info.suggested); }}>
                    {t("ground.resetAuto")}
                </Button>
                <Group gap="xs">
                    <Button variant="default" size="xs" onClick={() => viewerCore.groundCutCancel()}>
                        {t("common.cancel")}
                    </Button>
                    <Button size="xs" onClick={() => viewerCore.groundCutApply(cutY)}>
                        {t("common.apply")}
                    </Button>
                </Group>
            </Group>
        </Paper>
    );
}
