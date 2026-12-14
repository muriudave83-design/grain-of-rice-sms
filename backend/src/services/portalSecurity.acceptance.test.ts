import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { assignment, db, login, pupil, register, request, schoolClass, score, start, stop, suffix, user } from "./portalAcceptance.support";

let app: any, admin: any, teacher: any, officer: any, a: any, b: any, room: any, cardB: any;
const token: Record<string, string> = {};

/** Every address the server answers, read from the running application itself. */
function everyAddress() {
  const found: Array<{ method: string; path: string }> = [];
  const walk = (stack: any[], prefix: string) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const path of [layer.route.path].flat()) {
          for (const method of Object.keys(layer.route.methods)) found.push({ method: method.toUpperCase(), path: `${prefix}${path === "/" ? "" : path}` || "/" });
        }
      } else if (layer.handle?.stack) {
        const mount = layer.regexp.fast_slash ? "" : layer.regexp.source.replace("^", "").replace("\\/?(?=\\/|$)", "").replace(/\\\//g, "/").replace(/\\-/g, "-");
        assert.doesNotMatch(mount, /[()?*]/, `Unreadable mount: ${mount}`);
        walk(layer.handle.stack, prefix + mount);
      }
    }
  };
  walk(app._router.stack, "");
  return found.filter((entry) => entry.path !== "*" && entry.method !== "OPTIONS");
}

const open = new Set(["GET /", "GET /api", "GET /api/students/test", "GET /api/dashboard/health", "POST /api/auth/register", "POST /api/auth/login", "PATCH /api/auth/change-password", "POST /api/auth/complete-account", "POST /api/auth/request-recovery"]);

async function records() {
  const state = await Promise.all([
    db.fee.findMany({ orderBy: { id: "asc" } }), db.sponsorship.findMany({ orderBy: { id: "asc" } }), db.student.findMany({ orderBy: { id: "asc" } }),
    db.score.findMany({ orderBy: { id: "asc" } }), db.grade.findMany({ orderBy: { id: "asc" } }), db.reportCard.findMany({ include: { subjects: true }, orderBy: { id: "asc" } }),
    db.attendanceSession.findMany({ include: { entries: true }, orderBy: { id: "asc" } }), db.term.findMany({ orderBy: { id: "asc" } }), db.class.findMany({ orderBy: { id: "asc" } }),
    db.discipline.findMany({ orderBy: { id: "asc" } }), db.parentContactLog.findMany({ orderBy: { id: "asc" } }), db.assignment.findMany({ orderBy: { id: "asc" } }),
    db.user.findMany({ select: { id: true, email: true, password: true, role: true, isActive: true, isArchived: true, authVersion: true }, orderBy: { id: "asc" } }),
  ]);
  return createHash("sha256").update(JSON.stringify(state)).digest("hex");
}

before(async () => {
  app = await start();
  [admin, teacher, officer] = [await user("Sec Admin", "ADMIN"), await user("Sec Teacher", "TEACHER"), await user("Sec Officer", "ATTENDANCE_OFFICER")];
  room = await schoolClass("Security", teacher.id, ["Mathematics"]);
  a = await pupil("SecA", room.class.id, true);
  b = await pupil("SecBPrivate", room.class.id, true);
  const work = await assignment(room.subjects[0].grant.id, room.term.id, "Private work");
  await score(a.id, work.id, 61); await score(b.id, work.id, 87);
  for (const [student, total] of [[a, 61], [b, 87]] as const) {
    await db.grade.create({ data: { studentId: student.id, subjectId: room.subjects[0].id, termId: room.term.id, total, average: total / 100 } });
    const card = await db.reportCard.create({ data: { studentId: student.id, classId: room.class.id, termId: room.term.id, total, average: total, status: "PUBLISHED", publishedAt: new Date(), subjects: { create: { subjectId: room.subjects[0].id, total, average: total } } } });
    if (student === b) cardB = card;
  }
  await register(room.class.id, teacher.id, "2026-09-07", "SUBMITTED", [[b.id, "LEGACY", "ABSENT"], [a.id, "LEGACY", "PRESENT"]], room.term.id);
  await register(room.class.id, teacher.id, "2026-09-08", "DRAFT", [[b.id, "LEGACY", "ABSENT"], [a.id, "LEGACY", "ABSENT"]], room.term.id);
  await db.fee.create({ data: { studentId: b.id, amount: 4321, paid: 0 } });
  token.admin = await login(admin.email); token.teacher = await login(teacher.email); token.officer = await login(officer.email);
  token.a = await login(a.account.email);
});
after(stop);

test("19. fees and sponsorships refuse everyone who is not a signed-in administrator", async () => {
  const fee = await db.fee.findFirstOrThrow({ where: { studentId: b.id } });
  const before = await records();
  const calls: Array<[string, string, any?]> = [
    ["GET", "/api/fees"], ["POST", "/api/fees", { studentId: b.id, amount: 100 }], ["PUT", `/api/fees/${fee.id}/pay`, { amount: 5 }], ["PUT", `/api/fees/${fee.id}`, { amount: 5 }], ["DELETE", `/api/fees/${fee.id}`],
    ["GET", "/api/sponsorship"], ["POST", "/api/sponsorship", { studentId: b.id, sponsorName: "X", type: "FULL" }], ["PUT", "/api/sponsorship/1", { type: "FULL" }], ["DELETE", "/api/sponsorship/1"],
  ];
  for (const [method, path, body] of calls) {
    assert.equal((await request(path, undefined, body, method)).status, 401, `${method} ${path} without sign-in`);
    for (const role of ["a", "teacher", "officer"]) assert.equal((await request(path, token[role], body, method)).status, 403, `${method} ${path} as ${role}`);
  }
  assert.equal(await records(), before);
  assert.equal((await request("/api/fees", token.admin)).status, 200);
  const created = await request("/api/fees", token.admin, { studentId: b.id, amount: 100 });
  assert.equal(created.status, 200);
  assert.equal((await request(`/api/fees/${created.data.id}`, token.admin, undefined, "DELETE")).status, 200);
  assert.equal((await request("/api/sponsorship", token.admin)).status, 200);
});

test("a pupil cannot read any absence count by number; administrators count confirmed registers only", async () => {
  const query = (id: number) => `/api/attendance/student-absence?studentId=${id}&startDate=2026-09-01&endDate=2026-09-30`;
  assert.equal((await request(query(b.id), token.a)).status, 403);
  assert.equal((await request(query(a.id), token.a)).status, 403);
  assert.equal((await request(query(b.id))).status, 401);
  assert.equal((await request(query(b.id), token.admin)).data.totalAbsent, 1, "the unsubmitted absence is not counted");
  assert.equal((await request(query(a.id), token.admin)).data.totalAbsent, 0);
});

test("21a. the attendance officer can open attendance and nothing else under administration", async () => {
  for (const path of ["classes", "summary", "by-class", `class/${room.class.id}`]) assert.equal((await request(`/api/admin/attendance/${path}`, token.officer)).status, 200, path);
  for (const path of ["accounts", "users", "students", "classes"]) assert.equal((await request(`/api/admin/${path}`, token.officer)).status, 403, path);
  for (const role of ["a", "teacher"]) assert.equal((await request("/api/admin/attendance/classes", token[role])).status, 403);
});

test("every address refuses a visitor who is not signed in", async () => {
  const before = await records();
  const addresses = everyAddress();
  assert.ok(addresses.length > 150, `Only ${addresses.length} addresses found`);
  const exposed: string[] = [];
  for (const { method, path } of addresses) {
    if (open.has(`${method} ${path}`)) continue;
    const target = path.replace(/:\w+(\([^)]*\))?/g, String(b.id));
    const result = await request(target, undefined, method === "GET" || method === "DELETE" ? undefined : {}, method);
    if (result.status !== 401) exposed.push(`${method} ${path} -> ${result.status}`);
  }
  assert.deepEqual(exposed, []);
  assert.equal(await records(), before);
});

test("18. a pupil using another pupil's number never receives that pupil's records or changes anything", async () => {
  const before = await records();
  const leaks: string[] = [];
  const marker = new RegExp(`SecBPrivate|${b.admissionNo}|${b.account.email}`);
  const ids: Record<string, number> = { classId: room.class.id, termId: room.term.id, subjectId: room.subjects[0].id, term: room.term.id };
  let reached = 0;
  for (const { method, path } of everyAddress()) {
    if (open.has(`${method} ${path}`)) continue;
    for (const fallback of new Set([b.id, b.account.id, cardB.id])) {
      const target = path.replace(/:(\w+)(\([^)]*\))?/g, (_all, name) => String(ids[name] ?? fallback));
      const query = `studentId=${b.id}&userId=${b.account.id}&termId=${room.term.id}&classId=${room.class.id}&startDate=2026-09-01&endDate=2026-09-30`;
      const body = { studentId: b.id, userId: b.account.id, classId: room.class.id, termId: room.term.id };
      const result = await request(method === "GET" ? `${target}?${query}` : target, token.a, method === "GET" || method === "DELETE" ? undefined : body, method);
      const text = result.buffer.toString("latin1");
      if (result.status < 400) reached += 1;
      if (method !== "GET" && result.status < 400) leaks.push(`${method} ${path} changed something (${result.status})`);
      if (marker.test(text)) leaks.push(`${method} ${path} returned the other pupil`);
      if (result.status === 200 && /"(finalScore|total|score|marks)":87/.test(text)) leaks.push(`${method} ${path} returned the other pupil's marks`);
      if (!/:/.test(path)) break;
    }
  }
  assert.ok(reached > 5, "the pupil login does reach its own pages");
  assert.deepEqual(leaks, []);
  assert.equal(await records(), before);
  assert.equal((await request(`/api/report-cards/${cardB.id}/pdf`, token.a)).status, 403);
});

test("only an administrator can attach a login to a pupil", async () => {
  const spare = await user("Sec Spare", "STUDENT");
  const body = (userId?: number) => ({ firstName: "Synthetic", lastName: "Attach", classId: room.class.id, admissionNo: `ATT-${userId ?? "none"}-${suffix}`, userId });
  assert.equal((await request("/api/students", token.teacher, body(spare.id))).status, 403);
  assert.equal((await request("/api/students", token.admin, body(b.account.id))).status, 409, "a login already in use");
  assert.equal((await request("/api/students", token.admin, body(teacher.id))).status, 400, "a staff login");
  assert.equal((await request("/api/students", token.admin, body(spare.id))).status, 201);
  assert.equal((await request("/api/students", token.teacher, body())).status, 201, "a teacher can still add a pupil without a login");
});

test("22b. the rollover refuses to run while it is switched off, and creates nothing", async () => {
  delete process.env.ACADEMIC_ROLLOVER_ENABLED;
  const before = await records();
  for (const [method, path, body] of [["GET", "options"], ["GET", "history"], ["GET", "x"], ["POST", "preview", { commandId: "x", plan: {} }], ["POST", "x/execute", { previewHash: "x", confirmation: "ROLLOVER 2026 TO 2027" }]] as Array<[string, string, any?]>) {
    const result = await request(`/api/admin/academic-rollover/${path}`, token.admin, body, method);
    assert.equal(result.status, 403); assert.match(result.data.message, /switched off/);
  }
  for (const value of ["1", "TRUE", "yes", ""]) { process.env.ACADEMIC_ROLLOVER_ENABLED = value; assert.equal((await request("/api/admin/academic-rollover/options", token.admin)).status, 403); }
  delete process.env.ACADEMIC_ROLLOVER_ENABLED;
  assert.equal(await db.academicRollover.count(), 0);
  assert.equal(await records(), before);
});
