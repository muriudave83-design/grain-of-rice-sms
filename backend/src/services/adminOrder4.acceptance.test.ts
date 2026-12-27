/** Combined admin pages: parent sign-in, archived subjects and the activity record. Made-up people only, in a disposable local database. */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { db, login, request, staffPassword, start, stop, suffix, user } from "./portalAcceptance.support";

let token = "", teacherToken = "";
before(async () => {
  await start();
  const admin = await user("order4 admin", "ADMIN");
  const teacher = await user("order4 teacher", "TEACHER");
  [token, teacherToken] = [await login(admin.email), await login(teacher.email)];
});
after(stop);

test("a parent added without a sign-in can be given one, once, and keeps their record", async () => {
  const email = `order4-parent-${suffix}@example.invalid`;
  const parent = await db.parent.create({ data: { name: "Made-up Parent", email, phone: "0700000000" } });
  const ask = (as = token) => request(`/api/admin/parents/${parent.id}/sign-in`, as, {});
  assert.equal((await ask(teacherToken)).status, 403);
  const made = await ask();
  assert.equal(made.status, 201);
  assert.equal("password" in made.data, false);
  const stored = await db.parent.findUnique({ where: { id: parent.id } });
  assert.deepEqual([stored?.userId, stored?.phone], [made.data.id, "0700000000"]);
  const link = made.data.activationPath.split("token=")[1];
  assert.equal((await request("/api/auth/complete-account", undefined, { token: link, password: staffPassword })).status, 200);
  assert.equal((await request("/api/auth/login", undefined, { identifier: email, password: staffPassword })).status, 200);
  assert.equal((await ask()).status, 409);
});

test("a sign-in needs an email address that nobody else uses", async () => {
  const taken = await user("order4 taken", "PARENT");
  for (const [email, status] of [[null, 400], ["not-an-email", 400], [taken.email.toUpperCase(), 409]] as const) {
    const parent = await db.parent.create({ data: { name: `No sign-in ${suffix}`, email } });
    assert.equal((await request(`/api/admin/parents/${parent.id}/sign-in`, token, {})).status, status);
    assert.equal((await db.parent.findUnique({ where: { id: parent.id } }))?.userId, null);
  }
  const archived = await db.parent.create({ data: { name: "Left", email: `left-${suffix}@example.invalid`, isArchived: true } });
  assert.equal((await request(`/api/admin/parents/${archived.id}/sign-in`, token, {})).status, 404);
});

test("a parent added with a sign-in keeps the phone and the other details", async () => {
  const email = `order4-new-${suffix}@example.invalid`;
  const made = await request("/api/admin/users/parent", token, { name: "New Parent", email, phone: "0711111111", relationship: "Mother", city: " " });
  assert.equal(made.status, 201);
  const row = (await request("/api/admin/parents", token)).data.find((parent: any) => parent.email === email);
  assert.deepEqual([row.userId, row.phone, row.relationship, row.city], [made.data.id, "0711111111", "Mother", ""]);
});

test("an archived subject is listed and restored, but never beside another of the same name", async () => {
  const name = `Order4 ${suffix}`;
  const subject = await db.subject.create({ data: { name, isArchived: true } });
  const restore = (as = token) => request(`/api/admin/subjects/${subject.id}/restore`, as, {}, "PATCH");
  assert.ok((await request("/api/admin/archived/subjects", token)).data.some((row: any) => row.id === subject.id));
  assert.equal((await request("/api/admin/archived/subjects", teacherToken)).status, 403);
  assert.equal((await restore(teacherToken)).status, 403);
  const twin = await db.subject.create({ data: { name: name.toUpperCase() } });
  assert.equal((await restore()).status, 409);
  await db.subject.delete({ where: { id: twin.id } });
  assert.equal((await restore()).status, 200);
  assert.equal((await db.subject.findUnique({ where: { id: subject.id } }))?.isArchived, false);
  assert.equal((await restore()).status, 409);
});

test("the activity record is for administrators only", async () => {
  const seen = await request("/api/admin/audit-logs?limit=5", token);
  assert.equal(seen.status, 200);
  assert.ok(Array.isArray(seen.data.data) && seen.data.meta.total >= 1);
  assert.equal((await request("/api/admin/audit-logs", teacherToken)).status, 403);
});
