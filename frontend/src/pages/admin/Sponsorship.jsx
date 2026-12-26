import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";
import { fullName, inWords } from "../../utils/adminDisplay";
import { schoolIsLocked } from "../../utils/schoolLock";

export default function Sponsorship() {
  const [data, setData] = useState([]);
  const [students, setStudents] = useState([]);

  const [studentId, setStudentId] = useState("");
  const [sponsorName, setSponsorName] = useState("");
  const [type, setType] = useState("FULL");

  // EDIT STATE
  const [editingId, setEditingId] = useState(null);
  const [editType, setEditType] = useState("");

  // 🔒 LOCK STATE
  const [isLocked, setIsLocked] = useState(false);

  const fetchLock = async () => {
    try {
      const res = await apiClient.get("/terms");
      setIsLocked(schoolIsLocked(res.data));
    } catch (err) {
      (void ["Failed to fetch lock:",err], console.error("School operation event: Sponsorship.jsx"));
    }
  };

  const fetchData = async () => {
    try {
      const res = await apiClient.get("/sponsorship");
      const studentsRes = await apiClient.get("/students");

      setData(res.data);
      setStudents(studentsRes.data);
    } catch (err) {
      (void ["Failed to fetch sponsorship data:",err], console.error("School operation event: Sponsorship.jsx"));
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

    if (!studentId || !sponsorName) {
      return alert("Choose a pupil and enter the sponsor name.");
    }

    try {
      await apiClient.post("/sponsorship", {
        studentId: Number(studentId),
        sponsorName,
        type,
      });

      setStudentId("");
      setSponsorName("");
      setType("FULL");

      alert("Sponsorship added");
      fetchData();
    } catch (err) {
      (void ["Failed to add sponsorship:",err], console.error("School operation event: Sponsorship.jsx"));
      alert("Error adding sponsorship");
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Sponsorship</h1>

      {/* FORM */}
      <form onSubmit={handleAdd} className="grid items-end gap-3 sm:flex sm:flex-wrap">
        <label className="field-label">Pupil
        <select
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          className="field sm:w-64"
          disabled={isLocked}
        >
          <option value="">Choose a pupil</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {fullName(s)} ({s.admissionNo})
            </option>
          ))}
        </select>
        </label>

        <label className="field-label">Sponsor name
        <input
          type="text"
          value={sponsorName}
          onChange={(e) => setSponsorName(e.target.value)}
          className="field sm:w-56"
          disabled={isLocked}
        />
        </label>

        <label className="field-label">Type
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="field sm:w-32"
          disabled={isLocked}
        >
          <option value="FULL">Full</option>
          <option value="HALF">Half</option>
        </select>
        </label>

        {isLocked ? (
          <span className="text-gray-400 px-4 py-2">Locked</span>
        ) : (
          <button className="btn btn-main py-2">
            Add
          </button>
        )}
      </form>
            {/* EMPTY STATE */}
      {data.length === 0 ? (
        <p className="text-gray-500">No sponsorship records found</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="stack-table w-full rounded border bg-white">
            <thead className="bg-gray-100">
              <tr>
                <th className="p-2 text-left">Pupil</th>
                <th className="p-2 text-left">Admission number</th>
                <th className="p-2 text-left">Sponsor</th>
                <th className="p-2 text-left">Type</th>
                <th className="p-2 text-left">Actions</th>
              </tr>
            </thead>

            <tbody>
              {data.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="stack-title p-2">{fullName(s.student)}</td>

                  <td data-label="Admission no." className="p-2">{s.student?.admissionNo}</td>

                  <td data-label="Sponsor" className="p-2">{s.sponsor?.name}</td>

                  {/* EDITABLE TYPE */}
                  <td data-label="Type" className="p-2">
                    {editingId === s.id ? (
                      <select
                        aria-label="Type of sponsorship"
                        value={editType}
                        onChange={(e) => setEditType(e.target.value)}
                        className="border p-1 rounded"
                        disabled={isLocked}
                      >
                        <option value="FULL">Full</option>
                        <option value="HALF">Half</option>
                      </select>
                    ) : (
                      inWords(s.type)
                    )}
                  </td>

                  <td className="stack-actions p-2">
                    <div className="flex flex-wrap gap-2">
                    {/* EDIT */}
                    {isLocked ? (
                      <span className="text-gray-400">Locked</span>
                    ) : (
                      <button
                        onClick={() => {
                          setEditingId(s.id);
                          setEditType(s.type);
                        }}
                        className="btn btn-plain"
                      >
                        Edit
                      </button>
                    )}

                    {/* SAVE */}
                    {editingId === s.id && !isLocked && (
                      <button
                        onClick={async () => {
                          try {
                            await apiClient.put(`/sponsorship/${s.id}`, {
                              type: editType,
                            });

                            setEditingId(null);
                            setEditType("");
                            fetchData();
                            alert("Updated");
                          } catch (err) {
                            (void ["Update failed:",err], console.error("School operation event: Sponsorship.jsx"));
                            alert("Update failed");
                          }
                        }}
                        className="btn btn-main"
                      >
                        Save
                      </button>
                    )}
                                        {/* DELETE */}
                    {!isLocked && (
                      <button
                        onClick={async () => {
                          if (!confirm("Delete sponsorship?")) return;

                          try {
                            await apiClient.delete(`/sponsorship/${s.id}`);
                            fetchData();
                            alert("Deleted");
                          } catch (err) {
                            (void ["Delete failed:",err], console.error("School operation event: Sponsorship.jsx"));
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
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
