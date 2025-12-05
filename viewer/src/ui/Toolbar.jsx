// src/ui/Toolbar.jsx

import React, { useState, useEffect } from "react";
import { Group, Button, Menu, Divider, NumberInput, Modal } from "@mantine/core";
import {
  IconArrowsMove,
  IconRotateClockwise,
  IconResize,
  IconRuler,
  IconScanEye,
  IconBox,
  IconCrop,
  IconDownload,
  IconRefresh,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconFileUpload
} from "@tabler/icons-react";

import { PivotMenu } from "./PivotMenu";

import viewerCore from "../viewer/viewerCore";

export default function Toolbar() {
  const [rotationStep, setRotationStep] = useState(1);
  const [calibrateOpen, setCalibrateOpen] = useState(false);
  const [realMM, setRealMM] = useState("");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  useEffect(() => {
      return viewerCore.subscribeHistory(({ canUndo, canRedo }) => {
          setCanUndo(canUndo);
          setCanRedo(canRedo);
      });
  }, []);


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
              onClick={() => viewerCore.setTransformMode("translate")}>
              Move
            </Menu.Item>

            <Menu.Item leftSection={<IconRotateClockwise size={14} />}
              onClick={() => viewerCore.setTransformMode("rotate")}>
              Rotate
            </Menu.Item>

            <Menu.Item leftSection={<IconResize size={14} />}
              onClick={() => viewerCore.setTransformMode("scale")}>
              Scale
            </Menu.Item>

            <Divider />

            <Menu.Item color="red" onClick={() => viewerCore.detachTransform()}>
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
        <Button
          variant="subtle"
          leftSection={<IconRuler size={16} />}
          onClick={() => viewerCore.startMeasure()}
        >
          Measure
        </Button>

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

        {/* FLATTEN ------------------------------------------------------- */}
        <Button
          variant="subtle"
          leftSection={<IconRefresh size={16} />}
          onClick={() => viewerCore.flatten()}
        >
          Flatten
        </Button>

        {/* GRID & AXES --------------------------------------------------- */}
        <Button variant="light" onClick={() => viewerCore.toggleGrid()}>
          Grid
        </Button>

        <Button variant="light" onClick={() => viewerCore.toggleAxes()}>
          Axes
        </Button>

        {/* CROP ---------------------------------------------------------- */}
        <Button
          variant="subtle"
          leftSection={<IconCrop size={16} />}
          onClick={() => viewerCore.attachTransformToModel()}
        >
          Crop (activate in viewerCore)
        </Button>

        {/* EXPORT -------------------------------------------------------- */}
        <Button
          variant="outline"
          leftSection={<IconDownload size={16} />}
          onClick={() => viewerCore.exportGLB()}
        >
          Export GLB
        </Button>

        {/* UNDO / REDO --------------------------------------------------- */}
        <Button
          variant="default"
          disabled={!canUndo}
          leftSection={<IconArrowBackUp size={16} />}
          onClick={() => viewerCore.undo()}
        >
          Undo
        </Button>

        <Button
          variant="default"
          disabled={!canRedo}
          leftSection={<IconArrowForwardUp size={16} />}
          onClick={() => viewerCore.redo()}
        >
          Redo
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
