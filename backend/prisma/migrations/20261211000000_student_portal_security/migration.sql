-- AlterTable
ALTER TABLE "User" ADD COLUMN     "activatedAt" TIMESTAMP(3),
ADD COLUMN     "authVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "AccountAccessToken" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "issuedVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountAccessToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthThrottle" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthThrottle_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "StudentGradeRelease" (
    "id" TEXT NOT NULL,
    "studentId" INTEGER NOT NULL,
    "termId" INTEGER NOT NULL,
    "subjectId" INTEGER NOT NULL,
    "releasedById" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentGradeRelease_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountAccessToken_tokenHash_key" ON "AccountAccessToken"("tokenHash");

-- CreateIndex
CREATE INDEX "AccountAccessToken_userId_purpose_idx" ON "AccountAccessToken"("userId", "purpose");

-- CreateIndex
CREATE INDEX "StudentGradeRelease_studentId_termId_revokedAt_idx" ON "StudentGradeRelease"("studentId", "termId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudentGradeRelease_studentId_termId_subjectId_key" ON "StudentGradeRelease"("studentId", "termId", "subjectId");

-- AddForeignKey
ALTER TABLE "AccountAccessToken" ADD CONSTRAINT "AccountAccessToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Enforce snapshot ownership and immutable released values at the database boundary.
ALTER TABLE "StudentGradeRelease" ADD CONSTRAINT "StudentGradeRelease_student_fk" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT;
ALTER TABLE "StudentGradeRelease" ADD CONSTRAINT "StudentGradeRelease_term_fk" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT;
ALTER TABLE "StudentGradeRelease" ADD CONSTRAINT "StudentGradeRelease_subject_fk" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT;
ALTER TABLE "StudentGradeRelease" ADD CONSTRAINT "StudentGradeRelease_actor_fk" FOREIGN KEY ("releasedById") REFERENCES "User"("id") ON DELETE RESTRICT;
ALTER TABLE "AccountAccessToken" ADD CONSTRAINT "AccountAccessToken_purpose_check" CHECK ("purpose" IN ('ACTIVATE','RESET'));
CREATE UNIQUE INDEX "AccountAccessToken_one_pending" ON "AccountAccessToken"("userId","purpose") WHERE "consumedAt" IS NULL;
CREATE FUNCTION protect_student_release_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Released snapshots cannot be deleted'; END IF;
 IF NEW."payload" IS DISTINCT FROM OLD."payload" OR NEW."studentId" IS DISTINCT FROM OLD."studentId" OR NEW."termId" IS DISTINCT FROM OLD."termId" OR NEW."subjectId" IS DISTINCT FROM OLD."subjectId" OR NEW."releasedById" IS DISTINCT FROM OLD."releasedById" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW."id" IS DISTINCT FROM OLD."id" THEN RAISE EXCEPTION 'Released snapshots are immutable'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "StudentGradeRelease_immutable" BEFORE UPDATE OR DELETE ON "StudentGradeRelease" FOR EACH ROW EXECUTE FUNCTION protect_student_release_snapshot();
