import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Archive, BookOpen, CalendarCheck, CalendarDays, CalendarSync, ChartColumn, ChevronDown, ClipboardList, KeyRound, LayoutDashboard, School, ShieldAlert, Users, Wallet } from "lucide-react";
import { inSection } from "../sections";

const BASE_PATH = "/dashboard/admin";
// Off unless deliberately switched on; the server refuses as well.
const ROLLOVER_ENABLED = import.meta.env.VITE_ACADEMIC_ROLLOVER_ENABLED === "true";

const TOP = [
  ["", "Dashboard", LayoutDashboard],
  ["students", "People", Users, "people"],
  ["student-access", "Pupil accounts", KeyRound],
  ["classes", "Classes", School],
  ["attendance", "Attendance", CalendarCheck, "attendance"],
  ["discipline", "Discipline", ShieldAlert],
  ["fees", "Fees", Wallet, "fees"],
];

const GROUPS = [
  { key: "learning", title: "Learning", links: [
    ["subjects", "Subjects and teaching", BookOpen, "teaching"],
    ["terms", "Terms", CalendarDays],
    ["grades", "Results", ChartColumn, "results"],
  ] },
  { key: "records", title: "Year and records", links: [
    ...(ROLLOVER_ENABLED ? [["academic-rollover", "Academic Year Rollover", CalendarSync]] : []),
    ["archived", "Archived", Archive],
    ["audit-logs", "Activity record", ClipboardList],
  ] },
];

const linkClass = (isActive) =>
  `mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${
    isActive ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
  }`;

// A link to a section stays lit on every tab of that section.
function NavItem({ page, label, icon, section, onNavigate }) {
  const Icon = icon;
  const { pathname } = useLocation();
  return (
    <NavLink to={page ? `${BASE_PATH}/${page}` : BASE_PATH} end={!page} className={({ isActive }) => linkClass(section ? inSection(section, pathname) : isActive)} onClick={onNavigate}>
      <Icon size={18} aria-hidden="true" className="shrink-0" />{label}
    </NavLink>
  );
}

export default function SidebarNav({ onNavigate }) {
  const [closed, setClosed] = useState({});
  const items = (links) => links.map(([page, label, icon, section]) => <NavItem key={label} page={page} label={label} icon={icon} section={section} onNavigate={onNavigate} />);

  return (
    <nav className="p-3 pb-10" aria-label="Administrator menu">
      {items(TOP)}
      {GROUPS.map((section) => (
        <div key={section.key} className="mt-5">
          <button
            type="button"
            aria-expanded={!closed[section.key]}
            onClick={() => setClosed((previous) => ({ ...previous, [section.key]: !previous[section.key] }))}
            className="mb-1 flex w-full items-center justify-between rounded px-3 py-1 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {section.title}
            <ChevronDown size={14} aria-hidden="true" className={closed[section.key] ? "-rotate-90" : ""} />
          </button>
          {!closed[section.key] && items(section.links)}
        </div>
      ))}
    </nav>
  );
}
