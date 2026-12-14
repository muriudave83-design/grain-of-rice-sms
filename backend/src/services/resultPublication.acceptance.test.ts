import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { assignment, db, login, pupil, request, schoolClass, score, start, stop, user } from "./portalAcceptance.support";

let admin: any, teacher: any, parent: any, room: any, math: any, english: any, cat: any, exam: any, essay: any;
let ana: any, ben: any, cora: any, dan: any;
const token: Record<string, string> = {};
const root = "/api/admin/result-publication";
const at = () => `${root}/${room.class.id}/${room.term.id}`;
const preview = async () => {
  const result = await request(at(), token.admin);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return result.data;
};
const publish = async (fingerprint: unknown, who = "admin") => request(at(), token[who], { fingerprint });
const subject = async (who: string, id: number) => (await request(`/api/student-portal/grades?termId=${room.term.id}`, token[who])).data.subjects.find((entry: any) => entry.subjectId === id);
const state = async () => JSON.stringify([await db.grade.findMany({ orderBy: { id: "asc" } }), await db.reportCard.findMany({ include: { subjects: true }, orderBy: { id: "asc" } }), await db.assignment.findMany({ select: { id: true, isLocked: true }, orderBy: { id: "asc" } }), await db.auditLog.count()]);

before(async () => {
  await start();
  [admin, teacher, parent] = [await user("Pub Admin", "ADMIN"), await user("Pub Teacher", "TEACHER"), await user("Pub Parent", "PARENT")];
  room = await schoolClass("Publish", teacher.id, ["Mathematics", "English"]);
  [math, english] = room.subjects;
  [ana, ben, cora, dan] = [await pupil("PubAna", room.class.id, true), await pupil("PubBen", room.class.id, true), await pupil("PubCora", room.class.id, true), await pupil("PubDan", room.class.id, true)];
  for (const [name, person] of Object.entries({ ana: ana.account, ben: ben.account, cora: cora.account, dan: dan.account, admin, teacher, parent })) token[name] = await login(person.email);
  cat = await assignment(math.grant.id, room.term.id, "CAT", 20);
  exam = await assignment(math.grant.id, room.term.id, "Exam", 80);
  essay = await assignment(english.grant.id, room.term.id, "Essay", 50);
  for (const person of [ana, ben, cora, dan]) { await score(person.id, cat.id, 15, 20); await score(person.id, exam.id, 65, 80); }
  for (const person of [ana, cora, dan]) await score(person.id, essay.id, 40, 50); // Ben has no English mark
  // Cora's mathematics grade is a correction the school approved: 91 instead of the 80 her marks add up to.
  await db.grade.create({ data: { studentId: cora.id, subjectId: math.id, termId: room.term.id, total: 91, average: 0.91 } });
  await db.auditLog.create({ data: { actorUserId: String(admin.id), actorRole: "ADMIN", action: "REPORT_CARDS_PUBLISHED", entityType: "Grade", entityId: "synthetic", metadata: { reason: "Administrator-approved final report-card correction", authorizedBy: "Ammy", authorizedAt: "2026-10-23", studentId: cora.id, subjectId: math.id, termId: room.term.id, approvedScore: 91 } } });
  // Dan's mathematics grade no longer matches the marks and nobody has approved it.
  await db.grade.create({ data: { studentId: dan.id, subjectId: math.id, termId: room.term.id, total: 60, average: 0.6 } });
});
after(stop);

test("19c. only an administrator can preview or publish, and the preview changes nothing", async () => {
  const before = await state();
  for (const [path, body] of [[root], [at()], [at(), { fingerprint: "x" }]] as Array<[string, any?]>) {
    assert.equal((await request(path, undefined, body)).status, 401);
    for (const role of ["ana", "teacher", "parent"]) assert.equal((await request(path, token[role], body)).status, 403);
  }
  const seen = await preview();
  assert.equal(seen.ready, 2);
  const by = new Map(seen.pupils.map((entry: any) => [entry.studentId, entry]));
  assert.equal((by.get(ana.id) as any).status, "READY");
  assert.equal((by.get(cora.id) as any).status, "READY");
  assert.deepEqual([(by.get(ben.id) as any).status, (by.get(ben.id) as any).reasons], ["NOT_READY", [{ subject: english.name, reason: "No mark for Essay" }]]);
  assert.equal((by.get(dan.id) as any).reasons[0].subject, math.name);
  assert.match((by.get(dan.id) as any).reasons[0].reason, /being reviewed/);
  assert.equal(await state(), before);
  assert.ok((await request(root, token.admin)).data.classes.some((entry: any) => entry.id === room.class.id));
});

test("publishing needs the preview the administrator looked at", async () => {
  const before = await state();
  for (const value of [undefined, "", 5]) assert.equal((await publish(value)).status, 400);
  const old = (await preview()).fingerprint;
  await score(ana.id, exam.id, 66, 80);
  const changed = await state();
  assert.equal((await publish(old)).status, 409);
  assert.equal(await state(), changed, "nothing was published");
  await score(ana.id, exam.id, 65, 80);
  assert.equal(await state(), before);
});

test("10. before publishing the grade has no figure; afterwards mark and grade say Published", async () => {
  let mine = await subject("ana", math.id);
  assert.deepEqual([mine.gradeStatus, mine.gradePercentage, mine.assignments[0].status], ["NOT_YET_PUBLISHED", null, "PROVISIONAL"]);
  const results = await Promise.all([1, 2].map(async () => publish((await preview()).fingerprint)));
  assert.deepEqual(results.map((entry) => entry.status).sort(), [200, 409], "two presses at once publish once");
  mine = await subject("ana", math.id);
  assert.deepEqual([mine.gradeStatus, mine.gradePercentage, mine.assignments.map((item: any) => item.status)], ["PUBLISHED", 80, ["PUBLISHED", "PUBLISHED"]]);
  const card = await request(`/api/student-portal/report-cards/${room.term.id}`, token.ana);
  assert.deepEqual(card.data.subjects.map((entry: any) => entry.finalScore).sort(), [80, 80]);
});

test("20. the incomplete pupil is named and left out, and the approved correction is unchanged", async () => {
  const grades = await db.grade.findMany({ where: { termId: room.term.id }, select: { studentId: true, subjectId: true, total: true } });
  const total = (person: any, id: number) => grades.find((grade) => grade.studentId === person.id && grade.subjectId === id)?.total;
  assert.equal(total(cora, math.id), 91);
  assert.equal(total(dan, math.id), 60);
  assert.equal(grades.filter((grade) => grade.studentId === ben.id).length, 0);
  assert.equal(grades.length, 5);
  const cards = await db.reportCard.findMany({ where: { termId: room.term.id }, select: { studentId: true, status: true, publishedAt: true } });
  assert.deepEqual(cards.map((card) => card.studentId).sort(), [ana.id, cora.id].sort());
  assert.ok(cards.every((card) => card.status === "PUBLISHED" && card.publishedAt));
  assert.deepEqual((await subject("cora", math.id)).gradePercentage, 91);
  assert.equal((await request(`/api/student-portal/report-cards/${room.term.id}`, token.ben)).status, 404);
  assert.equal((await subject("ben", math.id)).assignments[0].status, "PROVISIONAL");
  const audit = await db.auditLog.findMany({ where: { entityType: "ResultPublication", entityId: `${room.class.id}:${room.term.id}` } });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actorUserId, String(admin.id));
  assert.deepEqual([(audit[0].metadata as any).publishedStudentIds.sort(), (audit[0].metadata as any).leftOutStudentIds.sort()], [[ana.id, cora.id].sort(), [ben.id, dan.id].sort()]);
});

test("the missing mark can still be entered, and that pupil is then published without touching the others", async () => {
  const locks = await db.assignment.findMany({ where: { id: { in: [cat.id, exam.id, essay.id] } }, select: { id: true, isLocked: true } });
  assert.deepEqual(Object.fromEntries(locks.map((item) => [item.id, item.isLocked])), { [cat.id]: true, [exam.id]: true, [essay.id]: false });
  const before = await db.reportCard.findMany({ where: { termId: room.term.id }, include: { subjects: true }, orderBy: { id: "asc" } });
  await score(ben.id, essay.id, 30, 50);
  const result = await publish((await preview()).fingerprint);
  assert.equal(result.status, 200);
  assert.deepEqual([result.data.published, result.data.leftOut.map((entry: any) => entry.studentId)], [1, [dan.id]]);
  assert.deepEqual((await subject("ben", english.id)).gradePercentage, 60);
  assert.deepEqual(await db.reportCard.findMany({ where: { id: { in: before.map((card) => card.id) } }, include: { subjects: true }, orderBy: { id: "asc" } }), before);
  assert.equal((await publish((await preview()).fingerprint)).status, 409, "nobody is left to publish");
});

test("11. a mark changed after publishing shows as provisional and the published card stays as it was", async () => {
  await score(ana.id, exam.id, 50, 80);
  const mine = await subject("ana", math.id);
  assert.deepEqual([mine.gradeStatus, mine.gradePercentage, mine.assignments[0].status], ["BEING_REVIEWED", null, "PROVISIONAL"]);
  const entry = (await preview()).pupils.find((item: any) => item.studentId === ana.id);
  assert.equal(entry.status, "PUBLISHED");
  assert.match(entry.reasons[0].reason, /being reviewed/);
  await score(ana.id, exam.id, 65, 80);
});

test("subjects under review, shared subjects and uncounted assignments are never guessed", async () => {
  const other = await schoolClass("Guess", teacher.id, ["Science"]);
  const [science] = other.subjects;
  const eve = await pupil("PubEve", other.class.id);
  const first = await assignment(science.grant.id, other.term.id, "Lab", 10);
  await score(eve.id, first.id, 8, 10);
  const address = `${root}/${other.class.id}/${other.term.id}`;
  const look = async () => (await request(address, token.admin)).data.pupils[0];
  assert.equal((await look()).status, "READY");
  const scope = await db.gradeContributionScope.create({ data: { classId: other.class.id, subjectId: science.id, termId: other.term.id, mode: "REVIEWING" } as any });
  assert.match((await look()).reasons[0].reason, /still under review/);
  await db.gradeContributionScope.update({ where: { id: scope.id }, data: { mode: "ACTIVE" } });
  assert.equal((await look()).status, "READY");
  await assignment(science.grant.id, other.term.id, "Practice", 10, { gradeContributionStatus: "EXCLUDED" });
  assert.match((await look()).reasons[0].reason, /cannot be added up/);
  await db.gradeContributionScope.delete({ where: { id: scope.id } });
  const second = await db.teacherSubject.create({ data: { classId: other.class.id, subjectId: science.id, teacherId: (await user("Pub Second", "TEACHER")).id } });
  await assignment(second.id, other.term.id, "Second teacher's test", 10);
  assert.match((await look()).reasons[0].reason, /More than one teacher/);
});

test("a closed term, another class's term and a bad address are refused", async () => {
  const closed = await schoolClass("Closed", teacher.id, ["Art"], { isLocked: true });
  assert.equal((await request(`${root}/${closed.class.id}/${closed.term.id}`, token.admin)).status, 409);
  assert.equal((await request(`${root}/${closed.class.id}/${closed.term.id}`, token.admin, { fingerprint: "x" })).status, 409);
  assert.equal((await request(`${root}/${room.class.id}/${closed.term.id}`, token.admin)).status, 404);
  assert.equal((await request(`${root}/abc/1`, token.admin)).status, 400);
});

test("an archived pupil is not published", async () => {
  const gone = await pupil("PubGone", room.class.id);
  for (const item of [cat, exam, essay]) await score(gone.id, item.id, 10);
  await db.student.update({ where: { id: gone.id }, data: { isArchived: true } });
  assert.ok((await preview()).pupils.every((entry: any) => entry.studentId !== gone.id));
});
