/** Academic-year rollover and the separation of 2026 from 2027. Made-up pupils only, in a fresh disposable local database. */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { assignment, db, login, request, score, staffPassword, start, stop, suffix, user } from "./portalAcceptance.support";
import { executeRollover } from "./academicRollover.service";
import { historicalTeacherAllowed, resolveHistoricalTerm } from "./historicalEnrollment.service";
import { loadStudentTerms } from "./studentRecords.service";
import { pupilsInClassYear, registerYear, schoolIsLocked, termState } from "./yearEnrollment.service";

const BULK = 48; // extra pupils in each of the four classes, so the move is the size of a real school
const root = "/api/admin/academic-rollover";
const token: Record<string, string> = {};
const room: Record<string, any> = {};
const pupil: Record<string, any> = {};
const term27: Record<string, any> = {};
let admin: any, otherAdmin: any, teacher: any, maths: any, music: any, catFour: any, examFive: any, examNine: any, group: any, songs: any, plan: any;

const post = (path: string, body: any, who = "admin") => request(path, token[who], body);
const ok = (result: any) => { assert.ok(result.status < 300, `${result.status} ${JSON.stringify(result.data).slice(0, 400)}`); return result.data; };
const is = (result: any, status: number, text?: RegExp) => { assert.equal(result.status, status, JSON.stringify(result.data).slice(0, 400)); if (text) assert.match(result.data.message ?? result.data.error, text); return result.data; };
const ids = (list: any[]) => list.map((entry) => entry.studentId ?? entry.id).sort((a, b) => a - b);
const has = (list: any[], person: any) => ids(list).includes(person.id);
const makePreview = async (custom: any = plan, commandId: string = randomUUID()) => ok(await post(`${root}/preview`, { commandId, plan: custom }));
const confirmOf = (op: any, extra: any = {}) => ({ previewHash: op.previewHash, confirmation: op.preview.confirmation, acknowledged: { moving: op.preview.moving, graduating: op.preview.counts.GRADUATE, held: op.preview.counts.HOLD }, ...extra });
const rowOf = (op: any, person: any) => op.preview.rows.find((row: any) => row.studentId === person.id);

/** Every academic record of 2026. Enrollments are compared separately, because closing one is the point of the move. */
async function history() {
  const term = { academicYear: "2026" };
  const order = { orderBy: { id: "asc" as const } };
  const data = [
    await db.assignment.findMany({ where: { term }, ...order }),
    await db.score.findMany({ where: { assignment: { term } }, ...order }),
    await db.grade.findMany({ where: { term }, ...order }),
    await db.reportCard.findMany({ where: { term }, include: { subjects: { orderBy: { id: "asc" } } }, ...order }),
    await db.attendanceSession.findMany({ where: { date: { lt: new Date("2027-01-01") } }, include: { entries: { orderBy: { id: "asc" } } }, ...order }),
    await db.combinedAssignment.findMany({ where: { period: { academicYear: "2026" } }, include: { children: true }, ...order }),
    await db.term.findMany({ where: term, ...order }),
  ];
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
const placementState = async () => JSON.stringify([
  await db.student.findMany({ select: { id: true, classId: true, placementStatus: true }, orderBy: { id: "asc" } }),
  await db.studentClassEnrollment.findMany({ orderBy: { id: "asc" } }),
  await db.academicTeachingAssignment.findMany({ orderBy: { id: "asc" } }),
]);

async function addPupil(name: string, schoolClass: any, extra: any = {}) {
  const account = extra.login ? await user(`roll ${name}`, "STUDENT") : null;
  const student = await db.student.create({ data: { firstName: "Synthetic", lastName: name, admissionNo: `Y-${name}-${suffix}`, classId: schoolClass.id, userId: account?.id } });
  const enrolledIn = extra.enrolledIn ?? schoolClass;
  await db.studentClassEnrollment.create({ data: { studentId: student.id, classId: enrolledIn.id, classNameSnapshot: enrolledIn.name, status: "CURRENT", academicYear: extra.year ?? null, startedAt: extra.year ? new Date("2026-01-05") : null, source: "SYNTHETIC" } });
  pupil[name] = { ...student, account };
}

before(async () => {
  await start();
  process.env.ACADEMIC_ROLLOVER_ENABLED = "true";
  assert.equal(await db.class.count(), 0, "Use a fresh database");
  admin = await user("Year Admin", "ADMIN");
  otherAdmin = await user("Second Admin", "ADMIN");
  teacher = await user("Year Teacher", "TEACHER");
  maths = await db.subject.create({ data: { name: "Mathematics" } });
  music = await db.subject.create({ data: { name: "Music" } });
  for (const name of ["Grade 4", "Grade 5", "Grade 8", "Grade 9"]) {
    const created = await db.class.create({ data: { name } });
    const term = await db.term.create({ data: { classId: created.id, name: "Term 3", academicYear: "2026", startDate: new Date("2026-08-31"), endDate: new Date("2026-12-18") } });
    const subjects: any = {};
    for (const subject of [maths, music]) {
      const classSubject = await db.classSubject.create({ data: { classId: created.id, subjectId: subject.id } });
      subjects[subject.name] = { classSubject, grant: await db.teacherSubject.create({ data: { classId: created.id, subjectId: subject.id, teacherId: teacher.id } }) };
    }
    room[name.replace("Grade ", "g")] = { ...created, term, ...subjects };
  }
  for (const name of ["Ana", "Ben", "Cora", "Dan", "Eve"]) await addPupil(name, room.g4, { login: name === "Ana" });
  for (const name of ["Fay", "Gus"]) await addPupil(name, room.g5, { year: "2026" });
  await addPupil("Hal", room.g8);
  await addPupil("Ida", room.g9, { login: true });
  await addPupil("Kip", room.g5, { enrolledIn: room.g4 }); // the two class records disagree
  for (const key of ["g4", "g5", "g8", "g9"]) for (let index = 0; index < BULK; index++) {
    await db.student.create({ data: { firstName: "Synthetic", lastName: `Bulk ${key} ${index}`, admissionNo: `B-${key}-${index}-${suffix}`, classId: room[key].id, classEnrollments: { create: { classId: room[key].id, classNameSnapshot: room[key].name, status: "CURRENT", source: "SYNTHETIC" } } } });
  }
  catFour = await assignment(room.g4.Mathematics.grant.id, room.g4.term.id, "CAT", 50);
  examFive = await assignment(room.g5.Mathematics.grant.id, room.g5.term.id, "Exam", 100);
  examNine = await assignment(room.g9.Mathematics.grant.id, room.g9.term.id, "Exam", 100);
  for (const name of ["Ana", "Dan", "Eve"]) await score(pupil[name].id, catFour.id, 40, 50); // Ben has no mark. Cora has no record at all.
  for (const name of ["Fay", "Gus", "Kip"]) await score(pupil[name].id, examFive.id, 60);
  await score(pupil.Ida.id, examNine.id, 88);
  // Ana and Ida have published 2026 report cards. Nobody else has one.
  for (const [person, schoolClass, total] of [[pupil.Ana, room.g4, 80], [pupil.Ida, room.g9, 88]] as any[]) {
    await db.grade.create({ data: { studentId: person.id, subjectId: maths.id, termId: schoolClass.term.id, total, average: total / 100 } });
    await db.reportCard.create({ data: { studentId: person.id, termId: schoolClass.term.id, classId: schoolClass.id, total, average: total, status: "PUBLISHED", publishedAt: new Date(), subjects: { create: { subjectId: maths.id, total, average: total } } } });
  }
  // One register a class. Only Grade 8 submitted it.
  for (const key of ["g4", "g5", "g8", "g9"]) {
    const list = await db.student.findMany({ where: { classId: room[key].id, NOT: { id: pupil.Cora.id } }, select: { id: true } });
    await db.attendanceSession.create({ data: { classId: room[key].id, teacherId: teacher.id, termId: room[key].term.id, date: new Date("2026-12-08T09:00:00Z"), status: key === "g8" ? "SUBMITTED" : "DRAFT", entries: { create: list.map((entry) => ({ studentId: entry.id, period: "MORNING" as const, status: "PRESENT" as const })) } } });
  }
  for (const [name, person] of Object.entries({ admin, otherAdmin, teacher, ana: pupil.Ana.account, ida: pupil.Ida.account })) token[name] = await login((person as any).email, staffPassword);
  group = ok(await post("/api/admin/teaching-groups", { name: "Music 4 and 5", periodName: "Term 3", academicYear: "2026", lanes: ["g4", "g5"].map((key) => ({ classSubjectId: room[key].Music.classSubject.id, termId: room[key].term.id, assignmentOwnerTeacherSubjectId: room[key].Music.grant.id })) }));
  songs = ok(await post(`/api/teacher/teaching-groups/${group.id}/assignments`, { periodId: group.periods[0].id, requestKey: "songs-2026", title: "Songs", maxPoints: 20 }, "teacher"));
  plan = {
    sourceYear: "2026", destinationYear: "2027",
    classes: [
      { sourceClassId: room.g4.id, action: "PROMOTE", destinationClassId: room.g5.id },
      { sourceClassId: room.g5.id, action: "PROMOTE", destinationClassId: room.g8.id },
      { sourceClassId: room.g8.id, action: "PROMOTE", destinationClassId: room.g9.id },
      { sourceClassId: room.g9.id, action: "GRADUATE" },
    ],
    decisions: [
      { studentId: pupil.Dan.id, action: "REPEAT", destinationClassId: room.g4.id, reason: "Agreed with the parent" },
      { studentId: pupil.Eve.id, action: "LEAVE", reason: "Moving to another school" },
    ],
  };
});
after(stop);

const terms27 = [{ name: "Term 1", startDate: "2027-01-05", endDate: "2027-04-02" }, { name: "Term 2", startDate: "2027-04-26", endDate: "2027-07-30" }];

test("A1. only an administrator can use any part of it, and nothing works while it is switched off", async () => {
  const calls: Array<[string, any?]> = [["options"], ["history"], ["year/preview", {}], ["year/prepare", {}], ["term/open", {}], ["term/close", {}], ["place", {}], ["draft", {}], ["repeat", {}], ["year/finish/preview", {}], ["year/finish", {}], ["preview", {}], ["x/execute", {}]];
  for (const [path, body] of calls) {
    assert.equal((await request(`${root}/${path}`, undefined, body)).status, 401);
    for (const who of ["teacher", "ana"]) assert.equal((await request(`${root}/${path}`, token[who], body)).status, 403);
  }
  process.env.ACADEMIC_ROLLOVER_ENABLED = "false";
  for (const [path, body] of calls) is(await request(`${root}/${path}`, token.admin, body), 403, /switched off/);
  process.env.ACADEMIC_ROLLOVER_ENABLED = "true";
});

test("A2. suggestions: next grade, last grade graduates, and a missing next grade is left for the administrator", async () => {
  const options = ok(await request(`${root}/options`, token.admin));
  assert.deepEqual([options.currentYear, options.nextYear], ["2026", "2027"]);
  const of = (key: string) => options.classes.find((entry: any) => entry.id === room[key].id).suggestion;
  assert.deepEqual([of("g4").action, of("g4").destinationClassId], ["PROMOTE", room.g5.id]);
  assert.equal(of("g5").action, "UNCLEAR");
  assert.equal(of("g9").action, "GRADUATE");
});

test("A3. 2027 cannot be started by the older buttons while pupils are still in 2026", async () => {
  const before = await db.term.count();
  const body = { name: "Term 1", academicYear: "2027", startDate: "2027-01-05", endDate: "2027-04-02" };
  is(await post("/api/terms", { ...body, classId: room.g4.id }), 409, /Pupils are still in 2026/);
  for (const confirmation of ["START TERM 1", "START NEW TERM 1"]) assert.ok((await post("/api/terms/start-new-term", { ...body, confirmation })).status >= 400);
  is(await post("/api/terms/start-new-term/preview", body), 409, /Pupils are still in 2026/);
  assert.equal(await db.term.count(), before);
});

test("A3b. released but switched off, a new year starts and takes registers the way it always has", async () => {
  const body = { name: "Term 1", academicYear: "2027", startDate: "2027-01-05", endDate: "2027-04-02" };
  const january = () => registerYear(db, room.g4.id, new Date("2027-01-12T09:00:00Z"));
  await assert.rejects(january(), /after pupils move into 2027/);
  process.env.ACADEMIC_ROLLOVER_ENABLED = "false";
  try {
    ok(await post("/api/terms/start-new-term/preview", body));
    const made = ok(await post("/api/terms", { ...body, classId: room.g4.id }));
    await db.term.delete({ where: { id: made.id ?? made.term.id } });
    assert.equal(await january(), "2027");
    assert.equal((await pupilsInClassYear(db, room.g4.id, "2027")).length, (await pupilsInClassYear(db, room.g4.id, "2026")).length);
  } finally { process.env.ACADEMIC_ROLLOVER_ENABLED = "true"; }
});

test("A4. preparing the year creates terms that are not open, repeats safely, and refuses overlaps", async () => {
  const before = await history();
  const prepare = (terms: any[], academicYear = "2027", confirmation = `PREPARE ${academicYear}`) => post(`${root}/year/prepare`, { academicYear, terms, confirmation });
  const seen = ok(await post(`${root}/year/preview`, { academicYear: "2027", terms: terms27 }));
  assert.equal(seen.create.length, 8);
  assert.equal(await db.term.count({ where: { academicYear: "2027" } }), 0);
  is(await prepare(terms27, "2027", "yes"), 400, /PREPARE 2027/);
  is(await prepare([{ name: "Term 1", startDate: "2028-01-05", endDate: "2028-04-02" }], "2028"), 409, /2027 first/);
  const results = await Promise.all([1, 2].map(() => prepare(terms27)));
  assert.ok(results.some((result) => result.status === 200), JSON.stringify(results.map((result) => result.data)));
  const again = ok(await prepare(terms27));
  assert.deepEqual([again.created, again.unchanged, again.combinedPeriods], [0, 8, 0]);
  const made = await db.term.findMany({ where: { academicYear: "2027" } });
  assert.equal(made.length, 8);
  assert.ok(made.every((term) => !term.isActive && !term.isLocked));
  for (const key of ["g4", "g5", "g8", "g9"]) term27[key] = made.find((term) => term.name === "Term 1" && term.classId === room[key].id);
  assert.equal(ok(await prepare([terms27[0], { ...terms27[1], endDate: "2027-07-29" }])).changed, 4);
  is(await prepare([{ name: "Term 3", startDate: "2027-06-01", endDate: "2027-11-01" }]), 409, /overlaps Term 2/);
  assert.equal(await history(), before);
});

test("A5. a prepared term is hidden from teachers and refuses all work", async () => {
  const listed = ok(await request(`/api/teacher/terms/${room.g4.id}`, token.teacher));
  assert.ok(!JSON.stringify(listed).includes("2027"), JSON.stringify(listed));
  is(await post("/api/teacher/assignment", { title: "Early", teacherSubjectId: room.g4.Mathematics.grant.id, termId: term27.g4.id, maxPoints: 10, type: "TEST" }, "teacher"), 409, /not open/);
  assert.equal((await post("/api/attendance/mark", { studentId: pupil.Ana.id, classId: room.g4.id, status: "PRESENT", period: "MORNING", date: "2027-01-11" }, "teacher")).status, 409);
  is(await post(`${root}/term/open`, { academicYear: "2027", name: "Term 1", confirmation: "OPEN TERM 1 2027" }), 409, /Move pupils into 2027/);
  is(await request(`/api/terms/${term27.g4.id}`, token.admin, { isLocked: true }, "PUT"), 409, /not been opened/);
  assert.equal(await db.attendanceSession.count({ where: { date: { gte: new Date("2027-01-01") } } }), 0);
});

test("C1. unfinished marks, registers and report cards are reminders and block nobody", async () => {
  const before = [await history(), await placementState()];
  const op = await makePreview();
  assert.deepEqual(op.preview.errors, []);
  assert.equal(op.preview.unfinished.openTerms, 4);
  assert.equal(op.preview.unfinished.unsubmittedRegisters, 3);
  assert.ok(op.preview.unfinished.missingMarks > 0 && op.preview.unfinished.pupilsWithoutPublishedCard > 0);
  assert.ok(op.preview.reminders.length >= 4);
  assert.equal(rowOf(op, pupil.Ben).action, "PROMOTE"); // no mark for the CAT
  assert.match(rowOf(op, pupil.Ben).notes.join(), /missing/);
  assert.deepEqual([await history(), await placementState()], before, "a preview changes nothing");
});

test("C2. only pupils who are themselves unclear are held, each with a reason", async () => {
  const op = await makePreview();
  assert.deepEqual(ids(op.preview.rows.filter((row: any) => row.action === "HOLD")), ids([pupil.Cora, pupil.Kip]));
  assert.match(rowOf(op, pupil.Cora).reason, /still at the school/);
  assert.match(rowOf(op, pupil.Kip).reason, /do not agree/);
  const total = 10 + BULK * 4;
  assert.equal(op.preview.total, total);
  assert.deepEqual(op.preview.counts, { PROMOTE: total - 4 - (BULK + 1), REPEAT: 1, GRADUATE: BULK + 1, LEAVE: 1, HOLD: 2 });
  const incoming = Object.fromEntries(op.preview.destinations.map((entry: any) => [entry.className, entry.incoming]));
  assert.deepEqual(incoming, { "Grade 4": 1, "Grade 5": BULK + 2, "Grade 8": BULK + 2, "Grade 9": BULK + 1 });
});

test("C3. the administrator can change one pupil, and an unusual choice needs a reason", async () => {
  const withDecision = (decision: any) => makePreview({ ...plan, decisions: [...plan.decisions, decision] });
  const ana = pupil.Ana.id;
  assert.equal(rowOf(await withDecision({ studentId: pupil.Cora.id, action: "PROMOTE", destinationClassId: room.g5.id }), pupil.Cora).action, "PROMOTE");
  assert.equal(rowOf(await withDecision({ studentId: ana, action: "HOLD" }), pupil.Ana).action, "HOLD");
  assert.match(rowOf(await withDecision({ studentId: ana, action: "PROMOTE", destinationClassId: room.g8.id }), pupil.Ana).reason, /Give a reason/);
  assert.equal(rowOf(await withDecision({ studentId: ana, action: "PROMOTE", destinationClassId: room.g8.id, reason: "Placed by assessment" }), pupil.Ana).action, "PROMOTE");
  assert.match(rowOf(await withDecision({ studentId: ana, action: "PROMOTE", destinationClassId: room.g4.id }), pupil.Ana).reason, /repeat/);
  assert.equal(rowOf(await withDecision({ studentId: pupil.Kip.id, action: "PROMOTE", destinationClassId: room.g8.id, reason: "x" }), pupil.Kip).action, "HOLD");
  is(await post(`${root}/preview`, { commandId: randomUUID(), plan: { ...plan, decisions: [{ studentId: pupil.Dan.id, action: "REPEAT", destinationClassId: room.g4.id }] } }), 400, /reason/);
  const withoutNine = await makePreview({ ...plan, classes: plan.classes.filter((entry: any) => entry.sourceClassId !== room.g9.id) });
  assert.equal(rowOf(withoutNine, pupil.Ida).action, "HOLD"); // nobody graduates unless it was chosen
});

test("C4. choices are kept on the server, and two administrators cannot overwrite each other", async () => {
  const save = (body: any, who = "admin") => post(`${root}/draft`, { sourceYear: "2026", ...body }, who);
  const mine = { choices: { [room.g4.id]: { action: "PROMOTE", destinationClassId: room.g5.id } }, decisions: { [pupil.Dan.id]: { action: "REPEAT", destinationClassId: room.g4.id, reason: "Agreed with the parent" } } };
  assert.equal(ok(await save({ revision: null, plan: mine })).revision, 1);
  assert.equal(ok(await save({ revision: 1, plan: mine })).revision, 2);
  is(await save({ revision: 1, plan: { choices: {}, decisions: {} } }, "otherAdmin"), 409, /Synthetic Year Admin changed these choices/);
  is(await save({ revision: null, plan: { choices: {}, decisions: {} } }, "otherAdmin"), 409);
  is(await save({ revision: 2, plan: { choices: [], decisions: null } }), 400);
  is(await save({ sourceYear: "2025", revision: null, plan: mine }), 409, /no longer working in 2025/);
  const kept = ok(await request(`${root}/options`, token.otherAdmin)).draft;
  assert.deepEqual([kept.plan, kept.revision, kept.savedBy.name], [mine, 2, "Synthetic Year Admin"]);
  const moved = await makePreview({ ...plan, decisions: [{ studentId: pupil.Dan.id, action: "REPEAT", destinationClassId: room.g5.id, reason: "x" }] });
  assert.match(rowOf(moved, pupil.Dan).reason, /not this pupil's present grade/);
});

test("D1. confirming needs the right preview, the typed words, the right numbers and the same administrator", async () => {
  const before = await placementState();
  const op = await makePreview();
  const run = (body: any, who = "admin") => post(`${root}/${op.id}/execute`, body, who);
  is(await run(confirmOf(op, { previewHash: "other" })), 409);
  is(await run(confirmOf(op, { confirmation: "rollover 2026 to 2027" })), 400, /ROLLOVER 2026 TO 2027/);
  is(await run(confirmOf(op, { acknowledged: undefined })), 409, /numbers/);
  is(await run(confirmOf(op, { acknowledged: { ...confirmOf(op).acknowledged, held: 0 } })), 409, /numbers/);
  is(await run(confirmOf(op), "otherAdmin"), 403);
  is(await post(`${root}/${randomUUID()}/execute`, confirmOf(op)), 404);
  is(await post(`${root}/preview`, { commandId: op.id, plan: { ...plan, decisions: [] } }), 409);
  assert.equal((await makePreview(plan, op.id)).previewHash, op.previewHash, "the same request returns the same preview");
  assert.equal(await placementState(), before);
});

test("D2. a failure at any step undoes everything", async () => {
  const op = await makePreview();
  const before = [await placementState(), await history()];
  for (const failAtStep of [1, 2, 3, 4, 5, 8]) {
    await assert.rejects(executeRollover(db, admin.id, op.id, confirmOf(op), { failAtStep }), /Injected/);
    assert.deepEqual([await placementState(), await history()], before, `step ${failAtStep}`);
  }
});

test("D3. moving a pupil after the preview stops the old preview", async () => {
  const op = await makePreview();
  const before = await placementState();
  await db.student.update({ where: { id: pupil.Hal.id }, data: { classId: room.g4.id } });
  is(await post(`${root}/${op.id}/execute`, confirmOf(op)), 409, /changed since this preview/);
  await db.student.update({ where: { id: pupil.Hal.id }, data: { classId: room.g8.id } });
  assert.equal(await placementState(), before);
});

test("D4/E1. the move runs once when confirmed several times at once, after a late mark, and 2026 records do not change", async () => {
  const op = await makePreview();
  const late = await makePreview();
  await score(pupil.Gus.id, examFive.id, 62); // a mark saved after the preview does not spoil it
  const recordsBefore = await history();
  const enrollmentsBefore = await db.studentClassEnrollment.findMany({ orderBy: { id: "asc" } });
  const started = Date.now();
  const results = await Promise.all([op, op, op, late].map((entry) => post(`${root}/${entry.id}/execute`, confirmOf(entry))));
  console.log(`MEASURED ${op.preview.total} pupils, four confirmations at once: ${Date.now() - started} ms; statuses ${results.map((result) => result.status)}`);
  assert.ok(results.some((result) => result.status === 200), JSON.stringify(results.map((result) => result.data)).slice(0, 500));
  for (const result of results) assert.ok([200, 409].includes(result.status), JSON.stringify(result.data));
  assert.equal(await db.academicRollover.count({ where: { status: "COMPLETED" } }), 1);
  const completed = await db.academicRollover.findFirstOrThrow({ where: { status: "COMPLETED" } });
  const [winner, loser] = completed.id === op.id ? [op, late] : [late, op];
  assert.equal(ok(await post(`${root}/${winner.id}/execute`, confirmOf(winner))).status, "COMPLETED", "repeating returns the first result");
  is(await post(`${root}/${loser.id}/execute`, confirmOf(loser)), 409, /already moved/);
  assert.match((await makePreview()).preview.errors.join(), /already moved/);
  assert.equal(await db.studentClassEnrollment.count({ where: { academicYear: "2027" } }), op.preview.moving - op.preview.counts.GRADUATE - op.preview.counts.LEAVE);
  const current = await db.studentClassEnrollment.groupBy({ by: ["studentId"], where: { status: "CURRENT" }, _count: { _all: true } });
  assert.ok(current.every((entry) => entry._count._all === 1));
  const recordsAfter = await history();
  console.log(`MEASURED 2026 records fingerprint before ${recordsBefore.slice(0, 16)} after ${recordsAfter.slice(0, 16)}`);
  assert.equal(recordsAfter, recordsBefore);
  for (const old of enrollmentsBefore) {
    const now = await db.studentClassEnrollment.findUniqueOrThrow({ where: { id: old.id } });
    assert.deepEqual([now.studentId, now.classId, now.classNameSnapshot, now.source, now.startedAt, now.createdAt], [old.studentId, old.classId, old.classNameSnapshot, old.source, old.startedAt, old.createdAt]);
    if (old.studentId !== pupil.Kip.id) assert.equal(now.academicYear, "2026");
  }
  assert.equal((await db.studentClassEnrollment.findFirstOrThrow({ where: { studentId: pupil.Kip.id } })).academicYear, null, "no year is invented for a pupil whose records disagree");
});

test("D5. each pupil is where the preview said", async () => {
  const of = (person: any) => db.student.findUniqueOrThrow({ where: { id: person.id }, include: { classEnrollments: { orderBy: { id: "asc" } } } });
  const [ana, dan, ida, eve, cora] = [await of(pupil.Ana), await of(pupil.Dan), await of(pupil.Ida), await of(pupil.Eve), await of(pupil.Cora)];
  assert.equal(ana.classId, room.g5.id);
  assert.deepEqual(ana.classEnrollments.map((entry) => [entry.classId, entry.academicYear, entry.status]), [[room.g4.id, "2026", "HISTORICAL"], [room.g5.id, "2027", "CURRENT"]]);
  assert.deepEqual([dan.classId, dan.classEnrollments.length], [room.g4.id, 2]);
  assert.deepEqual([ida.classId, ida.placementStatus, ida.classEnrollments.map((entry) => entry.status)], [null, "GRADUATED", ["HISTORICAL"]]);
  assert.deepEqual([eve.classId, eve.placementStatus], [null, "LEFT"]);
  assert.deepEqual([cora.classId, cora.placementStatus, cora.classEnrollments.map((entry) => [entry.academicYear, entry.status])], [room.g4.id, "ENROLLED", [["2026", "CURRENT"]]]);
});

test("E2. pupils, including graduates, still sign in and see their 2026 results and class", async () => {
  for (const [person, schoolClass, total] of [[pupil.Ana, room.g4, 80], [pupil.Ida, room.g9, 88]] as any[]) {
    const fresh = await login(person.account.email, staffPassword);
    const grades = ok(await request(`/api/student-portal/grades?termId=${schoolClass.term.id}`, fresh));
    assert.match(JSON.stringify(grades), new RegExp(String(total)));
    const card = JSON.stringify(ok(await request(`/api/report-cards/me/${schoolClass.term.id}`, fresh)));
    assert.ok(card.includes(schoolClass.name), card.slice(0, 600));
  }
});

const mark = (person: any, item: any, value: number, expectedScore: number | null = null) => post("/api/teacher/score", { studentId: person.id, assignmentId: item.id, score: value, expectedScore }, "teacher");
const gradebook = async (key: string, term: any) => {
  const data = ok(await request(`/api/teacher/gradebook/${room[key].Mathematics.grant.id}?termId=${term.id}`, token.teacher));
  return data.class?.students ?? data.gradebook?.class?.students ?? data.students;
};

test("F1. with 2026 still open, its gradebooks hold 2026 pupils and late marks still save", async () => {
  const four = await gradebook("g4", room.g4.term);
  for (const name of ["Ana", "Ben", "Cora", "Dan", "Eve"]) assert.ok(has(four, pupil[name]), name);
  assert.equal(four.length, BULK + 5);
  const five = await gradebook("g5", room.g5.term);
  assert.ok(has(five, pupil.Fay) && !has(five, pupil.Ana) && !has(five, pupil.Ben));
  ok(await mark(pupil.Ben, catFour, 33)); // promoted to Grade 5, finished in Grade 4
  assert.ok((await mark(pupil.Ana, examFive, 50)).status >= 400);
  await post("/api/teacher/score/bulk", { updates: [{ studentId: pupil.Ana.id, assignmentId: examFive.id, score: 50, expectedScore: null }] }, "teacher");
  assert.equal(await db.score.count({ where: { studentId: pupil.Ana.id, assignmentId: examFive.id } }), 0);
});

test("F2. 2026 registers keep 2026 pupils", async () => {
  const at = (person: any, schoolClass: any, date: string) => post("/api/attendance/mark", { studentId: person.id, classId: schoolClass.id, status: "ABSENT", period: "MORNING", date }, "teacher");
  ok(await at(pupil.Ben, room.g4, "2026-12-09"));
  is(await at(pupil.Ben, room.g5, "2026-12-09"), 404, /2026/);
  ok(await post("/api/attendance/mark-all", { classId: room.g5.id, period: "MORNING", date: "2026-12-10" }, "teacher"));
  const made = await db.attendanceEntry.findMany({ where: { session: { classId: room.g5.id, date: { gte: new Date("2026-12-09T20:00:00Z"), lt: new Date("2026-12-11") } } }, select: { studentId: true } });
  assert.ok(has(made, pupil.Fay) && !has(made, pupil.Ana));
  const list = JSON.stringify(ok(await request(`/api/admin/attendance/class/${room.g5.id}?date=2026-12-10`, token.admin)));
  assert.ok(list.includes("Fay") && !list.includes("Ana"));
});

test("F2b. saving a whole 2026 register accepts its own pupils and refuses pupils who joined the class in 2027", async () => {
  const session = await db.attendanceSession.findFirstOrThrow({ where: { classId: room.g5.id, status: "DRAFT", date: { gte: new Date("2026-12-09T20:00:00Z"), lt: new Date("2026-12-11") } } });
  const save = (people: any[]) => post(`/api/attendance/sessions/${session.id}/records`, { records: people.map((person) => ({ studentId: person.id, status: "LATE" })) }, "teacher");
  is(await save([pupil.Fay, pupil.Ana]), 400, /belong to this class/);
  assert.equal(await db.attendanceEntry.count({ where: { attendanceSessionId: session.id, status: "LATE" } }), 0);
  ok(await save([pupil.Fay]));
});

test("F3. 2026 results are still checked and published for the class of 2026", async () => {
  const seen = ok(await request(`/api/admin/result-publication/${room.g5.id}/${room.g5.term.id}`, token.admin));
  assert.ok(has(seen.pupils, pupil.Fay) && !has(seen.pupils, pupil.Ana));
});

test("F4. combined classes stay in their own year", async () => {
  const save = (person: any, value: number) => post(`/api/teacher/teaching-groups/${group.id}/scores`, { combinedAssignmentId: songs.id, studentId: person.id, score: value, expectedScore: null }, "teacher");
  ok(await save(pupil.Ana, 15)); // now in Grade 5, so this must land in the 2026 Grade 4 part
  const saved = await db.score.findFirstOrThrow({ where: { studentId: pupil.Ana.id, assignment: { title: "Songs" } }, include: { assignment: { include: { teacherSubject: true } } } });
  assert.equal(saved.assignment.teacherSubject.classId, room.g4.id);
  ok(await save(pupil.Fay, 12)); // now in Grade 8, which is outside the group
});

test("F4b. 2026 results published after the move go to the 2026 class", async () => {
  const path = `/api/admin/result-publication/${room.g5.id}/${room.g5.term.id}`;
  const seen = ok(await request(path, token.admin));
  assert.equal(seen.pupils.find((entry: any) => entry.studentId === pupil.Fay.id).status, "READY", JSON.stringify(seen.pupils.find((entry: any) => entry.studentId === pupil.Fay.id)));
  ok(await post(path, { fingerprint: seen.fingerprint }));
  const card = await db.reportCard.findFirstOrThrow({ where: { studentId: pupil.Fay.id } });
  assert.deepEqual([card.classId, card.termId, card.status], [room.g5.id, room.g5.term.id, "PUBLISHED"]); // Fay is now in Grade 8
  assert.equal(await db.reportCard.count({ where: { studentId: pupil.Ana.id, classId: room.g5.id } }), 0);
});

test("F5. Term 1 2027 opens after the move, without closing 2026", async () => {
  is(await post(`${root}/term/open`, { academicYear: "2027", name: "Term 1", confirmation: "open" }), 400);
  const open = () => post(`${root}/term/open`, { academicYear: "2027", name: "Term 1", confirmation: "OPEN TERM 1 2027" });
  assert.equal(ok(await open()).classes, 4);
  assert.equal(await db.term.count({ where: { academicYear: "2026", isActive: true, isLocked: false } }), 4);
  is(await open(), 409, /no prepared term/);
});

test("F5b. nobody can be moved twice in a row, and a prepared term is opened rather than started again", async () => {
  // Term 2 2027 is prepared but not opened, so 2027 is plainly not over.
  const early = await makePreview({ ...plan, sourceYear: "2027", destinationYear: "2028", decisions: [] });
  assert.match(early.preview.errors.join(), /Term 2 2027 has not been opened yet, so it is too early to move pupils out of 2027/);
  const before = await db.studentClassEnrollment.count();
  is(await post(`${root}/${early.id}/execute`, confirmOf(early)), 409, /too early/);
  assert.equal(await db.studentClassEnrollment.count(), before);
  const term2 = { name: "Term 2", academicYear: "2027", startDate: "2027-04-26", endDate: "2027-07-30" };
  is(await post("/api/terms/start-new-term/preview", term2), 409, /already prepared. Open it from Academic Year Rollover/);
  is(await post("/api/terms/start-new-term", { ...term2, confirmation: "START TERM 2" }), 409, /already prepared/);
});

test("F6. 2027 work uses only 2027 enrollments", async () => {
  const five = await gradebook("g5", term27.g5);
  assert.ok(has(five, pupil.Ana) && has(five, pupil.Ben) && !has(five, pupil.Fay) && !has(five, pupil.Kip));
  assert.deepEqual(ids(await gradebook("g4", term27.g4)), ids([pupil.Dan])); // Cora is held, so not in 2027 yet
  const quiz = ok(await post("/api/teacher/assignment", { title: "Quiz 2027", teacherSubjectId: room.g5.Mathematics.grant.id, termId: term27.g5.id, maxPoints: 10, type: "TEST" }, "teacher"));
  ok(await mark(pupil.Ana, quiz, 9));
  assert.ok((await mark(pupil.Fay, quiz, 9)).status >= 400);
  const attend = (person: any, key: string) => post("/api/attendance/mark", { studentId: person.id, classId: room[key].id, status: "PRESENT", period: "MORNING", date: "2027-01-12" }, "teacher");
  ok(await attend(pupil.Ana, "g5"));
  is(await attend(pupil.Fay, "g5"), 404, /2027/);
  is(await attend(pupil.Cora, "g4"), 404, /2027/);
  const period = await db.teachingGroupPeriod.findFirstOrThrow({ where: { teachingGroupId: group.id, academicYear: "2027", name: "Term 1" } });
  const section = async (periodId: number, key: string) => ok(await request(`/api/teacher/teaching-groups/${group.id}/gradebook?periodId=${periodId}`, token.teacher)).sections.find((entry: any) => entry.class.id === room[key].id).students;
  const newFive = await section(period.id, "g5");
  assert.ok(has(newFive, pupil.Ana) && !has(newFive, pupil.Fay));
  assert.deepEqual(ids(await section(period.id, "g4")), ids([pupil.Dan]));
  const oldFour = await section(group.periods[0].id, "g4");
  assert.ok(has(oldFour, pupil.Ana) && has(oldFour, pupil.Eve));
});

test("G1. a held pupil is placed later, once, with a reason, and a wrong graduation can be put right", async () => {
  const held = ok(await request(`${root}/options`, token.admin)).held;
  assert.deepEqual(ids(held), ids([pupil.Cora, pupil.Kip]));
  const body = { studentId: pupil.Cora.id, action: "PROMOTE", destinationClassId: room.g5.id };
  is(await post(`${root}/place`, body), 400, /reason/);
  // Edit Student must not move a held pupil, because that would rewrite the 2026 class.
  is(await request(`/api/admin/students/${pupil.Cora.id}`, token.admin, { firstName: "Synthetic", lastName: "Cora", admissionNo: pupil.Cora.admissionNo, classId: room.g5.id }, "PUT"), 409, /Place them from Academic Year Rollover/);
  const results = await Promise.all([1, 2, 3].map(() => post(`${root}/place`, { ...body, reason: "Confirmed with the parent" })));
  assert.equal(results.filter((result) => result.status === 200).length, 1, JSON.stringify(results.map((result) => result.data)));
  assert.equal(await db.studentClassEnrollment.count({ where: { studentId: pupil.Cora.id, academicYear: "2027" } }), 1);
  assert.ok(has(await gradebook("g5", term27.g5), pupil.Cora));
  assert.ok(!has(await gradebook("g4", term27.g4), pupil.Cora));
  assert.ok(has(await gradebook("g4", room.g4.term), pupil.Cora));
  ok(await post(`${root}/place`, { studentId: pupil.Ida.id, action: "REPEAT", destinationClassId: room.g9.id, reason: "Graduated by mistake" }));
  assert.equal((await db.student.findUniqueOrThrow({ where: { id: pupil.Ida.id } })).placementStatus, "ENROLLED");
  assert.equal(await db.auditLog.count({ where: { entityType: "AcademicRollover", metadata: { path: ["event"], equals: "PUPIL_PLACED" } } }), 2);
});

test("F7. after 2026 closes it is read-only and still correct, and 2027 carries on", async () => {
  const seen = ok(await post(`${root}/term/reminders`, { academicYear: "2026", name: "Term 3" }));
  assert.ok(seen.open === 4 && seen.reminders.length > 0);
  const counts = async () => [await db.score.count(), await db.reportCard.count(), await db.attendanceEntry.count(), await db.attendanceSession.count({ where: { status: "DRAFT" } })];
  const before = await counts();
  ok(await post(`${root}/term/close`, { academicYear: "2026", name: "Term 3", confirmation: "CLOSE TERM 3 2026" }));
  assert.deepEqual(await counts(), before, "closing submits, publishes and deletes nothing");
  assert.ok((await mark(pupil.Ben, catFour, 34, 33)).status >= 400);
  const four = await gradebook("g4", room.g4.term);
  for (const name of ["Ana", "Ben", "Dan", "Eve"]) assert.ok(has(four, pupil[name]), name);
  const five = await gradebook("g5", room.g5.term);
  assert.ok(has(five, pupil.Fay) && !has(five, pupil.Ana));
  assert.equal(await schoolIsLocked(db), false, "closing 2026 does not stop fees while 2027 is open");
  assert.equal(await historicalTeacherAllowed(db, teacher.id, room.g4.id, room.g4.term.id), true);
  await assert.rejects(resolveHistoricalTerm({ term: { findMany: async () => [{ id: 1 }, { id: 2 }] } }, room.g4.id, "Term 3"), /multiple years/);
  assert.match(JSON.stringify(ok(await request(`/api/report-cards/me/${room.g4.term.id}`, token.ana))), /Grade 4/);
});

test("F8. unlocking a closed term opens it again instead of hiding it", async () => {
  for (const expected of ["OPEN", "CLOSED"]) {
    ok(await request(`/api/terms/${room.g9.term.id}/lock`, token.admin, {}, "PUT"));
    assert.equal(termState(await db.term.findUniqueOrThrow({ where: { id: room.g9.term.id } })), expected);
  }
});

test("G2. a pupil admitted after the move is recorded in 2027 and not in 2026", async () => {
  const made = ok(await post("/api/admin/students", { firstName: "Synthetic", lastName: "Newcomer", admissionNo: `N-${suffix}`, classId: room.g5.id }));
  const person = { id: made.student?.id ?? made.id };
  const enrollment = await db.studentClassEnrollment.findFirstOrThrow({ where: { studentId: person.id } });
  assert.deepEqual([enrollment.academicYear, enrollment.classId], ["2027", room.g5.id]);
  assert.ok(has(await gradebook("g5", term27.g5), person));
  assert.ok(!has(await gradebook("g5", room.g5.term), person));
});

test("G3. a transfer inside 2027 changes 2027 only", async () => {
  ok(await request(`/api/admin/students/${pupil.Ben.id}`, token.admin, { firstName: "Synthetic", lastName: "Ben", admissionNo: pupil.Ben.admissionNo, classId: room.g8.id }, "PUT"));
  assert.ok(has(await gradebook("g8", term27.g8), pupil.Ben));
  assert.ok(!has(await pupilsInClassYear(db, room.g8.id, "2026"), pupil.Ben) && has(await pupilsInClassYear(db, room.g8.id, "2026"), pupil.Hal));
  assert.ok(has(await gradebook("g4", room.g4.term), pupil.Ben));
  const enrollments = await db.studentClassEnrollment.findMany({ where: { studentId: pupil.Ben.id }, orderBy: { id: "asc" } });
  assert.deepEqual(enrollments.map((entry) => [entry.classId, entry.academicYear, entry.status]), [[room.g4.id, "2026", "HISTORICAL"], [room.g5.id, "2027", "HISTORICAL"], [room.g8.id, "2027", "CURRENT"]]);
});

const combined = async (query = "") => ok(await request(`/api/teacher/teaching-groups/${group.id}/gradebook${query}`, token.teacher));
const portalTerms = async (person: any) => {
  const student = await db.student.findUniqueOrThrow({ where: { id: person.id }, include: { class: true } });
  return (await loadStudentTerms(db, student as any)).terms.map((term: any) => [term.classId, term.academicYear]).sort();
};

test("G4. the combined gradebook opens on the term now being taught, and older terms can still be chosen", async () => {
  const now = await combined();
  assert.deepEqual([now.period.academicYear, now.period.name, now.readOnly], ["2027", "Term 1", false]);
  assert.deepEqual(now.periods.map((entry: any) => `${entry.name} ${entry.academicYear}`), ["Term 1 2027", "Term 3 2026"]); // Term 2 2027 is only prepared
  const old = await combined(`?periodId=${now.periods[1].id}`);
  assert.ok(old.period.academicYear === "2026" && old.assignments.some((entry: any) => entry.title === "Songs"));
});

test("G5. pupils added in 2027, one at a time or from a file, are in 2027 lists and are not held", async () => {
  const sum = ok(await post("/api/students/bulk", [{ firstName: "Filed", lastName: "Synthetic", admissionNo: `FILE${suffix}`, className: room.g4.name }]));
  assert.equal(sum.created, 1, JSON.stringify(sum));
  ok(await post("/api/students", { firstName: "Typed", lastName: "Synthetic", admissionNo: `TYPE${suffix}`, classId: room.g4.id }));
  const added = await db.student.findMany({ where: { admissionNo: { in: [`FILE${suffix}`, `TYPE${suffix}`] } }, include: { classEnrollments: true } });
  assert.deepEqual(added.map((entry) => entry.classEnrollments.map((item) => [item.classId, item.academicYear, item.status])), [[[room.g4.id, "2027", "CURRENT"]], [[room.g4.id, "2027", "CURRENT"]]]);
  const list = await gradebook("g4", term27.g4);
  const { held } = ok(await request(`${root}/options`, token.admin));
  for (const person of added) assert.ok(has(list, person) && !has(held, person));
  // The older archive and restore addresses keep the enrollment right too.
  ok(await request(`/api/students/${added[0].id}`, token.admin, {}, "DELETE"));
  assert.equal(await db.studentClassEnrollment.count({ where: { studentId: added[0].id, status: "CURRENT" } }), 0);
  ok(await request(`/api/students/${added[0].id}/restore`, token.admin, {}, "PUT"));
  assert.equal(await db.studentClassEnrollment.count({ where: { studentId: added[0].id, status: "CURRENT", academicYear: "2027" } }), 1);
});

test("H1. repeaters found after the move go back to last year's class together, recorded as repeating", async () => {
  const [one, two] = await db.student.findMany({ where: { lastName: { in: ["Bulk g4 1", "Bulk g4 2"] } }, orderBy: { id: "asc" } });
  const records = await history();
  const listed = ok(await request(`${root}/options`, token.admin)).moved.find((entry: any) => entry.studentId === one.id);
  assert.deepEqual([listed.fromClassId, listed.classId, listed.repeating], [room.g4.id, room.g5.id, false]);
  const send = (studentIds: any, reason = "Repeating by agreement") => post(`${root}/repeat`, { studentIds, reason });
  is(await send([one.id], " "), 400, /reason/);
  is(await send([]), 400);
  is(await send([one.id, pupil.Eve.id]), 409, /Nothing was changed/); // Eve left the school
  assert.equal((await db.student.findUniqueOrThrow({ where: { id: one.id } })).classId, room.g5.id, "all or nothing");
  assert.equal(ok(await send([one.id, two.id])).changed, 2);
  is(await send([one.id]), 409, /Already repeating/);
  for (const person of [one, two]) {
    const enrollments = await db.studentClassEnrollment.findMany({ where: { studentId: person.id }, orderBy: { id: "asc" } });
    assert.deepEqual(enrollments.map((entry) => [entry.classId, entry.academicYear, entry.status, entry.source?.split(":")[0]]), [[room.g4.id, "2026", "HISTORICAL", "SYNTHETIC"], [room.g5.id, "2027", "HISTORICAL", "ROLLOVER_REPLACED"], [room.g4.id, "2027", "CURRENT", "ROLLOVER_REPEAT"]]);
    assert.ok(has(await gradebook("g4", term27.g4), person) && !has(await gradebook("g5", term27.g5), person) && has(await gradebook("g4", room.g4.term), person));
  }
  assert.equal(await history(), records);
  assert.equal(await db.auditLog.count({ where: { entityType: "AcademicRollover", metadata: { path: ["event"], equals: "PUPILS_REPEATING" } } }), 1);
});

test("H2. graduates are listed by year, and one put back is no longer listed", async () => {
  const list = ok(await request(`${root}/options`, token.admin)).graduates;
  assert.equal(list.length, BULK); // Ida was put right in G1
  assert.ok(list.every((entry: any) => entry.year === "2026" && entry.className === "Grade 9"));
  assert.ok(!has(list, pupil.Ida));
});

test("H3. nobody can change registers, assignments, grades or discipline in a closed term", async () => {
  const g5 = room.g5, day = { classId: g5.id, period: "MORNING", date: "2026-12-10" };
  const before = await history();
  const register = await db.attendanceSession.findFirstOrThrow({ where: { classId: g5.id, status: "DRAFT", termId: g5.term.id, date: { gte: new Date("2026-12-09T20:00:00Z") } } });
  is(await post("/api/attendance/mark", { ...day, studentId: pupil.Fay.id, status: "ABSENT" }, "teacher"), 409, /closed/);
  is(await post("/api/attendance/mark", { ...day, date: "2026-12-11", studentId: pupil.Fay.id, status: "ABSENT" }, "teacher"), 409, /closed/);
  is(await post("/api/attendance/mark-all", day, "teacher"), 409, /closed/);
  is(await post(`/api/attendance/class/${g5.id}/start-afternoon`, day, "teacher"), 409, /closed/);
  is(await post(`/api/attendance/sessions/${register.id}/records`, { records: [{ studentId: pupil.Fay.id, status: "ABSENT" }] }, "teacher"), 409, /closed/);
  is(await post(`/api/attendance/sessions/${register.id}/submit`, {}, "teacher"), 409, /closed/);
  is(await request(`/api/teacher/assignment/${catFour.id}`, token.teacher, { confirmation: "DELETE PUBLISHED ASSIGNMENT" }, "DELETE"), 409, /closed/);
  is(await request(`/api/teacher/assignment/${examFive.id}`, token.teacher, { confirmation: "DELETE ASSIGNMENT AND SCORES" }, "DELETE"), 409, /closed/);
  is(await post(`/api/teacher/final-grades/${g5.id}/publish`, { termId: g5.term.id }, "teacher"), 409, /closed/);
  assert.ok((await post("/api/teacher/assignment", { title: "Late", teacherSubjectId: g5.Mathematics.grant.id, termId: g5.term.id, type: "TEST" }, "teacher")).status >= 400);
  const note = await db.discipline.create({ data: { studentId: pupil.Fay.id, termId: g5.term.id, type: "Late", notes: "Synthetic", recordedById: teacher.id } as any });
  is(await request(`/api/discipline/${note.id}`, token.admin, { type: "x" }, "PUT"), 409, /closed/);
  is(await request(`/api/discipline/${note.id}`, token.admin, {}, "DELETE"), 409, /closed/);
  assert.equal(await history(), before);
  // The administrator can still look at the old register.
  assert.ok(JSON.stringify(ok(await request(`/api/admin/attendance/class/${g5.id}?date=2026-12-10`, token.admin))).includes("Fay"));
});

const finish = (extra: any = {}, year = "2026") => post(`${root}/year/finish`, { academicYear: year, confirmation: `FINISH ${year}`, ...extra });
const check = async () => ok(await post(`${root}/year/finish/preview`, { academicYear: "2026" }));

test("H4. a year is finished only when nobody is held and its terms are closed, after the typed words", async () => {
  is(await finish({}, "2027"), 409, /still working in 2027/);
  assert.match((await check()).blockers.join(), /1 held pupil has no class in 2027/); // Kip
  ok(await post(`${root}/place`, { studentId: pupil.Kip.id, action: "PROMOTE", destinationClassId: room.g8.id, reason: "Class confirmed with the parent" }));
  ok(await request(`/api/terms/${room.g9.term.id}/lock`, token.admin, {}, "PUT"));
  assert.match((await check()).blockers.join(), /Close Term 3 2026 first/);
  is(await finish({ acknowledged: (await check()).counts }), 409, /Close Term 3 2026/);
  ok(await request(`/api/terms/${room.g9.term.id}/lock`, token.admin, {}, "PUT"));
  const seen = await check();
  assert.deepEqual(seen.blockers, []);
  assert.ok(seen.counts.unsubmittedRegisters > 0 && seen.reminders.length > 0);
  // A register outside every term is frozen with the year, so the warning counts it. 22:00 UTC on 31 December is already 2027 in Kenya.
  const loose = await Promise.all(["2026-06-01T06:00:00Z", "2026-12-31T22:00:00Z"].map((date) => db.attendanceSession.create({ data: { classId: room.g4.id, teacherId: teacher.id, date: new Date(date), status: "DRAFT" } })));
  assert.equal((await check()).counts.unsubmittedRegisters, seen.counts.unsubmittedRegisters + 1);
  await db.attendanceSession.deleteMany({ where: { id: { in: loose.map((entry) => entry.id) } } });
  is(await finish({ confirmation: "finish 2026", acknowledged: seen.counts }), 400, /Type FINISH 2026/);
  is(await finish({ acknowledged: { unsubmittedRegisters: 0, unpublishedCards: 0 } }), 409, /changed since you checked/);
  assert.equal(await db.finishedAcademicYear.count(), 0);
});

/** One 2026 row in every protected table, so that none is protected only on paper. */
async function fillEveryTable() {
  const termId = room.g4.term.id, studentId = pupil.Ana.id, classId = room.g4.id, subjectId = maths.id;
  const assessment = await db.assessment.create({ data: { title: "Old flow", type: "TEST", maxScore: 10, classId, subjectId, termId, date: new Date("2026-11-01"), weight: 1 } as any });
  await db.assessmentScore.create({ data: { assessmentId: assessment.id, studentId, score: 5 } });
  await db.transcript.create({ data: { studentId, classId, termId, entries: { create: { subjectName: "Mathematics", finalGrade: 80, letterGrade: "A" } } } as any });
  await db.reportComment.create({ data: { studentId, termId, teacherSubjectId: room.g4.Mathematics.grant.id, comment: "Good" } });
  await db.gradeContributionScope.create({ data: { classId, subjectId, termId, mode: "REVIEWING" } });
  if (!(await db.studentGradeRelease.count({ where: { termId } }))) await db.studentGradeRelease.create({ data: { studentId, termId, subjectId, releasedById: admin.id, payload: {} } });
}

let looseNote: any; // a 2026 record with no term, as older data can have
test("H5. after 2026 is finished no table lets go of a 2026 row, and nothing about it changed", async () => {
  await fillEveryTable();
  looseNote = await db.discipline.create({ data: { studentId: pupil.Fay.id, date: new Date("2026-11-02T09:00:00Z"), type: "Late", notes: "Synthetic", recordedById: teacher.id } as any });
  const before = await history();
  const { counts } = await check();
  const results = await Promise.all([1, 2, 3].map(() => finish({ acknowledged: counts })));
  assert.equal(results.filter((result) => result.status === 200).length, 1, JSON.stringify(results.map((result) => result.data)));
  is(await finish({ acknowledged: counts }), 409, /already finished/);
  assert.equal(await history(), before);

  const t = 'SELECT id FROM "Term" WHERE "academicYear" = \'2026\'';
  const where: Record<string, string> = {
    Term: `"academicYear" = '2026'`, StudentClassEnrollment: `"academicYear" = '2026'`, TeachingGroupPeriod: `"academicYear" = '2026'`,
    Score: `"assignmentId" IN (SELECT id FROM "Assignment" WHERE "termId" IN (${t}))`, CombinedAssignmentChild: `"assignmentId" IN (SELECT id FROM "Assignment" WHERE "termId" IN (${t}))`,
    AssessmentScore: `"assessmentId" IN (SELECT id FROM "Assessment" WHERE "termId" IN (${t}))`, ReportCardSubjectEntry: `"reportCardId" IN (SELECT id FROM "ReportCard" WHERE "termId" IN (${t}))`,
    TranscriptEntry: `"transcriptId" IN (SELECT id FROM "Transcript" WHERE "termId" IN (${t}))`, AttendanceEntry: `"attendanceSessionId" IN (SELECT id FROM "AttendanceSession" WHERE "termId" IN (${t}))`,
    CombinedAssignment: `"teachingGroupPeriodId" IN (SELECT id FROM "TeachingGroupPeriod" WHERE "academicYear" = '2026')`,
  };
  const guarded = await db.$queryRawUnsafe<any[]>(`SELECT c.relname AS name FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid WHERE g.tgname = 'refuse_finished_year' ORDER BY 1`);
  assert.equal(guarded.length, 22);
  for (const { name } of guarded) {
    const rule = where[name] ?? `"termId" IN (${t})`;
    const [{ count }] = await db.$queryRawUnsafe<any[]>(`SELECT count(*)::int AS count FROM "${name}" WHERE ${rule}`);
    assert.ok(count > 0, `${name} has a 2026 row to try`);
    await assert.rejects(db.$executeRawUnsafe(`UPDATE "${name}" SET id = id WHERE ${rule}`), /FINISHED_YEAR 2026/, name);
    await assert.rejects(db.$executeRawUnsafe(`DELETE FROM "${name}" WHERE ${rule}`), name === "StudentGradeRelease" ? /FINISHED_YEAR 2026|Released snapshots/ : /FINISHED_YEAR 2026/, name); // released results already had their own lock
  }
  // A 2027 row cannot be turned into a 2026 one, and the finished mark cannot be removed.
  await assert.rejects(db.assignment.updateMany({ where: { termId: term27.g5.id }, data: { termId: room.g5.term.id } }), /FINISHED_YEAR/);
  await assert.rejects(db.finishedAcademicYear.deleteMany(), /FINISHED_YEAR/);
  // A register outside every term belongs to the year of its date in Kenya: 22:00 UTC on 31 December is already 2027.
  const outside = (date: string) => db.attendanceSession.create({ data: { classId: room.g4.id, teacherId: teacher.id, date: new Date(date), status: "DRAFT" } });
  await assert.rejects(outside("2026-12-28T09:00:00Z"), /FINISHED_YEAR/);
  await db.attendanceSession.delete({ where: { id: (await outside("2026-12-31T22:00:00Z")).id } });
  assert.equal(await history(), before);
});

test("H6. every screen that could change 2026 says why it is refused, and viewing still works", async () => {
  const before = await history();
  const said = /2026 is finished/;
  const term = room.g4.term;
  is(await request(`/api/terms/${term.id}/lock`, token.admin, {}, "PUT"), 409, said);
  is(await request(`/api/terms/${term.id}`, token.admin, { endDate: "2026-12-20" }, "PUT"), 409, said);
  is(await request(`/api/terms/${term.id}/with-data`, token.admin, { confirmation: "DELETE TERM 3" }, "DELETE"), 409, said);
  is(await request(`/api/admin/students/${pupil.Eve.id}/permanent`, token.admin, { confirmation: ok(await request(`/api/admin/students/${pupil.Eve.id}/permanent-delete-preview`, token.admin)).confirmationPhrase }, "DELETE"), 409, said);
  is(await request(`/api/discipline/${(await db.discipline.findFirstOrThrow()).id}`, token.admin, {}, "DELETE"), 409);
  is(await request(`/api/discipline/${looseNote.id}`, token.admin, { type: "x" }, "PUT"), 409, said);
  is(await request("/api/discipline/99999999", token.admin, { type: "x" }, "PUT"), 404);
  assert.ok((await mark(pupil.Ben, catFour, 34, 33)).status >= 400);
  assert.equal(await history(), before);
  assert.ok(ok(await request("/api/terms?prepared=true", token.admin)).filter((entry: any) => entry.academicYear === "2026").every((entry: any) => entry.isFinished));
  assert.equal((await gradebook("g4", term)).length, BULK + 5);
  for (const [person, schoolClass] of [["ana", room.g4], ["ida", room.g9]] as any[]) {
    assert.match(JSON.stringify(ok(await request(`/api/report-cards/me/${schoolClass.term.id}`, token[person]))), new RegExp(schoolClass.name));
    ok(await request(`/api/student-portal/grades?termId=${schoolClass.term.id}`, token[person]));
  }
  assert.deepEqual(ok(await request(`${root}/options`, token.admin)).finished.map((entry: any) => entry.academicYear), ["2026"]);
});

test("H7. work in 2027 carries on: marks, registers, a transfer, a late repeater, a graduate put back, an archived pupil", async () => {
  const before = await history();
  const quiz = await db.assignment.findFirstOrThrow({ where: { title: "Quiz 2027" } });
  ok(await mark(pupil.Ana, quiz, 8, 9));
  ok(await post("/api/attendance/mark-all", { classId: room.g5.id, period: "MORNING", date: "2027-01-13" }, "teacher"));
  const late = await db.student.findFirstOrThrow({ where: { lastName: "Bulk g5 7" } });
  ok(await post(`${root}/repeat`, { studentIds: [late.id], reason: "Decided in January" }));
  // As if this was decided weeks into Term 1: the pupil must still leave every Grade 8 list.
  await db.studentClassEnrollment.updateMany({ where: { studentId: late.id, academicYear: "2027", status: "HISTORICAL" }, data: { endedAt: new Date("2027-02-01") } });
  assert.ok(!has(await gradebook("g8", term27.g8), late) && has(await gradebook("g5", term27.g5), late));
  assert.ok(!has(ok(await request(`/api/admin/result-publication/${room.g8.id}/${term27.g8.id}`, token.admin)).pupils, late));
  assert.deepEqual((await portalTerms(late)).filter((entry: any) => entry[1] === "2027"), [[room.g5.id, "2027"]]);
  is(await post("/api/discipline", { studentId: pupil.Ana.id, type: "Late", termId: (await db.term.findFirstOrThrow({ where: { classId: room.g5.id, academicYear: "2027", name: "Term 2" } })).id }), 409, /not been opened/);

  const { leavers } = ok(await request(`${root}/options`, token.admin));
  assert.deepEqual(leavers.map((entry: any) => [entry.studentId, entry.year, entry.className]), [[pupil.Eve.id, "2026", "Grade 4"]]);
  ok(await post(`${root}/place`, { studentId: pupil.Eve.id, action: "PROMOTE", destinationClassId: room.g5.id, reason: "Did not leave" }));
  assert.deepEqual(ok(await request(`${root}/options`, token.admin)).leavers, []);
  assert.ok(has(await gradebook("g5", term27.g5), pupil.Eve));

  const finished = await db.student.findFirstOrThrow({ where: { lastName: "Bulk g9 5" } });
  ok(await request(`/api/admin/students/${finished.id}`, token.admin, {}, "DELETE"));
  assert.ok((await db.student.findUniqueOrThrow({ where: { id: finished.id } })).isArchived);
  const graduate = await db.student.findFirstOrThrow({ where: { lastName: "Bulk g9 3" } });
  ok(await post(`${root}/place`, { studentId: graduate.id, action: "REPEAT", destinationClassId: room.g9.id, reason: "Did not graduate" }));
  const leaver = await db.student.findFirstOrThrow({ where: { lastName: "Bulk g8 9" } });
  ok(await request(`/api/admin/students/${leaver.id}`, token.admin, {}, "DELETE"));
  assert.equal(await history(), before);
});

test("H8. the next year works the same way: 2027 to 2028, with 2026 still untouched", async () => {
  const before = await history();
  ok(await post(`${root}/year/prepare`, { academicYear: "2028", terms: [{ name: "Term 1", startDate: "2028-01-04", endDate: "2028-04-01" }], confirmation: "PREPARE 2028" }));
  ok(await post(`${root}/term/open`, { academicYear: "2027", name: "Term 2", confirmation: "OPEN TERM 2 2027" }));
  const op = await makePreview({ ...plan, sourceYear: "2027", destinationYear: "2028", decisions: [] });
  assert.deepEqual(op.preview.errors, []);
  assert.equal(ok(await post(`${root}/${op.id}/execute`, confirmOf(op))).status, "COMPLETED");
  const ana = await db.studentClassEnrollment.findMany({ where: { studentId: pupil.Ana.id }, orderBy: { id: "asc" } });
  assert.deepEqual(ana.map((entry) => [entry.classNameSnapshot, entry.academicYear, entry.status]), [["Grade 4", "2026", "HISTORICAL"], ["Grade 5", "2027", "HISTORICAL"], ["Grade 8", "2028", "CURRENT"]]);
  const years = new Set(ok(await request(`${root}/options`, token.admin)).graduates.map((entry: any) => entry.year));
  assert.deepEqual([...years].sort(), ["2026", "2027"]);
  assert.equal(await history(), before);
});
