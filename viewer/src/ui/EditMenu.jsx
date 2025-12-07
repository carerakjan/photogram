import React, { useEffect, useState } from "react";
import { Menu, Button } from "@mantine/core";

import {
    IconEdit,
    IconArrowBackUp,
    IconArrowForwardUp,
} from "@tabler/icons-react";

import viewerCore from "../viewer/viewerCore";

export function EditMenu() {
    const [undoAvailable, setUndoAvailable] = useState(viewerCore.canUndo());
    const [redoAvailable, setRedoAvailable] = useState(viewerCore.canRedo());

    // компонент сам підписується на зміни історії
    useEffect(() => {
        viewerCore.subscribeHistory(({ canUndo, canRedo }) => {
            setUndoAvailable(canUndo);
            setRedoAvailable(canRedo);
        });
    }, []);

    return (
        <Menu position="bottom-start" withinPortal>
            <Menu.Target>
                <Button
                    variant="subtle"
                    radius="md"
                    disabled={true}
                    leftSection={<IconEdit size={18} />}
                >
                    Edit
                </Button>
            </Menu.Target>

            <Menu.Dropdown>

                <Menu.Item
                    leftSection={<IconArrowBackUp size={16} />}
                    disabled={!undoAvailable}
                    onClick={() => viewerCore.undo()}
                >
                    Undo
                </Menu.Item>

                <Menu.Item
                    leftSection={<IconArrowForwardUp size={16} />}
                    disabled={!redoAvailable}
                    onClick={() => viewerCore.redo()}
                >
                    Redo
                </Menu.Item>

            </Menu.Dropdown>
        </Menu>
    );
}
