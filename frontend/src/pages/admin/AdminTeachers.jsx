import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";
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
    <div className="p-6">
      <h1 className="text-2xl font-semibold mb-6">
        Teachers
      </h1>

      <PrivateLink link={link} onClose={() => setLink(null)} />

      {/* Create Teacher Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white p-4 rounded shadow mb-6 max-w-md"
      >
        <h2 className="text-lg font-semibold mb-3">
          Add Teacher
        </h2>

        <input
          type="text"
          name="name"
          placeholder="Full name"
          value={form.name}
          onChange={handleChange}
          className="w-full border p-2 mb-2"
          required
        />

        <input
          type="email"
          name="email"
          placeholder="Email"
          value={form.email}
          onChange={handleChange}
          className="w-full border p-2 mb-2"
          required
        />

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
          className="bg-blue-600 text-white px-4 py-2 rounded"
        >
          Create Teacher
        </button>
      </form>

      {/* Teachers Table */}
      <div className="bg-white rounded shadow">
        <table className="w-full text-left">
          <thead className="bg-gray-100">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Email</th>
              <th className="p-3">Created</th>
              <th className="p-3">Status</th>
              <th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {teachers.map((t) => (
              <tr key={t.id} className="border-t">
                <td className="p-3">{t.name}</td>
                <td className="p-3">{t.email}</td>
                <td className="p-3">
                  {new Date(
                    t.createdAt
                  ).toLocaleDateString()}
                </td>

                <td className={`p-3 text-sm ${t.isArchived ? "text-red-600" : "text-green-600"}`}>
                  {t.isArchived ? "Archived" : t.isActive ? "Active" : "Inactive"}
                </td>

                <td className="p-3">
                  <button
                    onClick={() => changeAccess(t)}
                    className={`px-3 py-1 text-white text-xs rounded ${t.isArchived ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}`}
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
