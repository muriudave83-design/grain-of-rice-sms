import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { PASSWORD_WORDS, generatePupilPasswords } from "../utils/generatedPassword";
import { db, login, pupil, request, schoolClass, staffPassword, start, stop, suffix, user } from "./portalAcceptance.support";

let admin: any, teacher: any, officer: any, parent: any, room: any, pupils: any[], slips: any[];
const token: Record<string, string> = {};
const logged: string[] = [];
const accounts = "/api/admin/student-accounts";
const signIn = (identifier: string, password: string) => request("/api/auth/login", undefined, { identifier, password });

before(async () => {
  for (const name of ["log", "info", "warn", "error", "debug"] as const) {
    const original = console[name].bind(console);
    console[name] = (...parts: unknown[]) => { logged.push(parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" ")); original(...parts); };
  }
  await start();
  [admin, teacher, officer, parent] = [await user("Acc Admin", "ADMIN"), await user("Acc Teacher", "TEACHER"), await user("Acc Officer", "ATTENDANCE_OFFICER"), await user("Acc Parent", "PARENT")];
  room = await schoolClass("Accounts", teacher.id, ["Mathematics"]);
  pupils = [];
  for (let index = 1; index <= 30; index++) pupils.push(await pupil(`Acc${String(index).padStart(2, "0")}`, room.class.id));
  for (const [name, person] of Object.entries({ admin, teacher, officer, parent })) token[name] = await login(person.email);
});
after(stop);

test("1a. one pupil's account can be created with no email address", async () => {
  const result = await request(accounts, token.admin, { studentIds: [pupils[0].id] });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal(result.data.slips.length, 1);
  assert.equal(result.data.slips[0].admissionNo, pupils[0].admissionNo);
  slips = result.data.slips;
});

test("1b and 3. a whole class is created at once and all 30 passwords are different", async () => {
  const result = await request(accounts, token.admin, { classId: room.class.id });
  assert.equal(result.status, 200);
  assert.equal(result.data.slips.length, 29);
  assert.equal(result.data.alreadyHadAccount, 1);
  assert.equal(result.data.remaining, 0);
  slips.push(...result.data.slips);
  assert.equal(new Set(slips.map((slip) => slip.password)).size, 30);
  for (const slip of slips) { assert.ok(slip.password.length >= 16); assert.match(slip.password, /^[a-z]+-[a-z]+-[a-z]+-[2-9]{5}$/); }
  assert.ok(PASSWORD_WORDS.length >= 240); assert.equal(new Set(PASSWORD_WORDS).size, PASSWORD_WORDS.length);
  assert.equal(new Set(generatePupilPasswords(2000)).size, 2000);
});

test("2. creating accounts for the class again changes nothing", async () => {
  const state = () => db.user.findMany({ where: { student: { classId: room.class.id } }, select: { id: true, email: true, password: true, authVersion: true }, orderBy: { id: "asc" } });
  const before = await state();
  const again = await request(accounts, token.admin, { classId: room.class.id });
  assert.deepEqual(again.data, { slips: [], alreadyHadAccount: 30, remaining: 0 });
  assert.deepEqual(await state(), before);
});

test("two administrators creating the same account at once make one login", async () => {
  const late = await pupil("AccRace", room.class.id);
  const results = await Promise.all([1, 2, 3].map(() => request(accounts, token.admin, { studentIds: [late.id] })));
  assert.deepEqual(results.map((result) => result.status), [200, 200, 200]);
  const made = results.flatMap((result) => result.data.slips);
  assert.equal(made.length, 1);
  assert.equal((await signIn(late.admissionNo, made[0].password)).status, 200);
  assert.equal(await db.user.count({ where: { email: { startsWith: `student-${late.id}-` } } }), 1, "no stray login is left behind");
});

test("4. a password is only in the one reply: not in any table, activity entry or server log", async () => {
  const tables = await db.$queryRawUnsafe<Array<{ name: string }>>("SELECT tablename AS name FROM pg_tables WHERE schemaname='public'");
  for (const { name } of tables) {
    const rows = await db.$queryRawUnsafe<Array<{ row: string }>>(`SELECT t::text AS row FROM "${name}" t`);
    const text = rows.map((entry) => entry.row).join("\n");
    for (const slip of slips) assert.ok(!text.includes(slip.password), `A password is readable in ${name}`);
  }
  assert.ok(logged.length > 0);
  for (const slip of slips) assert.ok(!logged.join("\n").includes(slip.password), "A password was logged");
  const stored = await db.user.findMany({ where: { student: { classId: room.class.id } }, select: { password: true } });
  for (const entry of stored) assert.match(entry.password, /^\$2[aby]\$10\$/);
  const list = await request(`${accounts}?classId=${room.class.id}`, token.admin);
  assert.doesNotMatch(JSON.stringify(list.data), /password|\$2[aby]\$/i);
  const audit = await db.auditLog.findMany({ where: { actorUserId: String(admin.id), action: "USER_CREATED" } });
  assert.equal(audit.length, 31);
});

test("5. the pupil signs in with the admission number from the slip; staff still use email", async () => {
  const slip = slips[0];
  for (const identifier of [slip.admissionNo, ` ${slip.admissionNo.toLowerCase()} `, slip.admissionNo.toUpperCase()]) {
    const result = await signIn(identifier, slip.password);
    assert.equal(result.status, 200); assert.equal(result.data.user.role, "STUDENT"); assert.equal(result.data.mustChangePassword, false);
  }
  const me = await request("/api/student-portal/overview", (await signIn(slip.admissionNo, slip.password)).data.token);
  assert.equal(me.data.studentId, slip.studentId);
  assert.equal((await signIn(slip.admissionNo, slips[1].password)).status, 401, "another pupil's password");
  assert.equal((await request("/api/auth/login", undefined, { email: teacher.email, password: staffPassword })).status, 200, "the old sign-in form still works");
});

test("sign-in never guesses: patterns, names and look-alike numbers are refused", async () => {
  const slip = slips[0];
  for (const identifier of ["%", "_", `${slip.admissionNo.slice(0, -1)}_`, "T-%", "' OR 1=1 --", String(slip.studentId), slip.name]) assert.equal((await signIn(identifier, slip.password)).status, 401, identifier);
  const upper = await db.student.create({ data: { firstName: "Synthetic", lastName: "Upper", admissionNo: `CASE-${suffix}X`, classId: room.class.id } });
  const lower = await db.student.create({ data: { firstName: "Synthetic", lastName: "Lower", admissionNo: `case-${suffix}x`, classId: room.class.id } });
  const made = (await request(accounts, token.admin, { studentIds: [upper.id, lower.id] })).data.slips;
  for (const entry of made) assert.equal((await signIn(entry.admissionNo, entry.password)).status, 401);
  for (const value of [undefined, null, 5, {}, []]) assert.equal((await request("/api/auth/login", undefined, { identifier: value, password: "x" })).status, 400);
});

test("6. a reset ends the old password and every open session at once", async () => {
  const slip = slips[2];
  const open = (await signIn(slip.admissionNo, slip.password)).data.token;
  assert.equal((await request("/api/auth/me", open)).status, 200);
  const result = await request(`${accounts}/${slip.studentId}/reset-password`, token.admin, {});
  assert.equal(result.status, 200); assert.equal(result.headers.get("cache-control"), "no-store");
  assert.notEqual(result.data.slip.password, slip.password);
  assert.equal((await request("/api/auth/me", open)).status, 401);
  assert.equal((await signIn(slip.admissionNo, slip.password)).status, 401);
  assert.equal((await signIn(slip.admissionNo, result.data.slip.password)).status, 200);
  const both = await Promise.all([1, 2].map(() => request(`${accounts}/${slip.studentId}/reset-password`, token.admin, {})));
  const working = [];
  for (const entry of both.filter((item) => item.status === 200)) working.push((await signIn(slip.admissionNo, entry.data.slip.password)).status);
  assert.ok(both.every((entry) => [200, 409].includes(entry.status)));
  assert.ok(working.includes(200), "the slip from the last successful reset works");
});

test("7. a switched-off account cannot sign in and works again when switched on", async () => {
  const slip = slips[3];
  const open = (await signIn(slip.admissionNo, slip.password)).data.token;
  assert.equal((await request(`${accounts}/${slip.studentId}/active`, token.admin, { active: false })).data.status, "OFF");
  assert.equal((await signIn(slip.admissionNo, slip.password)).status, 401);
  assert.ok([401, 403].includes((await request("/api/student-portal/overview", open)).status));
  assert.equal((await request(`${accounts}/${slip.studentId}/active`, token.admin, { active: true })).data.status, "ON");
  assert.equal((await request("/api/student-portal/overview", open)).status, 401, "the old session does not come back to life");
  assert.equal((await signIn(slip.admissionNo, slip.password)).status, 200);
  assert.equal((await request(`${accounts}/${slip.studentId}/active`, token.admin, { active: "false" })).status, 400);
});

test("19b. only a signed-in administrator can see, create, reset or switch accounts", async () => {
  token.pupil = (await signIn(slips[4].admissionNo, slips[4].password)).data.token;
  const calls: Array<[string, any?]> = [[accounts], [accounts, { classId: room.class.id }], [`${accounts}/${slips[5].studentId}/reset-password`, {}], [`${accounts}/${slips[5].studentId}/active`, { active: false }]];
  for (const [path, body] of calls) {
    assert.equal((await request(path, undefined, body)).status, 401);
    for (const role of ["pupil", "teacher", "officer", "parent"]) assert.equal((await request(path, token[role], body)).status, 403, `${role} ${path}`);
  }
  assert.equal((await signIn(slips[5].admissionNo, slips[5].password)).status, 200, "nothing changed");
  for (const body of [{}, { classId: "x" }, { studentIds: [] }, { studentIds: [-1] }, { studentIds: Array.from({ length: 101 }, (_, index) => index + 1) }]) assert.equal((await request(accounts, token.admin, body)).status, 400);
  assert.equal((await request(accounts, token.admin, { studentIds: [999999999] })).status, 404);
  assert.equal((await request(`${accounts}/999999999/reset-password`, token.admin, {})).status, 404);
});

test("a pupil may change their own password, and the slip then stops working", async () => {
  const slip = slips[6];
  const session = (await signIn(slip.admissionNo, slip.password)).data.token;
  assert.equal((await request("/api/auth/change-password", session, { currentPassword: slip.password, newPassword: "short" }, "PATCH")).status, 400);
  assert.equal((await request("/api/auth/change-password", session, { currentPassword: slip.password, newPassword: "my-own-new-password" }, "PATCH")).status, 200);
  assert.equal((await signIn(slip.admissionNo, slip.password)).status, 401);
  assert.equal((await signIn(slip.admissionNo, "my-own-new-password")).status, 200);
});

test("admitting a pupil gives the same kind of slip; pupils never get an email link", async () => {
  const body = (admissionNo: string) => ({ firstName: "Synthetic", lastName: "Admitted", admissionNo, classId: room.class.id });
  const first = await request("/api/admin/students", token.admin, body(`NEW1-${suffix}`));
  const second = await request("/api/admin/users/student", token.admin, body(`NEW2-${suffix}`));
  assert.equal(first.status, 200); assert.equal(second.status, 201);
  for (const result of [first, second]) {
    assert.equal((await signIn(result.data.slip.admissionNo, result.data.slip.password)).status, 200);
    assert.equal(await db.studentClassEnrollment.count({ where: { studentId: result.data.slip.studentId, status: "CURRENT" } }), 1);
  }
  assert.equal((await request("/api/admin/students", token.admin, body(`NEW1-${suffix}`))).status, 409);
  assert.equal((await request("/api/admin/users/student", token.admin, body(`NEW2-${suffix}`))).status, 409);
  const linked = await db.student.findUniqueOrThrow({ where: { id: slips[7].studentId } });
  assert.equal((await request(`/api/admin/accounts/${linked.userId}/access-link`, token.admin, { purpose: "RESET" })).status, 409);
  assert.equal((await request(`/api/admin/users/${linked.userId}/reset-password`, token.admin, {}, "PATCH")).status, 409);
  assert.ok((await request("/api/admin/accounts", token.admin)).data.every((entry: any) => entry.role !== "STUDENT"));
  assert.match((await request(`/api/admin/accounts/${teacher.id}/access-link`, token.admin, { purpose: "RESET" })).data.activationPath, /^\/account-access#token=/);
});

test("an archived pupil cannot sign in", async () => {
  const slip = slips[8];
  assert.equal((await request(`/api/admin/students/${slip.studentId}`, token.admin, undefined, "DELETE")).status, 200);
  assert.equal((await signIn(slip.admissionNo, slip.password)).status, 401);
  assert.equal((await request(`${accounts}/${slip.studentId}/reset-password`, token.admin, {})).status, 404);
});

test("21b. repeated wrong passwords are slowed down for admission numbers, however they are typed", async () => {
  const slip = slips[9];
  const statuses = [];
  for (let attempt = 0; attempt < 12; attempt++) statuses.push((await signIn(attempt % 2 ? slip.admissionNo.toLowerCase() : ` ${slip.admissionNo}`, "wrong-password")).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.deepEqual(statuses.slice(10), [429, 429]);
  assert.equal((await signIn(slip.admissionNo, slip.password)).status, 429, "even the right password waits");
  assert.equal((await signIn(slips[10].admissionNo, slips[10].password)).status, 200, "other pupils are not affected");
});
