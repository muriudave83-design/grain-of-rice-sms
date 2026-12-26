import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";
import { schoolIsLocked } from "../../utils/schoolLock";
import { fullName } from "../../utils/adminDisplay";
import StudentSearchSelect from "../../components/StudentSearchSelect";
import { formatDisciplineDate, formatDisciplineTime } from "../../utils/disciplineDateTime";

export default function Discipline() {
  const [records, setRecords] = useState([]);
  const [students, setStudents] = useState([]);
  const [terms, setTerms] = useState([]);

  const [filterStudentId, setFilterStudentId] = useState("");
  const [addStudentId, setAddStudentId] = useState("");
  const [filterTermId, setFilterTermId] = useState("");
  const [addTermId, setAddTermId] = useState("");

  const [type, setType] = useState("");
  const [note, setNote] = useState("");

  // EDIT STATE
  const [editingId, setEditingId] = useState(null);
  const [editType, setEditType] = useState("");
  const [editNote, setEditNote] = useState("");

  // 🔒 LOCK STATE
  const [isLocked, setIsLocked] = useState(false);

  const fetchLock = async () => {
    try {
      const res = await apiClient.get("/terms");
      setIsLocked(schoolIsLocked(res.data));
    } catch (err) {
      (void ["Failed to fetch lock:",err], console.error("School operation event: Discipline.jsx"));
    }
  };

  const fetchData = async () => {
    try {
      const res = await apiClient.get("/discipline");
      const studentsRes = await apiClient.get("/students");
      const termsRes = await apiClient.get("/terms");

      setRecords(res.data);
      setStudents(studentsRes.data);
      setTerms(termsRes.data);
    } catch (err) {
      (void ["Failed to fetch discipline data:",err], console.error("School operation event: Discipline.jsx"));
    }
  };

  useEffect(() => {
    fetchData();
    fetchLock();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();

    if (isLocked) {
      alert("System locked");
      return;
    }

    if (!addStudentId || !addTermId || !type.trim()) {
      return alert("Choose a pupil and a term, and say what happened.");
    }

    try {
      await apiClient.post("/discipline", {
        studentId: Number(addStudentId),
        termId: Number(addTermId),
        type,
        note,
      });

      setType("");
      setNote("");

      alert("Record added");
      fetchData();
    } catch (err) {
      (void ["Failed to add record:",err], console.error("School operation event: Discipline.jsx"));
      alert("Error adding record");
    }
  };

  // FILTER
  const filtered = records.filter((r) => {
    if (filterStudentId && r.studentId !== Number(filterStudentId)) return false;
    if (filterTermId && r.termId !== Number(filterTermId)) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Discipline</h1>
      {/* ADD FORM */}
      <form onSubmit={handleAdd} className="space-y-3 rounded border bg-white p-4">
        <h2 className="font-semibold">Add a record</h2>
        <div className="grid items-end gap-3 sm:flex sm:flex-wrap">
        <div>
        <label htmlFor="discipline-pupil" className="field-label mb-1">Pupil</label>
        <StudentSearchSelect
          inputId="discipline-pupil"
          students={students}
          value={addStudentId}
          onChange={(value) => {
            setAddStudentId(value);
            setAddTermId("");
          }}
          placeholder="Search by name or number"
          disabled={isLocked}
        />
        </div>

        <label className="field-label">Term
        <select
          value={addTermId}
          onChange={(e) => setAddTermId(e.target.value)}
          className="field sm:w-40"
          disabled={isLocked}
        >
          <option value="">Choose a term</option>
          {terms.filter((t) => {
            const student = students.find((item) => String(item.id) === String(addStudentId));
            return student && !t.isLocked && Number(t.classId) === Number(student.classId);
          }).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        </label>

        <label className="field-label">What happened
        <input
          type="text"
          placeholder="Such as Late or Fighting"
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="field sm:w-56"
          disabled={isLocked}
        />
        </label>

        <label className="field-label">Note (optional)
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="field sm:w-64"
          disabled={isLocked}
        />
        </label>

        {isLocked ? (
          <span className="text-gray-400 px-4 py-2">Locked</span>
        ) : (
          <button className="btn btn-main py-2">
            Add
          </button>
        )}
        </div>
      </form>

      {/* FILTERS */}
      <div className="grid items-end gap-3 sm:flex sm:flex-wrap">
        <div>
        <label htmlFor="discipline-filter" className="field-label mb-1">Show records for</label>
        <StudentSearchSelect
          inputId="discipline-filter"
          students={students}
          value={filterStudentId}
          onChange={setFilterStudentId}
          placeholder="All pupils"
        />
        </div>

        <label className="field-label">Term
        <select
          value={filterTermId}
          onChange={(e) => setFilterTermId(e.target.value)}
          className="field sm:w-64"
        >
          <option value="">All terms</option>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} — {t.class?.name || `Class ${t.classId}`}
            </option>
          ))}
        </select>
        </label>
      </div>

      {/* EMPTY STATE */}
      {filtered.length === 0 ? (
        <p className="text-gray-500">No discipline records found</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="stack-table w-full rounded border bg-white text-sm">
            <thead className="bg-gray-100">
              <tr>
                <th className="p-2 text-left">Date</th>
                <th className="p-2 text-left">Time</th>
                <th className="p-2 text-left">Pupil</th>
                <th className="p-2 text-left">Class</th>
                <th className="p-2 text-left">What happened</th>
                <th className="p-2 text-left">Note</th>
                <th className="p-2 text-left">Term</th>
                <th className="p-2 text-left">Recorded by</th>
                <th className="p-2 text-left">Actions</th>
              </tr>
            </thead>

            <tbody>
              {filtered.map((r) => {
                // The server refuses changes to a closed term, so the row says so.
                const rowLocked = isLocked || Boolean(r.term?.isLocked);
                return (
                <tr key={r.id} className="border-t">
                  <td data-label="Date" className="p-2">
                    {formatDisciplineDate(r.date)}
                  </td>
                  <td data-label="Time" className="p-2">{formatDisciplineTime(r.date)}</td>

                  <td data-label="Pupil" className="p-2 font-semibold">
                    {fullName(r.student)} ({r.student?.admissionNo})
                  </td>
                  <td data-label="Class" className="p-2">{r.student?.class?.name || "-"}</td>
                                    {/* EDIT TYPE */}
                  <td data-label="What happened" className="p-2">
                    {editingId === r.id ? (
                      <input
                        aria-label="What happened"
                        value={editType}
                        onChange={(e) => setEditType(e.target.value)}
                        className="w-full rounded border p-1"
                        disabled={rowLocked}
                      />
                    ) : (
                      r.type
                    )}
                  </td>

                  {/* EDIT NOTE */}
                  <td data-label="Note" className="p-2">
                    {editingId === r.id ? (
                      <input
                        aria-label="Note"
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        className="w-full rounded border p-1"
                        disabled={rowLocked}
                      />
                    ) : (
                      r.notes || "-"
                    )}
                  </td>

                  <td data-label="Term" className="p-2">{r.term?.name || "-"}</td>
                  <td data-label="Recorded by" className="p-2">
                    {r.recordedBy ? `${r.recordedBy.name} — ${r.recordedBy.role === "TEACHER" ? "Teacher" : "Administrator"}` : "Not recorded"}
                  </td>

                  <td className="stack-actions p-2">
                    <div className="flex flex-wrap gap-2">
                    {/* EDIT */}
                    {rowLocked ? (
                      <span className="text-gray-400">Locked</span>
                    ) : (
                      <button
                        onClick={() => {
                          setEditingId(r.id);
                          setEditType(r.type);
                          setEditNote(r.notes || "");
                        }}
                        className="btn btn-plain"
                      >
                        Edit
                      </button>
                    )}

                    {/* SAVE */}
                    {editingId === r.id && !rowLocked && (
                      <button
                        onClick={async () => {
                          try {
                            await apiClient.put(`/discipline/${r.id}`, {
                              type: editType,
                              note: editNote,
                            });

                            setEditingId(null);
                            setEditType("");
                            setEditNote("");
                            fetchData();
                            alert("Updated");
                          } catch (err) {
                            (void ["Update failed:",err], console.error("School operation event: Discipline.jsx"));
                            alert("Update failed");
                          }
                        }}
                        className="btn btn-main"
                      >
                        Save
                      </button>
                    )}

                    {/* DELETE */}
                    {!rowLocked && (
                      <button
                        onClick={async () => {
                          if (!confirm("Delete record?")) return;

                          try {
                            await apiClient.delete(`/discipline/${r.id}`);
                            fetchData();
                            alert("Deleted");
                          } catch (err) {
                            (void ["Delete failed:",err], console.error("School operation event: Discipline.jsx"));
                            alert("Delete failed");
                          }
                        }}
                        className="btn btn-danger"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
