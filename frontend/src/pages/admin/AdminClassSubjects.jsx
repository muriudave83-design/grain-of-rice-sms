import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";

export default function AdminClassSubjects() {
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [selectedClass, setSelectedClass] = useState("");
  const [assignments, setAssignments] = useState([]);

  useEffect(() => {
    loadClasses();
    loadSubjects();
  }, []);

  useEffect(() => {
    if (selectedClass) {
      loadAssignments(selectedClass);
    }
  }, [selectedClass]);

  async function loadClasses() {
    const res = await apiClient.get("/admin/classes");
    setClasses(res.data);
  }

  async function loadSubjects() {
    const res = await apiClient.get("/admin/subjects");
    setSubjects(res.data);
  }

  async function loadAssignments(classId) {
    const res = await apiClient.get(`/admin/class-subjects/${classId}`);
    setAssignments(res.data);
  }

  async function assign(subjectId) {
    try {
      await apiClient.post("/admin/class-subjects", {
        classId: selectedClass,
        subjectId,
      });

      loadAssignments(selectedClass);
    } catch (err) {
      alert(err.response?.data?.message || "Could not assign");
    }
  }

  // ✅ SAFE REMOVE WITH CONFIRM + ERROR HANDLING
  async function remove(id) {
    if (!window.confirm("Remove this subject from the class?")) return;

    try {
      await apiClient.delete(`/admin/class-subjects/${id}`);
      loadAssignments(selectedClass);
    } catch (err) {
      (void ["Failed to remove subject",err], console.error("School operation event: AdminClassSubjects.jsx"));
      alert(
        err.response?.data?.message ||
          "Failed to remove subject"
      );
    }
  }

  const assignedIds = assignments.map((a) => a.subjectId);

  return (
    <div>
      <h1 className="mb-1 text-xl font-semibold">
        Class Subject Assignment
      </h1>
      <p className="mb-4 text-sm text-slate-600">Choose which subjects each class takes.</p>

      <label className="field-label mb-4 max-w-md">Class
      <select
        className="field"
        value={selectedClass}
        onChange={(e) => setSelectedClass(e.target.value)}
      >
        <option value="">Choose a class</option>
        {classes.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      </label>

      {selectedClass && (
        <>
          <h2 className="mb-2 font-semibold">
            Subjects
          </h2>

          <div className="grid gap-2 sm:grid-cols-2">
            {subjects.map((s) => {
              const isAssigned = assignedIds.includes(s.id);

              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded border bg-white p-2"
                >
                  <span>
                    {s.name} {s.code ? `(${s.code})` : ""}
                  </span>

                  {!isAssigned ? (
                    <button
                      className="btn btn-main"
                      onClick={() => assign(s.id)}
                    >
                      Add
                    </button>
                  ) : (
                    <button
                      className="btn btn-danger"
                      onClick={() =>
                        remove(
                          assignments.find(
                            (a) => a.subjectId === s.id
                          )?.id
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
