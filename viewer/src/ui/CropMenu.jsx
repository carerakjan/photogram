import React from "react";
import { Menu, Button } from "@mantine/core";
import { IconCrop, IconCheck, IconX, IconArrowBackUp } from "@tabler/icons-react";

import viewerCore from "../viewer/viewerCore";

export function CropMenu() {
    return (
        <Menu position="bottom-start" withinPortal>
            <Menu.Target>
                <Button
                    variant="subtle"
                    radius="md"IconArrowBackUp
                    leftSection={<IconCrop size={18} />}
                >
                    Crop
                </Button>
            </Menu.Target>

            <Menu.Dropdown>

                <Menu.Item
                    leftSection={<IconCrop size={16} />}
                    onClick={() => viewerCore.startCrop()}
                >
                    Start Crop
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconCheck size={16} />}
                    onClick={() => viewerCore.finishCrop()}
                >
                    Apply Crop
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconX size={16} />}
                    onClick={() => viewerCore.cancelCrop()}
                >
                    Cancel
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowBackUp size={16} />}
                    onClick={() => viewerCore.undoCrop()}
                >
                    Undo Last Crop
                </Menu.Item>

            </Menu.Dropdown>
        </Menu>
    );
}
