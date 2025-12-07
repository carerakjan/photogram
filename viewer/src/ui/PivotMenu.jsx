import { Menu, Button, Group, NumberInput } from "@mantine/core";
import {
    IconArrowUp,
    IconArrowDown,
    IconTarget,
    IconCrosshair,
    IconRefresh
} from "@tabler/icons-react";
import React, { useState } from "react";
import viewerCore from "../viewer/viewerCore";

export function PivotMenu() {

    const [step, setStep] = useState(0.1); // значення кроку підняття/опускання

    return (
        <Menu
            shadow="md"
            width={200}
            closeOnItemClick={false} // меню не закривається
        >
            <Menu.Target>
                <Button variant="subtle" leftSection={<IconTarget size={16} />}>
                    Pivot
                </Button>
            </Menu.Target>

            <Menu.Dropdown>

                {/* Поле вводу step */}
                <Menu.Item>
                    <NumberInput
                        size="xs"
                        label="Step"
                        value={step}
                        min={0.001}
                        precision={3}
                        step={0.01}
                        onChange={setStep}
                    />
                </Menu.Item>

                <Menu.Divider />

                {/* Встановити Pivot по кліку */}
                <Menu.Item
                    closeMenuOnClick={true}
                    leftSection={<IconCrosshair size={16} />}
                    onClick={() => viewerCore.enablePivotMode()}
                >
                    Set Pivot
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowUp size={16} />}
                    onMouseDown={() => viewerCore.pivotMoveHoldStart(step)}
                    onMouseUp={() => viewerCore.pivotMoveHoldStop()}
                    onMouseLeave={() => viewerCore.pivotMoveHoldStop()}
                    onClick={() => viewerCore.movePivot(step)}   // звичайний один крок
                >
                    Pivot Up
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowDown size={16} />}
                    onMouseDown={() => viewerCore.pivotMoveHoldStart(-step)}
                    onMouseUp={() => viewerCore.pivotMoveHoldStop()}
                    onMouseLeave={() => viewerCore.pivotMoveHoldStop()}
                    onClick={() => viewerCore.movePivot(-step)}
                >
                    Pivot Down
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconRefresh size={16} />}
                    onClick={() => viewerCore.flatten()}
                    >
                    Flatten
                </Menu.Item>


            </Menu.Dropdown>
        </Menu>
    );
}
