import { useState } from "react";
import { NavLink } from "react-router-dom";
import { Archive, BookOpen, CalendarCheck, CalendarDays, CalendarSync, ChartColumn, ChevronDown, ClipboardList, FileText, GraduationCap, HeartHandshake, KeyRound, Layers, LayoutDashboard, Megaphone, NotebookPen, Presentation, School, ShieldAlert, Tags, UserCog, Users, UsersRound, Wallet } from "lucide-react";

const BASE_PATH = "/dashboard/admin";
// Off unless deliberately switched on; the server refuses as well.
const ROLLOVER_ENABLED = import.meta.env.VITE_ACADEMIC_ROLLOVER_ENABLED === "true";

const TOP = [
  ["", "Dashboard", LayoutDashboard],
  ["student-access", "Pupil accounts", KeyRound],
  ["publish-results", "Publish results", Megaphone],
  ...(ROLLOVER_ENABLED ? [["academic-rollover", "Academic Year Rollover", CalendarSync]] : []),
];

const SECTIONS = [
  { key: "management", title: "Management", links: [
    ["users", "Users", UserCog],
    ["students", "Students", GraduationCap],
    ["parents", "Parents", Users],
    ["teachers", "Teachers", Presentation],
    ["classes", "Classes", School],
    ["attendance", "Attendance", CalendarCheck],
    ["attendance-reports", "Attendance Reports", FileText],
    ["archived", "Archived", Archive],
  ] },
  { key: "academics", title: "Academics", links: [
    ["subjects", "Subjects", BookOpen],
    ["categories", "Categories", Tags],
    ["teacher-subjects", "Teacher Assignments", ClipboardList],
    ["class-subjects", "Class Subject Assignment", Layers],
    ["terms", "Terms", CalendarDays],
    ["teaching-groups", "Teaching Groups", UsersRound],
    ["grades", "Grades", NotebookPen],
    ["reports", "Reports", ChartColumn],
  ] },
  { key: "finance", title: "Finance & Welfare", links: [
    ["fees", "Fees", Wallet],
    ["sponsorship", "Sponsorship", HeartHandshake],
    ["discipline", "Discipline", ShieldAlert],
  ] },
];

const linkClass = ({ isActive }) =>
  `mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${
    isActive ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
  }`;

function NavItem({ page, label, icon, onNavigate }) {
  const Icon = icon;
  return (
    <NavLink to={page ? `${BASE_PATH}/${page}` : BASE_PATH} end={!page} className={linkClass} onClick={onNavigate}>
      <Icon size={18} aria-hidden="true" className="shrink-0" />{label}
    </NavLink>
  );
}

export default function SidebarNav({ onNavigate }) {
  const [closed, setClosed] = useState({});
  const items = (links) => links.map(([page, label, icon]) => <NavItem key={label} page={page} label={label} icon={icon} onNavigate={onNavigate} />);

  return (
    <nav className="p-3 pb-10" aria-label="Administrator menu">
      {items(TOP)}
      {SECTIONS.map((section) => (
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
