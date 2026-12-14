import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { hasConfirmedAttendance } from "./reportCardPresentation.js";

/* global process */

const read = (relative) => fs.readFileSync(path.resolve(process.cwd(), relative), "utf8");

test("teacher printable report shows only present, absent, and late", () => {
  const source = read("src/components/report-cards/TeacherReportCardSheet.jsx");
  assert.match(source, /<strong>Present:<\/strong>/);
  assert.match(source, /<strong>Absent:<\/strong>/);
  assert.match(source, /<strong>Late:<\/strong>/);
  assert.doesNotMatch(source, /Attendance Rate|Draft days excluded|Incomplete submitted days|attendanceState/);
  assert.ok(source.indexOf("Present:") < source.indexOf("Absent:") && source.indexOf("Absent:") < source.indexOf("Late:"));
});

test("administrator and parent report cards expose only the three official attendance fields", () => {
  const administrator = read("src/pages/student/StudentReportCardView.jsx");
  const parent = read("src/pages/parent/report-cards/ParentReportCardView.jsx");
  for (const source of [administrator, parent]) {
    assert.match(source, />Present(?::)?</);
    assert.match(source, />Absent(?::)?</);
    assert.match(source, />Late(?::)?</);
    assert.doesNotMatch(source, /Attendance Rate|draft attendance|incomplete submitted|Days Absent/);
    assert.ok(source.indexOf("Present") < source.indexOf("Absent") && source.indexOf("Absent") < source.indexOf("Late"));
  }
});

test("report cards say attendance is not finalized instead of showing zeros", () => {
  for (const attendanceState of ["NO_DATA", "DRAFT_ONLY", "FINALIZED_INCOMPLETE", undefined]) {
    assert.equal(hasConfirmedAttendance({ attendanceState, present: 0, absent: 0, late: 0 }), false);
  }
  for (const attendanceState of ["FINALIZED", "PARTIALLY_FINALIZED"]) assert.equal(hasConfirmedAttendance({ attendanceState }), true);
  assert.equal(hasConfirmedAttendance(null), false);
  for (const page of ["components/report-cards/TeacherReportCardSheet.jsx", "pages/parent/report-cards/ParentReportCardView.jsx", "pages/student/StudentPortal.jsx"]) {
    assert.match(read(`src/${page}`), /hasConfirmedAttendance\((?:student|reportCard|card)\)[\s\S]*ATTENDANCE_NOT_FINALIZED\}/);
  }
  assert.match(read("src/pages/student/StudentReportCardView.jsx"), /!studentData\.attendance\?\.hasCompleteFinalizedDays && [\s\S]*ATTENDANCE_NOT_FINALIZED/);
});

test("student and parent views expose official versus draft attendance state", () => {
  const student = read("src/pages/student/StudentPortal.jsx");
  const parent = read("src/pages/parent/attendance/ParentAttendanceSummary.jsx");
  assert.match(student, /Only registers confirmed by the school are counted/);
  assert.match(student, /A day without a record is not an absence/);
  assert.match(student, /Not yet confirmed/);
  assert.match(student, /Being checked/);
  assert.match(parent, /Draft; excluded from official reports/);
});
