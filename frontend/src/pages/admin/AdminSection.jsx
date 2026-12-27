import { NavLink, Outlet } from "react-router-dom";
import { SECTIONS } from "./sections";

/** The row of tabs above every page of one section. Not printed with report cards. */
export default function AdminSection({ name }) {
  const { title, tabs } = SECTIONS[name];
  return (
    <>
      <nav aria-label={title} className="print-hidden mb-5 flex flex-wrap gap-x-1 border-b border-slate-200">
        {tabs.map(([page, label]) => (
          <NavLink
            key={page}
            to={`/dashboard/admin/${page}`}
            className={({ isActive }) => `-mb-px border-b-2 px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500 ${isActive ? "border-blue-600 text-blue-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
