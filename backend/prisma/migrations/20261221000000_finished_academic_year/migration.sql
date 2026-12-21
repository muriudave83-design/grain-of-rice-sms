-- Adds two empty tables and the protection of finished years. No existing row is changed.
-- Until an administrator finishes a year, "FinishedAcademicYear" is empty and nothing behaves differently.

-- Give up after five seconds instead of making the school wait behind a busy table. A failed run changes nothing.
SET lock_timeout = '5s';

CREATE TABLE "FinishedAcademicYear" (
    "academicYear" TEXT NOT NULL,
    "finishedById" INTEGER NOT NULL,
    "finishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinishedAcademicYear_pkey" PRIMARY KEY ("academicYear"),
    CONSTRAINT "FinishedAcademicYear_finishedById_fkey" FOREIGN KEY ("finishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "RolloverDraft" (
    "sourceYear" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "plan" JSONB NOT NULL,
    "savedById" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RolloverDraft_pkey" PRIMARY KEY ("sourceYear"),
    CONSTRAINT "RolloverDraft_savedById_fkey" FOREIGN KEY ("savedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Refuses every insert, change and deletion in a finished year, whichever screen, script or cascade it comes from.
-- The argument says how a row leads to its year.
CREATE FUNCTION refuse_finished_year() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item jsonb;
  year text;
BEGIN
  -- Finishing a year waits for work already being saved, and later work waits for it.
  PERFORM pg_advisory_xact_lock_shared(62112028);
  IF EXISTS (SELECT 1 FROM "FinishedAcademicYear") THEN
    FOREACH item IN ARRAY ARRAY[
      CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
      CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END
    ] LOOP
      CONTINUE WHEN item IS NULL;
      year := CASE TG_ARGV[0]
        WHEN 'year' THEN item->>'academicYear'
        -- A register or discipline record outside every term belongs to the year of its date in Kenya.
        WHEN 'term' THEN COALESCE(
          (SELECT t."academicYear" FROM "Term" t WHERE t.id = (item->>'termId')::int),
          CASE WHEN item->>'termId' IS NULL AND item->>'date' IS NOT NULL THEN to_char((item->>'date')::timestamp + interval '3 hours', 'YYYY') END)
        WHEN 'assignment' THEN (SELECT t."academicYear" FROM "Assignment" a JOIN "Term" t ON t.id = a."termId" WHERE a.id = (item->>'assignmentId')::int)
        WHEN 'assessment' THEN (SELECT t."academicYear" FROM "Assessment" a JOIN "Term" t ON t.id = a."termId" WHERE a.id = (item->>'assessmentId')::int)
        WHEN 'reportCard' THEN (SELECT t."academicYear" FROM "ReportCard" r JOIN "Term" t ON t.id = r."termId" WHERE r.id = (item->>'reportCardId')::int)
        WHEN 'transcript' THEN (SELECT t."academicYear" FROM "Transcript" r JOIN "Term" t ON t.id = r."termId" WHERE r.id = (item->>'transcriptId')::int)
        WHEN 'period' THEN (SELECT p."academicYear" FROM "TeachingGroupPeriod" p WHERE p.id = (item->>'teachingGroupPeriodId')::int)
        WHEN 'session' THEN (
          SELECT COALESCE(t."academicYear", to_char(s.date + interval '3 hours', 'YYYY'))
          FROM "AttendanceSession" s LEFT JOIN "Term" t ON t.id = s."termId" WHERE s.id = (item->>'attendanceSessionId')::int)
      END;
      IF EXISTS (SELECT 1 FROM "FinishedAcademicYear" f WHERE f."academicYear" = year) THEN
        RAISE EXCEPTION 'FINISHED_YEAR %', year;
      END IF;
    END LOOP;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE pair text[];
BEGIN
  FOREACH pair SLICE 1 IN ARRAY ARRAY[
    ['Term', 'year'], ['StudentClassEnrollment', 'year'], ['TeachingGroupPeriod', 'year'],
    ['Assignment', 'term'], ['Assessment', 'term'], ['Grade', 'term'], ['ReportCard', 'term'], ['ReportComment', 'term'],
    ['Transcript', 'term'], ['AttendanceSession', 'term'], ['Discipline', 'term'], ['GradeContributionScope', 'term'],
    ['StudentGradeRelease', 'term'], ['AcademicTeachingAssignment', 'term'], ['TeachingGroupTerm', 'term'],
    ['Score', 'assignment'], ['CombinedAssignmentChild', 'assignment'], ['AssessmentScore', 'assessment'],
    ['ReportCardSubjectEntry', 'reportCard'], ['TranscriptEntry', 'transcript'], ['AttendanceEntry', 'session'], ['CombinedAssignment', 'period']
  ] LOOP
    EXECUTE format('CREATE TRIGGER refuse_finished_year BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_finished_year(%L)', pair[1], pair[2]);
  END LOOP;
END $$;

-- Finishing a year is final: the record itself cannot be changed or removed by the application.
CREATE FUNCTION keep_finished_year() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  RAISE EXCEPTION 'FINISHED_YEAR %', OLD."academicYear";
END $$;
CREATE TRIGGER keep_finished_year BEFORE UPDATE OR DELETE ON "FinishedAcademicYear" FOR EACH ROW EXECUTE FUNCTION keep_finished_year();

RESET lock_timeout;
