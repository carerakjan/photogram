import React from "react";
import Viewer3D from "./viewer/components/Viewer3D";
import Toolbar from "./ui/Toolbar";

function App() {
  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <Toolbar />
      <Viewer3D />
    </div>
  );
}

export default App;
