import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";
import { formatDate } from "../../utils/adminDisplay";
import PrivateLink from "../../components/PrivateLink";

export default function AdminTeachers() {
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    name: "",
    email: "",
  });
  const [link, setLink] = useState(null);

  const fetchTeachers = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get(
        "/admin/users?role=TEACHER"
      );

      setTeachers(res.data);
    } catch (err) {
      setError("Failed to load teachers");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTeachers();
  }, []);

  const handleChange = (e) => {
    setForm({
      ...form,
      [e.target.name]: e.target.value,
    });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError("");

    try {
      const { data } = await apiClient.post(
        "/admin/users/teacher",
        form
      );

      setLink(data);
      setForm({ name: "", email: "" });
      fetchTeachers();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Failed to create teacher"
      );
    }
  };

  const changeAccess = async (teacher) => {
    const action = teacher.isArchived ? "restore" : "archive";
    if (!window.confirm(teacher.isArchived
      ? `Restore ${teacher.name}? They will be able to sign in again.`
      : `Archive ${teacher.name}? They will no longer be able to sign in.`)) return;

    try {
      await apiClient.patch(`/admin/users/${teacher.id}/${action}`);
      await fetchTeachers();
    } catch (err) {
      alert(
        err.response?.data?.message ||
          `Failed to ${action} teacher`
      );
    }
  };

  if (loading) return <div>Loading teachers...</div>;

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">
        Teachers
      </h1>

      <PrivateLink link={link} onClose={() => setLink(null)} />

      {/* Create Teacher Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white p-4 rounded shadow mb-6 max-w-md"
      >
        <h2 className="text-lg font-semibold mb-3">
          Add teacher
        </h2>

        <label className="field-label mb-3">Full name
        <input
          type="text"
          name="name"
          value={form.name}
          onChange={handleChange}
          className="field"
          required
        />
        </label>

        <label className="field-label mb-3">Email
        <input
          type="email"
          name="email"
          value={form.email}
          onChange={handleChange}
          className="field"
          required
        />
        </label>

        <p className="mb-3 text-sm text-gray-600">
          After you save, a private link appears here. Send it to the teacher so they can choose their own password.
        </p>

        {error && (
          <div className="text-red-600 text-sm mb-2">
            {error}
          </div>
        )}

        <button
          type="submit"
          className="btn btn-main"
        >
          Add teacher
        </button>
      </form>

      {/* Teachers Table */}
      <div className="bg-white rounded shadow">
        <table className="stack-table w-full text-left text-sm">
          <thead className="bg-gray-100">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Email</th>
              <th className="p-3">Added</th>
              <th className="p-3">Status</th>
              <th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {teachers.map((t) => (
              <tr key={t.id} className="border-t">
                <td className="stack-title p-3">{t.name}</td>
                <td data-label="Email" className="p-3">{t.email}</td>
                <td data-label="Added" className="p-3">{formatDate(t.createdAt)}</td>

                <td data-label="Status" className={`p-3 ${t.isArchived ? "text-red-600" : "text-green-600"}`}>
                  {t.isArchived ? "Archived" : t.isActive ? "Active" : "Inactive"}
                </td>

                <td className="stack-actions p-3">
                  <button
                    onClick={() => changeAccess(t)}
                    className={`btn ${t.isArchived ? "btn-plain" : "btn-danger"}`}
                  >
                    {t.isArchived ? "Restore" : "Archive"}
                  </button>
                </td>
              </tr>
            ))}

            {teachers.length === 0 && (
              <tr>
                <td
                  colSpan="5"
                  className="p-4 text-center text-gray-500"
                >
                  No teachers found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
