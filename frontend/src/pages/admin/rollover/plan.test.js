import assert from "node:assert/strict";
import test from "node:test";
import { dateNotes, longDate, planFor, rolloverSteps, shortDate, tally, unusualChoices } from "./plan.js";

const up = (destinationClassId) => ({ action: "PROMOTE", destinationClassId });
const classes = [
  { id: 1, name: "Grade 7", pupils: 3, suggestion: up(2) },
  { id: 2, name: "Grade 8", pupils: 2, suggestion: up(3) },
  { id: 3, name: "Grade 9", pupils: 4, suggestion: { action: "GRADUATE", destinationClassId: null } },
  { id: 4, name: "Baby class", pupils: 0, suggestion: { action: "UNCLEAR", destinationClassId: null } },
];
const usual = { 1: up(2), 2: up(3), 3: { action: "GRADUATE", destinationClassId: null }, 4: { action: "", destinationClassId: null } };

test("dates are written with the month as a word, whatever the computer uses", () => {
  assert.match(longDate("2027-01-05T00:00:00.000Z"), /^Tuesday 5 January 2027$/);
  assert.equal(shortDate("2027-04-02"), "2 Apr 2027");
  assert.equal(longDate(""), "");
});

test("a swapped day and month is pointed out, and good dates are not", () => {
  const good = [{ name: "Term 1", startDate: "2027-01-05", endDate: "2027-04-02" }, { name: "Term 2", startDate: "2027-04-26", endDate: "2027-07-30" }, { name: "Term 3", startDate: "", endDate: "" }];
  assert.deepEqual(dateNotes(good, "2027"), []);
  assert.match(dateNotes([{ name: "Term 1", startDate: "2027-05-01", endDate: "2027-04-02" }], "2027")[0], /ends before it starts/);
  assert.match(dateNotes([{ name: "Term 1", startDate: "2027-01-05", endDate: "2027-02-04" }], "2027")[0], /only 30 days long.*swapped/);
  assert.match(dateNotes([{ name: "Term 1", startDate: "2027-01-05", endDate: "2027-10-04" }], "2027")[0], /39 weeks long/);
  assert.match(dateNotes([{ name: "Term 1", startDate: "2026-01-05", endDate: "2027-04-02" }], "2027")[0], /not inside 2027/);
  assert.match(dateNotes([{ name: "Term 1", startDate: "2027-01-05", endDate: "" }], "2027")[0], /needs a start date and an end date/);
  assert.match(dateNotes([good[0], { name: "Term 2", startDate: "2027-03-26", endDate: "2027-07-30" }], "2027")[0], /starts before Term 1 ends/);
});

test("a pupil's own decision wins over the class, and an empty class choice holds", () => {
  const pupils = [{ id: 10, classId: 1 }, { id: 11, classId: 1 }, { id: 12, classId: 3 }, { id: 13, classId: 4 }, { id: 14, classId: null }];
  assert.equal(planFor(pupils[0], usual, { 10: { action: "REPEAT" } }), "REPEAT");
  assert.equal(planFor(pupils[0], { 1: up(null) }, {}), "HOLD");
  assert.deepEqual(tally(pupils, usual, { 10: { action: "REPEAT" } }), { PROMOTE: 1, REPEAT: 1, GRADUATE: 1, LEAVE: 0, HOLD: 2 });
});

test("the usual choices raise nothing, and slips are named", () => {
  assert.deepEqual(unusualChoices(classes, usual), []);
  assert.deepEqual(unusualChoices(classes, { ...usual, 1: up(3) }), ["Grade 7 goes to Grade 9. The usual next class is Grade 8.", "Grade 7 and Grade 8 both go to Grade 9."]);
  assert.deepEqual(unusualChoices(classes, { ...usual, 2: { action: "GRADUATE" } }), ["Everyone in Grade 8 graduates, although it is not the last grade."]);
  assert.deepEqual(unusualChoices(classes, { ...usual, 3: up(1) }), ["Grade 9 is the last grade, but it goes to Grade 7."]);
  assert.deepEqual(unusualChoices(classes, { ...usual, 2: { action: "" } }), ["Grade 8 has no next class yet, so its 2 pupils will be held."]);
});

test("the steps follow the rollover from start to finish", () => {
  const term = (counts) => ({ academicYear: "2027", name: "Term 1", prepared: 0, open: 0, closed: 0, ...counts });
  const states = (input) => rolloverSteps({ from: "2026", to: "2027", terms: [], finished: [], moved: false, previewing: false, ...input }).map((step) => step.state).join(" ");
  assert.equal(states({}), "now later later later later");
  assert.equal(states({ terms: [term({ prepared: 3 })] }), "done now later later later");
  assert.equal(states({ terms: [term({ prepared: 3 })], previewing: true }), "done done now later later");
  assert.equal(states({ terms: [term({ prepared: 3 })], moved: true }), "done done done now later");
  assert.equal(states({ terms: [term({ open: 3 })], moved: true }), "done done done done now");
  assert.equal(states({ terms: [term({ open: 3 })], moved: true, finished: [{ academicYear: "2026" }] }), "done done done done done");
});
