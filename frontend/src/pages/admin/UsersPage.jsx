import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../services/apiClient";
import StudentSlips from "../../components/StudentSlips";
import PrivateLink from "../../components/PrivateLink";

import UsersTabs from "../../components/admin/users/UsersTabs";
import TeachersPanel from "../../components/admin/users/TeachersPanel";
import ParentsPanel from "../../components/admin/users/ParentsPanel";
import StudentsPanel from "../../components/admin/users/StudentsPanel";

const ROLES = { ADMIN: "Administrator", TEACHER: "Teacher", PARENT: "Parent", STUDENT: "Pupil" };

/**
 * 🔥 CRITICAL FIX — NEVER BREAK AGAIN
 * This function normalizes user status across the app.
 */
function normalizeUsers(users) {
  return users.map((u) => {
    const isArchived = Boolean(u.isArchived);
    const isActive = Boolean(u.isActive);

    let status = "inactive";

    if (isArchived) {
      status = "archived";
    } else if (isActive) {
      status = "active";
    }

    return {
      ...u,
      isArchived,
      isActive,
      status, // 🔥 SINGLE SOURCE OF TRUTH
    };
  });
}

export default function UsersPage() {
  const navigate = useNavigate();
  const [slips, setSlips] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [activeTab, setActiveTab] = useState("teachers");

  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState(null);

  const [form, setForm] = useState({
    name: "",
    email: "",
    role: "STUDENT",
    isActive: true,
    firstName: "",
    lastName: "",
    admissionNo: "",
    classId: "",
    dob: "",
  });
  const [link, setLink] = useState(null);

  const teachers = users.filter((u) => u.role === "TEACHER");
  const parents = users.filter((u) => u.role === "PARENT");
  const studentUsers = users.filter((u) => u.role === "STUDENT");
  const admins = users.filter((u) => u.role === "ADMIN");

  const counts = {
    admins: admins.length,
    teachers: teachers.length,
    students: studentUsers.length,
    parents: parents.length,
  };

  useEffect(() => {
    fetchUsers();
    fetchStudents();
    fetchClasses();
  }, []);
    async function fetchUsers() {
    setLoading(true);
    try {
      const res = await apiClient.get("/admin/users");

      // 🔥 ALWAYS NORMALIZE HERE (CRITICAL)
      const safeUsers = normalizeUsers(res.data);

      // DEBUG (safe now)
      (void ["MARY DEBUG:",safeUsers.find((u) => u.name === "Mary")], console.info("School operation event: UsersPage.jsx"));

      setUsers(safeUsers);
    } catch (err) {
      (void ["Failed to load users",err], console.error("School operation event: UsersPage.jsx"));
    } finally {
      setLoading(false);
    }
  }

  async function fetchStudents() {
    try {
      const res = await apiClient.get("/students");
      setStudents(res.data);
    } catch (err) {
      (void ["Failed to load students",err], console.error("School operation event: UsersPage.jsx"));
    }
  }

  async function fetchClasses() {
    try {
      const res = await apiClient.get("/admin/classes");
      setClasses(res.data);
    } catch (err) {
      (void ["Failed to load classes",err], console.error("School operation event: UsersPage.jsx"));
    }
  }

  function openCreate() {
    setEditingUser(null);
    setForm({
      name: "",
      email: "",
      role: "STUDENT",
      isActive: true,
      firstName: "",
      lastName: "",
      admissionNo: "",
      classId: "",
      dob: "",
    });
    setShowForm(true);
  }

  function openEdit(user) {
    setEditingUser(user);
    setForm({
      name: user.name || "",
      email: user.email || "",
      role: user.role || "STUDENT",
      isActive: user.isActive ?? true,
      firstName: "",
      lastName: "",
      admissionNo: "",
      classId: "",
      dob: "",
    });
    setShowForm(true);
  }

  async function submitForm(e) {
    e.preventDefault();

    try {
      if (editingUser) {
        await apiClient.patch(
          `/admin/users/${editingUser.id}`,
          form
        );
      } else {
        let created = null;
        if (form.role === "STUDENT") {
          const { data } = await apiClient.post("/admin/users/student", {
            firstName: form.firstName,
            lastName: form.lastName,
            admissionNo: form.admissionNo,
            classId: Number(form.classId),
            dob: form.dob || null,
          });
          if (data.slip) setSlips((current) => [...current, data.slip]);
        } else if (form.role === "TEACHER") {
          created = await apiClient.post("/admin/users/teacher", {
            name: form.name,
            email: form.email,
          });
        } else if (form.role === "PARENT") {
          created = await apiClient.post("/admin/users/parent", {
            name: form.name,
            email: form.email,
          });
        } else if (form.role === "ADMIN") {
          created = await apiClient.post("/admin/users/admin", {
            name: form.name,
            email: form.email,
          });
        }
        if (created) setLink(created.data);
      }

      setShowForm(false);
      setEditingUser(null);

      // 🔥 REFRESH WITH NORMALIZATION
      fetchUsers();
    } catch (err) {
      (void ["❌ SAVE ERROR:",err], console.error("School operation event: UsersPage.jsx"));
      alert(
        err?.response?.data?.message ||
          err.message ||
          "Failed to save user"
      );
    }
  }

  async function handleArchive(userId) {
    if (!window.confirm("Archive this user?")) return;

    try {
      await apiClient.patch(`/admin/users/${userId}/archive`);
      fetchUsers(); // 🔥 re-normalizes
    } catch (err) {
      (void ["Archive failed",err], console.error("School operation event: UsersPage.jsx"));
      alert(err?.response?.data?.message || "Archive failed.");
    }
  }

  // 🔥 NEW — RESTORE (MISSING BEFORE)
  async function handleRestore(userId) {
    if (!window.confirm("Restore this user?")) return;

    try {
      await apiClient.patch(`/admin/users/${userId}/restore`);
      fetchUsers(); // 🔥 re-normalizes
    } catch (err) {
      (void ["Restore failed",err], console.error("School operation event: UsersPage.jsx"));
      alert(err?.response?.data?.message || "Restore failed.");
    }
  }

  async function resetPassword(user) {
    // Pupils get a new printed slip, not an email link.
    if (user.role === "STUDENT") return navigate("/dashboard/admin/student-access");

    if (!window.confirm(`Reset password for ${user.email}?`)) return;

    try {
      const res = await apiClient.patch(
        `/admin/users/${user.id}/reset-password`
      );

      alert(
        `Private single-use recovery link (expires in 30 minutes):\n\n${window.location.origin}${res.data.activationPath}\n\nDeliver privately to the account owner. Their password has not changed.`
      );
    } catch (err) {
      (void ["Reset failed",err], console.error("School operation event: UsersPage.jsx"));
      alert(err?.response?.data?.message || "Reset failed.");
    }
  }
    return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Users</h1>
        <button
          onClick={openCreate}
          className="btn btn-main"
        >
          + Add user
        </button>
      </div>

      <StudentSlips slips={slips} onClose={() => setSlips([])} />
      <PrivateLink link={link} onClose={() => setLink(null)} />

      <UsersTabs
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        counts={counts}
      />

      {/* 🔥 PASS FULL USERS (WITH NORMALIZED STATUS) */}
      {activeTab === "admins" && (
        <TeachersPanel
          teachers={admins}
          onEdit={openEdit}
          onArchive={handleArchive}
          onRestore={handleRestore} // 🔥 NEW
          onReset={resetPassword}
        />
      )}

      {activeTab === "teachers" && (
        <TeachersPanel
          teachers={teachers}
          onEdit={openEdit}
          onArchive={handleArchive}
          onRestore={handleRestore} // 🔥 NEW
          onReset={resetPassword}
        />
      )}

      {activeTab === "students" && (
        <StudentsPanel
          students={studentUsers}
          onEdit={openEdit}
          onArchive={handleArchive}
          onRestore={handleRestore} // 🔥 NEW
          onReset={resetPassword}
        />
      )}

      {activeTab === "parents" && (
        <ParentsPanel
          parents={parents}
          onEdit={openEdit}
          onArchive={handleArchive}
          onRestore={handleRestore} // 🔥 NEW
          onReset={resetPassword}
        />
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <form
            onSubmit={submitForm}
            className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded bg-white p-5 shadow"
          >
            <h2 className="text-lg font-semibold mb-4">
              {editingUser ? "Edit user" : "Add user"}
            </h2>

            {/* NAME */}
            {form.role !== "STUDENT" && (
              <label className="field-label mb-3">Full name
                <input
                required
                className="field"
                value={form.name}
                onChange={(e) =>
                  setForm({ ...form, name: e.target.value })
                }
              />
              </label>
            )}

            {/* EMAIL (pupils sign in with the admission number instead) */}
            {(editingUser || form.role !== "STUDENT") && (
              <label className="field-label mb-3">Email
                <input
                required
                type="email"
                className="field"
                value={form.email}
                onChange={(e) =>
                  setForm({ ...form, email: e.target.value })
                }
              />
              </label>
            )}

            {/* NEW STAFF AND PARENTS CHOOSE THEIR OWN PASSWORD */}
            {!editingUser && form.role !== "STUDENT" && (
              <p className="mb-3 text-sm text-gray-600">
                After you save, a private link appears. Send it to this person so they can choose their own password.
              </p>
            )}

            {/* ROLE */}
            <label className="field-label mb-3">Role
              <select
              className="field"
              value={form.role}
              onChange={(e) =>
                setForm({ ...form, role: e.target.value })
              }
            >
              {Object.entries(ROLES).map(([role, label]) => (
                <option key={role} value={role}>{label}</option>
              ))}
            </select>
            </label>

            {/* STUDENT FIELDS */}
            {form.role === "STUDENT" && (
              <>
                <label className="field-label mb-3">First name
                <input
                  required
                  className="field"
                  value={form.firstName}
                  onChange={(e) =>
                    setForm({ ...form, firstName: e.target.value })
                  }
                />
              </label>

                <label className="field-label mb-3">Last name
                <input
                  required
                  className="field"
                  value={form.lastName}
                  onChange={(e) =>
                    setForm({ ...form, lastName: e.target.value })
                  }
                />
              </label>

                <label className="field-label mb-3">Admission number
                <input
                  required
                  className="field"
                  value={form.admissionNo}
                  onChange={(e) =>
                    setForm({ ...form, admissionNo: e.target.value })
                  }
                />
              </label>

                <label className="field-label mb-3">Class
                <select
                  required
                  className="field"
                  value={form.classId}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      classId: Number(e.target.value),
                    })
                  }
                >
                  <option value="">Select class</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                </label>

                <label className="field-label mb-3">Date of birth
                <input
                  type="date"
                  className="field"
                  value={form.dob}
                  onChange={(e) =>
                    setForm({ ...form, dob: e.target.value })
                  }
                />
                </label>

                {!editingUser && (
                  <p className="mb-3 text-sm text-gray-600">
                    The system makes the password and shows a slip to print.
                  </p>
                )}
              </>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="btn btn-plain"
              >
                Cancel
              </button>

              <button
                type="submit"
                className="btn btn-main"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
