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
import { useI18n } from "../i18n";

export function PivotMenu() {
    const { t } = useI18n();

    const [step, setStep] = useState(0.1); // значення кроку підняття/опускання

    return (
        <Menu
            shadow="md"
            width={200}
            closeOnItemClick={false} // меню не закривається
        >
            <Menu.Target>
                <Button variant="subtle" leftSection={<IconTarget size={16} />}>
                    {t("pivot.menu")}
                </Button>
            </Menu.Target>

            <Menu.Dropdown>

                {/* Поле вводу step */}
                <Menu.Item>
                    <NumberInput
                        size="xs"
                        label={t("pivot.step")}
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
                    {t("pivot.set")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowUp size={16} />}
                    onMouseDown={() => viewerCore.pivotMoveHoldStart(step)}
                    onMouseUp={() => viewerCore.pivotMoveHoldStop()}
                    onMouseLeave={() => viewerCore.pivotMoveHoldStop()}
                    onClick={() => viewerCore.movePivot(step)}   // звичайний один крок
                >
                    {t("pivot.up")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowDown size={16} />}
                    onMouseDown={() => viewerCore.pivotMoveHoldStart(-step)}
                    onMouseUp={() => viewerCore.pivotMoveHoldStop()}
                    onMouseLeave={() => viewerCore.pivotMoveHoldStop()}
                    onClick={() => viewerCore.movePivot(-step)}
                >
                    {t("pivot.down")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconRefresh size={16} />}
                    onClick={() => viewerCore.flatten()}
                    >
                    {t("pivot.flatten")}
                </Menu.Item>


            </Menu.Dropdown>
        </Menu>
    );
}
