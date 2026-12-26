import React from "react";

const tabs = [
  { key: "admins", label: "Administrators" },
  { key: "teachers", label: "Teachers" },
  { key: "students", label: "Pupils" },
  { key: "parents", label: "Parents" },
];

export default function UsersTabs({
  activeTab,
  setActiveTab,
  counts = {},
}) {
  return (
    <div className="mb-6 flex flex-wrap gap-x-1 border-b border-slate-200">
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        const count = counts[tab.key] || 0;

        return (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`
              relative -mb-px border-b-2 px-3 py-2 text-sm font-medium transition
              ${
                isActive
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }
            `}
          >
            {tab.label}

            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}