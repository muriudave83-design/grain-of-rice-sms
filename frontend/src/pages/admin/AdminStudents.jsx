import React, { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import apiClient from "../../services/apiClient";
import { formatDate, formatDateTime, fullName } from "../../utils/adminDisplay";
import Papa from "papaparse";
import { ChevronDown } from "lucide-react";
import StudentSlips from "../../components/StudentSlips";

export default function AdminStudents() {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [classes, setClasses] = useState([]);
  const [parents, setParents] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [slips, setSlips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    admissionNo: "",
    classId: "",
    parentId: "",
  });

  const [openClasses, setOpenClasses] = useState({});
  const [expandedStudentId, setExpandedStudentId] = useState(null);

  const [studentDetails, setStudentDetails] = useState({});

  // ✅ NEW STATE (FIX)
  const [logInputs, setLogInputs] = useState({});
  const [healthInputs, setHealthInputs] = useState({});

  const navigate = useNavigate();

  useEffect(() => {
    fetchData();
  }, []);

  async function fetchData() {
    setLoading(true);
    setError("");

    try {
      const studentsRes = await apiClient.get("/admin/students");
      const classesRes = await apiClient.get("/admin/classes");
      const parentsRes = await apiClient.get("/admin/parents");

      setStudents(studentsRes.data || []);
      setClasses(classesRes.data || []);
      setParents(parentsRes.data || []);
    } catch (err) {
      (void ["Failed to load students data",err], console.error("School operation event: AdminStudents.jsx"));
      setError("Failed to load students");
    } finally {
      setLoading(false);
    }
  }

  // ✅ NEW FUNCTION (FIX)
  const handleAddLog = async (studentId) => {
    const note = logInputs[studentId];

    if (!note) {
      alert("Enter a note");
      return;
    }

    try {
      await apiClient.post(`/students/${studentId}/contact-log`, {
        message: note,
      });

      // clear input
      setLogInputs((prev) => ({
        ...prev,
        [studentId]: "",
      }));

      // refresh details
      const res = await apiClient.get(`/students/${studentId}/details`);

      setStudentDetails((prev) => ({
        ...prev,
        [studentId]: res.data,
      }));
    } catch (err) {
      (void ["Failed to save log",err], console.error("School operation event: AdminStudents.jsx"));
      alert("Failed to save log");
    }
  };

  const handleSaveHealth = async (studentId) => {
  const healthNotes = healthInputs[studentId];

  try {
    await apiClient.put(`/students/${studentId}/health`, {
      healthNotes,
    });

    // refresh details
    const res = await apiClient.get(`/students/${studentId}/details`);

    setStudentDetails((prev) => ({
      ...prev,
      [studentId]: res.data,
    }));

    alert("Health notes saved");
  } catch (err) {
    (void ["Failed to save health notes",err], console.error("School operation event: AdminStudents.jsx"));
    alert("Failed to save");
  }
};

  // ✅ FIXED CSV IMPORT HANDLER
  const handleImportCSV = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = ""; // lets the same file be chosen again

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,

      complete: async (results) => {
        try {
          (void ["RAW PARSED:",results.data], console.info("School operation event: AdminStudents.jsx"));

          const cleaned = results.data
            .map((row) => {
              if (!row.firstName || !row.admissionNo) return null;

              return {
                firstName: row.firstName.trim(),
                lastName: row.lastName?.trim() || "",
                admissionNo: row.admissionNo.toString().trim(),
                className: row.className?.trim(),
                parentName: row.parentName?.trim() || "",
                userId: 1,
              };
            })
            .filter(Boolean);

          (void ["CLEANED CSV:",cleaned], console.info("School operation event: AdminStudents.jsx"));

          const res = await apiClient.post("/students/bulk", cleaned);

          (void ["IMPORT RESULT:",res.data], console.info("School operation event: AdminStudents.jsx"));

          alert(`Pupils added: ${res.data.created}. Not added: ${res.data.failed}.`);

          fetchData();
        } catch (err) {
          (void ["IMPORT FAILED:",err], console.error("School operation event: AdminStudents.jsx"));
          alert("The file could not be imported.");
        }
      },
    });
  };
    const filteredStudents = students.filter((s) => {
    const query = search.toLowerCase();

    return (
      `${s.firstName || ""} ${s.lastName || ""}`
        .toLowerCase()
        .includes(query) ||
      s.admissionNo?.toLowerCase().includes(query) ||
      (s.class?.name || "").toLowerCase().includes(query)
    );
  });

  const groupedStudents = filteredStudents.reduce((acc, student) => {
    const className = student.class?.name?.trim() || "Unassigned";

    if (!acc[className]) {
      acc[className] = [];
    }

    acc[className].push(student);
    return acc;
  }, {});

  // Classes start closed so the page stays short. A search opens the classes it finds.
  const isOpen = (className) => openClasses[className] ?? Boolean(search.trim());
  const toggleClass = (className) =>
    setOpenClasses((prev) => ({ ...prev, [className]: !isOpen(className) }));

  // ✅ EXPAND + FETCH DETAILS
  const toggleExpand = async (id) => {
    if (expandedStudentId === id) {
      setExpandedStudentId(null);
      return;
    }

    setExpandedStudentId(id);

    try {
      const res = await apiClient.get(`/students/${id}/details`);

      setStudentDetails((prev) => ({
        ...prev,
        [id]: res.data,
      }));
    } catch (err) {
      (void ["Failed to load student details",err], console.error("School operation event: AdminStudents.jsx"));
    }
  };

  const handleEdit = (student) => {
    navigate(`/dashboard/admin/students/${student.id}/edit`, {
      state: {
        student,
        parents,
        classes,
      },
    });
  };

  const handleDelete = async (student) => {
    const name = fullName(student);

    const confirmed = window.confirm(
      `Archive ${name}?\n\nThey leave the class lists and can no longer sign in. Their records are kept, and you can restore them from the Archived page.`
    );

    if (!confirmed) return;

    try {
      await apiClient.delete(`/admin/students/${student.id}`);
      setStudents((prev) =>
        prev.filter((s) => s.id !== student.id)
      );
    } catch (err) {
      (void ["Failed to delete student",err], console.error("School operation event: AdminStudents.jsx"));
      alert("The pupil could not be archived.");
    }
  };

  async function submitForm(e) {
    e.preventDefault();

    if (!form.classId) {
      alert("Please select a class");
      return;
    }

    try {
      const payload = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        admissionNo: form.admissionNo.trim(),
        classId: Number(form.classId),
      };

      if (form.parentId) {
        payload.parentId = form.parentId;
      }

      const { data } = await apiClient.post("/admin/students", payload);
      if (data.slip) setSlips((current) => [...current, data.slip]);

      setForm({
        firstName: "",
        lastName: "",
        admissionNo: "",
        classId: "",
        parentId: "",
      });

      setShowForm(false);
      fetchData();
    } catch (err) {
      (void ["CREATE STUDENT ERROR:",err], console.error("School operation event: AdminStudents.jsx"));
      alert(err?.response?.data?.message || "The pupil could not be added.");
    }
  }
    return (
    <div className="space-y-6">

      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Pupils</h1>

        <div className="flex flex-wrap items-center gap-2">
          <label className="btn btn-plain cursor-pointer focus-within:ring-2 focus-within:ring-blue-500">
            Import pupils from a file
            <input type="file" accept=".csv" onChange={handleImportCSV} className="sr-only" />
          </label>

          <button type="button" onClick={() => setShowForm(true)} className="btn btn-main">
            + Add pupil
          </button>
        </div>
      </div>
      <p className="text-sm text-slate-600">
        An import file must be a CSV file with the columns firstName, admissionNo and className. The columns lastName and parentName are optional.
      </p>

      {error && (
        <div className="p-3 bg-red-100 text-red-700 rounded">
          {error}
        </div>
      )}

      <StudentSlips slips={slips} onClose={() => setSlips([])} />

      {/* SEARCH */}
      <div>
        <input
          type="search"
          aria-label="Search pupils"
          placeholder="Search by name, class or admission number"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setOpenClasses({}); }}
          className="w-full md:w-80 px-3 py-2 border rounded-md text-sm"
        />
      </div>

      <div className="bg-white border rounded overflow-x-auto">
        {loading ? (
          <div className="p-4 text-center">Loading…</div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-4 text-center text-gray-500">
            {students.length === 0 ? "No pupils yet" : "No pupils match this search"}
          </div>
        ) : (
          Object.entries(groupedStudents).map(
            ([className, classStudents]) => (
              <div key={className} className="border-b last:border-b-0">

                {/* CLASS HEADER */}
                <h2>
                  <button
                    type="button"
                    aria-expanded={isOpen(className)}
                    onClick={() => toggleClass(className)}
                    className="flex w-full items-center justify-between gap-3 bg-gray-100 px-4 py-3 text-left hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500"
                  >
                    <span className="font-semibold text-gray-800">{className}</span>
                    <span className="flex items-center gap-3 text-sm text-slate-600">
                      {classStudents.length} {classStudents.length === 1 ? "pupil" : "pupils"}
                      <ChevronDown size={18} aria-hidden="true" className={isOpen(className) ? "" : "-rotate-90"} />
                    </span>
                  </button>
                </h2>

                {isOpen(className) && (
                  <div>
                    <table className="stack-table w-full text-sm">
                      <thead className="bg-gray-100 text-left">
                        <tr>
                          <th className="p-3">Name</th>
                          <th className="p-3">Admission number</th>
                          <th className="p-3">Parent</th>
                          <th className="p-3">Actions</th>
                        </tr>
                      </thead>

                      <tbody>
                        {classStudents.map((s) => (
                          <React.Fragment key={s.id}>

                            {/* MAIN ROW */}
                            <tr className="border-t">
                              <td className="stack-title p-3">
                                {s.firstName} {s.lastName}
                              </td>

                              <td data-label="Admission no." className="p-3">
                                {s.admissionNo}
                              </td>

                              <td data-label="Parent" className="p-3">
                                {s.parentName ||
                                  s.parent?.name ||
                                  "—"}
                              </td>

                              <td className="stack-actions p-3">
                              <div className="flex flex-wrap gap-2">
                                <button
                                  onClick={() => toggleExpand(s.id)}
                                  className="btn btn-plain"
                                >
                                  {expandedStudentId === s.id ? "Hide" : "View"}
                                </button>

                                <button
                                  onClick={() => handleEdit(s)}
                                  className="btn btn-plain"
                                >
                                  Edit
                                </button>

                                <Link
                                  to={`/dashboard/admin/reports/${s.id}`}
                                  className="btn btn-plain"
                                >
                                  Report
                                </Link>

                                <Link
                                  to={`/dashboard/admin/students/${s.id}`}
                                  className="btn btn-plain"
                                >
                                  Profile
                                </Link>

                                <button
                                  onClick={() => handleDelete(s)}
                                  className="btn btn-danger"
                                >
                                  Archive
                                </button>
                                </div>
                              </td>
                            </tr>

                            {/* EXPANDED ROW */}
                            {expandedStudentId === s.id && (
                              <tr>
                                <td colSpan="4">
                                  <div className="bg-slate-50 p-4">

                                    {/* ATTENDANCE */}
                                    <div className="mb-3">
                                      <strong>Attendance</strong>
                                      <div className="text-sm mt-1">
                                        Present: {studentDetails[s.id]?.present ?? "--"} |
                                        Absent: {studentDetails[s.id]?.absent ?? "--"}
                                      </div>
                                    </div>

                                    {/* 🔥 CONTACT LOG (FIXED) */}
                                    <div className="mb-3">
                                      <strong>Notes about contact with parents</strong>

                                      <div className="mt-1 space-y-1 text-sm text-slate-600">
                                        {studentDetails[s.id]?.logs?.length
                                          ? studentDetails[s.id].logs.map((log, i) => (
                                              <div key={i}>
                                                • {log.message} —{" "}
                                                <span className="text-xs text-slate-500">
                                                  {formatDateTime(log.createdAt)}
                                                </span>
                                              </div>
                                            ))
                                          : "No notes yet"}
                                      </div>

                                      {/* ✅ FIXED INPUT */}
                                      <input
                                        type="text"
                                        aria-label="New note about contact with parents"
                                        placeholder="Write a note"
                                        value={logInputs[s.id] || ""}
                                        onChange={(e) =>
                                          setLogInputs({
                                            ...logInputs,
                                            [s.id]: e.target.value,
                                          })
                                        }
                                        className="field mt-2"
                                      />

                                      {/* ✅ SAVE BUTTON */}
                                      <button
                                        onClick={() => handleAddLog(s.id)}
                                        className="btn btn-main mt-2"
                                      >
                                        Save note
                                      </button>
                                    </div>

                                    {/* DISCIPLINE HISTORY */}
                                    <div className="mb-3">
                                      <strong>Discipline</strong>

                                      <div className="mt-1 space-y-1 text-sm text-slate-600">
                                        {studentDetails[s.id]?.discipline?.length ? (
                                          studentDetails[s.id].discipline.map((item, i) => (
                                            <div
                                              key={i}
                                              className="rounded border bg-white p-2"
                                            >
                                              <div>
                                                <strong>{item.type}</strong>
                                              </div>

                                              <div className="text-xs mt-1">
                                                {item.notes || "No notes"}
                                              </div>

                                              <div className="text-xs text-slate-500 mt-1">
                                                {formatDate(item.date, "")}
                                                {item.term?.name
                                                  ? ` • ${item.term.name}`
                                                  : ""}
                                              </div>
                                            </div>
                                          ))
                                        ) : (
                                          "No discipline records"
                                        )}
                                      </div>
                                    </div>

                                    {/* HEALTH */}
                                    <div>
                                      <strong>Health notes</strong>
                                        <textarea
                                          value={
                                            healthInputs[s.id] ??
                                            studentDetails[s.id]?.healthNotes ??
                                            ""
                                          }
                                          onChange={(e) =>
                                            setHealthInputs({
                                              ...healthInputs,
                                              [s.id]: e.target.value,
                                            })
                                          }
                                          aria-label="Health notes"
                                          placeholder="Allergies, medication and so on"
                                          className="field mt-2"
                                        />

                                        <button
                                          onClick={() => handleSaveHealth(s.id)}
                                          className="btn btn-main mt-2"
                                        >
                                          Save health notes
                                        </button>
                                    </div>

                                  </div>
                                </td>
                              </tr>
                            )}

                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )
          )
        )}
      </div>
            {showForm && (
        <form
          onSubmit={submitForm}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-sm space-y-4 overflow-y-auto rounded bg-white p-5">
            <h2 className="text-lg font-semibold">
              Add pupil
            </h2>

            <label className="field-label">First name
              <input
              required
              className="field"
              value={form.firstName}
              onChange={(e) =>
                setForm({
                  ...form,
                  firstName: e.target.value,
                })
              }
            />
            </label>

            <label className="field-label">Last name
              <input
              required
              className="field"
              value={form.lastName}
              onChange={(e) =>
                setForm({
                  ...form,
                  lastName: e.target.value,
                })
              }
            />
            </label>

            <label className="field-label">Admission number
              <input
              required
              className="field"
              value={form.admissionNo}
              onChange={(e) =>
                setForm({
                  ...form,
                  admissionNo: e.target.value,
                })
              }
            />
            </label>

            <label className="field-label">Class
            <select
              required
              className="field"
              value={form.classId}
              onChange={(e) =>
                setForm({
                  ...form,
                  classId: e.target.value,
                })
              }
            >
              <option value="">Select class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            </label>

            <label className="field-label">Parent (optional)
            <select
              className="field"
              value={form.parentId}
              onChange={(e) =>
                setForm({
                  ...form,
                  parentId: e.target.value,
                })
              }
            >
              <option value="">
                No parent
              </option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.phone || p.email ? ` (${p.phone || p.email})` : ""}
                </option>
              ))}
            </select>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="btn btn-plain"
              >
                Cancel
              </button>

              <button
                type="submit"
                className="btn btn-main"
              >
                Add pupil
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
