import React from "react";
import { Menu, Button, Divider } from "@mantine/core";
import { 
    IconCrop,
    IconCheck,
    IconX,
    IconArrowBackUp,
    IconArrowsMove,
    IconResize,
    IconLayersSubtract,
    IconClick,
    IconFlipVertical
} from "@tabler/icons-react";

import viewerCore from "../viewer/viewerCore";
import { useI18n } from "../i18n";

export function CropMenu() {
    const { t } = useI18n();
    return (
        <Menu position="bottom-start" withinPortal>
            <Menu.Target>
                <Button
                    variant="subtle"
                    radius="md"
                    leftSection={<IconCrop size={18} />}
                >
                    {t("crop.menu")}
                </Button>
            </Menu.Target>

            <Menu.Dropdown>
                <Menu.Label>{t("crop.tools")}</Menu.Label>
                <Menu.Item
                    leftSection={<IconCrop size={16} />}
                    onClick={() => viewerCore.startCrop()}
                >
                    {t("crop.start")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconCheck size={16} />}
                    onClick={() => viewerCore.finishCrop()}
                >
                    {t("crop.apply")}
                </Menu.Item>


                <Menu.Item 
                    leftSection={<IconArrowsMove size={14} />}
                    onClick={() => viewerCore.cropTranslate()}
                >
                    {t("crop.moveBox")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconResize size={14} />}
                    onClick={() => viewerCore.cropScale()}
                >
                    {t("crop.scaleBox")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowBackUp size={16} />}
                    onClick={() => viewerCore.undoCrop()}
                >
                    {t("crop.undo")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconLayersSubtract size={16} />}
                    onClick={() => viewerCore.groundCutStart()}
                >
                    {t("crop.groundCut")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconClick size={16} />}
                    onClick={() => viewerCore.selectStart()}
                >
                    {t("crop.select")}
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconFlipVertical size={16} />}
                    onClick={() => viewerCore.mirrorStart()}
                >
                    {t("crop.mirror")}
                </Menu.Item>

                <Divider />

                <Menu.Item
                color="red"
                    leftSection={<IconX size={16} />}
                    onClick={() => viewerCore.cancelCrop()}
                >
                    {t("common.cancel")}
                </Menu.Item>

            </Menu.Dropdown>
        </Menu>
    );
}
