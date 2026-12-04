// src/ui/Toolbar.jsx

import React, { useState, useEffect } from "react";
import { Group, Button, Menu, Divider, Image, ActionIcon, Tooltip, useMantineColorScheme } from "@mantine/core";
import {
  IconArrowsMove,
  IconRotateClockwise,
  IconResize,
  IconRuler,
  IconScanEye,
  IconBox,
  IconDownload,
  IconFileUpload,
  IconShapeOff,
  Icon3dRotate,
  Icon3dCubeSphere,
  IconSun,
  IconMoon
} from "@tabler/icons-react";

import { PivotMenu } from "./PivotMenu";
import { CropMenu } from "./CropMenu";
import { MeasureMenu } from "./MeasureMenu";
import { ShortcutsMenu } from "./ShortcutsMenu";
import { SaveAsModal } from "./SaveAsModal";


import viewerCore from "../viewer/viewerCore";

export default function Toolbar() {
  const [rotationStep, setRotationStep] = useState(1);
  const [gridVisible, setGridVisible] = useState(viewerCore.getGridState());
  const [axesVisible, setAxesVisible] = useState(viewerCore.getAxesState());
  const [saveOpen, setSaveOpen] = useState(false);
  // Theme: Mantine keeps the choice in localStorage; the 3D background and grid follow it.
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const dark = colorScheme !== "light";
  useEffect(() => { viewerCore.setTheme(dark ? "dark" : "light"); }, [dark]);


  return (
    <>
      {/* =================== MAIN TOOLBAR =================== */}
      <Group
        justify="flex-start"
        gap="xs"
        px="md"
        py="sm"
        style={{
          background: dark ? "#1a1a1a" : "#f8f9fa",
          borderBottom: dark ? "1px solid #333" : "1px solid #dee2e6",
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 20,
        }}
      >
        {/*LOGO*/}
        <Image
          src="./logo.png"
          width={32}
          height={32}
          fit="contain"
          style={{ cursor: "pointer", marginRight: "16px" }}
          onClick={() => console.log("Logo clicked")}
        />

        {/* LOAD MODEL --------------------------------------------------- */}
        <Button
          leftSection={<IconFileUpload size={16} />}
          variant="outline"
          component="label"
        >
          Load
          <input
            type="file"
            accept=".glb,.gltf,.obj,.ply,.mtl,.jpg,.jpeg,.png"
            multiple
            hidden
            onChange={(e) => {
              // OBJ: select model.obj + model.mtl + texture .jpg together
              viewerCore.loadFile(Array.from(e.target.files));
              e.target.value = "";
            }}
          />
        </Button>

        {/* TRANSFORM TOOLS --------------------------------------------- */}
        <Menu shadow="md" width={200}>
          <Menu.Target>
            <Button variant="subtle" leftSection={<IconBox size={16} />}>
              Transform
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Transformation Tools</Menu.Label>
            <Menu.Item leftSection={<IconArrowsMove size={14} />}
              onClick={() => viewerCore.transformTranslate()}>
              Move
            </Menu.Item>

            <Menu.Item leftSection={<IconRotateClockwise size={14} />}
              onClick={() => viewerCore.transformRotate()}>
              Rotate
            </Menu.Item>

            <Menu.Item leftSection={<IconResize size={14} />}
              onClick={() => viewerCore.transformScale()}>
              Scale
            </Menu.Item>

            <Divider />

            <Menu.Item
              leftSection={<IconShapeOff size={14} />}
              color="red"
              onClick={() => viewerCore.transformOff()}
            >
              Hide Gizmo
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>

        {/* MEASUREMENT -------------------------------------------------- */}
        <MeasureMenu />

        {/* PIVOT --------------------------------------------------------- */}
        <PivotMenu />

        {/* CROP ---------------------------------------------------------- */}
        <CropMenu />

        {/* SHORTCUTS MENU ------------------------------------------------ */}
        <ShortcutsMenu />

        {/* GRID & AXES --------------------------------------------------- */}
        <Button
            variant={gridVisible ? "light" : "subtle"}
            leftSection={<Icon3dCubeSphere size={14} />}
            onClick={() => {
                const v = viewerCore.toggleGrid();
                setGridVisible(v);
            }}
          >
          Grid
        </Button>

        <Button 
          variant={axesVisible ? "light" : "subtle"}
          leftSection={<Icon3dRotate size={14} />}
          onClick={() => {
              const v = viewerCore.toggleAxes();
              setAxesVisible(v);
          }}
        >
          Axes
        </Button>

        {/* SAVE AS ------------------------------------------------------- */}
        <Button
          variant="outline"
          leftSection={<IconDownload size={16} />}
          onClick={() => setSaveOpen(true)}
        >
          Save As…
        </Button>

        {/* THEME --------------------------------------------------------- */}
        <Tooltip label={dark ? "Light theme (dark objects)" : "Dark theme"}>
          <ActionIcon
            variant="default"
            size="lg"
            aria-label="Toggle theme"
            onClick={() => setColorScheme(dark ? "light" : "dark")}
          >
            {dark ? <IconSun size={18} /> : <IconMoon size={18} />}
          </ActionIcon>
        </Tooltip>

      </Group>

      <SaveAsModal opened={saveOpen} onClose={() => setSaveOpen(false)} />

    </>
  );
}
