import React, { useState } from "react";
import { Menu, Button, Divider, Group } from "@mantine/core";
import {
    IconAdjustmentsHorizontal,
    IconEye,
    IconRectangle,
    IconRuler,
    IconRulerMeasure,
    IconBox,
    IconX,
    IconArrowsMove,
    IconResize,
    IconRotateClockwise
} from "@tabler/icons-react";
import { useMeasureBox } from "./hooks/useMeasureBox";

import viewerCore from "../viewer/viewerCore";

export function MeasureMenu() {
    const dims = useMeasureBox();

    return (
        <Menu shadow="md" width={220}>
            <Menu.Target>
                <Button variant="subtle" leftSection={<IconRuler size={16} />}>
                    Measure
                </Button>
            </Menu.Target>

            <Menu.Dropdown>
                <Menu.Label>Measurement Tools</Menu.Label>

                <Menu.Item
                    leftSection={<IconRectangle size={14} />}
                    onClick={() => viewerCore.calibRectStart()}
                >
                    Calibrate by Rectangle...
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconRulerMeasure size={14} />}
                    onClick={() => viewerCore.startCalibration()}
                >
                    Calibrate (2 points)
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconBox size={14} />}
                    onClick={() => viewerCore.startMeasureBox()}
                >
                    Measure Box
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowsMove size={14} />}
                    onClick={() => viewerCore.setMeasureBoxMode("translate")}
                >
                    Move Box
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconRotateClockwise size={14} />}
                    onClick={() => viewerCore.setMeasureBoxMode("rotate")}
                >
                    Rotate Box
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconResize size={14} />}
                    onClick={() => viewerCore.setMeasureBoxMode("scale")}
                >
                    Scale Box
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconEye size={14} />}
                    onClick={() => viewerCore.toggleMeasureBoxGizmo()}
                >
                    Show / Hide Gizmo
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconAdjustmentsHorizontal size={14} />}
                    onClick={() => viewerCore.alignStart()}
                >
                    Fine Align...
                </Menu.Item>

                <Menu.Label>View along box</Menu.Label>
                <Group gap={4} px="xs" pb={6}>
                    {[["top", "Top"], ["side", "Side"], ["front", "Front"], ["persp", "Persp"]].map(([v, label]) => (
                        <Button key={v} size="compact-xs" variant="default"
                            onClick={() => viewerCore.viewAlongMeasureBox(v)}>
                            {label}
                        </Button>
                    ))}
                </Group>

                <Divider />

                <Menu.Item
                    color="red"
                    leftSection={<IconX size={14} />}
                    onClick={() => viewerCore.cancelMeasureBox()}
                >
                    Cancel
                </Menu.Item>

                {dims && (
                    <>
                        <Menu.Divider />

                        <div
                        style={{
                            padding: "8px 14px",
                            display: "flex",
                            flexDirection: "column",
                            gap: 6,
                            fontSize: 13,
                        }}
                        >
                        {/* Model is levelled (up = Y): length/width are the longer/shorter
                            horizontal box edges, height is the vertical one. */}
                        {[
                            ["Length", dims.x >= dims.z ? "x" : "z"],
                            ["Width", dims.x >= dims.z ? "z" : "x"],
                            ["Height", "y"],
                        ].map(([label, axis]) => (
                            <div
                            key={label}
                            style={{
                                display: "flex",
                                justifyContent: "space-between",
                                opacity: 0.9,
                            }}
                            >
                            <span>{label} <span style={{ opacity: 0.5 }}>({axis.toUpperCase()})</span>:</span>
                            <b>{dims[axis].toFixed(1)} mm</b>
                            </div>
                        ))}
                        </div>
                    </>
                    )}
            </Menu.Dropdown>
        </Menu>
    );
}