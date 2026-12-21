// Keeps MediaPipe from phoning home.
//
// @mediapipe/tasks-vision builds a usage logger into every task it creates: a
// timer that POSTs counters to odml.pa.googleapis.com once a minute. The
// library has no option to turn it off, and the editor promises that nothing
// leaves the device, so the build takes it out:
//
//   1. the logger is born in the state the library itself puts it in after a
//      failed send (`error` set, no timer), in which it drops every event and
//      never sends;
//   2. the address is replaced, so even a send that slipped through would go
//      nowhere;
//   3. after a build, every file in dist/ is searched for the address.
//
// If a new MediaPipe version changes the code so that step 1 or 2 no longer
// fits, the build fails here instead of shipping the logger.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export const TELEMETRY_HOST = "odml.pa.googleapis.com";

const TELEMETRY_URL = /"https:\/\/odml\.pa\.googleapis\.com\/[^"]*"/g;
// `this.h=setInterval(()=>{this.flush()},6e4)` in the logger's constructor.
const FLUSH_TIMER = /this\.(\w+)=setInterval\(\(\)=>\{this\.flush\(\)\},6e4\)/g;
// The logger's own off switch: flush() returns before sending once `error` is set.
const FLUSH_GUARD = /flush\(\w+,\w+\)\{if\(this\.error\)/;

/**
 * Returns the MediaPipe bundle without its usage logging, or null when the
 * code is not the bundle. Throws when the logging is there but looks
 * different from what this knows how to remove.
 */
export function stripMediapipeTelemetry(code) {
  if (!code.includes(TELEMETRY_HOST)) return null;
  const fail = (what) => {
    throw new Error(
      `scripts/mediapipe-offline.mjs: ${what}. @mediapipe/tasks-vision has changed; ` +
        "update the patterns so its usage logging is still removed.",
    );
  };
  if ((code.match(FLUSH_TIMER) || []).length !== 1) fail("could not find the logger's one flush timer");
  if (!FLUSH_GUARD.test(code)) fail("the logger no longer stops when its error is set");
  if ((code.match(TELEMETRY_URL) || []).length !== 1) fail("could not find the logging address exactly once");
  const out = code
    .replace(FLUSH_TIMER, 'this.$1=void 0,this.error=Error("usage logging is removed")')
    .replace(TELEMETRY_URL, '"about:blank"');
  if (out.includes(TELEMETRY_HOST)) fail("the logging address is still there after the rewrite");
  return out;
}

async function filesUnder(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await filesUnder(path)));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

/** The files under `dir` that mention the logging host. */
export async function filesWithTelemetryHost(dir) {
  const hits = [];
  for (const path of await filesUnder(dir)) {
    if ((await readFile(path)).includes(TELEMETRY_HOST)) hits.push(path);
  }
  return hits;
}

/** Vite plugin: steps 1–3 above, in dev and in builds. */
export function mediapipeOffline() {
  let outDir = null;
  let stripped = false;
  let building = false;
  return {
    name: "scrl-mediapipe-offline",
    enforce: "pre",
    config(_, { command }) {
      building = command === "build";
      // Dev would otherwise pre-bundle the package with esbuild, which reshapes
      // the code before `transform` sees it. Serve the file as published.
      return { optimizeDeps: { exclude: ["@mediapipe/tasks-vision"] } };
    },
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    transform(code) {
      const out = stripMediapipeTelemetry(code);
      if (out === null) return null;
      stripped = true;
      return { code: out, map: null };
    },
    async closeBundle() {
      if (!building) return;
      if (!stripped) {
        throw new Error("scripts/mediapipe-offline.mjs: the build never met MediaPipe's usage logging, so it cannot vouch that it is gone.");
      }
      const hits = await filesWithTelemetryHost(outDir);
      if (hits.length) {
        throw new Error(`scripts/mediapipe-offline.mjs: ${TELEMETRY_HOST} is still in the build:\n  ${hits.join("\n  ")}`);
      }
    },
  };
}
