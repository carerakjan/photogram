import { MantineProvider } from "@mantine/core";
import App from "./App";

import React from "react";
import ReactDOM from "react-dom/client";

import '@mantine/core/styles.css';


ReactDOM.createRoot(document.getElementById("root")).render(
  <MantineProvider defaultColorScheme="dark">
    <App />
  </MantineProvider>
);
