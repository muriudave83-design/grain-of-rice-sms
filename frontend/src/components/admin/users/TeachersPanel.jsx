import React, { useState, useMemo } from "react";
import UserSearch from "./UserSearch";

export default function TeachersPanel({
  teachers = [],
  onEdit,
  onArchive,
  onRestore,
  onReset,
}) {
  const [search, setSearch] = useState("");

  const filteredTeachers = useMemo(() => {
    return teachers.filter((teacher) => {
      const nameMatch = teacher.name
        ?.toLowerCase()
        .includes(search.toLowerCase());

      const emailMatch = teacher.email
        ?.toLowerCase()
        .includes(search.toLowerCase());

      return nameMatch || emailMatch;
    });
  }, [teachers, search]);

  return (
    <div>
      <UserSearch
        value={search}
        onChange={setSearch}
        placeholder="Search by name or email..."
      />

      <div className="overflow-x-auto bg-white rounded border border-gray-200">
        <table className="stack-table w-full text-left">
          <thead className="bg-gray-100 text-gray-600 text-xs uppercase">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>

          <tbody>
            {filteredTeachers.length === 0 ? (
              <tr>
                <td
                  colSpan="4"
                  className="px-4 py-6 text-center text-gray-500"
                >
                  No users found
                </td>
              </tr>
            ) : (
              filteredTeachers.map((teacher) => (
                <tr
                  key={teacher.id}
                  className="border-t border-gray-200 hover:bg-gray-50 transition"
                >
                  <td className="stack-title px-4 py-3 text-gray-800">
                    {teacher.name}
                  </td>

                  <td data-label="Email" className="px-4 py-3 text-gray-800">
                    {teacher.email}
                  </td>

                  <td data-label="Status" className="px-4 py-3">
                    <span
                      className={`text-sm ${
                        teacher.isArchived
                          ? "text-red-600"
                          : teacher.isActive
                          ? "text-green-600"
                          : "text-gray-500"
                      }`}
                    >
                      {teacher.isArchived
                        ? "Archived"
                        : teacher.isActive
                        ? "Active"
                        : "Inactive"}
                    </span>
                  </td>

                  <td className="stack-actions px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                    {/* Edit */}
                    <button
                      onClick={() => onEdit?.(teacher)}
                      className="btn btn-plain"
                    >
                      Edit
                    </button>

                    {/* Archive (only if active) */}
                      {teacher.isArchived ? (
                        <button
                          onClick={() => onRestore?.(teacher.id)}
                          className="btn btn-plain"
                        >
                          Restore
                        </button>
                      ) : (
                        <button
                          onClick={() => onArchive?.(teacher.id)}
                          className="btn btn-danger"
                        >
                          Archive
                        </button>
                      )}

                    {/* Reset Password */}
                    <button
                      onClick={() => onReset?.(teacher)}
                      className="btn btn-plain"
                    >
                      Reset password
                    </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}