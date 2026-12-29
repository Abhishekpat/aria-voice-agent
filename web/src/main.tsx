import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/laila/500.css";
import "@fontsource/laila/600.css";
import "@fontsource/laila/700.css";
import "@fontsource/hind/400.css";
import "@fontsource/hind/500.css";
import "@fontsource/hind/600.css";
import "./styles/base.css";
import "./styles/stage.css";
import "./styles/call.css";
import "./styles/panel.css";
import "./styles/records.css";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
