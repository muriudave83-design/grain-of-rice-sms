import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(__dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const currentAuthorizationFiles = [
  "controllers/teacher.controller.ts",
  "controllers/teacherAssignmentController.ts",
  "controllers/assessmentController.ts",
  "controllers/attendance.controller.ts",
  "controllers/attendance/markAttendance.controller.ts",
  "middlewares/teacherAssignmentGuard.ts",
  "middlewares/ownershipMiddleware.ts",
  "routes/assessmentRoutes.ts",
  "routes/assessmentScores.routes.ts",
  "routes/gradebookRoutes.ts",
  "routes/reportCardReadRoutes.ts",
  "routes/reportCardRoutes.ts",
  "routes/studentRoutes.ts",
  "routes/teacher.routes.ts",
  "routes/teacherAssignments.routes.ts",
  "services/assignmentDeletion.service.ts",
  "services/attendance/attendanceSession.service.ts",
  "services/teacherDiscipline.service.ts",
];

test("current TeacherSubject authorization paths explicitly require active assignments", () => {
  for (const file of currentAuthorizationFiles) {
    const source = read(file);
    assert.match(source, /isActive\s*:\s*true/, `${file} has no active-assignment predicate`);
  }
});

// These only read. A former teacher may view the terms they taught, so each asks historicalTeacherAllowed instead.
const viewOnlyFiles = [
  "controllers/attendance/getAttendanceSession.controller.ts",
  "controllers/gradebookController.ts",
  "controllers/gradebookGrid.controller.ts",
  "controllers/reportCardPdf.controller.ts",
];

test("viewing past terms is checked per term, and the files that allow it cannot change records", () => {
  for (const file of viewOnlyFiles) {
    const source = read(file);
    assert.match(source, /await historicalTeacherAllowed\(/, `${file} has no per-term check`);
    assert.doesNotMatch(source, /\.(?:create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw/, `${file} changes records`);
  }
  assert.match(read("services/historicalEnrollment.service.ts"), /term\.isActive && !term\.isLocked && await client\.teacherSubject\.findFirst\(\{ where: \{ teacherId, classId, isActive: true/);
});

test("every register change and transcript creation needs a current assignment, not past teaching", () => {
  const mark = read("controllers/attendance/markAttendance.controller.ts"), save = read("controllers/attendance/saveAttendanceRecords.controller.ts");
  assert.match(mark, /function canManageClass[\s\S]*?isActive: true, class: \{ isArchived: false \}/);
  assert.equal(mark.match(/await canManageClass\(req\.user, classId\)/g)?.length, 3);
  assert.ok(save.indexOf("await canManageClass(req.user, session.classId)") > 0 && save.indexOf("await canManageClass(") < save.indexOf("attendanceEntry.upsert"));
  const transcripts = read("controllers/teacher.controller.ts").split("export const generateTranscripts")[1];
  assert.match(transcripts, /isActive: true, class: \{ isArchived: false \}[\s\S]*?if \(!assigned\) \{\s*return res\.status\(403\)/);
  for (const source of [mark, save, transcripts]) assert.doesNotMatch(source, /historicalTeacherAllowed/);
});

test("class-level access uses any active subject and subject writes retain subject identity", () => {
  assert.match(read("controllers/teacher.controller.ts"), /where:\s*\{\s*classId[^}]*teacherId[^}]*isActive:\s*true/);
  assert.match(read("middlewares/teacherAssignmentGuard.ts"), /teacherId:[\s\S]*classId,[\s\S]*subjectId,[\s\S]*isActive:\s*true/);
});

test("old assignment mutation checks active TeacherSubject ownership", () => {
  const source = read("controllers/teacher.controller.ts") + read("services/assignmentDeletion.service.ts");
  assert.match(source, /teacherSubject:\s*\{[\s\S]*teacherId:[\s\S]*isActive:\s*true/);
});

test("Admin lifecycle routes are Admin-only and normal UI has no physical delete call", () => {
  const routes = read("routes/admin/admin.teacherSubjects.routes.ts");
  assert.match(routes, /teacher-subjects\/:id\/deactivate[\s\S]*requireRole\(\["ADMIN"\]\)/);
  assert.match(routes, /teacher-subjects\/:id\/reactivate[\s\S]*requireRole\(\["ADMIN"\]\)/);
  const ui = fs.readFileSync(path.resolve(root, "../../frontend/src/pages/admin/AdminTeacherSubjectAssignments.jsx"), "utf8");
  assert.doesNotMatch(ui, /apiClient\.delete/);
  assert.match(ui, /Historical assignments, scores, comments and reports will remain unchanged/);
});

test("Admin assignment POST reactivates an inactive exact match and permits replacement teachers", () => {
  const source = read("routes/admin/admin.teacherSubjects.routes.ts");
  assert.match(source, /where:\s*\{ teacherId, subjectId, classId \}/);
  assert.match(source, /if \(existing\)[\s\S]*data:\s*\{ isActive:\s*true \}/);
  assert.doesNotMatch(source, /classId_subjectId_isActive|one.active|single.active/i);
});

test("historical report resolution deliberately retains inactive TeacherSubjects", () => {
  const source = read("services/authoritativeReport.service.ts");
  const teacherSubjects = source.match(/teacherSubjects:\s*\{[\s\S]*?assignments:/)?.[0] ?? "";
  assert.match(teacherSubjects, /where:\s*\{ classId: input\.classId \}/);
  assert.match(teacherSubjects, /isActive:\s*true/);
  assert.doesNotMatch(teacherSubjects, /where:\s*\{[^}]*isActive:\s*true/);
});

test("Admin subject options come only from active ClassSubject structure, not TeacherSubject history", () => {
  const source = read("routes/admin/admin.classSubjects.routes.ts");
  assert.match(source, /classSubject\.findMany/);
  assert.match(source, /where:\s*\{ classId, subject:\s*\{ isArchived:\s*false \} \}/);
  assert.doesNotMatch(source, /teacherSubject\.find/);
  assert.match(source, /requireRole\(\[Role\.ADMIN\]\)/);
});

test("subject-first assignment class lookup is Admin-only and excludes archived classes", () => {
  const source = read("routes/admin/admin.classSubjects.routes.ts");
  const subjectRoute = source.indexOf('"/class-subjects/by-subject/:subjectId"');
  const classRoute = source.indexOf('"/class-subjects/:classId"');
  assert.ok(subjectRoute >= 0 && subjectRoute < classRoute, "specific by-subject route must precede dynamic class route");
  assert.match(source.slice(subjectRoute, classRoute), /requireRole\(\[Role\.ADMIN\]\)/);
  assert.match(source.slice(subjectRoute, classRoute), /class:\s*\{ isArchived:\s*false \}/);
  assert.doesNotMatch(read("routes/admin/admin.subjects.routes.ts"), /subjects\/:id\/assign-teacher/);
});
