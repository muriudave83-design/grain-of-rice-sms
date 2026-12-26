import { useCallback, useEffect, useState } from "react";
import api from "../../services/apiClient";
import { formatDate } from "../../utils/adminDisplay";
import { useNavigate } from "react-router-dom";

export default function AdminArchived() {
  const navigate = useNavigate();
  // ✅ NEW STATE
  const [activeTab, setActiveTab] = useState("students");

  const [students, setStudents] = useState([]);
  const [archivedTeachers, setArchivedTeachers] = useState([]);
  const [archivedParents, setArchivedParents] = useState([]);
  const [search, setSearch] = useState("");
  const [classes, setClasses] = useState([]);
  const [restoreClass, setRestoreClass] = useState({});

  // ===============================
  // FETCH FUNCTIONS
  // ===============================
  const fetchArchivedStudents = useCallback(async () => {
    try {
      const res = await api.get("/admin/archived/students", { params: { search, page: 1, pageSize: 100 } });
      setStudents(res.data.records || []);
    } catch (err) {
      (void ["Failed to load archived students",err], console.error("School operation event: AdminArchived.jsx"));
    }
  }, [search]);

  const fetchArchivedTeachers = async () => {
    try {
      const res = await api.get("/admin/archived/teachers");
      setArchivedTeachers(res.data);
    } catch (err) {
      (void [err], console.error("School operation event: AdminArchived.jsx"));
    }
  };

  const fetchArchivedParents = async () => {
    try {
      const res = await api.get("/admin/archived/parents");
      setArchivedParents(res.data);
    } catch (err) {
      (void [err], console.error("School operation event: AdminArchived.jsx"));
    }
  };

  // ===============================
  // LOAD ALL
  // ===============================
  useEffect(() => {
    fetchArchivedTeachers(); // ADD
    fetchArchivedParents(); // ADD
    api.get("/admin/classes").then((res) => setClasses(res.data || [])).catch(console.error);
  }, []);

  useEffect(() => {
    const timer = setTimeout(fetchArchivedStudents, 250);
    return () => clearTimeout(timer);
  }, [fetchArchivedStudents]);

  // ===============================
  // RESTORE FUNCTIONS
  // ===============================
  const handleRestoreStudent = async (student) => {
    try {
      const classId = Number(restoreClass[student.id]);
      if (!classId || !window.confirm(`Restore ${student.name} to the selected active class?`)) return;
      await api.put(`/admin/students/${student.id}/restore`, { classId });
      setStudents((prev) => prev.filter((s) => s.id !== student.id));
    } catch (err) {
      (void ["Restore failed",err], console.error("School operation event: AdminArchived.jsx"));
      alert("Failed to restore student");
    }
  };

  const handleRestoreTeacher = async (id) => {
    try {
      await api.put(`/admin/teachers/${id}/restore`);
      setArchivedTeachers((prev) =>
        prev.filter((t) => t.id !== id)
      );
    } catch (err) {
      (void [err], console.error("School operation event: AdminArchived.jsx"));
      alert("Failed to restore teacher");
    }
  };

  const handleRestoreParent = async (id) => {
    try {
      await api.put(`/admin/parents/${id}/restore`);
      setArchivedParents((prev) =>
        prev.filter((p) => p.id !== id)
      );
    } catch (err) {
      (void [err], console.error("School operation event: AdminArchived.jsx"));
      alert(err?.message || "Failed to restore parent");
    }
  };

  return (
    <div>
      <h1 className="text-xl font-semibold mb-4">
        Archived
      </h1>

      {/* ✅ TABS */}
      <div className="mb-4 flex flex-wrap gap-2">
        <button
          onClick={() => setActiveTab("students")}
          className={`btn ${
            activeTab === "students"
              ? "btn-main"
              : "btn-plain"
          }`}
        >
          Pupils
        </button>

        <button
          onClick={() => setActiveTab("teachers")}
          className={`btn ${
            activeTab === "teachers"
              ? "btn-main"
              : "btn-plain"
          }`}
        >
          Teachers
        </button>

        <button
          onClick={() => setActiveTab("parents")}
          className={`btn ${
            activeTab === "parents"
              ? "btn-main"
              : "btn-plain"
          }`}
        >
          Parents
        </button>
      </div>

      {/* ===============================
          STUDENTS (UNCHANGED LOGIC)
      =============================== */}
      {activeTab === "students" && (
        <div>
        <h2 className="font-semibold">Archived pupils</h2>
        <p className="text-sm text-gray-500 mb-3">Records of pupils who have left are kept here.</p>
        <input className="field mb-3 max-w-md" aria-label="Search archived pupils" placeholder="Search name or admission number" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="bg-white border rounded-lg overflow-x-auto">
          <table className="stack-table w-full text-sm">
            <thead className="bg-gray-100 text-left">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Admission number</th>
                <th className="p-3">Last class</th>
                <th className="p-3">Status</th>
                <th className="p-3">Archived on</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {students.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="stack-title p-3">{s.name}</td>
                  <td data-label="Admission no." className="p-3">{s.admissionNo}</td>
                  <td data-label="Last class" className="p-3">
                    {s.className || "—"}
                  </td>
                  <td data-label="Status" className="p-3"><span className="rounded-full bg-amber-100 text-amber-800 px-2 py-1">Former pupil</span></td>
                  <td data-label="Archived on" className="p-3">{formatDate(s.archivedAt)}</td>

                  <td className="stack-actions p-3">
                    <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => navigate(`/dashboard/admin/archived/students/${s.id}`)} className="btn btn-plain">View record</button>
                    <select aria-label={`Restore class for ${s.name}`} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm" value={restoreClass[s.id] || ""} onChange={(e) => setRestoreClass((old) => ({ ...old, [s.id]: e.target.value }))}><option value="">Choose a class to return to…</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
                    <button
                      onClick={() =>
                        handleRestoreStudent(s)
                      }
                      className="btn btn-plain"
                    >
                      Restore
                    </button>
                  </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {students.length === 0 && (
            <div className="p-4 text-sm text-gray-500">
              No archived pupils found.
            </div>
          )}
        </div></div>
      )}

      {/* ===============================
          TEACHERS
      =============================== */}
      {activeTab === "teachers" && (
        <div className="bg-white border rounded-lg overflow-hidden">
          <table className="stack-table w-full text-sm">
            <thead className="bg-gray-100 text-left">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Email</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {archivedTeachers.map((t) => (
                <tr key={t.id} className="border-t">
                  <td className="stack-title p-3">{t.name}</td>
                  <td data-label="Email" className="p-3">{t.email}</td>
                  <td className="stack-actions p-3">
                    <button
                      onClick={() =>
                        handleRestoreTeacher(t.id)
                      }
                      className="btn btn-plain"
                    >
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {archivedTeachers.length === 0 && (
            <div className="p-4 text-sm text-gray-500">
              No archived teachers
            </div>
          )}
        </div>
      )}

      {/* ===============================
          PARENTS
      =============================== */}
      {activeTab === "parents" && (
        <div className="bg-white border rounded-lg overflow-hidden">
          <table className="stack-table w-full text-sm">
            <thead className="bg-gray-100 text-left">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Email or phone</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {archivedParents.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="stack-title p-3">{p.name}</td>
                  <td data-label="Contact" className="p-3">{p.email || p.phone || "—"}</td>
                  <td className="stack-actions p-3">
                    <button
                      onClick={() =>
                        handleRestoreParent(p.id)
                      }
                      className="btn btn-plain"
                    >
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {archivedParents.length === 0 && (
            <div className="p-4 text-sm text-gray-500">
              No archived parents
            </div>
          )}
        </div>
      )}
    </div>
  );
}
