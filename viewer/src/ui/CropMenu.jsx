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
                <Menu.Label>Crop Tools</Menu.Label>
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
                    leftSection={<IconArrowsMove size={14} />}
                    onClick={() => viewerCore.cropTranslate()}
                >
                    Move Crop Box
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconResize size={14} />}
                    onClick={() => viewerCore.cropScale()}
                >
                    Scale Crop Box
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowBackUp size={16} />}
                    onClick={() => viewerCore.undoCrop()}
                >
                    Undo Last Crop
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconLayersSubtract size={16} />}
                    onClick={() => viewerCore.groundCutStart()}
                >
                    Cut Ground...
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconClick size={16} />}
                    onClick={() => viewerCore.selectStart()}
                >
                    Select &amp; Delete...
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconFlipVertical size={16} />}
                    onClick={() => viewerCore.mirrorStart()}
                >
                    Mirror by Symmetry...
                </Menu.Item>

                <Divider />

                <Menu.Item
                color="red"
                    leftSection={<IconX size={16} />}
                    onClick={() => viewerCore.cancelCrop()}
                >
                    Cancel
                </Menu.Item>

            </Menu.Dropdown>
        </Menu>
    );
}
