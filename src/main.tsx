import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { useAppStore, applyTheme, applyAccent, applyFontSize, applyHighContrast } from "./store/useAppStore";
import "./index.css";

// Apply persisted appearance settings before first paint to avoid a flash of defaults.
const initial = useAppStore.getState();
applyTheme(initial.theme);
applyAccent(initial.accentColor);
applyFontSize(initial.fontSize);
applyHighContrast(initial.highContrast);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
