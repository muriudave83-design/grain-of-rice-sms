import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../services/apiClient";
import { fullName } from "../../utils/adminDisplay";

const ParentsPage = () => {
  const navigate = useNavigate();

  // ✅ STATE
  const [parents, setParents] = useState([]);
  const [loading, setLoading] = useState(true);

  // ✅ FETCH FUNCTION
  const fetchParents = async () => {
    try {
      const res = await apiClient.get("/admin/parents");
      (void ["PARENTS RESPONSE:",res.data], console.info("School operation event: ParentsPage.jsx"));
      setParents(res.data);
    } catch (error) {
      (void ["FETCH PARENTS ERROR:",error], console.error("School operation event: ParentsPage.jsx"));
    } finally {
      setLoading(false);
    }
  };

  // ✅ LOAD ON PAGE OPEN
  useEffect(() => {
    fetchParents();
  }, []);

  // 🔥 UNLINK HANDLER (NEW)
  const handleUnlink = async (parentId, studentId) => {
    try {
      await apiClient.delete("/admin/unlink-student", {
        data: { parentId, studentId },
      });

      // ✅ Optimistic UI update (no reload)
      setParents((prev) =>
        prev.map((p) =>
          p.id === parentId
            ? {
                ...p,
                children: p.children.filter((c) => c.id !== studentId),
              }
            : p
        )
      );
    } catch (error) {
      (void ["UNLINK ERROR:",error], console.error("School operation event: ParentsPage.jsx"));
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Parents</h1>

        <button
          onClick={() => navigate("/dashboard/admin/parents/new")}
          className="btn btn-main"
        >
          + Add parent
        </button>
      </div>

      <div className="bg-white border rounded-xl overflow-hidden">
        <table className="stack-table w-full text-sm">
          <thead className="bg-gray-50 text-gray-600">
            <tr>
              <th className="p-3 text-left">Name</th>
              <th className="p-3 text-left">Email</th>
              <th className="p-3 text-left">Phone</th>
              <th className="p-3 text-left">Children</th>
              <th className="p-3 text-left">Actions</th>
            </tr>
          </thead>

          <tbody>
            {loading ? (
              <tr>
                <td className="p-3" colSpan="5">
                  Loading...
                </td>
              </tr>
            ) : parents.length === 0 ? (
              <tr>
                <td className="p-3" colSpan="5">
                  No parents found
                </td>
              </tr>
            ) : (
              parents.map((parent) => (
                <tr key={parent.id} className="border-t">
                  <td className="stack-title p-3">{parent.name}</td>
                  <td data-label="Email" className="p-3">{parent.email || "—"}</td>
                  <td data-label="Phone" className="p-3">{parent.phone || "—"}</td>

                  {/* 🔥 UPDATED CHILDREN COLUMN */}
                  <td data-label="Children" className="p-3">
                    {parent.children?.length > 0 ? (
                      <div className="flex flex-col gap-1">
                        {parent.children.map((child) => (
                          <div
                            key={child.id}
                            className="flex flex-wrap items-center gap-2"
                          >
                            <span>{fullName(child)}</span>

                            <button
                              onClick={() =>
                                handleUnlink(parent.id, child.id)
                              }
                              className="btn btn-danger"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>

                  <td className="stack-actions p-3">
                    <button
                      onClick={() =>
                        navigate(`/dashboard/admin/parents/${parent.id}`)
                      }
                      className="btn btn-plain"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default ParentsPage;
