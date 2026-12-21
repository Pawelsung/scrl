// Copies MediaPipe's WebAssembly runtime out of node_modules into public/, so
// the site serves it itself and face detection never calls another server.
// Runs before `dev` and `build`; the copies are not committed (see .gitignore).
import { copyFile, mkdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const to = join(root, "public/retouch/face/wasm");
const files = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];

await mkdir(to, { recursive: true });
for (const name of files) {
  await copyFile(join(from, name), join(to, name));
  const { size } = await stat(join(to, name));
  console.log(`face runtime: ${name} (${(size / 1048576).toFixed(1)} MB)`);
}
