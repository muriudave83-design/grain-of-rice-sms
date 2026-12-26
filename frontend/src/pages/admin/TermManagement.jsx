import { useEffect, useState } from "react";
import { formatDate } from "../../utils/adminDisplay";
const API_URL = import.meta.env.VITE_API_URL;
export default function TermManagement() {
  const [terms, setTerms] = useState([]);
  const [classes, setClasses] = useState([]);

  const SYSTEM_TERMS = [
    "Term 1",
    "Term 2",
    "Term 3",
  ];

  const [form, setForm] = useState({
    name: "",
    academicYear: "",
    startDate: "",
    endDate: "",
    classId: "",
  });

  const [editingTerm, setEditingTerm] =
    useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [schoolForm, setSchoolForm] = useState({
    name: "",
    academicYear: "",
    startDate: "",
    endDate: "",
  });
  const [startPreview, setStartPreview] = useState(null);
  const [startConfirmation, setStartConfirmation] = useState("");
  const [startBusy, setStartBusy] = useState(false);

  async function fetchTerms() {
    try {
      const token = localStorage.getItem("token");

      const res = await fetch(`${API_URL}/terms?prepared=true`, {
        credentials: "include",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();

      if (Array.isArray(data)) {
        setTerms(data);
      } else {
        (void ["Invalid terms response:",data], console.error("School operation event: TermManagement.jsx"));
        setTerms([]);
      }
    } catch (err) {
      (void [err], console.error("School operation event: TermManagement.jsx"));
      setTerms([]);
    }
  }

  async function fetchClasses() {
    try {
      const token = localStorage.getItem("token");

      const res = await fetch(`${API_URL}/admin/classes`, {
        credentials: "include",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();

      if (Array.isArray(data)) {
        setClasses(data);
      } else {
        (void ["Invalid classes response:",data], console.error("School operation event: TermManagement.jsx"));
        setClasses([]);
      }
    } catch (err) {
      (void [err], console.error("School operation event: TermManagement.jsx"));
      setClasses([]);
    }
  }

  async function createTerm() {
    try {
      const token = localStorage.getItem("token");

      const validation = await fetch(
          `${API_URL}/terms/validate?classId=${form.classId}&term=${form.name}`,
        {
          credentials: "include",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const validationData = await validation.json();

      if (validationData.status === "locked") {
        alert(validationData.message);
        return;
      }

      const res = await fetch(`${API_URL}/terms`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...form,

          ...(form.classId && {
            classId: Number(form.classId),
          }),
        }),
      });

      const data = await res.json();

      if (data.status === "missing") {
        alert(data.message);
      }

      if (!res.ok) {
        alert(data.message || "Failed to create term");
        return;
      }

      setForm({
        name: "",
        academicYear: "",
        startDate: "",
        endDate: "",
        classId: "",
      });

      fetchTerms();
    } catch (err) {
      (void [err], console.error("School operation event: TermManagement.jsx"));
    }
  }

  async function updateTerm(id, updates) {
    try {
      const token = localStorage.getItem("token");

      const res = await fetch(`${API_URL}/terms/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...updates,

          ...(updates.classId && {
            classId: Number(updates.classId),
          }),
        }),
      });

      const data = await res.json();

      (void ["UPDATE RESPONSE:",data], console.info("School operation event: TermManagement.jsx"));

      if (!res.ok) {
        alert(data.message || "Failed to update term");
        return;
      }

      alert("Term updated successfully");

      fetchTerms();
    } catch (err) {
      (void [err], console.error("School operation event: TermManagement.jsx"));
      alert("The term could not be saved");
    }
  }

  async function toggleLock({ id, name, academicYear, isLocked, class: schoolClass }) {
    if (!isLocked && !window.confirm(`Lock ${name} ${academicYear} for ${schoolClass?.name || "this class"}?\n\nIts records can still be seen, but nobody can add to them or change them until you press Unlock.`)) return;

    try {
      const token = localStorage.getItem("token");

      const res = await fetch(`${API_URL}/terms/${id}/lock`, {
        method: "PUT",
        credentials: "include",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) alert((await res.json().catch(() => ({}))).message || "The term was not changed");

      fetchTerms();
    } catch (err) {
      (void [err], console.error("School operation event: TermManagement.jsx"));
    }
  }

async function openDeletePreview(id) {
  try {
    const token = localStorage.getItem("token");
    const res = await fetch(`${API_URL}/terms/${id}/delete-preview`, {
      credentials: "include",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.message || "Failed to preview term deletion");
      return;
    }
    setDeletePreview(data);
    setDeleteConfirmation("");
  } catch (err) {
    (void [err], console.error("School operation event: TermManagement.jsx"));
    alert("Failed to preview term deletion");
  }
}

async function deleteTermData() {
  if (!deletePreview || deleteConfirmation !== deletePreview.confirmation) return;
  try {
    setDeleteBusy(true);
    const token = localStorage.getItem("token");
    const res = await fetch(`${API_URL}/terms/${deletePreview.term.id}/with-data`, {
      method: "DELETE",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ confirmation: deleteConfirmation }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.message || "The term was not deleted. Nothing was changed.");
      return;
    }
    alert(data.message);
    setDeletePreview(null);
    setDeleteConfirmation("");
    fetchTerms();
  } catch (err) {
    (void [err], console.error("School operation event: TermManagement.jsx"));
    alert("The connection failed. Reload the page to see whether the term was deleted.");
  } finally {
    setDeleteBusy(false);
  }
}

async function previewNewTerm() {
  try {
    setStartBusy(true);
    const token = localStorage.getItem("token");
    const res = await fetch(`${API_URL}/terms/start-new-term/preview`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(schoolForm),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.message || "The new term could not be checked");
      return;
    }
    setStartPreview(data);
    setStartConfirmation("");
  } catch (err) {
    (void [err], console.error("School operation event: TermManagement.jsx"));
    alert("The new term could not be checked");
  } finally {
    setStartBusy(false);
  }
}

async function startNewTerm() {
  if (!startPreview || startConfirmation !== startPreview.confirmation) return;
  try {
    setStartBusy(true);
    const token = localStorage.getItem("token");
    const res = await fetch(`${API_URL}/terms/start-new-term`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ...schoolForm, confirmation: startConfirmation }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.message || "The new term was not started. Nothing was changed.");
      return;
    }
    alert(data.message);
    setStartPreview(null);
    setStartConfirmation("");
    setSchoolForm({ name: "", academicYear: "", startDate: "", endDate: "" });
    fetchTerms();
  } catch (err) {
    (void [err], console.error("School operation event: TermManagement.jsx"));
    alert("The connection failed. Reload the page to see whether the new term was started.");
  } finally {
    setStartBusy(false);
  }
}

  useEffect(() => {
    fetchTerms();
    fetchClasses();
  }, []);

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">
        Terms
      </h1>

      <p className="text-sm text-gray-600 mb-4">
        Every class has its own terms. A term added for one class is not added for the others.
      </p>

      <section className="mb-8 rounded border border-blue-200 bg-blue-50 p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Start a new term for all classes</h2>
        <p className="text-sm text-gray-600 mb-4">
          This adds the same term to every class. You see the list first. Archived classes, and classes that already have the term, are left out.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="field-label">Term
            <select
              className="field"
              value={schoolForm.name}
              onChange={(event) => setSchoolForm({ ...schoolForm, name: event.target.value })}
            >
              <option value="">Select term</option>
              {SYSTEM_TERMS.map((term) => <option key={term} value={term}>{term}</option>)}
            </select>
          </label>
          <label className="field-label">Academic year
            <input
              className="field"
              placeholder="2026 or 2026/2027"
              value={schoolForm.academicYear}
              onChange={(event) => setSchoolForm({ ...schoolForm, academicYear: event.target.value })}
            />
          </label>
          <label className="field-label">Start date
            <input
              type="date"
              className="field"
              value={schoolForm.startDate}
              onChange={(event) => setSchoolForm({ ...schoolForm, startDate: event.target.value })}
            />
          </label>
          <label className="field-label">End date
            <input
              type="date"
              className="field"
              value={schoolForm.endDate}
              onChange={(event) => setSchoolForm({ ...schoolForm, endDate: event.target.value })}
            />
          </label>
        </div>
        <button
          onClick={previewNewTerm}
          disabled={startBusy}
          className="btn btn-main mt-4"
        >
          {startBusy ? "Checking..." : "See what will be added"}
        </button>
      </section>

      <h2 className="mb-1 text-lg font-semibold">Add a term for one class</h2>
      <p className="text-sm text-gray-600 mb-4">Use this for a new class, or for a class that is missing a term.</p>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <label className="field-label">
          Term
        <select
          className="field"
          value={form.name}
          onChange={(e) =>
            setForm({
              ...form,
              name: e.target.value,
            })
          }
        >
          <option value="">
            Select term
          </option>

          {SYSTEM_TERMS.map((term) => (
            <option
              key={term}
              value={term}
            >
              {term}
            </option>
          ))}
        </select>
        </label>

        <label className="field-label">
          Academic year
        <input
          className="field"
          placeholder="2026"
          value={form.academicYear}
          onChange={(e) =>
            setForm({
              ...form,
              academicYear: e.target.value,
            })
          }
        />
        </label>

        <label className="field-label">
          Start date
        <input
          type="date"
          className="field"
          value={form.startDate}
          onChange={(e) =>
            setForm({
              ...form,
              startDate: e.target.value,
            })
          }
        />
        </label>

        <label className="field-label">
          End date
        <input
          type="date"
          className="field"
          value={form.endDate}
          onChange={(e) =>
            setForm({
              ...form,
              endDate: e.target.value,
            })
          }
        />
        </label>

        <label className="field-label">
          Class
        <select
          className="field"
          value={form.classId}
          onChange={(e) =>
            setForm({
              ...form,
              classId: e.target.value,
            })
          }
        >
          <option value="">
            Select class
          </option>

          {classes.map((cls) => (
            <option
              key={cls.id}
              value={cls.id}
            >
              {cls.name}
            </option>
          ))}
        </select>
        </label>
      </div>

      <button
        onClick={createTerm}
        className="btn btn-main"
      >
        Add term
      </button>

      <div className="mt-8 border rounded bg-white">
        {terms.map((t) => (
          <div
            key={t.id}
            className="flex flex-col gap-3 border-b p-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <div className="font-semibold">
                {t.name} — {t.academicYear}
              </div>

              <div className="text-sm text-gray-600">
                {t.class?.name || t.classId} · {formatDate(t.startDate, "no start date")} to {formatDate(t.endDate, "no end date")}
              </div>

              <div className="text-sm">
                {t.isFinished ? (
                  <span className="text-gray-700 font-semibold">
                    Finished, view only
                  </span>
                ) : !t.isLocked && !t.isActive ? (
                  <span className="text-amber-700 font-semibold">
                    Prepared, not open
                  </span>
                ) : t.isLocked ? (
                  <span className="text-red-600 font-semibold">
                    Locked
                  </span>
                ) : (
                  <span className="text-green-600 font-semibold">
                    Active
                  </span>
                )}
              </div>
            </div>

            {!t.isFinished && <div className="flex flex-wrap gap-2">
              {/* EDIT */}
              <button
                onClick={() =>
                  setEditingTerm({
                    ...t,
                    startDate: t.startDate
                      ? t.startDate.split(
                          "T"
                        )[0]
                      : "",
                    endDate: t.endDate
                      ? t.endDate.split(
                          "T"
                        )[0]
                      : "",
                  })
                }
                className="btn btn-plain"
              >
                Edit
              </button>

              {/* LOCK */}
              <button
                onClick={() => toggleLock(t)}
                className="btn btn-plain"
              >
                {t.isLocked
                  ? "Unlock"
                  : "Lock"}
              </button>

              {/* DELETE */}
              <button
                onClick={() =>
                  openDeletePreview(t.id)
                }
                className="btn btn-danger"
              >
                Delete term and data
              </button>
            </div>}
          </div>
        ))}
      </div>

      {startPreview && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded bg-white p-4 sm:p-6">
            <h2 className="text-xl font-bold">Start {startPreview.proposal.name} — {startPreview.proposal.academicYear}</h2>
            <p>Older terms and all other school records stay as they are.</p>
            <div>
              <h3 className="font-semibold text-green-700">Will be added ({startPreview.totalCreate})</h3>
              <p className="text-sm">{startPreview.willCreate.map((item) => item.className).join(", ") || "None"}</p>
            </div>
            <div>
              <h3 className="font-semibold">Already have this term ({startPreview.totalSkip})</h3>
              <p className="text-sm">{startPreview.skipped.map((item) => item.className).join(", ") || "None"}</p>
            </div>
            <div>
              <h3 className="font-semibold text-gray-600">Archived classes left out ({startPreview.archivedClassesExcluded.length})</h3>
              <p className="text-sm">{startPreview.archivedClassesExcluded.map((item) => item.className).join(", ") || "None"}</p>
            </div>
            <div>
              <h3 className="font-semibold text-red-700">Problems ({startPreview.totalConflicts})</h3>
              {startPreview.conflicts.length ? (
                <ul className="text-sm list-disc pl-5">
                  {startPreview.conflicts.map((item) => <li key={item.classId}>{item.className}: {item.reason}</li>)}
                </ul>
              ) : <p className="text-sm">None</p>}
            </div>
            {startPreview.totalConflicts > 0 && (
              <p className="bg-red-50 border border-red-300 p-3 rounded text-red-800">
                Edit or delete the term these classes already have, then check again. Nothing is added until every problem is solved.
              </p>
            )}
            <label className="block font-medium">
              Type <span className="font-bold">{startPreview.confirmation}</span> to confirm
              <input
                className="field"
                value={startConfirmation}
                onChange={(event) => setStartConfirmation(event.target.value)}
                disabled={startPreview.totalConflicts > 0}
                autoComplete="off"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => { setStartPreview(null); setStartConfirmation(""); }}
                disabled={startBusy}
                className="btn btn-plain"
              >Cancel</button>
              <button
                onClick={startNewTerm}
                disabled={startBusy || startPreview.totalConflicts > 0 || startConfirmation !== startPreview.confirmation}
                className="btn btn-main"
              >{startBusy ? "Starting..." : `Start ${startPreview.proposal.name}`}</button>
            </div>
          </div>
        </div>
      )}

      {deletePreview && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded bg-white p-4 sm:p-6">
            <h2 className="text-xl font-bold text-red-700">Permanently delete a term and its data</h2>
            <p>
              Delete {deletePreview.term.name} for {deletePreview.term.class.name} ({deletePreview.term.academicYear})?
            </p>
            <p className="font-semibold">
              This deletes every record that belongs to this term. It cannot be undone.
            </p>
            <div>
              <h3 className="font-semibold">Will be deleted</h3>
              <ul className="grid grid-cols-2 gap-x-4 text-sm">
                {Object.entries(deletePreview.willDelete).map(([name, count]) => (
                  <li key={name}>{name}: {count}</li>
                ))}
              </ul>
              <p className="mt-2 font-semibold">Total related records: {deletePreview.totalRelatedRecords}</p>
            </div>
            <div>
              <h3 className="font-semibold text-green-700">Will be kept</h3>
              <p className="text-sm">{deletePreview.willPreserve.join(", ")}</p>
              <p className="text-sm">{deletePreview.financialData}</p>
            </div>
            <div>
              <h3 className="font-semibold text-amber-700">Not clearly part of this term, so kept</h3>
              <ul className="text-sm">
                {Object.entries(deletePreview.unresolvedNotOwned).map(([name, count]) => (
                  <li key={name}>{name}: {count}</li>
                ))}
              </ul>
            </div>
            <label className="block font-medium">
              Type <span className="font-bold">{deletePreview.confirmation}</span> to confirm
              <input
                className="field"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                autoComplete="off"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => { setDeletePreview(null); setDeleteConfirmation(""); }}
                disabled={deleteBusy}
                className="btn btn-plain"
              >
                Cancel
              </button>
              <button
                onClick={deleteTermData}
                disabled={deleteBusy || deleteConfirmation !== deletePreview.confirmation}
                className="bg-red-700 disabled:bg-gray-400 text-white px-4 py-2 rounded"
              >
                {deleteBusy ? "Deleting..." : "Delete term and data"}
              </button>
            </div>
          </div>
        </div>
      )}

      {editingTerm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-sm space-y-3 overflow-y-auto rounded bg-white p-5">
            <h2 className="text-xl font-bold">
              Edit term
            </h2>

            <label className="field-label">Term
            <select
              className="field"
              value={editingTerm.name}
              onChange={(e) =>
                setEditingTerm({
                  ...editingTerm,
                  name: e.target.value,
                })
              }
            >
              {SYSTEM_TERMS.map((term) => (
                <option
                  key={term}
                  value={term}
                >
                  {term}
                </option>
              ))}
            </select>
            </label>

            <label className="field-label">Academic year
            <input
              className="field"
              value={
                editingTerm.academicYear
              }
              onChange={(e) =>
                setEditingTerm({
                  ...editingTerm,
                  academicYear:
                    e.target.value,
                })
              }
            />
            </label>

            <label className="field-label">Start date
            <input
              type="date"
              className="field"
              value={
                editingTerm.startDate ||
                ""
              }
              onChange={(e) =>
                setEditingTerm({
                  ...editingTerm,
                  startDate:
                    e.target.value,
                })
              }
            />
            </label>

            <label className="field-label">End date
            <input
              type="date"
              className="field"
              value={
                editingTerm.endDate || ""
              }
              onChange={(e) =>
                setEditingTerm({
                  ...editingTerm,
                  endDate:
                    e.target.value,
                })
              }
            />
            </label>

            <label className="field-label">Class
            <select
              className="field"
              value={
                editingTerm.classId || ""
              }
              onChange={(e) =>
                setEditingTerm({
                  ...editingTerm,
                  classId:
                    e.target.value,
                })
              }
            >
              <option value="">
                Select class
              </option>

              {classes.map((cls) => (
                <option
                  key={cls.id}
                  value={cls.id}
                >
                  {cls.name}
                </option>
              ))}
            </select>
            </label>

            <div className="flex justify-end gap-2">
              <button
                onClick={() =>
                  setEditingTerm(null)
                }
                className="btn btn-plain"
              >
                Cancel
              </button>

              <button
                onClick={async () => {
                  await updateTerm(
                    editingTerm.id,
                    {
                      name:
                        editingTerm.name,
                      academicYear:
                        editingTerm.academicYear,
                      startDate:
                        editingTerm.startDate,
                      endDate:
                        editingTerm.endDate,
                      classId:
                        editingTerm.classId,
                    }
                  );

                  setEditingTerm(null);
                }}
                className="btn btn-main"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
