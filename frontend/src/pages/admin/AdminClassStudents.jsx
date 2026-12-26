import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import apiClient from "../../services/apiClient";

export default function AdminClassStudents() {
  const { classId } = useParams();
  const [students, setStudents] = useState([]);
  const [className, setClassName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchStudents();
  }, [classId]);

  useEffect(() => {
    apiClient.get("/admin/classes?includeArchived=true")
      .then((res) => setClassName(res.data.find((item) => String(item.id) === classId)?.name || ""))
      .catch(() => setClassName(""));
  }, [classId]);

  async function fetchStudents() {
    setLoading(true);
    setError("");

    try {
      const res = await apiClient.get(
        `/admin/classes/${classId}/students`
      );
      setStudents(res.data || []);
    } catch (err) {
      (void [err], console.error("School operation event: AdminClassStudents.jsx"));
      setError("The pupils could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">
          {className ? `Pupils in ${className}` : "Class pupils"}
        </h1>
        <Link
          to="/dashboard/admin/classes"
          className="text-sm text-blue-600 underline"
        >
          ← Back to Classes
        </Link>
      </div>

      {error && (
        <div className="p-3 bg-red-100 text-red-700 rounded">
          {error}
        </div>
      )}

      <div className="bg-white border rounded overflow-x-auto">
        <table className="stack-table w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="p-3 text-left">Name</th>
              <th className="p-3 text-left">Admission number</th>
              <th className="p-3 text-left">Parent</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="3" className="p-4 text-center">
                  Loading…
                </td>
              </tr>
            ) : students.length === 0 ? (
              <tr>
                <td
                  colSpan="3"
                  className="p-8 text-center text-gray-500"
                >
                  There are no pupils in this class yet.
                </td>
              </tr>
            ) : (
              students.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="stack-title p-3">
                    {s.firstName} {s.lastName}
                  </td>
                  <td data-label="Admission no." className="p-3">{s.admissionNo}</td>
                  <td data-label="Parent" className="p-3">
                    {s.parentLinks?.[0]?.parent?.name ||
                      "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
