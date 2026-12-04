import React, { useEffect, useRef } from "react";
import { GroundCutPanel } from "../../ui/GroundCutPanel";
import { SelectPanel } from "../../ui/SelectPanel";
import { AlignPanel } from "../../ui/AlignPanel";
import { CalibratePanel } from "../../ui/CalibratePanel";
import { MirrorPanel } from "../../ui/MirrorPanel";

import viewerCore from "../viewerCore";

export default function Viewer3D() {
  const mountRef = useRef(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // 🔥 Ініціалізуємо весь three.js стек всередині core
    viewerCore.init(mount);

    // 🧹 При демонтажі компонента — даємо core шанс все прибрати
    return () => {
      if (viewerCore.dispose) {
        viewerCore.dispose();
      }

      // На всяк випадок чистимо DOM всередині контейнера
      while (mount.firstChild) {
        mount.removeChild(mount.firstChild);
      }
    };
  }, []);

  return (
    <>
      <div
        ref={mountRef}
        onPointerDown={(e) => viewerCore.onCanvasClick(e)}

        style={{
          width: "100%",
          height: "100vh",
          overflow: "hidden",
        }}
      />
      <GroundCutPanel />
      <SelectPanel />
      <AlignPanel />
      <CalibratePanel />
      <MirrorPanel />
    </>
    
  );
}
