import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import apiClient from "../../services/apiClient";

export default function EditParentPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchParent();
  }, [id]);

  const fetchParent = async () => {
    try {
      const res = await apiClient.get(`/admin/parents/${id}`);

      // ✅ Ensure safe structure (avoid overwriting with unexpected fields)
      setForm({
        name: res.data.name || "",
        email: res.data.email || "",
        phone: res.data.phone || "",
      });
    } catch (err) {
      (void ["Failed to fetch parent",err], console.error("School operation event: EditParentPage.jsx"));
      alert("Failed to load parent");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    try {
      setSaving(true);

      // ✅ Send only required fields
      await apiClient.put(`/admin/parents/${id}`, {
        name: form.name,
        email: form.email,
        phone: form.phone,
      });

      navigate("/dashboard/admin/parents");
    } catch (err) {
      (void ["Failed to update parent",err], console.error("School operation event: EditParentPage.jsx"));
      alert("Failed to update parent");
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!window.confirm("Archive this parent?\n\nThey will no longer be able to sign in, and they leave the parent lists. Their details and links to their children are kept, and you can restore them from the Archived page.")) return;

    try {
      await apiClient.put(`/admin/parents/${id}/archive`);
      navigate("/dashboard/admin/parents");
    } catch (err) {
      (void ["Failed to archive parent",err], console.error("School operation event: EditParentPage.jsx"));
      alert(err?.message || "Failed to archive parent");
    }
  };

  const handleResetPassword = () => {
    alert("The Pupil accounts page opens next. Choose this parent there and make a private link. Their password does not change until they use the link.");
    navigate("/dashboard/admin/student-access");
  };

  if (loading) {
    return <div className="p-6">Loading...</div>;
  }

  return (
    <div className="max-w-xl">
      <h1 className="text-xl font-semibold mb-4">Edit parent</h1>

      {/* 🔙 BACK BUTTON */}
      <button
        onClick={() => navigate("/dashboard/admin/parents")}
        className="mb-4 text-sm text-blue-700 underline"
      >
        ← Back to Parents
      </button>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* NAME */}
        <label className="field-label">Full name
          <input
            type="text"
            value={form.name}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, name: e.target.value }))
            }
            className="field"
            required
          />
        </label>

        {/* EMAIL */}
        <label className="field-label">Email
          <input
            type="email"
            value={form.email}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, email: e.target.value }))
            }
            className="field"
          />
        </label>

        {/* PHONE */}
        <label className="field-label">Phone
          <input
            type="text"
            value={form.phone}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, phone: e.target.value }))
            }
            className="field"
          />
        </label>

        {/* ACTION BUTTONS */}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving}
            className="btn btn-main"
          >
            {saving ? "Saving..." : "Save changes"}
          </button>

          <button
            type="button"
            onClick={handleArchive}
            className="btn btn-danger"
          >
            Archive
          </button>

          <button
            type="button"
            onClick={handleResetPassword}
            className="btn btn-plain"
          >
            Reset password
          </button>
        </div>
      </form>
    </div>
  );
}
