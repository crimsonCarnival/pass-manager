import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { useAppStore, applyTheme } from "./store/useAppStore";
import "./index.css";

// Apply the persisted theme before first paint to avoid a flash of the wrong theme.
applyTheme(useAppStore.getState().theme);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
