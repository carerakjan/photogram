import React, { useEffect, useState } from "react";
import { Paper, SegmentedControl, Group, Button, Text } from "@mantine/core";

import viewerCore, { viewerEvents } from "../viewer/viewerCore";

/**
 * Select & Delete panel. Fragment: click selects the whole connected piece.
 * Box: drag a rectangle (orbit with the right mouse button). Shift adds, Ctrl subtracts.
 * Selection is shown in red; Delete (button or key) removes it, Undo restores.
 */
export function SelectPanel() {
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState("fragment");
    const [count, setCount] = useState(0);

    useEffect(() => {
        const onOpen = () => { setOpen(true); setMode("fragment"); setCount(0); };
        const onClose = () => setOpen(false);
        const onUpdate = (i) => setCount(i?.count || 0);
        viewerEvents.on("select:open", onOpen);
        viewerEvents.on("select:close", onClose);
        viewerEvents.on("select:update", onUpdate);
        return () => {
            viewerEvents.off("select:open", onOpen);
            viewerEvents.off("select:close", onClose);
            viewerEvents.off("select:update", onUpdate);
        };
    }, []);

    if (!open) return null;

    return (
        <Paper shadow="md" p="md" radius="md" withBorder
            style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", width: 480, zIndex: 300 }}>
            <Group justify="space-between" mb="xs">
                <Text size="sm" fw={600}>Select &amp; Delete</Text>
                <SegmentedControl size="xs" value={mode}
                    onChange={(m) => { setMode(m); viewerCore.selectMode(m); }}
                    data={[{ value: "fragment", label: "Fragment (click)" }, { value: "box", label: "Box (drag)" }]} />
            </Group>
            <Text size="xs" c="dimmed" mb="sm">
                {mode === "fragment"
                    ? "Click a piece to select it whole (floating fragments, ground patches). Drag still orbits."
                    : "Drag a rectangle; everything inside is selected, also behind the model. Orbit: right mouse button."}
                {" "}Shift adds, Ctrl subtracts, Esc clears.
            </Text>
            <Group justify="space-between">
                <Text size="sm">Selected: <b>{count.toLocaleString()}</b> triangles</Text>
                <Group gap="xs">
                    <Button variant="default" size="xs" onClick={() => viewerCore.selectClear()} disabled={!count}>
                        Clear
                    </Button>
                    <Button color="red" size="xs" onClick={() => viewerCore.selectDelete()} disabled={!count}>
                        Delete
                    </Button>
                    <Button variant="light" size="xs" onClick={() => viewerCore.selectDone()}>
                        Done
                    </Button>
                </Group>
            </Group>
        </Paper>
    );
}
