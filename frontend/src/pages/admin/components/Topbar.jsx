import { LogOut, Menu } from "lucide-react";

function signedInName() {
  try {
    return JSON.parse(localStorage.getItem("user"))?.name || "Admin";
  } catch {
    return "Admin";
  }
}

// Each page shows its own heading. On a computer the menu already shows the school name.
export default function Topbar({ title = "Grain of Rice Academy", onMenu, onSignOut, children }) {
  const userName = signedInName();

  return (
    <header className="flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        {onMenu && (
          <button type="button" onClick={onMenu} aria-label="Open the menu" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 lg:hidden">
            <Menu size={20} aria-hidden="true" />
          </button>
        )}
        <div className="truncate text-base font-semibold text-slate-900 lg:hidden">{title}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {children}
        <span className="hidden max-w-[12rem] truncate text-sm text-slate-600 sm:block">{userName}</span>
        {onSignOut && (
          <button type="button" onClick={onSignOut} aria-label="Sign out" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500">
            <LogOut size={16} aria-hidden="true" /><span className="hidden sm:inline">Sign out</span>
          </button>
        )}
      </div>
    </header>
  );
}
