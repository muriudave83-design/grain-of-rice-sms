import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { db, login, pupil, register, request, schoolClass, start, stop, user } from "./portalAcceptance.support";

let admin: any, teacher: any, parent: any, room: any, me: any, card: any;
const token: Record<string, string> = {};

/** Reads the words printed in a PDF made by the server. */
function pdfText(buffer: Buffer) {
  let text = "";
  for (let at = buffer.indexOf("stream\n"); at >= 0; at = buffer.indexOf("stream\n", at + 7)) {
    let content = "";
    try { content = inflateSync(buffer.subarray(at + 7, buffer.indexOf("endstream", at))).toString("latin1"); } catch { continue; }
    for (const [, parts] of content.matchAll(/\[([^\]]*)\] TJ/g)) {
      text += [...parts.matchAll(/<([0-9a-f]*)>/gi)].map(([, hex]) => Buffer.from(hex, "hex").toString("latin1")).join("") + "\n";
    }
  }
  return text;
}
const views = async () => ({
  pdf: pdfText((await request(`/api/report-cards/${card.id}/pdf`, token.me)).buffer),
  pupil: (await request(`/api/student-portal/report-cards/${room.term.id}`, token.me)).data,
  parent: (await request(`/api/report-cards/student/${me.id}/term/${room.term.id}`, token.parent)).data,
  // These two fill the printed class report cards.
  teacher: (await request(`/api/teacher/report/${room.class.id}?termId=${room.term.id}`, token.teacher)).data.find((entry: any) => entry.studentId === me.id),
  admin: (await request(`/api/admin/reports/classes/${room.class.id}/terms/${room.term.id}`, token.admin)).data.reports.find((entry: any) => entry.studentId === me.id),
});

before(async () => {
  await start();
  [admin, teacher, parent] = [await user("Word Admin", "ADMIN"), await user("Word Teacher", "TEACHER"), await user("Word Parent", "PARENT")];
  room = await schoolClass("Wording", teacher.id, ["Mathematics"]);
  me = await pupil("Word", room.class.id, true);
  await db.parent.create({ data: { name: "Synthetic Word Parent", userId: parent.id, students: { create: { studentId: me.id } } } });
  card = await db.reportCard.create({ data: { studentId: me.id, classId: room.class.id, termId: room.term.id, total: 70, average: 70, status: "PUBLISHED", publishedAt: new Date(), subjects: { create: { subjectId: room.subjects[0].id, total: 70, average: 70 } } } });
  for (const [name, person] of Object.entries({ me: me.account, parent, teacher, admin })) token[name] = await login(person.email);
});
after(stop);

async function expectNotFinalized(state: string) {
  const seen = await views();
  assert.match(seen.pdf, /Attendance not yet finalized/);
  assert.doesNotMatch(seen.pdf, /Present:|Absent:|Late:/);
  for (const view of [seen.pupil, seen.parent, seen.teacher, seen.admin]) assert.equal(view.attendanceState, state);
}

test("16a. with no registers at all, every report card says attendance is not yet finalized", () => expectNotFinalized("NO_DATA"));

test("16b. with only unsubmitted registers it still says so, even when they say absent", async () => {
  await register(room.class.id, teacher.id, "2026-09-07", "DRAFT", [[me.id, "MORNING", "ABSENT"], [me.id, "AFTERNOON", "ABSENT"]]);
  await expectNotFinalized("DRAFT_ONLY");
});

test("16c. once a full day is submitted the real figures print", async () => {
  await register(room.class.id, teacher.id, "2026-09-08", "SUBMITTED", [[me.id, "MORNING", "PRESENT"], [me.id, "AFTERNOON", "PRESENT"]]);
  const seen = await views();
  assert.match(seen.pdf, /Present: 1\nAbsent: 0\nLate: 0/);
  assert.doesNotMatch(seen.pdf, /not yet finalized/);
  for (const view of [seen.pupil, seen.parent]) assert.deepEqual([view.attendanceState, view.attendancePresent, view.attendanceAbsent, view.attendanceLate], ["FINALIZED", 1, 0, 0]);
  for (const view of [seen.teacher, seen.admin]) assert.deepEqual([view.attendanceState, view.present, view.absent, view.late], ["FINALIZED", 1, 0, 0]);
});
