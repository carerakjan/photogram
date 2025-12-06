import React, { useState } from "react";
import { Menu, Button, Divider } from "@mantine/core";
import {
    IconRuler,
    IconRulerMeasure,
    IconBox,
    IconX
} from "@tabler/icons-react";

export function MeasureMenu({ viewerCore }) {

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
                    leftSection={<IconRulerMeasure size={14} />}
                    onClick={() => viewerCore.startCalibration()}
                >
                    Calibrate
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconBox size={14} />}
                    onClick={() => viewerCore.startMeasureBox()}
                >
                    Measure Box
                </Menu.Item>

                <Divider />

                <Menu.Item
                    color="red"
                    leftSection={<IconX size={14} />}
                    onClick={() => viewerCore.cancelMeasureBox()}
                >
                    Cancel
                </Menu.Item>
            </Menu.Dropdown>
        </Menu>
    );
}