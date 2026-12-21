import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TELEMETRY_HOST, stripMediapipeTelemetry } from "../scripts/mediapipe-offline.mjs";

const bundle = readFileSync(new URL("../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs", import.meta.url), "utf8");

test("the installed MediaPipe bundle loses its usage logging", () => {
  assert.ok(bundle.includes(TELEMETRY_HOST), "the published bundle logs; if this fails the plugin may no longer be needed");
  const out = stripMediapipeTelemetry(bundle);
  assert.ok(!out.includes(TELEMETRY_HOST));
  assert.ok(!out.includes("odml"));
  assert.ok(!/setInterval\(\(\)=>\{this\.flush\(\)\}/.test(out), "no flush timer is left");
  assert.match(out, /this\.\w+=void 0,this\.error=Error\("usage logging is removed"\)/);
  // Nothing else changes: one timer and one address are swapped for short stand-ins.
  assert.ok(Math.abs(out.length - bundle.length) < 80);
});

test("a logger that starts with its error set never sends", async () => {
  // The logger class, cut out of the rewritten bundle and run with a fake sender.
  const out = stripMediapipeTelemetry(bundle);
  const start = out.lastIndexOf("class{constructor(", out.indexOf("usage logging is removed"));
  const end = out.indexOf("};", out.indexOf('"about:blank"')) + 1;
  const source = out.slice(start, end).replace(/this\.\w+=new \w+,/, "this.sender=sender,").replace(/this\.\w+\.send\(/, "this.sender.send(");
  let timers = 0;
  let sent = 0;
  const Logger = new Function("sender", "setInterval", "clearInterval", `return ${source}`)(
    { send: () => { sent += 1; } },
    () => { timers += 1; },
    () => {},
  );
  const logger = new Logger("key");
  assert.equal(timers, 0, "no timer is started");
  assert.ok(logger.error instanceof Error);
  const queue = Object.keys(logger).find((key) => Array.isArray(logger[key]));
  logger[queue].push({});
  logger.flush();
  logger.close();
  assert.equal(sent, 0);
});

test("code without the logging is left alone", () => {
  assert.equal(stripMediapipeTelemetry("export const a = 1;"), null);
});

test("logging in a shape this cannot remove fails loudly", () => {
  assert.throws(() => stripMediapipeTelemetry(`fetch("https://${TELEMETRY_HOST}/v1/log")`), /usage logging/);
  assert.throws(() => stripMediapipeTelemetry(bundle.replace("},6e4)", "},3e4)")), /flush timer/);
  assert.throws(() => stripMediapipeTelemetry(bundle.replace("{if(this.error)", "{if(this.failed)")), /error is set/);
});

test("the live site only lets pages talk to itself", () => {
  const { hosting } = JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8"));
  const siteWide = hosting.headers.find((rule) => rule.source === "**").headers;
  const csp = siteWide.find((header) => header.key === "Content-Security-Policy").value;
  const connect = csp.split(";").map((part) => part.trim().split(/\s+/)).find(([name]) => name === "connect-src");
  assert.deepEqual(connect.slice(1).sort(), ["'self'", "blob:", "data:"]);
});
