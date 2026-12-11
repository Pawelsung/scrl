import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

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

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [woff2Only, react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
  },
});
