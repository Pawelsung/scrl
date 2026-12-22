import test from "node:test";
import assert from "node:assert/strict";
import { heldFocus, lostFocus } from "../src/components/ui/keepFocus.js";

const node = (props = {}) => ({ isConnected: true, disabled: false, contains: () => false, ...props });
const body = node();

test("only a control that held focus hands it on", () => {
  const button = node();
  assert.ok(heldFocus(button, button));
  // A selection box holds the ✕ inside it.
  const inside = node();
  assert.ok(heldFocus(node({ contains: (other) => other === inside }), inside));
  // Safari: a click leaves focus on the page.
  assert.ok(!heldFocus(button, body));
  assert.ok(!heldFocus(button, null));
  assert.ok(!heldFocus(null, body));
});

test("focus moves only when the control took it down", () => {
  // Still there and still enabled (下移一層 with room below): nothing moves.
  const button = node();
  assert.ok(!lostFocus(button, button, body));
  assert.ok(!lostFocus(button, body, body));
  // Disabled by its own press (置頂 at the top): focus is stuck on it.
  const disabled = node({ disabled: true });
  assert.ok(lostFocus(disabled, disabled, body));
  // Removed with what it deleted (刪除): focus fell to the page.
  const gone = node({ isConnected: false });
  assert.ok(lostFocus(gone, body, body));
  assert.ok(lostFocus(gone, gone, body));
  assert.ok(lostFocus(gone, null, body));
  // Something else already took the keys (a field asked for focus): leave it.
  assert.ok(!lostFocus(gone, node(), body));
  assert.ok(!lostFocus(disabled, node(), body));
});
