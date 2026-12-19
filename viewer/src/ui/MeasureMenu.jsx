import React, { useState } from "react";
import { Menu, Button, Divider, Group } from "@mantine/core";
import {
    IconAdjustmentsHorizontal,
    IconEye,
    IconRectangle,
    IconRuler,
    IconBox,
    IconX,
    IconArrowsMove,
    IconResize,
    IconRotateClockwise
} from "@tabler/icons-react";
import { useMeasureBox } from "./hooks/useMeasureBox";

import viewerCore from "../viewer/viewerCore";
import { useI18n } from "../i18n";

export function MeasureMenu() {
    const dims = useMeasureBox();
    const { t } = useI18n();

    return (
        <Menu shadow="md" width={220}>
            <Menu.Target>
                <Button variant="subtle" leftSection={<IconRuler size={16} />}>
                    {t("measure.menu")}
                </Button>
            </Menu.Target>

            <Menu.Dropdown>
                <Menu.Label>{t("measure.tools")}</Menu.Label>

                <Menu.Item
                    leftSection={<IconRectangle size={14} />}
                    onClick={() => viewerCore.calibRectStart()}
                >
                    {t("measure.calibRect")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconBox size={14} />}
                    onClick={() => viewerCore.startMeasureBox()}
                >
                    {t("measure.box")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowsMove size={14} />}
                    onClick={() => viewerCore.setMeasureBoxMode("translate")}
                >
                    {t("measure.moveBox")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconRotateClockwise size={14} />}
                    onClick={() => viewerCore.setMeasureBoxMode("rotate")}
                >
                    {t("measure.rotateBox")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconResize size={14} />}
                    onClick={() => viewerCore.setMeasureBoxMode("scale")}
                >
                    {t("measure.scaleBox")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconEye size={14} />}
                    onClick={() => viewerCore.toggleMeasureBoxGizmo()}
                >
                    {t("measure.toggleGizmo")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconAdjustmentsHorizontal size={14} />}
                    onClick={() => viewerCore.alignStart()}
                >
                    {t("measure.fineAlign")}
                </Menu.Item>

                <Menu.Label>{t("measure.viewAlong")}</Menu.Label>
                <Group gap={4} px="xs" pb={6}>
                    {[["top", t("view.top")], ["side", t("view.side")], ["front", t("view.front")], ["persp", t("view.persp")]].map(([v, label]) => (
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
                    {t("common.cancel")}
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
                            [t("measure.length"), dims.x >= dims.z ? "x" : "z"],
                            [t("measure.width"), dims.x >= dims.z ? "z" : "x"],
                            [t("measure.height"), "y"],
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
                            <b>{dims[axis].toFixed(1)} {t("unit.mm")}</b>
                            </div>
                        ))}
                        </div>
                    </>
                    )}
            </Menu.Dropdown>
        </Menu>
    );
}