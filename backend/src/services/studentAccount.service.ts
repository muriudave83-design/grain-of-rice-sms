import { randomBytes } from "node:crypto";
import { hashPassword } from "../utils/password";
import { generatePupilPasswords } from "../utils/generatedPassword";
import { accessError } from "./accountAccess.service";

const MAX_BATCH = 100;

export type AccountSlip = { studentId: number; name: string; admissionNo: string; className: string | null; password: string };

const fullName = (student: { firstName: string; lastName: string | null }) =>
  `${student.firstName} ${student.lastName ?? ""}`.replace(/\s+/g, " ").trim();

async function requireAdministrator(client: any, actorId: number) {
  const actor = await client.user.findFirst({ where: { id: actorId, role: "ADMIN", isActive: true, isArchived: false }, select: { id: true } });
  if (!actor) throw accessError("Administrator authorization required", 403);
}

/**
 * Gives one pupil a login inside the caller's transaction. Only the scrambled password is stored.
 * Pupils sign in with the admission number; the internal address exists because every user needs a
 * unique one, and the reserved ".invalid" ending can never receive mail.
 */
export async function attachStudentAccount(
  tx: any,
  actorId: number,
  student: { id: number; firstName: string; lastName: string | null },
  passwordHash: string,
) {
  const user = await tx.user.create({
    data: {
      name: fullName(student),
      email: `student-${student.id}-${randomBytes(6).toString("hex")}@pupil.invalid`,
      password: passwordHash,
      role: "STUDENT",
      mustChangePassword: false,
      activatedAt: new Date(),
    },
    select: { id: true },
  });
  const linked = await tx.student.updateMany({ where: { id: student.id, userId: null, isArchived: false }, data: { userId: user.id } });
  if (linked.count !== 1) throw accessError("This pupil's account changed. Reload before continuing.", 409);
  await tx.auditLog.create({ data: { actorUserId: String(actorId), actorRole: "ADMIN", action: "USER_CREATED", entityType: "User", entityId: String(user.id), metadata: { role: "STUDENT", studentId: student.id, method: "ADMINISTRATOR_ISSUED" } } });
  return user.id as number;
}

/** Creates logins for one pupil, several, or a whole class. Existing logins and passwords are never touched. */
export async function createStudentAccounts(client: any, actorId: number, input: { classId?: unknown; studentIds?: unknown }) {
  await requireAdministrator(client, actorId);
  const classId = Number(input.classId);
  const ids = Array.isArray(input.studentIds) ? [...new Set(input.studentIds.map(Number))] : null;
  if (ids ? !ids.length || ids.length > MAX_BATCH || ids.some((id) => !Number.isSafeInteger(id) || id <= 0) : !Number.isSafeInteger(classId) || classId <= 0) {
    throw accessError("Choose a class or at least one pupil");
  }
  const students = await client.student.findMany({
    where: { isArchived: false, ...(ids ? { id: { in: ids } } : { classId }) },
    select: { id: true, firstName: true, lastName: true, admissionNo: true, userId: true, class: { select: { name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  if (ids && students.length !== ids.length) throw accessError("Active pupil not found", 404);
  const waiting = students.filter((student: any) => !student.userId);
  const batch = waiting.slice(0, MAX_BATCH);
  const passwords = generatePupilPasswords(batch.length);
  const slips: AccountSlip[] = [];
  let changed = 0;
  for (const [index, student] of batch.entries()) {
    const passwordHash = await hashPassword(passwords[index]);
    try {
      await client.$transaction((tx: any) => attachStudentAccount(tx, actorId, student, passwordHash));
      slips.push({ studentId: student.id, name: fullName(student), admissionNo: student.admissionNo, className: student.class?.name ?? null, password: passwords[index] });
    } catch (error: any) {
      // Another administrator created this login first: theirs stands.
      if (error.status !== 409) {
        if (!slips.length) throw error;
        return { slips, alreadyHadAccount: students.length - waiting.length + changed, remaining: waiting.length - slips.length - changed };
      }
      changed += 1;
    }
  }
  return { slips, alreadyHadAccount: students.length - waiting.length + changed, remaining: waiting.length - batch.length };
}

async function accountOf(client: any, studentId: number) {
  const student = Number.isSafeInteger(studentId) && studentId > 0
    ? await client.student.findFirst({ where: { id: studentId, isArchived: false }, select: { id: true, firstName: true, lastName: true, admissionNo: true, class: { select: { name: true } }, user: { select: { id: true, role: true, authVersion: true, isArchived: true, activatedAt: true } } } })
    : null;
  if (!student) throw accessError("Active pupil not found", 404);
  if (!student.user) throw accessError("This pupil has no account yet", 409);
  if (student.user.role !== "STUDENT" || student.user.isArchived) throw accessError("This account cannot be managed here", 409);
  return student;
}

/** Replaces the password. The old one and every open session stop working at once. */
export async function resetStudentPassword(client: any, actorId: number, studentId: number): Promise<{ slip: AccountSlip }> {
  await requireAdministrator(client, actorId);
  const student = await accountOf(client, studentId);
  const [password] = generatePupilPasswords(1);
  const passwordHash = await hashPassword(password);
  await client.$transaction(async (tx: any) => {
    const updated = await tx.user.updateMany({
      where: { id: student.user.id, authVersion: student.user.authVersion, isArchived: false },
      data: { password: passwordHash, mustChangePassword: false, activatedAt: student.user.activatedAt ?? new Date(), authVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw accessError("This account changed a moment ago. Reload, then try again.", 409);
    await tx.accountAccessToken.updateMany({ where: { userId: student.user.id, consumedAt: null }, data: { consumedAt: new Date() } });
    await tx.auditLog.create({ data: { actorUserId: String(actorId), actorRole: "ADMIN", action: "USER_PASSWORD_RESET", entityType: "User", entityId: String(student.user.id), metadata: { studentId: student.id } } });
  });
  return { slip: { studentId: student.id, name: fullName(student), admissionNo: student.admissionNo, className: student.class?.name ?? null, password } };
}

/** Switches a login off or on. Either way every open session ends. */
export async function setStudentAccountActive(client: any, actorId: number, studentId: number, active: unknown) {
  if (typeof active !== "boolean") throw accessError("Choose on or off");
  await requireAdministrator(client, actorId);
  const student = await accountOf(client, studentId);
  await client.$transaction([
    client.user.update({ where: { id: student.user.id }, data: { isActive: active, authVersion: { increment: 1 } } }),
    client.auditLog.create({ data: { actorUserId: String(actorId), actorRole: "ADMIN", action: "USER_UPDATED", entityType: "User", entityId: String(student.user.id), metadata: { studentId: student.id, isActive: active } } }),
  ]);
  return { studentId: student.id, status: active ? "ON" : "OFF" };
}

/** Account status only: no password, scrambled or not, ever leaves the server here. */
export async function listStudentAccounts(client: any, classId?: number) {
  const [classes, counted, students] = await Promise.all([
    client.class.findMany({ where: { isArchived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    client.student.findMany({ where: { isArchived: false }, select: { classId: true, userId: true } }),
    classId ? client.student.findMany({
      where: { classId, isArchived: false },
      select: { id: true, firstName: true, lastName: true, admissionNo: true, user: { select: { isActive: true, isArchived: true, mustChangePassword: true, lastLoginAt: true } } },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
    }) : [],
  ]);
  return {
    classes: classes.map((entry: any) => {
      const pupils = counted.filter((student: any) => student.classId === entry.id);
      return { ...entry, pupils: pupils.length, withAccount: pupils.filter((student: any) => student.userId).length };
    }),
    students: students.map((student: any) => ({
      studentId: student.id,
      name: fullName(student),
      admissionNo: student.admissionNo,
      lastLoginAt: student.user?.lastLoginAt ?? null,
      status: !student.user ? "NONE" : !student.user.isActive || student.user.isArchived ? "OFF" : student.user.mustChangePassword ? "NEEDS_PASSWORD" : "ON",
    })),
  };
}

/** The same cleaned-up value is used to find the account and to count wrong attempts. */
export function loginIdentifier(body: any) {
  const value = typeof body?.identifier === "string" && body.identifier.trim() ? body.identifier : body?.email;
  return typeof value === "string" ? value.trim().toLowerCase().slice(0, 256) : "";
}

/** An email finds any account. Anything else is an admission number and finds only that pupil's login. */
export async function findLoginUser(client: any, identifier: string) {
  if (identifier.includes("@")) return client.user.findUnique({ where: { email: identifier } });
  const matches: Array<{ userId: number }> = await client.$queryRaw`
    SELECT s."userId" FROM "Student" s JOIN "User" u ON u."id" = s."userId"
    WHERE LOWER(BTRIM(s."admissionNo")) = ${identifier} AND s."isArchived" = false AND u."role" = 'STUDENT'
    LIMIT 2`;
  // Two pupils whose numbers differ only by capital letters cannot be told apart: refuse rather than guess.
  return matches.length === 1 ? client.user.findUnique({ where: { id: matches[0].userId } }) : null;
}
