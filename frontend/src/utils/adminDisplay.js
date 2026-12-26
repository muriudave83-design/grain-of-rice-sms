import { formatDisciplineDate, formatDisciplineTime } from "./disciplineDateTime.js";

// Dates read the same everywhere, such as 26 Dec 2026, in the school's own time.
export const formatDate = (value, missing = "Not recorded") => (value ? formatDisciplineDate(value) : missing);
export const formatDateTime = (value) => (value ? `${formatDisciplineDate(value)}, ${formatDisciplineTime(value)}` : "");

export const fullName = (person) => [person?.firstName, person?.lastName].filter(Boolean).join(" ");

// PRESENT becomes Present, and FULL becomes Full.
export const inWords = (code) => (code ? code[0] + code.slice(1).toLowerCase().replaceAll("_", " ") : "");
