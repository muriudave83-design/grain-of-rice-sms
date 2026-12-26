import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const source = fs.readFileSync(new URL("./AdminDashboardPage.jsx", import.meta.url), "utf8");

test("each source loads independently and school totals never depend on a term", () => {
  assert.match(source, /Promise\.allSettled/);
  for (const endpoint of ["/students", "/admin/users", "/admin/classes", "/fees", "/terms", "/discipline"]) assert.ok(source.includes(`"${endpoint}"`));
  assert.doesNotMatch(source, /termId=/);
  assert.match(source, /Not available/);
});
test("the overview only reads: it cannot change, close or lock anything", () => {
  assert.doesNotMatch(source, /apiClient\.(post|put|patch|delete)/);
});
test("the overview shows totals, never pupil names", () => {
  assert.doesNotMatch(source, /firstName|lastName|admissionNo/);
});
