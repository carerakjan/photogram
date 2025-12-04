import React, { useEffect, useRef } from "react";
import { initViewer, disposeViewer } from "./viewerCore";
import "../styles/viewer.css";

export default function Viewer3D() {
  const mountRef = useRef(null);

  useEffect(() => {
    if (mountRef.current) {
      initViewer(mountRef.current);  // запускаємо сцену
    }

    return () => {
      disposeViewer(); // чисте завершення
    };
  }, []);

  return <div id="viewer-container" ref={mountRef}></div>;
}
