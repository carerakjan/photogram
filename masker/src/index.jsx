import React from "react";
import ReactDOM from "react-dom/client";
import { MantineProvider } from "@mantine/core";
import "@mantine/core/styles.css";

import { I18nProvider } from "./i18n";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root")).render(
  <MantineProvider defaultColorScheme="dark">
    <I18nProvider>
      <App />
    </I18nProvider>
  </MantineProvider>
);
