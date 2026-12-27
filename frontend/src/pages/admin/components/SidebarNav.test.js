import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { SECTIONS, inSection } from "../sections.js";

const source = fs.readFileSync(new URL("./SidebarNav.jsx", import.meta.url), "utf8");
const routes = fs.readFileSync(new URL("../../../routes/AppRoutes.jsx", import.meta.url), "utf8");
const tabs = Object.values(SECTIONS).flatMap((section) => section.tabs.map(([page]) => page));

test("every administrator page is in the menu or on a tab, once", () => {
  for (const page of ["student-access", "academic-rollover", "classes", "discipline", "terms", "archived", "audit-logs"]) assert.ok(source.includes(`["${page}", `), page);
  for (const page of ["publish-results", "students", "parents", "teachers", "administrators", "attendance", "attendance-reports", "subjects", "categories", "teacher-subjects", "class-subjects", "teaching-groups", "grades", "reports", "fees", "sponsorship"]) {
    assert.equal(tabs.filter((tab) => tab === page).length, 1, page);
    assert.ok(routes.includes(`path="/dashboard/admin/${page}"`), page);
  }
});
test("each section has a menu link, lit on all its tabs", () => {
  for (const [name, section] of Object.entries(SECTIONS)) {
    assert.match(source, new RegExp(`\\["${section.tabs[0][0]}", "[^"]+", \\w+, "${name}"\\]`));
    assert.ok(routes.includes(`<AdminSection name="${name}" />`), name);
    for (const [page] of section.tabs) assert.ok(inSection(name, `/dashboard/admin/${page}/7`));
  }
});
test("the rollover link stays behind its switch", () => assert.match(source, /ROLLOVER_ENABLED \? \[\["academic-rollover"/));
