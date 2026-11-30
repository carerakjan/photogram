import React, { useEffect, useState } from "react";
import { Paper, Slider, Group, Button, Text } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";

/**
 * Operator control for the ground cut: the model is already levelled (ground at y = 0);
 * the slider sets the cut height with a live preview, Apply removes the geometry below.
 * The value is shown in % of the object height (scene units are arbitrary before Calibrate).
 */
export function GroundCutPanel() {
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
                <Text size="sm" c="red">{error}</Text>
            </Paper>
        );
    }

    const pct = (y) => `${((100 * y) / info.objectHeight).toFixed(1)} %`;

    return (
        <Paper shadow="md" p="md" radius="md" withBorder style={box}>
            <Text size="sm" fw={600}>Cut Ground</Text>
            <Text size="xs" c="dimmed" mb="xs">
                Everything below the orange plane will be removed. Lower it until the tyres
                (or the hull bottom) are intact. Height: {pct(cutY)} of the object
                (suggested {pct(info.suggested)}).
            </Text>
            <Slider
                min={info.min}
                max={info.max}
                step={(info.max - info.min) / 1000}
                value={cutY}
                label={pct}
                onChange={(v) => { setCutY(v); viewerCore.groundCutPreview(v); }}
                marks={[{ value: 0, label: "ground" }, { value: info.suggested, label: "auto" }]}
                mb="lg"
            />
            <Group justify="space-between">
                <Button variant="subtle" size="xs"
                    onClick={() => { setCutY(info.suggested); viewerCore.groundCutPreview(info.suggested); }}>
                    Reset to auto
                </Button>
                <Group gap="xs">
                    <Button variant="default" size="xs" onClick={() => viewerCore.groundCutCancel()}>
                        Cancel
                    </Button>
                    <Button size="xs" onClick={() => viewerCore.groundCutApply(cutY)}>
                        Apply
                    </Button>
                </Group>
            </Group>
        </Paper>
    );
}
