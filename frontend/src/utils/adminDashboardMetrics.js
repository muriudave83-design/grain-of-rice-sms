export function calculateDashboardFinance(fees) {
  const totals = fees.reduce((result, fee) => ({
    totalFees: result.totalFees + (Number(fee.amount) || 0),
    totalPaid: result.totalPaid + (Number(fee.paid) || 0),
  }), { totalFees: 0, totalPaid: 0 });
  return { ...totals, totalOutstanding: totals.totalFees - totals.totalPaid };
}

/** Pupils at the school now. Graduates and leavers keep their records but are not counted. */
export const presentPupils = (students) => students.filter((pupil) => !pupil.isArchived && (pupil.placementStatus ?? "ENROLLED") === "ENROLLED");

/** Pre-primary first, then the grades in number order, then anything else. */
export function pupilsByClass(classes, students) {
  const counts = new Map();
  for (const pupil of presentPupils(students)) counts.set(pupil.classId, (counts.get(pupil.classId) ?? 0) + 1);
  const place = ({ name }) => (/^(pp|pre|play|baby|nursery|kinder)/i.test(name) ? 0 : /^grade/i.test(name) ? 1 : 2);
  return classes
    .map((entry) => ({ id: entry.id, name: entry.name, count: counts.get(entry.id) ?? 0 }))
    .sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name, "en", { numeric: true }));
}

const dayOf = (value) => String(value).slice(0, 10);

/** Every class has its own term record. The administrator thinks of them as one term, so join them by name and year. */
export function currentSchoolTerm(terms, today) {
  const groups = new Map();
  for (const term of terms) {
    if (term.class?.isArchived || !term.startDate || !term.endDate) continue;
    const key = `${term.academicYear}|${term.name}`;
    const group = groups.get(key) ?? { name: term.name, academicYear: term.academicYear, start: dayOf(term.startDate), end: dayOf(term.endDate), openClasses: 0 };
    if (dayOf(term.startDate) < group.start) group.start = dayOf(term.startDate);
    if (dayOf(term.endDate) > group.end) group.end = dayOf(term.endDate);
    if (term.isActive !== false && !term.isLocked) group.openClasses += 1;
    groups.set(key, group);
  }
  const latest = [...groups.values()].sort((a, b) => b.start.localeCompare(a.start));
  const term = latest.find((group) => group.start <= today) ?? latest.at(-1);
  if (!term) return null;
  const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
  const length = Math.max(days(term.start, term.end), 1);
  return {
    ...term,
    state: today < term.start ? "ahead" : today > term.end ? "ended" : "running",
    daysLeft: Math.max(days(today, term.end), 0),
    percent: Math.round(Math.min(Math.max(days(term.start, today) / length, 0), 1) * 100),
  };
}

export const localDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function shiftDay(day, amount) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Monday to Friday of the week that holds this day. */
export function schoolWeek(day) {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return [0, 1, 2, 3, 4].map((offset) => shiftDay(day, offset - weekday));
}

/** Rounded, but never 100 while somebody is missing, and never 0 while somebody is there. */
export function wholePercent(part, whole) {
  const rounded = Math.round((part / whole) * 100);
  if (rounded === 100 && part < whole) return 99;
  return rounded === 0 && part > 0 ? 1 : rounded;
}

/** `unfinished` is everybody without a full day on the register: not marked, or only half the day marked. */
export function attendanceDay(date, summary) {
  const present = Number(summary.present) || 0;
  const absent = Number(summary.absent) || 0;
  const marked = present + absent;
  return { date, present, absent, unfinished: Math.max((Number(summary.totalStudents) || 0) - marked, 0), marked, rate: marked ? wholePercent(present, marked) : null };
}

export function disciplineByType(records, term) {
  const types = new Map();
  let total = 0;
  for (const record of records) {
    if (!term || record.term?.name !== term.name || record.term?.academicYear !== term.academicYear) continue;
    total += 1;
    const label = String(record.type ?? "").trim() || "Other";
    const entry = types.get(label.toLowerCase()) ?? { label, count: 0 };
    entry.count += 1;
    types.set(label.toLowerCase(), entry);
  }
  return { total, types: [...types.values()].sort((a, b) => b.count - a.count) };
}
