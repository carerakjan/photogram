import React from "react";
import Viewer3D from "./viewer/Viewer3D";
import "./styles/app.css";

export default function App() {
  return (
    <div className="app-root">
      <div className="toolbar">
        {/* тут зʼявляться кнопки crop / measure / pivot */}
        <span>Tools (тимчасово)</span>
      </div>

      <Viewer3D />
    </div>
  );
}
