/** The thinking behind the Academic Year Rollover page. No screen parts here, so it can be tested on its own. The server always decides in the end. */
export const ACTIONS = { PROMOTE: "Move up", REPEAT: "Repeat", GRADUATE: "Graduate", LEAVE: "Leave the school", HOLD: "Hold" };
export const NEEDS_CLASS = ["PROMOTE", "REPEAT"];
export const TERM_NAMES = ["Term 1", "Term 2", "Term 3"];

export const nameOf = (pupil) => `${pupil.firstName} ${pupil.lastName ?? ""}`.trim();
export const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
export const listOf = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
export const dayOf = (value) => (value ? String(value).slice(0, 10) : "");

// Dates are always written with the month as a word, because some computers show the month before the day.
const dateWith = (options) => new Intl.DateTimeFormat("en-GB", options);
const asDay = (value) => new Date(`${dayOf(value)}T00:00:00Z`);
export const longDate = (value) => (value ? dateWith({ weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(asDay(value)).replace(",", "") : "");
export const shortDate = (value) => (value ? dateWith({ day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(asDay(value)) : "");
export const termDates = (term) => `${shortDate(term.startDate)} to ${shortDate(term.endDate)}`;
export const moment = (value) => dateWith({ day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" }).format(new Date(value));

const DAY = 86_400_000;
const SHORTEST = 6 * 7, LONGEST = 18 * 7;

/** Points out dates that look wrong, above all a swapped day and month. */
export function dateNotes(terms, year) {
  const notes = [];
  let previous = null;
  for (const { name, startDate, endDate } of terms) {
    if (!startDate && !endDate) continue;
    if (!startDate || !endDate) { notes.push(`${name} needs a start date and an end date.`); continue; }
    const days = (asDay(endDate) - asDay(startDate)) / DAY;
    if (dayOf(startDate).slice(0, 4) !== year || dayOf(endDate).slice(0, 4) !== year) notes.push(`${name} is not inside ${year}.`);
    else if (days <= 0) notes.push(`${name} ends before it starts.`);
    else if (days < SHORTEST) notes.push(`${name} is only ${plural(days, "day")} long. Check that the day and the month are not swapped.`);
    else if (days > LONGEST) notes.push(`${name} is ${Math.round(days / 7)} weeks long. Check that the day and the month are not swapped.`);
    if (previous && dayOf(startDate) <= dayOf(previous.endDate)) notes.push(`${name} starts before ${previous.name} ends.`);
    previous = { name, endDate };
  }
  return notes;
}

/** What happens to one pupil with the choices made so far. */
export function planFor(pupil, choices, decisions) {
  const decision = decisions[pupil.id];
  if (decision) return decision.action;
  const choice = choices[pupil.classId];
  if (!choice?.action || (choice.action === "PROMOTE" && !choice.destinationClassId)) return "HOLD";
  return choice.action;
}

export function tally(students, choices, decisions) {
  const counts = { PROMOTE: 0, REPEAT: 0, GRADUATE: 0, LEAVE: 0, HOLD: 0 };
  for (const pupil of students) counts[planFor(pupil, choices, decisions)] += 1;
  return counts;
}

/** Class choices that are allowed but unusual, so a slip in a list is seen before anyone moves. */
export function unusualChoices(classes, choices) {
  const names = Object.fromEntries(classes.map((entry) => [entry.id, entry.name]));
  const notes = [], sources = new Map();
  for (const { id, name, pupils, suggestion } of classes) {
    if (!pupils) continue;
    const { action, destinationClassId: to } = choices[id] ?? {};
    if (!action || (action === "PROMOTE" && !to)) { notes.push(`${name} has no next class yet, so its ${plural(pupils, "pupil")} will be held.`); continue; }
    if (action === "GRADUATE" && suggestion.action !== "GRADUATE") notes.push(`Everyone in ${name} graduates, although it is not the last grade.`);
    if (action !== "PROMOTE") continue;
    sources.set(to, [...(sources.get(to) ?? []), name]);
    if (suggestion.action === "GRADUATE") notes.push(`${name} is the last grade, but it goes to ${names[to]}.`);
    else if (suggestion.destinationClassId && suggestion.destinationClassId !== to) notes.push(`${name} goes to ${names[to]}. The usual next class is ${names[suggestion.destinationClassId]}.`);
  }
  for (const [to, from] of sources) if (from.length > 1) notes.push(`${listOf(from)} all go to ${names[to]}.`.replace(" all ", from.length === 2 ? " both " : " all "));
  return notes;
}

/** The five steps of a rollover. state is "done", "now" or "later". */
export function rolloverSteps({ from, to, terms, finished, moved, previewing }) {
  const ofNewYear = terms.filter((term) => term.academicYear === to);
  const prepared = ofNewYear.length > 0;
  const opened = ofNewYear.some((term) => term.open + term.closed > 0);
  const done = [moved || prepared, moved || previewing, moved, moved && opened, finished.some((entry) => entry.academicYear === from)];
  const steps = [
    { key: "prepare", label: `Prepare ${to}`, hint: "Enter the term dates" },
    { key: "choose", label: "Choose classes", hint: "Say who repeats or leaves" },
    { key: "preview", label: "Check and move", hint: "Read the names, then confirm" },
    { key: "terms", label: "Open Term 1", hint: "Teachers can start" },
    { key: "finish", label: `Finish ${from}`, hint: "Last of all, no hurry" },
  ];
  const now = done.indexOf(false);
  return steps.map((step, index) => ({ ...step, state: done[index] ? "done" : index === now ? "now" : "later" }));
}
