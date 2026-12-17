/** Who may change a register, marks and transcripts. Made-up people only, in a disposable local database. */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { assignment, db, login, pupil, register, request, schoolClass, score, start, stop, user } from "./portalAcceptance.support";

type Status = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";
let current: any, former: any, outsider: any, admin: any, officer: any, parent: any;
let room: any, other: any, math: any, formerGrant: any, currentGrant: any, laterTerm: any;
let ana: any, ben: any, stranger: any, leaver: any, draft: any, otherDraft: any, oldWork: any, newWork: any, assessment: any;
const token: Record<string, string> = {};

const save = (who: string, sessionId: number, records: unknown) => request(`/api/attendance/sessions/${sessionId}/records`, token[who], { records });
const statusOf = async (sessionId: number, studentId: number) =>
  (await db.attendanceEntry.findUnique({ where: { attendanceSessionId_studentId_period: { attendanceSessionId: sessionId, studentId, period: "MORNING" } } }))?.status;

/** Every record a teacher could touch, so that a refused change can be shown to have changed nothing. */
const everything = async () => JSON.stringify(await Promise.all([
  db.attendanceSession.findMany({ orderBy: { id: "asc" } }), db.attendanceEntry.findMany({ orderBy: { id: "asc" } }),
  db.assignment.findMany({ orderBy: { id: "asc" } }), db.score.findMany({ orderBy: [{ studentId: "asc" }, { assignmentId: "asc" }] }),
  db.assessment.findMany({ orderBy: { id: "asc" } }), db.assessmentScore.findMany({ orderBy: { id: "asc" } }),
  db.grade.findMany({ orderBy: { id: "asc" } }), db.reportComment.findMany({ orderBy: { id: "asc" } }),
  db.reportCard.findMany({ orderBy: { id: "asc" } }), db.discipline.findMany({ orderBy: { id: "asc" } }),
  db.transcript.findMany({ orderBy: { id: "asc" }, include: { entries: true } }), db.gradeContributionScope.findMany({ orderBy: { id: "asc" } }),
  db.teacherSubject.findMany({ orderBy: { id: "asc" } }), db.parentContactLog.findMany({ orderBy: { id: "asc" } }),
]));

before(async () => {
  await start();
  [admin, officer, current, former, outsider, parent] = [
    await user("Perm Admin", "ADMIN"), await user("Perm Officer", "ATTENDANCE_OFFICER"), await user("Perm Current", "TEACHER"),
    await user("Perm Former", "TEACHER"), await user("Perm Outsider", "TEACHER"), await user("Perm Parent", "PARENT"),
  ];
  // The former teacher set and marked the work, then was replaced.
  room = await schoolClass("Perm Room", former.id, ["Mathematics"]);
  other = await schoolClass("Perm Other", outsider.id, ["Mathematics"]);
  math = room.subjects[0]; formerGrant = math.grant;
  [ana, ben, stranger, leaver] = [await pupil("PermAna", room.class.id, true), await pupil("PermBen", room.class.id), await pupil("PermStranger", other.class.id), await pupil("PermLeaver", room.class.id)];
  await db.parent.create({ data: { name: "Synthetic Perm Parent", userId: parent.id, students: { create: { studentId: ana.id } } } });
  oldWork = await assignment(formerGrant.id, room.term.id, "Old test", 100, { gradeContributionStatus: "INCLUDED" });
  await score(ana.id, oldWork.id, 80); await score(ben.id, oldWork.id, 60); await score(leaver.id, oldWork.id, 50);
  assessment = await db.assessment.create({ data: { title: "Old assessment", subjectId: math.id, classId: room.class.id, termId: room.term.id, date: new Date("2026-09-15"), weight: 1, maxScore: 100, type: "TEST" } });
  await db.teacherSubject.update({ where: { id: formerGrant.id }, data: { isActive: false } });
  currentGrant = await db.teacherSubject.create({ data: { classId: room.class.id, subjectId: math.id, teacherId: current.id } });
  newWork = await assignment(currentGrant.id, room.term.id, "New test", 100, { gradeContributionStatus: "INCLUDED" });
  // A term that started after the former teacher left.
  laterTerm = await db.term.create({ data: { classId: room.class.id, name: "Term 4", academicYear: "2026", startDate: new Date("2026-12-19"), endDate: new Date("2026-12-31") } });
  // The former teacher opened this register themself, which must not keep it open to them.
  draft = await register(room.class.id, former.id, "2026-10-05", "DRAFT", [[ana.id, "MORNING", "PRESENT"], [ben.id, "MORNING", "PRESENT"], [leaver.id, "MORNING", "PRESENT"]], room.term.id);
  otherDraft = await register(other.class.id, outsider.id, "2026-10-05", "DRAFT", [[stranger.id, "MORNING", "PRESENT"]], other.term.id);
  for (const [name, person] of Object.entries({ admin, officer, current, former, outsider, parent, pupil: ana.account })) token[name] = await login(person.email);
});
after(stop);

test("a teacher now teaching the class changes its unsubmitted register", async () => {
  assert.equal((await save("current", draft.id, [{ studentId: ana.id, status: "ABSENT" }, { studentId: ben.id, status: "LATE" }])).status, 200);
  assert.deepEqual([await statusOf(draft.id, ana.id), await statusOf(draft.id, ben.id)], ["ABSENT", "LATE"]);
  const marked = await request("/api/attendance/mark", token.current, { studentId: ana.id, classId: room.class.id, status: "PRESENT", period: "MORNING", date: "2026-10-05" });
  assert.equal(marked.status, 200); assert.equal(await statusOf(draft.id, ana.id), "PRESENT");
});

test("no other teacher, administrator page visitor, pupil or parent changes that register", async () => {
  const seen = await everything();
  for (const who of ["outsider", "former", "pupil", "parent", "admin"]) {
    const result = await save(who, draft.id, [{ studentId: ana.id, status: "ABSENT" }]);
    assert.equal(result.status, 403, `${who}: ${JSON.stringify(result.data)}`);
  }
  assert.equal((await request(`/api/attendance/sessions/${draft.id}/records`, undefined, { records: [{ studentId: ana.id, status: "ABSENT" }] })).status, 401);
  // An empty list must not be answered as if it had been saved.
  assert.equal((await save("outsider", draft.id, [])).status, 403);
  assert.equal((await save("current", otherDraft.id, [{ studentId: stranger.id, status: "ABSENT" }])).status, 403, "teaching one class does not open another");
  const date = "2026-10-05", classId = room.class.id;
  for (const who of ["outsider", "former"]) for (const [path, body] of [
    ["/api/attendance/mark", { studentId: ana.id, classId, status: "ABSENT", period: "MORNING", date }],
    ["/api/attendance/mark-all", { classId, period: "MORNING", date }],
    [`/api/attendance/class/${classId}/start-afternoon`, { date }],
    ["/api/attendance/sessions", { classId, date: "2026-10-06" }],
    [`/api/attendance/sessions/${draft.id}/submit`, {}],
  ] as Array<[string, unknown]>) assert.equal((await request(path, token[who], body)).status, 403, `${who} ${path}`);
  assert.equal(await everything(), seen);
});

test("a teacher without the class cannot look up its register or list its pupils", async () => {
  const today = await register(room.class.id, current.id, new Date().toISOString(), "DRAFT", [], null);
  for (const path of [`/api/attendance/sessions/today/${room.class.id}`, `/api/classes/${room.class.id}/students`]) {
    for (const who of ["outsider", "former", "pupil", "parent"]) assert.equal((await request(path, token[who])).status, 403, `${who} ${path}`);
    for (const who of ["current", "officer", "admin"]) assert.equal((await request(path, token[who])).status, 200, `${who} ${path}`);
  }
  // This register belongs to no term. The class's teacher can still open it and sees the pupils to mark.
  const opened = await request(`/api/attendance/sessions/${today.id}`, token.current);
  assert.deepEqual([opened.status, opened.data.canEdit, opened.data.students.some((student: any) => student.id === ana.id)], [200, true, true]);
  for (const who of ["former", "outsider"]) assert.equal((await request(`/api/attendance/sessions/${today.id}`, token[who])).status, 403);
});

test("the class and the pupils must both match, and a refused list saves nothing at all", async () => {
  const seen = await everything();
  for (const [records, status] of [
    [[{ studentId: ana.id, status: "ABSENT" }, { studentId: stranger.id, status: "ABSENT" }], 400],
    [[{ studentId: ana.id, status: "ABSENT" }, { studentId: ben.id, status: "AWAY" }], 400],
    [[{ studentId: "x", status: "ABSENT" }], 400], [[], 400], [[{ studentId: ana.id, status: "ABSENT" }, { studentId: ana.id, status: "LATE" }], 400], ["nothing", 400], [undefined, 400], [[null], 400],
  ] as Array<[unknown, number]>) assert.equal((await save("current", draft.id, records)).status, status, JSON.stringify(records));
  assert.equal((await save("current", 999999999, [])).status, 404);
  assert.equal((await save("current", Number.NaN, [])).status, 400);
  assert.equal(await everything(), seen);
  // A pupil already on the register stays correctable after moving to another class.
  await db.student.update({ where: { id: leaver.id }, data: { classId: other.class.id } });
  assert.equal((await save("current", draft.id, [{ studentId: leaver.id, status: "EXCUSED" }])).status, 200);
  assert.equal(await statusOf(draft.id, leaver.id), "EXCUSED");
});

test("the attendance officer keeps access, and an archived class is closed to its teacher", async () => {
  assert.equal((await save("officer", otherDraft.id, [{ studentId: stranger.id, status: "LATE" }])).status, 200);
  assert.equal(await statusOf(otherDraft.id, stranger.id), "LATE");
  await db.class.update({ where: { id: other.class.id }, data: { isArchived: true } });
  assert.equal((await save("outsider", otherDraft.id, [{ studentId: stranger.id, status: "ABSENT" }])).status, 403);
  await db.class.update({ where: { id: other.class.id }, data: { isArchived: false } });
  assert.equal((await save("outsider", otherDraft.id, [{ studentId: stranger.id, status: "PRESENT" }])).status, 200);
});

test("a submitted register is closed, also when it is submitted during a save", async () => {
  const day = await register(room.class.id, current.id, "2026-10-07", "DRAFT", [[ana.id, "MORNING", "PRESENT"]], room.term.id);
  const results = await Promise.all([
    request(`/api/attendance/sessions/${day.id}/submit`, token.current, {}),
    ...(["ABSENT", "LATE", "EXCUSED"] as Status[]).map((status) => save("current", day.id, [{ studentId: ana.id, status }])),
    request("/api/attendance/mark", token.current, { studentId: ana.id, classId: room.class.id, status: "LATE", period: "MORNING", date: "2026-10-07" }),
    request("/api/attendance/mark-all", token.current, { classId: room.class.id, period: "MORNING", date: "2026-10-07" }),
  ]);
  assert.equal(results[0].status, 200);
  for (const result of results.slice(1)) assert.ok([200, 409].includes(result.status), String(result.status));
  const final = await statusOf(day.id, ana.id);
  for (const who of ["current", "officer"]) assert.equal((await save(who, day.id, [{ studentId: ana.id, status: final === "LATE" ? "ABSENT" : "LATE" }])).status, 409);
  assert.equal(await statusOf(day.id, ana.id), final);
});

test("final grades exist, so only the teaching assignment decides who creates transcripts", async () => {
  for (const [student, total] of [[ana, 80], [ben, 60], [leaver, 50]]) await db.grade.create({ data: { studentId: student.id, subjectId: math.id, termId: room.term.id, total, average: total / 100 } });
  const body = { classId: room.class.id, termId: room.term.id };
  for (const who of ["former", "outsider", "admin", "pupil", "parent", "officer"]) {
    const refused = await request("/api/teacher/transcript/generate", token[who], body);
    assert.equal(refused.status, 403, `${who}: ${JSON.stringify(refused.data)}`);
  }
  assert.equal(await db.transcript.count({ where: { classId: room.class.id } }), 0);
  const made = await request("/api/teacher/transcript/generate", token.current, body);
  assert.deepEqual([made.status, made.data.generated, made.data.existing], [200, 3, 0], JSON.stringify(made.data));
  const again = await request("/api/teacher/transcript/generate", token.current, body);
  assert.deepEqual([again.status, again.data.generated, again.data.existing], [200, 0, 3]);
  assert.equal((await request("/api/teacher/transcript/generate", token.current, { classId: room.class.id, termId: other.term.id })).status, 400);
  assert.equal(await db.transcript.count({ where: { termId: other.term.id } }), 0);
  const entry = await db.transcript.findFirstOrThrow({ where: { studentId: ana.id, termId: room.term.id }, include: { entries: true } });
  assert.equal(entry.entries[0].finalGrade, 80);
});

const formerReads = () => [
  ["gradebook", `/api/teacher/gradebook/${formerGrant.id}?termId=${room.term.id}`],
  ["pupil list", `/api/teacher/class/${room.class.id}/students?termId=${room.term.id}`],
  ["class reports", `/api/teacher/report/${room.class.id}?termId=${room.term.id}`],
  ["final grades", `/api/teacher/final-grades/${room.class.id}?termId=${room.term.id}`],
  ["report cards", `/api/report-cards/teacher/${room.class.id}/${room.term.id}`],
  ["register", `/api/attendance/sessions/${draft.id}`],
];

test("a former teacher still views the term they taught, with existing transcripts", async () => {
  const seen = await everything();
  const pages: Record<string, any> = {};
  for (const [name, path] of formerReads()) { const result = await request(path, token.former); assert.equal(result.status, 200, `${name}: ${JSON.stringify(result.data)}`); pages[name] = result.data; }
  assert.equal(pages.register.canEdit, false);
  // The website reaches those pages through these three addresses.
  const terms = await request(`/api/teacher/terms/${room.class.id}`, token.former);
  assert.deepEqual(terms.data.map((item: any) => [item.id, item.readOnly]), [[room.term.id, true]]);
  const classes = async (who: string) => (await request("/api/teacher/classes", token[who])).data.find((item: any) => item.id === room.class.id)?.isCurrent;
  assert.deepEqual([await classes("former"), await classes("current"), await classes("outsider")], [false, true, undefined]);
  const closed = await request(`/api/teacher/gradebook/${formerGrant.id}`, token.former);
  assert.deepEqual([closed.status, closed.data.class.id, closed.data.class.students, closed.data.assignments], [200, room.class.id, [], []]);
  for (const list of [pages.gradebook.class.students, pages.register.students]) assert.deepEqual(Object.keys(list[0]).sort(), ["admissionNo", "classId", "firstName", "id", "lastName"], "no health notes or other personal details");
  for (const subject of pages["class reports"].flatMap((report: any) => report.subjects)) assert.notEqual(subject.canEditComment, true);
  assert.equal(pages.gradebook.assignments.find((item: any) => item.id === oldWork.id).scores.length, 3);
  assert.ok(pages["pupil list"].some((student: any) => student.id === ana.id));
  assert.ok(pages.register.entries.length >= 2);
  const transcripts = await request(`/api/students/${ana.id}/transcript`, token.former);
  assert.equal(transcripts.status, 200); assert.equal(transcripts.data.length, 1); assert.equal(transcripts.data[0].termId, room.term.id);
  assert.equal(await everything(), seen, "viewing changes nothing");
});

test("viewing stops at the terms that teacher taught", async () => {
  for (const path of [
    `/api/teacher/gradebook/${formerGrant.id}?termId=${laterTerm.id}`, `/api/teacher/class/${room.class.id}/students?termId=${laterTerm.id}`,
    `/api/teacher/report/${room.class.id}?termId=${laterTerm.id}`, `/api/teacher/class/${room.class.id}/students`, `/api/attendance/sessions/today/${room.class.id}`, `/api/report-cards/teacher/${room.class.id}/${laterTerm.id}`,
  ]) { const result = await request(path, token.former); assert.ok([403, 404].includes(result.status), `${path} ${result.status}`); }
  for (const [name, path] of formerReads()) { const result = await request(path, token.outsider); assert.ok([403, 404].includes(result.status), `outsider ${name} ${result.status}`); }
  assert.equal((await request(`/api/teacher/terms/${room.class.id}`, token.outsider)).status, 403);
  assert.equal((await request(`/api/teacher/terms/${room.class.id}`, token.current)).data.length, 2);
  const transcripts = await request(`/api/students/${ana.id}/transcript`, token.outsider);
  assert.ok(transcripts.status === 403 || (transcripts.status === 200 && transcripts.data.length === 0));
});

test("a former teacher changes nothing: registers, marks, assignments, comments, grades, notes or transcripts", async () => {
  const classId = room.class.id, termId = room.term.id, mark = { studentId: ana.id, assignmentId: oldWork.id, score: 1, expectedScore: 80 };
  const day = await register(classId, former.id, "2026-10-08", "DRAFT", [[ana.id, "MORNING", "PRESENT"]], termId);
  const attempts: Array<[string, string, unknown]> = [
    ["POST", `/api/attendance/sessions/${day.id}/records`, { records: [{ studentId: ana.id, status: "ABSENT" }] }],
    ["POST", `/api/attendance/sessions/${day.id}/submit`, {}],
    ["POST", "/api/attendance/sessions", { classId, date: "2026-10-09" }],
    ["POST", "/api/attendance/mark", { studentId: ana.id, classId, status: "ABSENT", period: "MORNING", date: "2026-10-08" }],
    ["POST", "/api/attendance/mark-all", { classId, period: "MORNING", date: "2026-10-08" }],
    ["POST", `/api/attendance/class/${classId}/start-afternoon`, { date: "2026-10-08" }],
    ["POST", "/api/teacher/score", mark],
    ["POST", "/api/teacher/score/bulk", { updates: [mark] }],
    ["POST", "/api/teacher/assignment", { title: "New", type: "TEST", teacherSubjectId: formerGrant.id, termId }],
    ["POST", `/api/teacher/class/${classId}/assignment`, { title: "New", type: "TEST", teacherSubjectId: formerGrant.id, termId }],
    ["PUT", `/api/teacher/assignment/${oldWork.id}`, { title: "Renamed" }],
    ["PATCH", `/api/teacher/assignment/${oldWork.id}/max-points`, { maxPoints: 50, expectedMaxPoints: 100 }],
    ["PUT", "/api/teacher/assignment/reorder", { assignments: [{ id: oldWork.id, position: 9 }] }],
    ["PUT", `/api/teacher/assignment/${oldWork.id}/lock`, { isLocked: true }],
    ["DELETE", `/api/teacher/assignment/${oldWork.id}`, { confirmation: "DELETE PUBLISHED ASSIGNMENT" }],
    ["POST", "/api/teacher/report/comment", { studentId: ana.id, teacherSubjectId: formerGrant.id, termId, comment: "Changed", expectedUpdatedAt: null }],
    ["POST", "/api/reports/report-comment", { studentId: ana.id, teacherSubjectId: formerGrant.id, termId, comment: "Changed", expectedUpdatedAt: null }],
    ["POST", `/api/teacher/final-grades/${classId}/publish`, { termId }],
    ["POST", `/api/report-cards/teacher/${classId}/${termId}/publish`, {}],
    ["POST", "/api/teacher/transcript/generate", { classId, termId }],
    ["POST", "/api/teacher/discipline", { studentId: ana.id, termId, type: "Late", incidentAt: "2026-10-08" }],
    ["POST", `/api/assessments/${assessment.id}/scores`, { scores: [{ studentId: ana.id, score: 1 }] }],
    ["POST", `/api/assessments/${assessment.id}/submit`, {}],
    ["PATCH", `/api/assessments/${assessment.id}/submit`, {}],
    ["DELETE", `/api/assessments/${assessment.id}`, {}],
    ["POST", "/api/assessments", { title: "New", classId, subjectId: math.id, termId, maxScore: 10, weight: 1, type: "TEST", date: "2026-10-08" }],
    ["POST", "/api/gradebook/score", { assessmentId: assessment.id, studentId: ana.id, score: 1 }],
    ["POST", `/api/teacher-assignments/teacher/class/${classId}/assignment`, { title: "New", type: "TEST", maxScore: 10, subjectId: math.id, termId }],
    ["POST", `/api/teacher-assignments/teacher/student/${ana.id}/assignment`, { title: "New", type: "TEST", maxScore: 10, subjectId: math.id, termId }],
    ["PUT", "/api/teacher-assignments/teacher/score", { studentId: ana.id, assessmentId: assessment.id, score: 1 }],
  ];
  // Transcripts now exist for the open term, so remove one: creating it again must be refused, not merely skipped.
  const gone = await db.transcript.findFirstOrThrow({ where: { studentId: ben.id, termId } });
  await db.transcriptEntry.deleteMany({ where: { transcriptId: gone.id } }); await db.transcript.delete({ where: { id: gone.id } });
  for (const state of ["open", "closed"]) {
    await db.term.update({ where: { id: termId }, data: { isLocked: state === "closed", isActive: state === "open" } });
    const seen = await everything();
    for (const who of ["former", "outsider"]) for (const [method, path, body] of attempts) {
      const result = await request(path, token[who], body, method);
      // These two older addresses answer 200 with a message or a count of rejected rows; the unchanged records below are the proof.
      const reportsInBody = path.endsWith("/score/bulk") || path.includes("/teacher/student/");
      if (!reportsInBody) assert.ok(result.status >= 400 && result.status < 500, `${state} ${who} ${method} ${path}: ${result.status} ${JSON.stringify(result.data).slice(0, 160)}`);
      if (path.endsWith("/score/bulk") && result.status === 200) assert.equal(result.data.updated, 0);
      assert.equal(await everything(), seen, `${state} ${who} ${method} ${path} changed a record`);
    }
  }
  await db.term.update({ where: { id: termId }, data: { isLocked: false, isActive: true } });
});

test("the current teacher still enters marks and comments", async () => {
  await db.grade.deleteMany({ where: { termId: room.term.id } });
  const marked = await request("/api/teacher/score", token.current, { studentId: ana.id, assignmentId: newWork.id, score: 70, expectedScore: null });
  assert.equal(marked.status, 200, JSON.stringify(marked.data));
  const comment = await request("/api/teacher/report/comment", token.current, { studentId: ana.id, teacherSubjectId: currentGrant.id, termId: room.term.id, comment: "Steady work.", expectedUpdatedAt: null });
  assert.equal(comment.status, 200, JSON.stringify(comment.data));
  assert.equal((await request(`/api/teacher/report/${room.class.id}?termId=${room.term.id}`, token.current)).status, 200);
});

test("administrators keep attendance control; pupils and parents see only what they are allowed to", async () => {
  const marked = await request("/api/admin/attendance/mark", token.admin, { studentId: ana.id, classId: room.class.id, status: "ABSENT", period: "MORNING", date: "2026-10-05" });
  assert.equal(marked.status, 200, JSON.stringify(marked.data)); assert.equal(await statusOf(draft.id, ana.id), "ABSENT");
  assert.equal((await request(`/api/attendance/sessions/${draft.id}`, token.admin)).status, 200);
  assert.equal((await request(`/api/admin/reports/classes/${room.class.id}/terms/${room.term.id}`, token.admin)).status, 200);
  assert.equal((await request(`/api/students/${ana.id}/transcript`, token.admin)).data.length, 1);
  assert.equal((await request(`/api/student-portal/grades?termId=${room.term.id}`, token.pupil)).status, 200);
  assert.equal((await request("/api/attendance/parent", token.parent)).status, 200);
  for (const who of ["pupil", "parent"]) for (const path of [`/api/attendance/sessions/${draft.id}`, `/api/teacher/class/${room.class.id}/students`, `/api/admin/reports/classes/${room.class.id}/terms/${room.term.id}`, `/api/students/${ben.id}/transcript`]) {
    assert.equal((await request(path, token[who])).status, 403, `${who} ${path}`);
  }
});
