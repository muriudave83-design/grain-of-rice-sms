import assert from "node:assert/strict";
import test from "node:test";
import { attendanceDay, calculateDashboardFinance, currentSchoolTerm, disciplineByType, presentPupils, pupilsByClass, schoolWeek, wholePercent } from "./adminDashboardMetrics.js";

const term = (over = {}) => ({ name: "Term 3", academicYear: "2026", startDate: "2026-08-26T00:00:00.000Z", endDate: "2026-10-23T00:00:00.000Z", isActive: true, isLocked: false, class: {}, ...over });

test("school-wide fee totals do not depend on terms", () => assert.deepEqual(calculateDashboardFinance([
  { amount: 1000, paid: 250 }, { amount: 500, paid: 500 },
]), { totalFees: 1500, totalPaid: 750, totalOutstanding: 750 }));

test("graduates, leavers and archived pupils are not counted", () => assert.equal(presentPupils([
  {}, { placementStatus: "ENROLLED" }, { placementStatus: "GRADUATED" }, { placementStatus: "LEFT" }, { isArchived: true },
]).length, 2));

test("classes run from pre-primary to the highest grade and keep empty classes", () => assert.deepEqual(
  pupilsByClass([{ id: 4, name: "ART CLUB" }, { id: 1, name: "GRADE 10" }, { id: 2, name: "GRADE 2" }, { id: 3, name: "PP1" }], [{ classId: 1 }, { classId: 1 }, { classId: 3 }]).map(({ name, count }) => [name, count]),
  [["PP1", 1], ["GRADE 2", 0], ["GRADE 10", 2], ["ART CLUB", 0]],
));

test("class terms join into one school term, and an ended term that is still open says so", () => {
  const found = currentSchoolTerm([term(), term({ isLocked: true }), term({ class: { isArchived: true } })], "2026-12-26");
  assert.equal(found.state, "ended");
  assert.equal(found.openClasses, 1);
  assert.equal(found.percent, 100);
});
test("a future term does not replace the term that is running", () => {
  const found = currentSchoolTerm([term({ name: "Term 1", academicYear: "2027", startDate: "2027-01-05", endDate: "2027-04-02" }), term()], "2026-09-25");
  assert.equal(found.name, "Term 3");
  assert.equal(found.state, "running");
  assert.equal(found.daysLeft, 28);
});
test("no terms gives no term", () => assert.equal(currentSchoolTerm([], "2026-12-26"), null));

test("a school week is Monday to Friday, also from a Sunday", () => {
  const week = ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"];
  assert.deepEqual(schoolWeek("2026-10-23"), week);
  assert.deepEqual(schoolWeek("2026-10-25"), week);
});

test("unmarked pupils are never counted as absent and give no rate", () => {
  assert.deepEqual(attendanceDay("2026-10-23", { totalStudents: 203, present: 0, absent: 0 }), { date: "2026-10-23", present: 0, absent: 0, unfinished: 203, marked: 0, rate: null });
  assert.equal(attendanceDay("2026-10-23", { totalStudents: 100, present: 72, absent: 8 }).rate, 90);
  assert.equal(attendanceDay("2026-10-23", { totalStudents: 100, present: 72, absent: 8 }).unfinished, 20);
});

test("discipline counts only the current term and joins the same type", () => {
  const inTerm = { name: "Term 3", academicYear: "2026" };
  assert.deepEqual(disciplineByType([{ type: "Late", term: inTerm }, { type: "late ", term: inTerm }, { type: "Late", term: { name: "Term 2", academicYear: "2026" } }], inTerm), { total: 2, types: [{ label: "Late", count: 2 }] });
});

test("100% is shown only when nobody is absent", () => {
  assert.equal(attendanceDay("2026-10-23", { totalStudents: 203, present: 202, absent: 1 }).rate, 99);
  assert.equal(attendanceDay("2026-10-23", { totalStudents: 203, present: 203, absent: 0 }).rate, 100);
  assert.equal(wholePercent(1, 1000), 1);
  assert.equal(wholePercent(0, 1000), 0);
});
