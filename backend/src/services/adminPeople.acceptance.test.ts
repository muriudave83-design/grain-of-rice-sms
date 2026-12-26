/** Pupil editing, archiving and restoring by the administrator. Made-up people only, in a disposable local database. */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { db, login, request, staffPassword, start, stop, suffix, user } from "./portalAcceptance.support";

let token = "", pupil: any, parents: any[], teacher: any;
const links = async () => (await db.parentStudent.findMany({ where: { studentId: pupil.id }, orderBy: { id: "asc" } }));
const linked = async () => (await links()).map((link) => link.parentId).sort();
const put = (body: any) => request(`/api/admin/students/${pupil.id}`, token, body, "PUT");
const change = (id: number, action: string) => request(`/api/admin/users/${id}/${action}`, token, {}, "PATCH");
const signsIn = async (person: any) => (await request("/api/auth/login", undefined, { identifier: person.email, password: staffPassword })).status === 200;

before(async () => {
  await start();
  const admin = await user("people admin", "ADMIN");
  teacher = await user("people teacher", "TEACHER");
  token = await login(admin.email, staffPassword);
  const room = await db.class.create({ data: { name: `People ${suffix}` } });
  pupil = await db.student.create({ data: { firstName: "Amani", lastName: "Sample", admissionNo: `P-${suffix}`, classId: room.id, classEnrollments: { create: { classId: room.id, classNameSnapshot: room.name, status: "CURRENT", source: "SYNTHETIC" } } } });
  parents = [];
  for (const name of ["One", "Two", "Three"]) parents.push(await db.parent.create({ data: { name: `Parent ${name}` } }));
  await db.parentStudent.createMany({ data: parents.slice(0, 2).map((parent) => ({ studentId: pupil.id, parentId: parent.id })) });
});
after(stop);

test("the edit page receives everything it must show", async () => {
  const { data } = await request(`/api/admin/students/${pupil.id}`, token);
  assert.deepEqual([data.firstName, data.lastName, data.classId], ["Amani", "Sample", pupil.classId]);
  assert.deepEqual(data.parents.map((parent: any) => parent.id).sort(), [parents[0].id, parents[1].id].sort());
});

test("saving a name without a parent list keeps the same parent links", async () => {
  const before = await links();
  assert.equal((await put({ firstName: "Amina", lastName: "Sample", admissionNo: pupil.admissionNo, classId: pupil.classId })).status, 200);
  assert.deepEqual(await links(), before);
  assert.equal((await db.student.findUniqueOrThrow({ where: { id: pupil.id } })).firstName, "Amina");
});

test("a parent list adds and removes exactly what was chosen", async () => {
  const kept = (await links()).find((link) => link.parentId === parents[1].id);
  assert.equal((await put({ firstName: "Amina", parentIds: [parents[1].id, parents[2].id] })).status, 200);
  assert.deepEqual(await linked(), [parents[1].id, parents[2].id].sort());
  assert.deepEqual((await links()).find((link) => link.parentId === parents[1].id), kept, "an unchanged link is not remade");
});

test("a bad parent list changes nothing", async () => {
  const before = await linked();
  for (const parentIds of ["x", [7], ["no-such-parent"]]) assert.equal((await put({ firstName: "Wrong", parentIds })).status, 400);
  assert.deepEqual(await linked(), before);
  assert.equal((await db.student.findUniqueOrThrow({ where: { id: pupil.id } })).firstName, "Amina");
});

test("archiving twice never gives access back, and only Restore does", async () => {
  assert.equal(await signsIn(teacher), true);
  assert.equal((await change(teacher.id, "archive")).status, 200);
  assert.equal(await signsIn(teacher), false);
  assert.equal((await change(teacher.id, "archive")).status, 409);
  assert.equal(await signsIn(teacher), false);
  assert.equal((await change(teacher.id, "restore")).status, 200);
  assert.equal(await signsIn(teacher), true);
  assert.equal((await change(teacher.id, "restore")).status, 409);
});

test("restoring a teacher from the Archived page also lets them sign in", async () => {
  await change(teacher.id, "archive");
  assert.equal((await request(`/api/admin/teachers/${teacher.id}/restore`, token, {}, "PUT")).status, 200);
  assert.equal(await signsIn(teacher), true);
});

test("an archived pupil's login cannot be restored on its own", async () => {
  const account = await user("people pupil", "STUDENT");
  await db.student.update({ where: { id: pupil.id }, data: { userId: account.id, isArchived: true } });
  await db.user.update({ where: { id: account.id }, data: { isArchived: true, isActive: false } });
  assert.equal((await change(account.id, "restore")).status, 409);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: account.id } })).isArchived, true);
});
