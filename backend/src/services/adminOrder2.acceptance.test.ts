/** Pupils with parents, staff links, archiving, office registers and fee checks. Made-up people only, in a disposable local database. */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { db, login, pupil, register, request, schoolClass, staffPassword, start, stop, suffix, user } from "./portalAcceptance.support";

let token = "", officer: any, officerToken = "", teacher: any, teacherToken = "", room: any, child: any;
const newParent = (name: string, extra: any = {}) => db.parent.create({ data: { name: `${name} ${suffix}`, ...extra } });
const listed = async (id: string) => (await request("/api/admin/parents", token)).data.some((parent: any) => parent.id === id);
const signsIn = async (email: string, password = staffPassword) => (await request("/api/auth/login", undefined, { identifier: email, password })).status === 200;

before(async () => {
  await start();
  const admin = await user("order2 admin", "ADMIN");
  officer = await user("order2 officer", "ATTENDANCE_OFFICER");
  teacher = await user("order2 teacher", "TEACHER");
  [token, officerToken, teacherToken] = [await login(admin.email), await login(officer.email), await login(teacher.email)];
  room = await schoolClass("Order2", teacher.id, ["Maths"], { endDate: new Date("2026-12-31") });
  child = await pupil("order2", room.class.id);
});
after(stop);

test("a new pupil is saved with the chosen parent, and a wrong parent saves nothing", async () => {
  const parent = await newParent("Chosen");
  const add = (admissionNo: string, parentId?: string) => request("/api/admin/students", token, { firstName: "New", lastName: "Pupil", admissionNo, classId: room.class.id, parentId });
  const saved = await add(`A-${suffix}`, parent.id);
  assert.equal(saved.status, 200);
  assert.deepEqual((await db.parentStudent.findMany({ where: { studentId: saved.data.student.id } })).map((link) => link.parentId), [parent.id]);
  await db.parent.update({ where: { id: parent.id }, data: { isArchived: true } });
  for (const [index, wrong] of ["7", "no-such-parent", parent.id].entries()) assert.equal((await add(`B${index}-${suffix}`, wrong)).status, 400);
  assert.equal(await db.student.count({ where: { admissionNo: { in: [0, 1, 2].map((index) => `B${index}-${suffix}`) } } }), 0);
  assert.equal((await add(`C-${suffix}`)).status, 200, "a parent stays optional");
});

test("a new teacher sets their own password with the private link, once", async () => {
  const email = `order2-new-${suffix}@example.invalid`;
  const created = await request("/api/admin/users/teacher", token, { name: "New Teacher", email });
  assert.equal(created.status, 201);
  const link = created.data.activationPath.split("token=")[1];
  const choose = () => request("/api/auth/complete-account", undefined, { token: link, password: staffPassword });
  assert.equal(await signsIn(email), false);
  assert.equal((await choose()).status, 200);
  assert.equal(await signsIn(email), true);
  assert.notEqual((await choose()).status, 200);
});

test("a parent without a login is archived and restored, and keeps the child", async () => {
  const parent = await newParent("No login");
  await db.parentStudent.create({ data: { parentId: parent.id, studentId: child.id } });
  assert.equal((await request(`/api/admin/parents/${parent.id}/archive`, token, {}, "PUT")).status, 200);
  assert.equal(await listed(parent.id), false);
  assert.ok((await request("/api/admin/archived/parents", token)).data.some((row: any) => row.id === parent.id));
  assert.equal((await request(`/api/admin/parents/${parent.id}/archive`, token, {}, "PUT")).status, 409);
  const kept = await request(`/api/admin/students/${child.id}`, token, { firstName: "Synthetic", parentIds: [parent.id] }, "PUT");
  assert.equal(kept.status, 200, "saving the child keeps an archived parent who is already linked");
  assert.equal((await request(`/api/admin/parents/${parent.id}/restore`, token, {}, "PUT")).status, 200);
  assert.equal(await listed(parent.id), true);
  assert.equal(await db.parentStudent.count({ where: { parentId: parent.id } }), 1);
});

test("a parent with a login loses and regains sign-in, from either page", async () => {
  const account = await user("order2 parent", "PARENT");
  const parent = await newParent("Login", { userId: account.id });
  assert.equal((await request(`/api/admin/parents/${parent.id}`, token, undefined, "DELETE")).status, 200);
  assert.equal(await signsIn(account.email), false);
  assert.ok(await db.parent.findUnique({ where: { id: parent.id } }), "the old delete address no longer deletes");
  assert.equal((await request(`/api/admin/users/${account.id}/restore`, token, {}, "PATCH")).status, 200);
  assert.deepEqual([await signsIn(account.email), await listed(parent.id)], [true, true]);
  await request(`/api/admin/users/${account.id}/archive`, token, {}, "PATCH");
  assert.equal(await listed(parent.id), false);
  assert.equal((await request(`/api/admin/parents/${parent.id}/restore`, token, {}, "PUT")).status, 200);
  assert.equal(await signsIn(account.email), true);
  assert.equal((await request(`/api/admin/parents/${parent.id}/archive`, teacherToken, {}, "PUT")).status, 403);
});

test("a class with pupils cannot be archived; an empty one can, and comes back", async () => {
  const change = (id: number, action: string) => request(`/api/admin/classes/${id}/${action}`, token, {}, "PATCH");
  const refused = await change(room.class.id, "archive");
  assert.equal(refused.status, 409);
  assert.match(refused.data.message, /still has \d+ pupils?\. Move/);
  assert.equal((await db.class.findUniqueOrThrow({ where: { id: room.class.id } })).isArchived, false);
  const empty = await db.class.create({ data: { name: `Empty ${suffix}` } });
  assert.equal((await change(empty.id, "archive")).status, 200);
  assert.equal((await change(empty.id, "archive")).status, 409);
  const twin = await db.class.create({ data: { name: empty.name } });
  assert.equal((await change(empty.id, "restore")).status, 409, "two active classes never share a name");
  await db.class.delete({ where: { id: twin.id } });
  assert.equal((await change(empty.id, "restore")).status, 200);
  assert.equal((await change(empty.id, "restore")).status, 409);
});

test("the office submits any register; a teacher still only their own", async () => {
  const mark = (who: string, date: string) => request("/api/admin/attendance/mark-all", who, { classId: room.class.id, period: "MORNING", date });
  const submit = (id: number, who: string) => request(`/api/attendance/sessions/${id}/submit`, who, {});
  for (const [who, date] of [[token, "2026-12-01"], [officerToken, "2026-12-02"]]) {
    const { data } = await mark(who, date);
    assert.equal((await submit(data.sessionId, teacherToken)).status, 403);
    assert.equal((await submit(data.sessionId, who)).status, 200);
    assert.equal((await submit(data.sessionId, who)).status, 409);
    assert.equal((await mark(who, date)).status, 409, "a submitted register stays closed");
    const page = (await request(`/api/admin/attendance/class/${room.class.id}?date=${date}`, who)).data;
    assert.deepEqual([page.sessionId, page.sessionStatus], [data.sessionId, "SUBMITTED"]);
  }
  const theirs = await register(room.class.id, teacher.id, "2026-12-03", "DRAFT", [[child.id, "MORNING", "PRESENT"]], room.term.id);
  assert.equal((await submit(theirs.id, officerToken)).status, 200);
  const log = await db.auditLog.findFirstOrThrow({ where: { action: "ATTENDANCE_SUBMITTED", entityId: String(theirs.id) } });
  assert.deepEqual([log.actorUserId, log.actorRole], [String(officer.id), "ATTENDANCE_OFFICER"]);
});

test("fees refuse overpayment, amounts below zero and nonsense, even at the same moment", async () => {
  const add = (amount: any) => request("/api/fees", token, { studentId: child.id, amount });
  for (const amount of [-5, 0, "abc", "", null, 0.001]) assert.equal((await add(amount)).status, 400, String(amount));
  const fee = (await add(100.3)).data;
  const pay = (amount: any) => request(`/api/fees/${fee.id}/pay`, token, { amount }, "PUT");
  const edit = (amount: any) => request(`/api/fees/${fee.id}`, token, { amount }, "PUT");
  for (const amount of [-5, 0, "abc", 100.31]) assert.equal((await pay(amount)).status, 400, String(amount));
  assert.match((await pay(500)).data.message, /Only 100\.3 is left/);
  const together = await Promise.all([pay(60.1), pay(60.1)]);
  assert.deepEqual(together.map((result) => result.status).sort(), [200, 400]);
  assert.equal((await edit(50)).status, 400);
  assert.equal((await edit(-1)).status, 400);
  assert.equal((await pay(40.2)).status, 200);
  const saved = await db.fee.findUniqueOrThrow({ where: { id: fee.id } });
  assert.deepEqual([saved.amount, saved.paid], [100.3, 100.3]);
  assert.equal((await pay(1)).data.message, "This fee is already fully paid.");
  assert.equal((await request("/api/fees/999999999/pay", token, { amount: 1 }, "PUT")).status, 404);
  assert.equal((await request("/api/fees/999999999", token, undefined, "DELETE")).status, 404);
});
