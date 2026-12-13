-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "placementStatus" TEXT NOT NULL DEFAULT 'ENROLLED';

-- AlterTable
ALTER TABLE "StudentClassEnrollment" ADD COLUMN     "academicYear" TEXT;

-- CreateTable
CREATE TABLE "AcademicRollover" (
    "id" TEXT NOT NULL,
    "actorId" INTEGER NOT NULL,
    "sourceYear" TEXT NOT NULL,
    "destinationYear" TEXT NOT NULL,
    "intentHash" TEXT NOT NULL,
    "previewHash" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "preview" JSONB NOT NULL,
    "result" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PREVIEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AcademicRollover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademicTeachingAssignment" (
    "id" TEXT NOT NULL,
    "termId" INTEGER NOT NULL,
    "teacherSubjectId" INTEGER NOT NULL,
    "teacherId" INTEGER NOT NULL,
    "classId" INTEGER NOT NULL,
    "subjectId" INTEGER NOT NULL,

    CONSTRAINT "AcademicTeachingAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcademicRollover_sourceYear_status_idx" ON "AcademicRollover"("sourceYear", "status");

-- CreateIndex
CREATE INDEX "AcademicTeachingAssignment_teacherId_termId_idx" ON "AcademicTeachingAssignment"("teacherId", "termId");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicTeachingAssignment_termId_teacherSubjectId_key" ON "AcademicTeachingAssignment"("termId", "teacherSubjectId");

-- AddForeignKey
ALTER TABLE "AcademicRollover" ADD CONSTRAINT "AcademicRollover_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicTeachingAssignment" ADD CONSTRAINT "AcademicTeachingAssignment_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicTeachingAssignment" ADD CONSTRAINT "AcademicTeachingAssignment_teacherSubjectId_fkey" FOREIGN KEY ("teacherSubjectId") REFERENCES "TeacherSubject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicTeachingAssignment" ADD CONSTRAINT "AcademicTeachingAssignment_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicTeachingAssignment" ADD CONSTRAINT "AcademicTeachingAssignment_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicTeachingAssignment" ADD CONSTRAINT "AcademicTeachingAssignment_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Refuse ambiguous current enrollment. Never silently repair or backfill history.
CREATE UNIQUE INDEX "StudentClassEnrollment_one_current" ON "StudentClassEnrollment"("studentId") WHERE status='CURRENT';
CREATE UNIQUE INDEX "AcademicRollover_completed_source" ON "AcademicRollover"("sourceYear") WHERE status='COMPLETED';
CREATE UNIQUE INDEX "AcademicRollover_completed_destination" ON "AcademicRollover"("destinationYear") WHERE status='COMPLETED';
ALTER TABLE "AcademicRollover" ADD CONSTRAINT "AcademicRollover_status_check" CHECK(status IN ('PREVIEW','COMPLETED'));
ALTER TABLE "Student" ADD CONSTRAINT "Student_placement_status_check" CHECK("placementStatus" IN ('ENROLLED','GRADUATED','LEFT'));
CREATE FUNCTION protect_completed_rollover() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.status='COMPLETED' THEN RAISE EXCEPTION 'Completed rollover is immutable; use audited forward correction'; END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Rollover history must be retained'; END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW."actorId" IS DISTINCT FROM OLD."actorId" OR NEW.plan IS DISTINCT FROM OLD.plan OR NEW."previewHash" IS DISTINCT FROM OLD."previewHash" OR NEW."intentHash" IS DISTINCT FROM OLD."intentHash" OR NEW.preview IS DISTINCT FROM OLD.preview OR NEW."sourceYear" IS DISTINCT FROM OLD."sourceYear" OR NEW."destinationYear" IS DISTINCT FROM OLD."destinationYear" THEN RAISE EXCEPTION 'Frozen rollover preview cannot change'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_rollover_history BEFORE UPDATE OR DELETE ON "AcademicRollover" FOR EACH ROW EXECUTE FUNCTION protect_completed_rollover();
