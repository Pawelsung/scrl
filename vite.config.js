import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { mediapipeOffline } from "./scripts/mediapipe-offline.mjs";

// Fontsource lists a .woff copy after every .woff2. Every browser the editor
// supports reads woff2, so dropping the copies halves the fonts in the build.
const woff2Only = {
  name: "scrl-woff2-only",
  enforce: "pre",
  transform(code, id) {
    if (!/[\\/]@fontsource[\\/].+\.css$/.test(id)) return null;
    return { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\(["']woff["']\)/g, ""), map: null };
  },
};

// `vite preview` answers with the same Content-Security-Policy as the live
// site (firebase.json), so what the policy blocks can be seen before a deploy.
const hosting = JSON.parse(readFileSync(new URL("./firebase.json", import.meta.url), "utf8")).hosting;
const siteWide = hosting.headers.find((rule) => rule.source === "**").headers;
const csp = siteWide.find((header) => header.key === "Content-Security-Policy").value;

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [woff2Only, mediapipeOffline(), react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
    headers: { "Content-Security-Policy": csp },
  },
});
