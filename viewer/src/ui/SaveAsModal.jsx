import React, { useEffect, useState } from "react";
import { Modal, TextInput, Radio, Stack, SegmentedControl, Text, Group, Button } from "@mantine/core";

import viewerCore from "../viewer/viewerCore";

const FORMATS = [
    { value: "glb", label: "GLB", note: "Geometry + texture, opens back in this viewer with the calibration kept (units stored in the file). Recommended." },
    { value: "obj", label: "OBJ", note: "Geometry only (no texture / material)." },
    { value: "ply", label: "PLY", note: "Geometry or point cloud, binary." },
    { value: "stl", label: "STL", note: "Geometry only, for CAD / 3D printing." },
];

/** Save As: file name, format, units. Saves the model as it is now (cuts, deletions, mirror, rotation). */
export function SaveAsModal({ opened, onClose }) {
    const [fileName, setFileName] = useState("model");
    const [format, setFormat] = useState("glb");
    const [units, setUnits] = useState("m");
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);
    const calibrated = opened && viewerCore.isCalibrated();

    useEffect(() => {
        if (opened) { setMsg(null); setUnits(viewerCore.isCalibrated() ? "m" : "model"); }
    }, [opened]);

    const save = async () => {
        setBusy(true); setMsg(null);
        try {
            const r = await viewerCore.saveAs({ format, units, fileName });
            if (r) { setMsg({ c: "green", t: `Saved ${r.name} (${(r.bytes / 1e6).toFixed(1)} MB, units: ${r.units})` }); }
        } catch (e) {
            console.error("Save As failed:", e);
            setMsg({ c: "red", t: `Save failed: ${e.message || e}` });
        }
        setBusy(false);
    };

    return (
        <Modal opened={opened} onClose={onClose} title="Save model as" size="md">
            <Stack gap="sm">
                <TextInput label="File name" value={fileName} onChange={(e) => setFileName(e.currentTarget.value)} />

                <Radio.Group label="Format" value={format} onChange={setFormat}>
                    <Stack gap={6} mt={4}>
                        {FORMATS.map(f => (
                            <Radio key={f.value} value={f.value} label={f.label} description={f.note} />
                        ))}
                    </Stack>
                </Radio.Group>

                <div>
                    <Text size="sm" fw={500} mb={4}>Units</Text>
                    <SegmentedControl fullWidth value={units} onChange={setUnits} data={[
                        { value: "m", label: "Metres", disabled: !calibrated },
                        { value: "mm", label: "Millimetres", disabled: !calibrated },
                        { value: "model", label: "Model units" },
                    ]} />
                    <Text size="xs" c="dimmed" mt={4}>
                        {calibrated
                            ? "Metres / millimetres use the current calibration (real size)."
                            : "Not calibrated: only model units (no real scale). Calibrate first to save in metres."}
                    </Text>
                </div>

                {msg && <Text size="sm" c={msg.c}>{msg.t}</Text>}

                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>Close</Button>
                    <Button loading={busy} onClick={save}>Save…</Button>
                </Group>
            </Stack>
        </Modal>
    );
}
