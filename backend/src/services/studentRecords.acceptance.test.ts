import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { assignment, db, login, pupil, register, request, schoolClass, score, start, stop, suffix, user } from "./portalAcceptance.support";

let admin: any, teacher: any, room: any, mate: any, me: any, empty: any, math: any, english: any, cat: any, exam: any, essay: any;
const token: Record<string, string> = {};
const marks = async (who: string, termId = room.term.id) => (await request(`/api/student-portal/grades?termId=${termId}`, token[who])).data;
const attendance = async (who: string, termId = room.term.id) => (await request(`/api/student-portal/attendance?termId=${termId}`, token[who])).data;
const subject = (data: any, id: number) => data.subjects.find((entry: any) => entry.subjectId === id);

before(async () => {
  await start();
  [admin, teacher] = [await user("Rec Admin", "ADMIN"), await user("Rec Teacher", "TEACHER")];
  room = await schoolClass("Records", teacher.id, ["Mathematics", "English"]);
  [math, english] = room.subjects;
  [me, mate, empty] = [await pupil("RecMe", room.class.id, true), await pupil("RecMate", room.class.id, true), await pupil("RecEmpty", room.class.id, true)];
  for (const [name, person] of Object.entries({ me: me.account, mate: mate.account, empty: empty.account, admin, teacher })) token[name] = await login(person.email);
  cat = await assignment(math.grant.id, room.term.id, "CAT 1", 20);
  exam = await assignment(math.grant.id, room.term.id, "Exam", 80);
  essay = await assignment(english.grant.id, room.term.id, "Essay", 50);
});
after(stop);

test("8. a pupil with nothing recorded opens every page", async () => {
  const bare = await schoolClass("Bare", teacher.id, [], { isActive: false });
  const alone = await pupil("RecAlone", bare.class.id, true, false);
  token.alone = await login(alone.account!.email);
  const overview = await request("/api/student-portal/overview", token.alone);
  assert.equal(overview.status, 200);
  assert.deepEqual([overview.data.terms, overview.data.subjects, overview.data.reportCards], [[], [], []]);
  assert.deepEqual((await request("/api/student-portal/report-cards", token.alone)).data, []);

  const listed = await request("/api/student-portal/overview", token.empty);
  assert.deepEqual(listed.data.terms.map((term: any) => [term.id, term.reportCard]), [[room.term.id, "NOT_YET_PUBLISHED"]]);
  const grades = await marks("empty");
  assert.equal(grades.subjects.length, 2);
  for (const entry of grades.subjects) {
    assert.deepEqual([entry.gradeStatus, entry.grade, entry.gradePercentage], ["NOT_YET_PUBLISHED", null, null]);
    for (const item of entry.assignments) assert.deepEqual([item.status, item.marks, item.percentage], ["MISSING", null, null]);
  }
  assert.deepEqual(await attendance("empty"), { termId: room.term.id, sessions: [], confirmed: null, notYetConfirmed: 0, beingChecked: 0 });

  const noClass = await db.student.update({ where: { id: alone.id }, data: { classId: null } });
  assert.equal(noClass.classId, null);
  assert.equal((await request("/api/student-portal/overview", token.alone)).status, 200);
});

test("9 and 12. a saved mark shows at once as provisional; no mark is missing, never zero", async () => {
  assert.equal(subject(await marks("me"), math.id).assignments[0].status, "MISSING");
  await score(me.id, cat.id, 15, 20);
  const mine = subject(await marks("me"), math.id);
  assert.deepEqual(mine.assignments.map((item: any) => [item.title, item.status, item.marks, item.maximum]), [["CAT 1", "PROVISIONAL", 15, 20], ["Exam", "MISSING", null, 80]]);
  assert.equal(mine.gradeStatus, "NOT_YET_PUBLISHED"); assert.equal(mine.gradePercentage, null);
  assert.equal(subject(await marks("mate"), math.id).assignments[0].status, "MISSING", "a classmate's page does not change");
  await score(mate.id, cat.id, 0, 20);
  const zero = subject(await marks("mate"), math.id).assignments[0];
  assert.deepEqual([zero.status, zero.marks, zero.percentage], ["PROVISIONAL", 0, 0], "a real zero is shown as a zero");
});

test("10a and 11. published marks say so; a later change makes them provisional and the grade is being reviewed", async () => {
  await score(me.id, exam.id, 65, 80);
  await db.grade.create({ data: { studentId: me.id, subjectId: math.id, termId: room.term.id, total: 80, average: 0.8 } });
  let mine = subject(await marks("me"), math.id);
  assert.deepEqual([mine.gradeStatus, mine.gradePercentage, mine.grade], ["PUBLISHED", 80, "B-"]);
  assert.deepEqual(mine.assignments.map((item: any) => item.status), ["PUBLISHED", "PUBLISHED"]);
  assert.equal(subject(await marks("me"), english.id).gradeStatus, "NOT_YET_PUBLISHED");
  await score(me.id, exam.id, 40, 80);
  mine = subject(await marks("me"), math.id);
  assert.deepEqual([mine.gradeStatus, mine.gradePercentage, mine.grade], ["BEING_REVIEWED", null, null]);
  assert.deepEqual(mine.assignments.map((item: any) => [item.status, item.marks]), [["PROVISIONAL", 15], ["PROVISIONAL", 40]]);
  await score(me.id, exam.id, 65, 80);
});

test("an approved correction stays published even though it differs from the marks", async () => {
  await score(mate.id, exam.id, 40, 80);
  await db.grade.create({ data: { studentId: mate.id, subjectId: math.id, termId: room.term.id, total: 55, average: 0.55 } });
  assert.equal(subject(await marks("mate"), math.id).gradeStatus, "BEING_REVIEWED");
  await db.auditLog.create({ data: { actorUserId: String(admin.id), actorRole: "ADMIN", action: "REPORT_CARDS_PUBLISHED", entityType: "Grade", entityId: "synthetic", metadata: { reason: "Administrator-approved final report-card correction", authorizedBy: "Ammy", authorizedAt: "2026-10-23", studentId: mate.id, subjectId: math.id, termId: room.term.id, approvedScore: 55 } } });
  const corrected = subject(await marks("mate"), math.id);
  assert.deepEqual([corrected.gradeStatus, corrected.gradePercentage], ["PUBLISHED", 55]);
});

test("13, 14 and 15. sessions are listed apart; unconfirmed, conflicting and missing records are never absences", async () => {
  const other = await user("Rec Second", "TEACHER");
  const id = me.id, classId = room.class.id;
  await register(classId, teacher.id, "2026-09-07", "SUBMITTED", [[id, "MORNING", "PRESENT"], [id, "AFTERNOON", "ABSENT"], [mate.id, "MORNING", "ABSENT"]]);
  await register(classId, teacher.id, "2026-09-08", "SUBMITTED", [[id, "MORNING", "LATE"], [id, "AFTERNOON", "PRESENT"]]);
  await register(classId, teacher.id, "2026-09-09", "DRAFT", [[id, "MORNING", "ABSENT"], [id, "AFTERNOON", "ABSENT"]]);
  await register(classId, teacher.id, "2026-09-10", "SUBMITTED", [[id, "MORNING", "ABSENT"], [id, "AFTERNOON", "ABSENT"]]);
  await register(classId, other.id, "2026-09-10", "SUBMITTED", [[id, "MORNING", "PRESENT"], [id, "AFTERNOON", "ABSENT"]]);
  await register(classId, teacher.id, "2026-09-11", "SUBMITTED", [[mate.id, "MORNING", "PRESENT"]]);
  const data = await attendance("me");
  assert.deepEqual(data.sessions.map((row: any) => [row.date, row.period, row.status, row.state]), [
    ["2026-09-10", "MORNING", null, "BEING_CHECKED"],
    ["2026-09-10", "AFTERNOON", "ABSENT", "CONFIRMED"],
    ["2026-09-09", "MORNING", "ABSENT", "NOT_YET_CONFIRMED"],
    ["2026-09-09", "AFTERNOON", "ABSENT", "NOT_YET_CONFIRMED"],
    ["2026-09-08", "MORNING", "LATE", "CONFIRMED"],
    ["2026-09-08", "AFTERNOON", "PRESENT", "CONFIRMED"],
    ["2026-09-07", "MORNING", "PRESENT", "CONFIRMED"],
    ["2026-09-07", "AFTERNOON", "ABSENT", "CONFIRMED"],
  ]);
  assert.equal(data.confirmed.days, 2, "only the two complete confirmed days count");
  assert.deepEqual([data.notYetConfirmed, data.beingChecked], [2, 1]);
  const before = data.confirmed;
  await db.attendanceEntry.updateMany({ where: { studentId: id, session: { status: "DRAFT" } }, data: { status: "PRESENT" } });
  assert.deepEqual((await attendance("me")).confirmed, before, "an unconfirmed register changes no total");
  assert.ok(!JSON.stringify(data).includes("2026-09-11"), "a day without a record is not listed");
});

test("17. after moving up, 2026 stays open and new classmates' records do not appear", async () => {
  const before = { marks: await marks("me"), attendance: await attendance("me") };
  const next = await schoolClass("Next", teacher.id, ["Science"], { name: "Term 1", academicYear: "2027", startDate: new Date("2027-01-04"), endDate: new Date("2027-04-02"), isActive: true });
  const stranger = await pupil("RecStranger", next.class.id, true);
  const quiz = await assignment(next.subjects[0].grant.id, next.term.id, "Quiz", 10);
  await score(stranger.id, quiz.id, 9, 10);
  await db.studentClassEnrollment.updateMany({ where: { studentId: me.id }, data: { status: "HISTORICAL", endedAt: new Date("2026-12-18") } });
  await db.studentClassEnrollment.create({ data: { studentId: me.id, classId: next.class.id, classNameSnapshot: next.class.name, status: "CURRENT", startedAt: new Date("2027-01-04"), source: "SYNTHETIC" } });
  await db.student.update({ where: { id: me.id }, data: { classId: next.class.id } });
  const overview = (await request("/api/student-portal/overview", token.me)).data;
  assert.deepEqual(overview.terms.map((term: any) => term.id), [next.term.id, room.term.id]);
  assert.deepEqual(await marks("me"), before.marks);
  assert.deepEqual(await attendance("me"), before.attendance);
  const fresh = await marks("me", next.term.id);
  assert.deepEqual(fresh.subjects[0].assignments.map((item: any) => item.status), ["MISSING"]);
  assert.doesNotMatch(JSON.stringify([fresh, overview]), /RecStranger/);
  // The new class also had a term in 2026. This pupil was not in it.
  const older = await db.term.create({ data: { classId: next.class.id, name: "Term 3", academicYear: "2026", startDate: new Date("2026-08-31"), endDate: new Date("2026-12-18") } });
  assert.equal((await request(`/api/student-portal/grades?termId=${older.id}`, token.me)).status, 404);
  assert.equal((await request(`/api/student-portal/attendance?termId=${older.id}`, token.me)).status, 404);
});

test("18. another pupil's number in a request is ignored or refused, and no reply names another pupil", async () => {
  for (const path of ["overview", `grades?termId=${room.term.id}`, `attendance?termId=${room.term.id}`, "report-cards"]) {
    const separator = path.includes("?") ? "&" : "?";
    const own = await request(`/api/student-portal/${path}`, token.empty);
    const probe = await request(`/api/student-portal/${path}${separator}studentId=${me.id}&userId=${me.account.id}`, token.empty);
    assert.equal(probe.status, 200);
    assert.deepEqual(probe.data, own.data);
    assert.ok(!probe.buffer.toString().includes("RecMe"));
    assert.equal(probe.headers.get("cache-control"), "no-store");
    for (const role of ["teacher", "admin"]) assert.equal((await request(`/api/student-portal/${path}`, token[role])).status, 403);
    assert.equal((await request(`/api/student-portal/${path}`)).status, 401);
  }
  const foreign = await schoolClass("Foreign", teacher.id, ["Art"]);
  for (const termId of [foreign.term.id, 999999999]) assert.equal((await request(`/api/student-portal/grades?termId=${termId}`, token.empty)).status, 404);
  for (const value of ["", "abc", "-1", "1.5"]) assert.equal((await request(`/api/student-portal/grades?termId=${value}`, token.empty)).status, 400);
});

test("a published report card is the only one a pupil can open", async () => {
  const card = await db.reportCard.create({ data: { studentId: empty.id, classId: room.class.id, termId: room.term.id, total: 70, average: 70, status: "GENERATED", subjects: { create: { subjectId: math.id, total: 70, average: 70 } } } });
  assert.equal((await request(`/api/student-portal/report-cards/${room.term.id}`, token.empty)).status, 404);
  assert.equal((await request(`/api/report-cards/${card.id}/pdf`, token.empty)).status, 403);
  await db.reportCard.update({ where: { id: card.id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
  assert.equal((await request("/api/student-portal/overview", token.empty)).data.terms[0].reportCard, "PUBLISHED");
  assert.equal((await request(`/api/student-portal/report-cards/${room.term.id}`, token.empty)).data.subjects[0].finalScore, 70);
  assert.equal((await request(`/api/report-cards/${card.id}/pdf`, token.empty)).buffer.subarray(0, 4).toString(), "%PDF");
  assert.equal((await request(`/api/report-cards/${card.id}/pdf`, token.mate)).status, 403);
});

test("reading the portal changes nothing in the database", async () => {
  const count = async () => [await db.score.count(), await db.grade.count(), await db.reportCard.count(), await db.attendanceEntry.count(), await db.studentGradeRelease.count(), await db.auditLog.count()];
  const before = await count();
  for (const who of ["me", "mate", "empty"]) { await marks(who); await attendance(who); await request("/api/student-portal/overview", token[who]); }
  assert.deepEqual(await count(), before);
});
