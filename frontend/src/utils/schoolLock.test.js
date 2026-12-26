import assert from "node:assert/strict";
import test from "node:test";
import { schoolIsLocked } from "./schoolLock.js";

const closed = { isLocked: true, isActive: true }, open = { isLocked: false, isActive: true }, prepared = { isLocked: false, isActive: false };

test("records lock only when a term is closed and none is open", () => {
  assert.equal(schoolIsLocked([]), false);
  assert.equal(schoolIsLocked([open]), false);
  assert.equal(schoolIsLocked([closed, open]), false, "a closed 2026 term does not lock an open 2027 term");
  assert.equal(schoolIsLocked([closed]), true);
  assert.equal(schoolIsLocked([closed, prepared]), true, "a prepared term is not open yet");
});
