import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = import.meta.dirname;
// Where the API runs during development. In production one server serves both.
const api = process.env.API_URL ?? "http://localhost:8080";

export default defineConfig({
  root: resolve(here, "web"),
  plugins: [react()],
  build: { outDir: resolve(here, "dist/web"), emptyOutDir: true },
  server: {
    proxy: {
      "/api": api,
      "/ws": { target: api, ws: true },
    },
    // The fonts live in node_modules, one level above the web root.
    fs: { allow: [resolve(here, "web"), resolve(here, "server"), resolve(here, "node_modules")] },
  },
});
