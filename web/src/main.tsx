import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/anek-latin/standard.css";
import "@fontsource-variable/anek-devanagari/wght.css";
import "@fontsource-variable/handjet/full.css";
import "@fontsource-variable/sometype-mono/wght.css";
import "./styles/base.css";
import "./styles/call.css";
import "./styles/panel.css";
import "./styles/records.css";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
