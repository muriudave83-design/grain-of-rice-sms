import { useState } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../services/apiClient";

export default function CreateParentPage() {
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    address: "",
    city: "",
    relationship: "",
    notes: "",
  });

  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setForm({
      ...form,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e) => {
  e.preventDefault();

  try {
    setLoading(true);
    await apiClient.post("/admin/parents", form);
    navigate("/dashboard/admin/parents");
  } catch (err) {
    (void ["❌ FULL ERROR:",err], console.error("School operation event: CreateParentPage.jsx"));
    (void ["👉 BACKEND RESPONSE:",err.response?.data], console.info("School operation event: CreateParentPage.jsx"));

    alert(err.response?.data?.message || "Failed to create parent");
  } finally {
    setLoading(false);
  }
};

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-semibold mb-4">Add parent</h1>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border bg-white p-4 sm:p-6"
      >
        {/* BASIC INFO */}
        <label className="field-label">Full name
        <input
          name="name"
          value={form.name}
          onChange={handleChange}
          className="field"
          required
        />
        </label>

        <label className="field-label">Email
        <input
          name="email"
          value={form.email}
          onChange={handleChange}
          className="field"
        />
        </label>

        <label className="field-label">Phone
        <input
          name="phone"
          value={form.phone}
          onChange={handleChange}
          className="field"
        />
        </label>

        {/* EXTRA DETAILS */}
        <label className="field-label">Relationship, such as mother, father or guardian
        <input
          name="relationship"
          value={form.relationship}
          onChange={handleChange}
          className="field"
        />
        </label>

        <label className="field-label">Address
        <input
          name="address"
          value={form.address}
          onChange={handleChange}
          className="field"
        />
        </label>

        <label className="field-label">City
        <input
          name="city"
          value={form.city}
          onChange={handleChange}
          className="field"
        />
        </label>

        <label className="field-label">Notes (optional)
        <textarea
          name="notes"
          value={form.notes}
          onChange={handleChange}
          className="field"
          rows={3}
        />
        </label>

        <button
          type="submit"
          disabled={loading}
          className="btn btn-main"
        >
          {loading ? "Saving..." : "Save parent"}
        </button>
      </form>
    </div>
  );
}
