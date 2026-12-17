/** Shared by the pupil portal acceptance tests. Made-up people only, in a disposable local database. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../utils/password";

const url = new URL(process.env.DATABASE_URL ?? "invalid:");
assert.equal(url.hostname, "127.0.0.1", "Refusing to run: not a local database");
// 55498 is for a second copy of the same disposable cluster, so two pieces of work never share one.
assert.ok(["55496", "55498"].includes(url.port), "Refusing to run: not the disposable port");
assert.match(url.pathname, /^\/grain_portal_build_20261214(?:_\w+)?$/);
process.env.JWT_SECRET ??= randomBytes(40).toString("hex");

export const db = new PrismaClient();
export const suffix = `${Date.now()}${randomBytes(2).toString("hex")}`;
export const staffPassword = randomBytes(24).toString("base64url");
let server: any;
let base = "";

export async function start() {
  const [identity] = await db.$queryRawUnsafe<any[]>(
    "SELECT current_setting('data_directory') AS directory, system_identifier::text AS cluster FROM pg_control_system()",
  );
  assert.equal(identity.cluster, "7717883036705926092", "Refusing to run: not the disposable cluster");
  assert.match(identity.directory, /GrainOfRice.*student-portal-acceptance-20261211/);
  await db.authThrottle.deleteMany();
  const { app } = require("../server");
  // Opening several connections at once occasionally drops one on Windows, with or without portal code.
  // Open them before the tests so that a dropped one cannot look like a portal fault.
  const { prisma } = require("../prisma/client");
  for (const client of [prisma, db]) for (let round = 0; round < 3; round++) await Promise.allSettled(Array.from({ length: 40 }, () => client.user.count()));
  server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  return app;
}

export async function stop() {
  if (server) { server.closeAllConnections?.(); await new Promise<void>((resolve) => server.close(() => resolve())); }
  await require("../prisma/client").prisma.$disconnect();
  await db.$disconnect();
}

export async function request(path: string, token?: string, body?: unknown, method = body === undefined ? "GET" : "POST") {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, headers: res.headers, buffer, data: type.includes("json") ? JSON.parse(buffer.toString("utf8")) : buffer.toString("utf8") };
}

export async function login(identifier: string, password = staffPassword) {
  const result = await request("/api/auth/login", undefined, { identifier, email: identifier, password });
  assert.equal(result.status, 200, `Sign-in failed: ${JSON.stringify(result.data)}`);
  return result.data.token as string;
}

let staffHash: string | undefined;
export async function user(name: string, role: any) {
  staffHash ??= await hashPassword(staffPassword);
  return db.user.create({
    data: { name: `Synthetic ${name}`, email: `${name.toLowerCase().replace(/\W+/g, "-")}-${suffix}@example.invalid`, password: staffHash, role, mustChangePassword: false },
  });
}

export async function pupil(name: string, classId: number, withLogin = false, enrolled = true) {
  const account = withLogin ? await user(`pupil ${name}`, "STUDENT") : null;
  const student = await db.student.create({
    data: { firstName: "Synthetic", lastName: name, admissionNo: `T-${name}-${suffix}`, classId, userId: account?.id },
  });
  if (enrolled) {
    const schoolClass = await db.class.findUniqueOrThrow({ where: { id: classId } });
    await db.studentClassEnrollment.create({
      data: { studentId: student.id, classId, classNameSnapshot: schoolClass.name, status: "CURRENT", startedAt: new Date("2026-01-05"), source: "SYNTHETIC" },
    });
  }
  return { ...student, account };
}

/** A class with one term, subjects taught by one teacher, and nothing else. */
export async function schoolClass(name: string, teacherId: number, subjectNames: string[], term: any = {}) {
  const created = await db.class.create({ data: { name: `Synthetic ${name} ${suffix}` } });
  const openTerm = await db.term.create({
    data: { classId: created.id, name: "Term 3", academicYear: "2026", startDate: new Date("2026-08-31"), endDate: new Date("2026-12-18"), ...term },
  });
  const subjects = [];
  for (const subjectName of subjectNames) {
    const subject = await db.subject.create({ data: { name: `${subjectName} ${name} ${suffix}` } });
    await db.classSubject.create({ data: { classId: created.id, subjectId: subject.id } });
    const grant = await db.teacherSubject.create({ data: { classId: created.id, subjectId: subject.id, teacherId } });
    subjects.push({ ...subject, grant });
  }
  return { class: created, term: openTerm, subjects };
}

export const assignment = (grantId: number, termId: number, title: string, maxPoints = 100, extra: any = {}) =>
  db.assignment.create({ data: { title, teacherSubjectId: grantId, termId, maxPoints, ...extra } });

export const score = (studentId: number, assignmentId: number, value: number, maxPoints = 100) =>
  db.score.upsert({
    where: { studentId_assignmentId: { studentId, assignmentId } },
    create: { studentId, assignmentId, score: value, maxPoints },
    update: { score: value },
  });

export async function register(classId: number, teacherId: number, date: string, status: "DRAFT" | "SUBMITTED", entries: Array<[number, "LEGACY" | "MORNING" | "AFTERNOON", "PRESENT" | "ABSENT" | "LATE" | "EXCUSED"]>, termId: number | null = null) {
  return db.attendanceSession.create({
    data: { classId, teacherId, date: new Date(date), status, termId, entries: { create: entries.map(([studentId, period, entryStatus]) => ({ studentId, period, status: entryStatus })) } },
  });
}
