import { openedByRollover, REPLACED_BY_REPEAT } from "./yearEnrollment.service";
/** Historical membership is evidenced by year-scoped enrollment or original records.
 * Current placement is a compatibility fallback only for an open, active term.
 * Null-year legacy enrollment is never assigned an invented year. */
export function historicalStudentWhere(classId: number, term: { id: number; academicYear?: string; isActive?: boolean; isLocked?: boolean; startDate?:Date; endDate?:Date }, yearOpenedByRollover=false) : any {
  return { OR: [
    ...(term.academicYear && term.startDate && term.endDate ? [{ classEnrollments: { some: { classId, academicYear: term.academicYear, AND:[{OR:[{source:null},{NOT:{source:{startsWith:REPLACED_BY_REPEAT}}}]},{OR:[{startedAt:null},{startedAt:{lte:term.endDate}}]},{OR:[{endedAt:null},{endedAt:{gte:term.startDate}}]}] } } }] : []),
    { reportCards: { some: { classId, termId: term.id } } },
    { grades: { some: { termId: term.id, term: { classId } } } },
    { scores: { some: { assignment: { termId: term.id, teacherSubject: { classId } } } } },
    { assessmentScores: { some: { assessment: { classId, termId: term.id } } } },
    { attendanceEntries: { some: { session: { classId, termId: term.id } } } },
    // Present class counts only while the pupil's year is unrecorded, and never in a year a rollover opened.
    ...(term.isActive && !term.isLocked && !yearOpenedByRollover ? [{ classId, isArchived: false, placementStatus: "ENROLLED", classEnrollments: { none: { status: "CURRENT", academicYear: { not: null } } } }] : []),
  ] };
}
export async function termRosterWhere(client: any, classId: number, term: Parameters<typeof historicalStudentWhere>[1]) {
  return historicalStudentWhere(classId, term, await openedByRollover(client, term.academicYear));
}
export async function historicalScope(client: any, classId: number, termId: number) {
  const term = await client.term.findFirst({ where: { id: termId, classId } });
  if (!term) throw Object.assign(new Error("Term does not belong to this class"), { status: 400 });
  return termRosterWhere(client, classId, term);
}
export async function historicalTeacherAllowed(client: any, teacherId: number, classId: number, termId: number, subjectId?: number) {
  const term = await client.term.findFirst({ where: { id: termId, classId } });
  if (!term) return false;
  if (await client.academicTeachingAssignment.findFirst({ where: { teacherId, classId, termId, ...(subjectId ? { subjectId } : {}) } })) return true;
  if (await client.assignment.findFirst({ where: { termId, teacherSubject: { teacherId, classId, ...(subjectId ? { subjectId } : {}) } } })) return true;
  if(await client.academicTeachingAssignment.findFirst({where:{classId,termId,...(subjectId?{subjectId}:{})}}))return false;
  return Boolean(term.isActive && !term.isLocked && await client.teacherSubject.findFirst({ where: { teacherId, classId, isActive: true, ...(subjectId ? { subjectId } : {}) } }));
}

export async function resolveHistoricalTerm(client:any,classId:number,value:string,academicYear?:string){
 if(/^\d+$/.test(value))return client.term.findFirst({where:{id:Number(value),classId}});
 const terms=await client.term.findMany({where:{classId,name:{equals:value.replace(/^term\s*/i,"Term ").trim(),mode:"insensitive"},...(academicYear?{academicYear}:{})},orderBy:{id:"asc"}});
 if(terms.length>1)throw Object.assign(new Error("This term name exists in multiple years. Select an exact academic year and term."),{status:409});
 return terms[0]??null;
}
