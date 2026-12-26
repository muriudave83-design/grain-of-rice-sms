import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const source = fs.readFileSync(new URL("./SidebarNav.jsx", import.meta.url), "utf8");
const academics = source.match(/title: "Academics"([\s\S]*?)title: "Finance/)?.[1] || "";

test("Academics navigation includes the administrator gradebook route", () => {
  assert.match(academics, /\["grades", "Grades", \w+\]/);
  assert.equal((source.match(/"grades"/g) || []).length, 1);
});
test("the menu keeps every administrator page", () => {
  for (const page of ["student-access", "publish-results", "academic-rollover", "users", "students", "parents", "teachers", "classes", "attendance", "attendance-reports", "archived", "subjects", "categories", "teacher-subjects", "class-subjects", "terms", "teaching-groups", "grades", "reports", "fees", "sponsorship", "discipline"]) {
    assert.ok(source.includes(`["${page}", `), page);
  }
});
test("the rollover link stays behind its switch", () => assert.match(source, /ROLLOVER_ENABLED \? \[\["academic-rollover"/));
