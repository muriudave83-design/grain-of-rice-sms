import { Request, Response } from "express";
import { prisma } from "../prisma/client";
import { deleteTermData, getTermDeletePreview } from "../services/termDeletion.service";
import { getStartNewTermPreview, startNewTermForActiveClasses } from "../services/startNewTerm.service";
import { assertYearMayOpen, notPrepared, termState } from "../services/yearEnrollment.service";

/** A prepared term is opened, not started again. Without this the button would answer that it created nothing. */
async function assertNotPrepared(academicYear: string, name: string) {
  const term = await prisma.term.findFirst({ where: { academicYear, name, isActive: false, isLocked: false, class: { isArchived: false } }, select: { id: true } });
  if (term) throw { status: 409, message: `${name} ${academicYear} is already prepared. Open it from Academic Year Rollover.` };
}

export async function previewStartNewTerm(req: Request, res: Response) {
  try {
    const preview = await getStartNewTermPreview(prisma, req.body);
    await assertYearMayOpen(prisma, preview.proposal.academicYear);
    await assertNotPrepared(preview.proposal.academicYear, preview.proposal.name);
    return res.json(preview);
  } catch (error: any) {
    return res.status(error?.status ?? 500).json({
      message: error?.message ?? "Failed to preview new Term",
      ...(error?.conflicts ? { conflicts: error.conflicts } : {}),
    });
  }
}

export async function startNewTerm(req: Request, res: Response) {
  try {
    await assertYearMayOpen(prisma, String(req.body?.academicYear ?? "").trim());
    await assertNotPrepared(String(req.body?.academicYear ?? "").trim(), String(req.body?.name ?? "").trim());
    const result = await startNewTermForActiveClasses(prisma, req.body, req.body?.confirmation);
    return res.status(201).json({
      message: `${result.totalCreated} class-specific Terms created successfully`,
      created: result.created,
      skipped: result.skipped,
      totalCreated: result.totalCreated,
      totalSkipped: result.totalSkip,
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(409).json({ message: "A matching Term was created concurrently. Preview again." });
    }
    return res.status(error?.status ?? 500).json({
      message: error?.message ?? "Start New Term rolled back",
      ...(error?.conflicts ? { conflicts: error.conflicts } : {}),
    });
  }
}

// GET /api/admin/terms
export async function getTerms(
  req: Request,
  res: Response
) {
  try {
    const terms = await prisma.term.findMany({
      // Terms that are prepared but not opened are listed only where the administrator manages terms.
      where: req.user?.role === "ADMIN" && req.query.prepared === "true" ? {} : notPrepared,
      orderBy: {
        createdAt: "desc",
      },

      include: {
        assignments: {
          select: { id: true },
        },

        grades: {
          select: { id: true },
        },

        attendanceSessions: {
          select: { id: true },
        },

        reportCards: {
          select: { id: true },
        },

        reportComments: {
          select: { id: true },
        },

        discipline: {
          select: { id: true },
        },

        transcripts: {
          select: { id: true },
        },

        assessments: {
          select: { id: true },
        },

        class: true,
      },
    });

    const finished = new Set((await prisma.finishedAcademicYear.findMany({ select: { academicYear: true } })).map((entry) => entry.academicYear));
    const formattedTerms = terms.map((term) => {
      const usageCount =
        term.assignments.length +
        term.grades.length +
        term.attendanceSessions.length +
        term.reportCards.length +
        term.reportComments.length +
        term.discipline.length +
        term.transcripts.length +
        term.assessments.length;

      return {
        ...term,
        isFinished: finished.has(term.academicYear),

        hasAcademicData:
          usageCount > 0,

        usageCount,

        stats: {
          assignments:
            term.assignments.length,

          grades:
            term.grades.length,

          attendance:
            term.attendanceSessions.length,

          reports:
            term.reportCards.length,

          comments:
            term.reportComments.length,

          discipline:
            term.discipline.length,

          transcripts:
            term.transcripts.length,

          assessments:
            term.assessments.length,
        },
      };
    });

    return res.json(formattedTerms);

  } catch (error: any) {
    (void [error], console.error("School operation event: termController.ts"));

    return res.status(500).json({
      message: "Failed to fetch terms",
      error: error.message,
    });
  }
}

// POST /api/admin/terms
export async function createTerm(
  req: Request,
  res: Response
) {
  try {
    const {
      name,
      startDate,
      endDate,
      academicYear,
      classId,
    } = req.body;

    if (!name || !academicYear) {
      return res.status(400).json({
        message:
          "Name and academic year are required",
      });
    }

    await assertYearMayOpen(prisma, String(academicYear));
    const term = await prisma.term.create({
      data: {
        name,

        academicYear:
          String(academicYear),

        ...(startDate && {
          startDate: new Date(startDate),
        }),

        ...(endDate && {
          endDate: new Date(endDate),
        }),

        ...(classId && {
          classId: Number(classId),
        }),
      },
    });

    return res.status(201).json(term);

  } catch (error: any) {
    (void ["CREATE TERM ERROR:",error], console.error("School operation event: termController.ts"));

    if (error?.status) return res.status(error.status).json({ message: error.message });
    return res.status(500).json({
      message: "Failed to create term",
      error: error.message,
    });
  }
}

// TOGGLE LOCK
export const toggleTermLock = async (
  req: Request,
  res: Response
) => {
  try {
    const id = Number(req.params.id);

    const term = await prisma.term.findUnique({
      where: { id },
    });

    if (!term) {
      return res.status(404).json({
        message: "Term not found",
      });
    }
    if (termState(term) === "PREPARED") {
      return res.status(409).json({ message: "This term has not been opened yet. Open it from Academic Year Rollover." });
    }

    const updated = await prisma.term.update({
      where: { id },
      data: {
        isLocked: !term.isLocked,
        // Without this, unlocking a closed term would make it look prepared and hide it.
        ...(term.isLocked && { isActive: true }),
      },
    });

    return res.json(updated);

  } catch (error: any) {
    (void [error], console.error("School operation event: termController.ts"));

    return res.status(500).json({
      message:
        "Failed to toggle term lock",
      error: error.message,
    });
  }
};

// UPDATE TERM
export async function updateTerm(
  req: Request,
  res: Response
) {
  try {
    const id = Number(req.params.id);

    const {
      name,
      academicYear,
      startDate,
      endDate,
      classId,
      isLocked,
    } = req.body;

    const existing = await prisma.term.findUnique({ where: { id }, select: { academicYear: true, classId: true, isActive: true, isLocked: true, _count: { select: { assignments: true, assessments: true, grades: true, reportCards: true, attendanceSessions: true } } } });
    if (!existing) return res.status(404).json({ message: "Term not found" });
    if (termState(existing) === "PREPARED" && isLocked !== undefined && isLocked !== existing.isLocked) {
      return res.status(409).json({ message: "This term has not been opened yet. Open it from Academic Year Rollover." });
    }
    const moves = (academicYear !== undefined && String(academicYear) !== existing.academicYear) || (classId && Number(classId) !== existing.classId);
    if (moves && Object.values(existing._count).some((count) => count > 0)) {
      return res.status(409).json({ message: "This term already has records, so its year and class cannot change." });
    }
    if (academicYear !== undefined && String(academicYear) !== existing.academicYear) await assertYearMayOpen(prisma, String(academicYear));

    const updated = await prisma.term.update({
      where: { id },

      data: {
        ...(name !== undefined && {
          name,
        }),

        ...(academicYear !== undefined && {
          academicYear,
        }),

        ...(startDate !== undefined && {
          startDate: startDate
            ? new Date(startDate)
            : undefined,
        }),

        ...(endDate !== undefined && {
          endDate: endDate
            ? new Date(endDate)
            : undefined,
        }),

        ...(classId && {
          classId: Number(classId),
        }),

        ...(isLocked !== undefined && {
          isLocked,
          ...(isLocked === false && existing.isLocked && { isActive: true }),
        }),
      },
    });

    return res.json(updated);

  } catch (error: any) {
    (void [error], console.error("School operation event: termController.ts"));

    if (error?.status) return res.status(error.status).json({ message: error.message });
    return res.status(500).json({
      message: "Failed to update term",
      error: error.message,
    });
  }
}

export async function getTermDeletePreviewController(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: "Invalid term ID" });
  try {
    return res.json(await getTermDeletePreview(prisma, id));
  } catch (error: any) {
    return res.status(error?.status ?? 500).json({ message: error?.message ?? "Failed to preview term deletion" });
  }
}

// DELETE TERM AND ITS PROVEN TERM-OWNED DATA
export async function deleteTerm(
  req: Request,
  res: Response
) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: "Invalid term ID" });
    const preview = await deleteTermData(prisma, id, req.body?.confirmation);
    return res.json({
      success: true,
      message: `Term and ${preview.totalRelatedRecords} related records deleted successfully`,
      deleted: preview.willDelete,
    });

  } catch (error: any) {
    (void [error], console.error("School operation event: termController.ts"));
    if (error?.status) return res.status(error.status).json({ message: error.message });
    if (error?.code === "P2003") {
      return res.status(409).json({
        message: "Cannot delete this Term because unresolved records still reference it. Term deletion rolled back.",
      });
    }
    return res.status(500).json({ message: "Term deletion rolled back" });
  }
}
