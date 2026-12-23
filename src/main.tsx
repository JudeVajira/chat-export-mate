import "@fontsource-variable/gabarito";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { appName } from "./appEdition";
import "./styles/base.css";
import "./styles/wizard.css";
import "./styles/stage.css";
import "./styles/panels.css";

document.title = appName;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
