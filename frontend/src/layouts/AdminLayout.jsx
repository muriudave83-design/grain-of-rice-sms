import { useEffect, useState } from "react";
import { Outlet, useNavigate, useLocation } from "react-router-dom";
import { GraduationCap, X } from "lucide-react";
import SidebarNav from "../pages/admin/components/SidebarNav";
import Topbar from "../pages/admin/components/Topbar";
import NotificationBell from "../pages/notifications/NotificationBell";

// The first match wins, so longer addresses come before the shorter ones they contain.
const TITLES = [
  ["/academic-rollover", "Academic Year Rollover"],
  ["/student-access", "Pupil accounts"],
  ["/publish-results", "Publish results"],
  ["/attendance-reports", "Attendance Reports"],
  ["/teacher-subjects", "Teacher Assignments"],
  ["/class-subjects", "Class Subject Assignment"],
  ["/teaching-groups", "Teaching Groups"],
  ["/archived", "Archived"],
  ["/terms", "Terms"],
  ["/reports", "Reports"],
  ["/students", "Students"],
  ["/classes", "Classes"],
  ["/attendance", "Attendance"],
  ["/fees", "Fees"],
  ["/sponsorship", "Sponsorship"],
  ["/discipline", "Discipline"],
  ["/users", "Users"],
  ["/parents", "Parents"],
  ["/teachers", "Teachers"],
  ["/subjects", "Subjects"],
  ["/categories", "Categories"],
  ["/grades", "Grades"],
];

function SchoolName() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-white"><GraduationCap size={22} aria-hidden="true" /></span>
      <div>
        <div className="font-semibold leading-tight text-slate-900">Grain of Rice Academy</div>
        <div className="mt-0.5 text-xs text-slate-500">Administrator Panel</div>
      </div>
    </div>
  );
}

export default function AdminLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const title = TITLES.find(([part]) => pathname.includes(part))?.[1] ?? "Dashboard";

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (event) => { if (event.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("name");
    localStorage.removeItem("user");

    navigate("/login");
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="border-b border-slate-200 p-5"><SchoolName /></div>
          <div className="flex-1 overflow-y-auto"><SidebarNav /></div>
        </div>
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close the menu" className="absolute inset-0 h-full w-full bg-slate-900/40" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 p-5">
              <SchoolName />
              <button type="button" autoFocus aria-label="Close the menu" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500" onClick={() => setMenuOpen(false)}><X size={20} aria-hidden="true" /></button>
            </div>
            <div className="flex-1 overflow-y-auto"><SidebarNav onNavigate={() => setMenuOpen(false)} /></div>
          </aside>
        </div>
      )}

      {/* Printed report cards are placed against the page itself, so nothing around the content may be positioned. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar title={title} onMenu={() => setMenuOpen(true)} onSignOut={handleLogout}><NotificationBell /></Topbar>
        <main className="min-w-0 p-4 md:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
