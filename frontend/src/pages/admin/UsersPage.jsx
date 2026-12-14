import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../services/apiClient";
import StudentSlips from "../../components/StudentSlips";

import UsersTabs from "../../components/admin/users/UsersTabs";
import TeachersPanel from "../../components/admin/users/TeachersPanel";
import ParentsPanel from "../../components/admin/users/ParentsPanel";
import StudentsPanel from "../../components/admin/users/StudentsPanel";

const ROLES = ["ADMIN", "TEACHER", "PARENT", "STUDENT"];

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
    password: "",
  });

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
      password: "",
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
      password: "",
    });
    setShowForm(true);
  }

  async function submitForm(e) {
    e.preventDefault();

    try {
      if (editingUser) {
        const { password, ...safeData } = form;

        await apiClient.patch(
          `/admin/users/${editingUser.id}`,
          safeData
        );
      } else {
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
          await apiClient.post("/admin/users/teacher", {
            name: form.name,
            email: form.email,
            password: form.password,
            forcePasswordChange: true,
          });
        } else if (form.role === "PARENT") {
          await apiClient.post("/admin/users/parent", {
            name: form.name,
            email: form.email,
            password: form.password,
            forcePasswordChange: true,
          });
        } else if (form.role === "ADMIN") {
          await apiClient.post("/admin/users/admin", {
            name: form.name,
            email: form.email,
            password: form.password,
            forcePasswordChange: true,
          });
        }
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
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-xl font-semibold">Users</h1>
        <button
          onClick={openCreate}
          className="px-4 py-2 bg-blue-600 text-white rounded text-sm"
        >
          + New User
        </button>
      </div>

      <StudentSlips slips={slips} onClose={() => setSlips([])} />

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
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center">
          <form
            onSubmit={submitForm}
            className="bg-white w-96 p-6 rounded shadow"
          >
            <h2 className="text-lg font-semibold mb-4">
              {editingUser ? "Edit User" : "Create User"}
            </h2>

            {/* NAME */}
            {form.role !== "STUDENT" && (
              <input
                required
                placeholder="Full name"
                className="w-full mb-3 p-2 border rounded"
                value={form.name}
                onChange={(e) =>
                  setForm({ ...form, name: e.target.value })
                }
              />
            )}

            {/* EMAIL (pupils sign in with the admission number instead) */}
            {(editingUser || form.role !== "STUDENT") && (
              <input
                required
                type="email"
                placeholder="Email"
                className="w-full mb-3 p-2 border rounded"
                value={form.email}
                onChange={(e) =>
                  setForm({ ...form, email: e.target.value })
                }
              />
            )}

            {/* PASSWORD (CREATE ONLY) */}
            {!editingUser && form.role !== "STUDENT" && (
              <input
                required
                type="password"
                placeholder="Temporary Password"
                className="w-full mb-3 p-2 border rounded"
                value={form.password}
                onChange={(e) =>
                  setForm({ ...form, password: e.target.value })
                }
              />
            )}

            {/* ROLE */}
            <select
              className="w-full mb-3 p-2 border rounded"
              value={form.role}
              onChange={(e) =>
                setForm({ ...form, role: e.target.value })
              }
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {/* STUDENT FIELDS */}
            {form.role === "STUDENT" && (
              <>
                <input
                  required
                  placeholder="First Name"
                  className="w-full mb-3 p-2 border rounded"
                  value={form.firstName}
                  onChange={(e) =>
                    setForm({ ...form, firstName: e.target.value })
                  }
                />

                <input
                  required
                  placeholder="Last Name"
                  className="w-full mb-3 p-2 border rounded"
                  value={form.lastName}
                  onChange={(e) =>
                    setForm({ ...form, lastName: e.target.value })
                  }
                />

                <input
                  required
                  placeholder="Admission Number"
                  className="w-full mb-3 p-2 border rounded"
                  value={form.admissionNo}
                  onChange={(e) =>
                    setForm({ ...form, admissionNo: e.target.value })
                  }
                />

                <select
                  required
                  className="w-full mb-3 p-2 border rounded"
                  value={form.classId}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      classId: Number(e.target.value),
                    })
                  }
                >
                  <option value="">Select Class</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  className="w-full mb-3 p-2 border rounded"
                  value={form.dob}
                  onChange={(e) =>
                    setForm({ ...form, dob: e.target.value })
                  }
                />

                {!editingUser && (
                  <p className="mb-3 text-sm text-gray-600">
                    The system makes the password and shows a slip to print.
                  </p>
                )}
              </>
            )}

            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3 py-1 text-sm border rounded"
              >
                Cancel
              </button>

              <button
                type="submit"
                className="px-3 py-1 text-sm bg-blue-600 text-white rounded"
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
