import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";

export default function AdminCategories() {
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState("");

  const fetchCategories = async () => {
    try {
      const res = await apiClient.get("/assignment-categories");
      setCategories(res.data);
    } catch (err) {
      (void ["Failed to fetch categories",err], console.error("School operation event: AdminCategories.jsx"));
    }
  };

  useEffect(() => {
    fetchCategories();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;

    try {
      await apiClient.post("/assignment-categories", { name });
      setName("");
      fetchCategories();
    } catch (err) {
      (void ["Failed to create category",err], console.error("School operation event: AdminCategories.jsx"));
    }
  };

  const handleWeightChange = (id, newWeight) => {
    setCategories((prev) =>
      prev.map((cat) =>
        cat.id === id ? { ...cat, weight: newWeight } : cat
      )
    );
  };

  const handleWeightSave = async (id, weight) => {
    try {
      await apiClient.put(`/assignment-categories/${id}`, {
        weight: Number(weight),
      });
    } catch (err) {
      (void ["Failed to update weight",err], console.error("School operation event: AdminCategories.jsx"));
    }
  };

  // ✅ DELETE FUNCTION
  const handleDelete = async (id) => {
    if (!window.confirm("Delete this category?")) return;

    try {
      await apiClient.delete(`/assignment-categories/${id}`);

      // update UI instantly
      setCategories((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
       (void ["Failed to delete category",err], console.error("School operation event: AdminCategories.jsx"));
       alert(err.response?.data?.message || "Delete failed");
    }
  };

  return (
    <div>
      <h1 className="text-xl font-semibold mb-4">
        Categories
      </h1>

      <form onSubmit={handleCreate} className="mb-6 grid items-end gap-3 rounded border bg-white p-4 sm:flex sm:flex-wrap">
        <label className="field-label">Category name
        <input
          type="text"
          placeholder="Such as Exam"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="field sm:w-64"
        />
        </label>
        <button
          type="submit"
          className="btn btn-main"
        >
          Add category
        </button>
      </form>

      {categories.length === 0 ? (
        <p>No categories yet</p>
      ) : (
        <ul className="space-y-3">
          {categories.map((cat) => (
            <li
              key={cat.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded border bg-white p-3"
            >
              <span className="font-medium">
                {cat.name}
              </span>

              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-600">Weight
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={cat.weight}
                  onChange={(e) =>
                    handleWeightChange(cat.id, e.target.value)
                  }
                  onBlur={() =>
                    handleWeightSave(cat.id, cat.weight)
                  }
                  className="w-20 border p-1 text-center rounded"
                />
                </label>

                {/* ✅ DELETE BUTTON */}
                <button
                  onClick={() => handleDelete(cat.id)}
                  className="btn btn-danger"
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
