import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../services/apiClient";
import { fullName } from "../../utils/adminDisplay";

const ParentsPage = () => {
  const navigate = useNavigate();

  // ✅ STATE
  const [parents, setParents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [signInOnly, setSignInOnly] = useState([]);
  const [search, setSearch] = useState("");

  // ✅ FETCH FUNCTION
  const fetchParents = async () => {
    try {
      const res = await apiClient.get("/admin/parents");
      (void ["PARENTS RESPONSE:",res.data], console.info("School operation event: ParentsPage.jsx"));
      setParents(res.data);
      // Old sign-ins that never had a parent record would otherwise be seen nowhere.
      const known = new Set(res.data.map((parent) => parent.userId));
      const { data: accounts } = await apiClient.get("/admin/users", { params: { role: "PARENT" } });
      setSignInOnly(accounts.filter((account) => account.role === "PARENT" && !account.isArchived && !known.has(account.id)));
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
  const handleUnlink = async (parentId, studentId, parentName, childName) => {
    if (!window.confirm(`Remove ${childName} from ${parentName}?\n\nBoth records are kept. This parent will no longer see this child.`)) return;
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
      alert("The child could not be removed. Nothing was changed.");
    }
  };

  const archiveSignIn = async (account) => {
    if (!window.confirm(`Archive ${account.name}? They will no longer be able to sign in. You can restore them from the Archived page.`)) return;
    try {
      await apiClient.put(`/admin/parents/${account.id}/archive`);
      fetchParents();
    } catch {
      alert("Nothing was changed.");
    }
  };

  const query = search.trim().toLowerCase();
  const shown = parents.filter((parent) => [parent.name, parent.email, parent.phone, ...parent.children.map(fullName)].some((value) => (value || "").toLowerCase().includes(query)));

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

      <input type="search" aria-label="Search parents" placeholder="Search by parent, child, email or phone" value={search} onChange={(event) => setSearch(event.target.value)} className="field mb-4 max-w-md" />

      <div className="bg-white border rounded-xl overflow-hidden">
        <table className="stack-table w-full text-sm">
          <thead className="bg-gray-50 text-gray-600">
            <tr>
              <th className="p-3 text-left">Name</th>
              <th className="p-3 text-left">Email</th>
              <th className="p-3 text-left">Phone</th>
              <th className="p-3 text-left">Children</th>
              <th className="p-3 text-left">Can sign in</th>
              <th className="p-3 text-left">Actions</th>
            </tr>
          </thead>

          <tbody>
            {loading ? (
              <tr>
                <td className="p-3" colSpan="6">
                  Loading...
                </td>
              </tr>
            ) : shown.length === 0 ? (
              <tr>
                <td className="p-3" colSpan="6">
                  No parents found
                </td>
              </tr>
            ) : (
              shown.map((parent) => (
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
                                handleUnlink(parent.id, child.id, parent.name, fullName(child))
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

                  <td data-label="Can sign in" className="p-3">{parent.userId ? "Yes" : "No"}</td>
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

      {signInOnly.length > 0 && (
        <section className="mt-6 rounded border bg-white p-4">
          <h2 className="font-semibold">Sign-ins without parent details</h2>
          <p className="text-sm text-slate-600">These people can sign in as a parent, but no parent details or children are saved for them.</p>
          <ul className="mt-2 divide-y text-sm">
            {signInOnly.map((account) => <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{account.name} · {account.email}</span><button type="button" className="btn btn-danger" onClick={() => archiveSignIn(account)}>Archive</button></li>)}
          </ul>
        </section>
      )}
    </div>
  );
};

export default ParentsPage;
