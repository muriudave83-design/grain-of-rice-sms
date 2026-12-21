/** Works out the usual next class from class names such as PP1, PP2, "Grade 4" and "Grade 4 East". Only ever a suggestion. */
export type SchoolClass = { id: number; name: string };
export type ClassSuggestion = { action: "PROMOTE" | "GRADUATE" | "UNCLEAR"; destinationClassId: number | null; reason: string };

const FINAL_GRADE = 9;

/** PP1 is 1, PP2 is 2, Grade 1 is 3 and so on. Null when the name does not say exactly one grade. */
export function classLevel(name: string): { level: number; stream: string } | null {
  const text = name.trim().toUpperCase().replace(/\s+/g, " ");
  const matches = [...text.matchAll(/\b(?:(PP|PRE ?-?PRIMARY) ?([12])|(?:GRADE|GR|G) ?(\d{1,2}))(?!\d)/g)];
  if (matches.length !== 1) return null;
  const [found, early, earlyNumber, grade] = matches[0];
  const rest = text.replace(found, " ");
  // "Grade 4/5", "Grade 4 & 5" or "Grade 4 and 5" name two grades. The administrator must choose.
  if (/[/&+,]|\bAND\b|\d/.test(rest)) return null;
  const level = early ? Number(earlyNumber) : Number(grade) + 2;
  const stream = rest.replace(/[()\-_.]/g, " ").replace(/\s+/g, " ").trim();
  return level >= 1 && level <= FINAL_GRADE + 2 ? { level, stream } : null;
}

/** PP1, PP2, Grade 1 and so on. Names that show no single grade come last. */
export const byGrade = (a: { name: string }, b: { name: string }) =>
  (classLevel(a.name)?.level ?? 99) - (classLevel(b.name)?.level ?? 99) || a.name.localeCompare(b.name, "en", { numeric: true });

export function suggestNextClass(source: SchoolClass, classes: SchoolClass[]): ClassSuggestion {
  const unclear = (reason: string): ClassSuggestion => ({ action: "UNCLEAR", destinationClassId: null, reason });
  const own = classLevel(source.name);
  if (!own) return unclear("The class name does not show one grade. Choose the next class.");
  if (own.level === FINAL_GRADE + 2) return { action: "GRADUATE", destinationClassId: null, reason: `Grade ${FINAL_GRADE} is the last grade` };
  const next = classes.filter((entry) => classLevel(entry.name)?.level === own.level + 1);
  if (!next.length) return unclear("The next grade does not exist yet. Add the class, or choose another.");
  const sameStream = next.filter((entry) => classLevel(entry.name)!.stream === own.stream);
  const choice = sameStream.length === 1 ? sameStream[0] : next.length === 1 ? next[0] : null;
  return choice
    ? { action: "PROMOTE", destinationClassId: choice.id, reason: "Next grade" }
    : unclear("More than one class has the next grade. Choose one.");
}
