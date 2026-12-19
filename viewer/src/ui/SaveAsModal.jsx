import React, { useEffect, useState } from "react";
import { Modal, TextInput, Radio, Stack, SegmentedControl, Text, Group, Button } from "@mantine/core";

import viewerCore from "../viewer/viewerCore";
import { useI18n } from "../i18n";

const FORMATS = (t) => [
    { value: "glb", label: "GLB", note: t("save.glbNote") },
    { value: "obj", label: "OBJ", note: t("save.objNote") },
    { value: "ply", label: "PLY", note: t("save.plyNote") },
    { value: "stl", label: "STL", note: t("save.stlNote") },
];

/** Save As: file name, format, units. Saves the model as it is now (cuts, deletions, mirror, rotation). */
export function SaveAsModal({ opened, onClose }) {
    const { t } = useI18n();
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
            if (r) { setMsg({ c: "green", t: t("save.saved", { name: r.name, mb: (r.bytes / 1e6).toFixed(1), units: r.units }) }); }
        } catch (e) {
            console.error("Save As failed:", e);
            setMsg({ c: "red", t: t("save.failed", { error: e.code === "noModel" ? t("save.noModel") : (e.message || e) }) });
        }
        setBusy(false);
    };

    return (
        <Modal opened={opened} onClose={onClose} title={t("save.title")} size="md">
            <Stack gap="sm">
                <TextInput label={t("save.fileName")} value={fileName} onChange={(e) => setFileName(e.currentTarget.value)} />

                <Radio.Group label={t("save.format")} value={format} onChange={setFormat}>
                    <Stack gap={6} mt={4}>
                        {FORMATS(t).map(f => (
                            <Radio key={f.value} value={f.value} label={f.label} description={f.note} />
                        ))}
                    </Stack>
                </Radio.Group>

                <div>
                    <Text size="sm" fw={500} mb={4}>{t("save.units")}</Text>
                    <SegmentedControl fullWidth value={units} onChange={setUnits} data={[
                        { value: "m", label: t("save.metres"), disabled: !calibrated },
                        { value: "mm", label: t("save.millimetres"), disabled: !calibrated },
                        { value: "model", label: t("save.modelUnits") },
                    ]} />
                    <Text size="xs" c="dimmed" mt={4}>
                        {calibrated
                            ? t("save.calibrated")
                            : t("save.notCalibrated")}
                    </Text>
                </div>

                {msg && <Text size="sm" c={msg.c}>{msg.t}</Text>}

                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>{t("common.close")}</Button>
                    <Button loading={busy} onClick={save}>{t("save.save")}</Button>
                </Group>
            </Stack>
        </Modal>
    );
}
