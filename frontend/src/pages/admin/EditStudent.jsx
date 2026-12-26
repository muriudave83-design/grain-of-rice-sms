import { useParams, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";

export default function EditStudent() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [student, setStudent] = useState(null);
  const [parents, setParents] = useState([]);
  const [classes, setClasses] = useState([]);

  const [selectedParents, setSelectedParents] = useState([]);
  const [parentSearch, setParentSearch] = useState("");

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    admissionNo: "",
    classId: "",
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [studentRes, parentsRes, classesRes] = await Promise.all([
          apiClient.get(`/admin/students/${id}`),
          apiClient.get(`/admin/parents`),
          apiClient.get(`/admin/classes`),
        ]);

        const studentData = studentRes.data;

        // A parent already linked always stays in the list, first, so saving can never drop them unseen.
        const linked = studentData.parents;
        const linkedIds = new Set(linked.map((p) => p.id));
        setParents([...linked, ...(parentsRes.data || []).filter((p) => !linkedIds.has(p.id))]);
        setClasses(classesRes.data || []);

        setForm({
          firstName: studentData.firstName || "",
          lastName: studentData.lastName || "",
          admissionNo: studentData.admissionNo || "",
          classId: studentData.classId || "",
        });

        setSelectedParents(linked.map((p) => p.id));
        setStudent(studentData); // last, so a page that failed to load can never be saved

      } catch (err) {
        (void ["Failed to load data",err], console.error("School operation event: EditStudent.jsx"));
        alert("Failed to load student");
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [id]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    try {
      setSaving(true);

      // ✅ Update student
      await apiClient.put(`/admin/students/${id}`, {
        firstName: form.firstName,
        lastName: form.lastName,
        admissionNo: form.admissionNo,
        classId: form.classId ? Number(form.classId) : null,
        parentIds: selectedParents,
      });

      alert("The pupil was saved.");
      navigate("/dashboard/admin/students");

    } catch (err) {
      (void ["Update failed",err], console.error("School operation event: EditStudent.jsx"));
      alert(err?.response?.data?.message || "Failed to update student");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-6">Loading...</div>;
  if (!student) return <div>Pupil not found</div>;

  const words = parentSearch.trim().toLowerCase();
  const shownParents = parents.filter((p) => [p.name, p.email, p.phone].some((value) => (value || "").toLowerCase().includes(words)));

  return (
    <div className="max-w-xl">
      <h1 className="text-xl font-semibold mb-4">
        Edit {student.firstName} {student.lastName}
      </h1>

      <button
        onClick={() => navigate("/dashboard/admin/students")}
        className="mb-4 text-sm text-blue-700 underline"
      >
        ← Back to Pupils
      </button>

      <form onSubmit={handleSubmit} className="space-y-4">

        <label className="field-label">First name
          <input
            type="text"
            value={form.firstName}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, firstName: e.target.value }))
            }
            className="field"
            required
          />
        </label>

        <label className="field-label">Last name
          <input
            type="text"
            value={form.lastName}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, lastName: e.target.value }))
            }
            className="field"
            required
          />
        </label>

        <label className="field-label">Admission number
          <input
            type="text"
            value={form.admissionNo}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, admissionNo: e.target.value }))
            }
            className="field"
          />
        </label>

        <label className="field-label">Class
          <select
            className="field"
            value={form.classId}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, classId: e.target.value }))
            }
          >
            <option value="">Select class</option>
            {classes.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <div>
          <p className="field-label">
            Parents ({selectedParents.length} linked)
          </p>

          <input
            type="search"
            aria-label="Search parents"
            placeholder="Search parents by name, email or phone"
            value={parentSearch}
            onChange={(e) => setParentSearch(e.target.value)}
            className="field"
          />

          <div className="mt-2 max-h-48 overflow-y-auto border rounded bg-white">
            {shownParents.map((p) => (
              <label key={p.id} className="flex items-center gap-2 p-2 border-b last:border-b-0 text-sm">
                <input
                  type="checkbox"
                  checked={selectedParents.includes(p.id)}
                  onChange={(e) =>
                    setSelectedParents((prev) =>
                      e.target.checked ? [...prev, p.id] : prev.filter((parentId) => parentId !== p.id)
                    )
                  }
                />
                <span>
                  {p.name}
                  {(p.phone || p.email) && <span className="text-gray-500"> · {p.phone || p.email}</span>}
                </span>
              </label>
            ))}
            {shownParents.length === 0 && <p className="p-2 text-sm text-gray-500">No parents found</p>}
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="btn btn-main"
          >
            {saving ? "Saving..." : "Save changes"}
          </button>

          <button
            type="button"
            onClick={() => navigate("/dashboard/admin/students")}
            className="btn btn-plain"
          >
            Cancel
          </button>
        </div>

      </form>
    </div>
  );
}
