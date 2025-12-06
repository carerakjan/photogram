// src/ui/Toolbar.jsx

import React, { useState, useEffect } from "react";
import { Group, Button, Menu, Divider, NumberInput, Modal, Image } from "@mantine/core";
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
  Icon3dCubeSphere
} from "@tabler/icons-react";

import { PivotMenu } from "./PivotMenu";
import { EditMenu } from "./EditMenu";
import { CropMenu } from "./CropMenu";
import { MeasureMenu } from "./MeasureMenu";

import viewerCore from "../viewer/viewerCore";

export default function Toolbar() {
  const [rotationStep, setRotationStep] = useState(1);
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [realMM, setRealMM] = useState("");
  const [gridVisible, setGridVisible] = useState(viewerCore.getGridState());
  const [axesVisible, setAxesVisible] = useState(viewerCore.getAxesState());


  return (
    <>
      {/* =================== MAIN TOOLBAR =================== */}
      <Group
        justify="flex-start"
        gap="xs"
        px="md"
        py="sm"
        style={{
          background: "#1a1a1a",
          borderBottom: "1px solid #333",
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
            accept=".glb,.gltf,.obj,.ply"
            hidden
            onChange={(e) => viewerCore.loadFile(e.target.files[0])}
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

        {/* ROTATION CONTROL -------------------------------------------- */}
        <Menu shadow="md" width={200} closeOnItemClick={false}>
          <Menu.Target>
            <Button variant="subtle" leftSection={<IconRotateClockwise size={16} />}>
              Rotate
            </Button>
          </Menu.Target>

          <Menu.Dropdown>
            <Menu.Label>Step (degrees)</Menu.Label>
            <NumberInput
              value={rotationStep}
              onChange={(v) => {
                setRotationStep(v);
                viewerCore.setRotationStep(v);
              }}
              min={0.01}
              max={45}
              step={0.5}
            />

            <Divider />

            <Menu.Item
                onMouseDown={() => viewerCore.rotateHoldStart("x", +1)}
                onMouseUp={() => viewerCore.rotateHoldStop()}
                onMouseLeave={() => viewerCore.rotateHoldStop()}
                onClick={() => viewerCore.rotateOnce("x", +1)}
            >
            Rotate X+
            </Menu.Item>

            <Menu.Item
                onMouseDown={() => viewerCore.rotateHoldStart("x", -1)}
                onMouseUp={() => viewerCore.rotateHoldStop()}
                onMouseLeave={() => viewerCore.rotateHoldStop()}
                onClick={() => viewerCore.rotateOnce("x", -1)}
            >
            Rotate X−
            </Menu.Item>

            <Menu.Item
                onMouseDown={() => viewerCore.rotateHoldStart("y", +1)}
                onMouseUp={() => viewerCore.rotateHoldStop()}
                onMouseLeave={() => viewerCore.rotateHoldStop()}
                onClick={() => viewerCore.rotateOnce("y", +1)}
            >
            Rotate Y+
            </Menu.Item>

            <Menu.Item
                onMouseDown={() => viewerCore.rotateHoldStart("y", -1)}
                onMouseUp={() => viewerCore.rotateHoldStop()}
                onMouseLeave={() => viewerCore.rotateHoldStop()}
                onClick={() => viewerCore.rotateOnce("y", -1)}
            >
            Rotate Y−
            </Menu.Item>

            <Menu.Item
                onMouseDown={() => viewerCore.rotateHoldStart("z", +1)}
                onMouseUp={() => viewerCore.rotateHoldStop()}
                onMouseLeave={() => viewerCore.rotateHoldStop()}
                onClick={() => viewerCore.rotateOnce("z", +1)}
            >
            Rotate Z+
            </Menu.Item>

            <Menu.Item
                onMouseDown={() => viewerCore.rotateHoldStart("z", -1)}
                onMouseUp={() => viewerCore.rotateHoldStop()}
                onMouseLeave={() => viewerCore.rotateHoldStop()}
                onClick={() => viewerCore.rotateOnce("z", -1)}
            >
            Rotate Z−
            </Menu.Item>


          </Menu.Dropdown>
        </Menu>

        {/* MEASUREMENT -------------------------------------------------- */}
        {/* <Button
          variant="subtle"
          leftSection={<IconRuler size={16} />}
          onClick={() => viewerCore.startMeasure()}
        >
          Measure
        </Button> */}
        <MeasureMenu />

        {/* CALIBRATION MODAL BUTTON from popup --------------------------- */}
        <Button
          variant="light"
          leftSection={<IconScanEye size={16} />}
          onClick={() => setCalibrateOpen(true)}
        >
          Calibrate
        </Button>

        {/* PIVOT --------------------------------------------------------- */}
        <PivotMenu />

        {/* CROP ---------------------------------------------------------- */}
        <CropMenu />

        {/* UNDO / REDO --------------------------------------------------- */}
        <EditMenu />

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

        {/* EXPORT -------------------------------------------------------- */}
        <Button
          variant="outline"
          leftSection={<IconDownload size={16} />}
          onClick={() => viewerCore.exportGLB()}
        >
          Export GLB
        </Button>

      </Group>

      {/* ===================== CALIBRATION POPUP ======================== */}
      <Modal
        opened={calibrateOpen}
        onClose={() => setCalibrateOpen(false)}
        title="Calibration (mm)"
      >
        <NumberInput
          label="Real-world distance (mm)"
          placeholder="112"
          value={realMM}
          onChange={setRealMM}
        />

        <Group justify="flex-end" mt="md">
          <Button
            onClick={() => {
              viewerCore.applyCalibration(Number(realMM));
              setCalibrateOpen(false);
            }}
          >
            Apply
          </Button>
        </Group>
      </Modal>
    </>
  );
}
