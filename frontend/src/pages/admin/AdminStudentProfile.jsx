import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import apiClient from "../../services/apiClient";
import { formatDate, formatDateTime, fullName, inWords } from "../../utils/adminDisplay";
import PupilDetails from "./PupilDetails";

const TABS = ["Details", "Attendance", "Fees", "Sponsors", "Discipline", "Notes and health"];

/** Everything about one pupil on one page. */
export default function AdminStudentProfile() {
  const { id } = useParams();
  return <Pupil key={id} id={id} />;
}

function Pupil({ id }) {
  const navigate = useNavigate();
  const [pupil, setPupil] = useState(null);
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState(TABS[0]);

  const loadPupil = useCallback(() => apiClient.get(`/admin/students/${id}`).then(({ data }) => setPupil(data)).catch(() => setError("This pupil could not be found. A pupil who has left is on the Archived page.")), [id]);
  const loadRecord = useCallback(() => apiClient.get(`/students/${id}/details`).then(({ data }) => setRecord(data)).catch(() => setError("Attendance and notes could not be loaded. Reload the page.")), [id]);
  useEffect(() => { loadPupil(); loadRecord(); }, [loadPupil, loadRecord]);

  if (!pupil) return <p>{error || "Loading…"}</p>;

  const archive = async () => {
    if (!window.confirm(`Archive ${fullName(pupil)}?\n\nThey leave the class lists and can no longer sign in. Their records are kept, and you can restore them from the Archived page.`)) return;
    try {
      await apiClient.delete(`/admin/students/${id}`);
      navigate("/dashboard/admin/students");
    } catch {
      window.alert("The pupil could not be archived.");
    }
  };

  return (
    <div>
      <Link to="/dashboard/admin/students" className="text-sm text-blue-700 underline">← Back to Pupils</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{fullName(pupil)}</h1>
          <p className="text-sm text-slate-600">Admission number {pupil.admissionNo} · {pupil.className}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/dashboard/admin/reports/${id}`} className="btn btn-plain">Report</Link>
          <button type="button" className="btn btn-danger" onClick={archive}>Archive</button>
        </div>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}

      <div className="my-4 flex flex-wrap gap-2">
        {TABS.map((name) => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)} className={`btn ${tab === name ? "btn-main" : "btn-plain"}`}>{name}</button>)}
      </div>

      {tab === "Details" && <PupilDetails id={id} onSaved={loadPupil} />}
      {tab === "Attendance" && <AttendanceTab record={record} />}
      {tab === "Fees" && <FeesTab studentId={id} />}
      {tab === "Sponsors" && <SponsorshipTab studentId={id} />}
      {tab === "Discipline" && <DisciplineTab studentId={id} />}
      {tab === "Notes and health" && (record ? <NotesTab id={id} record={record} onSaved={loadRecord} /> : <p>Loading…</p>)}
    </div>
  );
}

function AttendanceTab({ record }) {
  if (!record) return <p>Loading…</p>;
  const rows = [["Days present", record.present], ["Days absent", record.absent], ["Days not fully marked", record.attendanceIncompleteDays], ["Attendance rate", record.attendanceRate === null ? "Not known yet" : `${record.attendanceRate}%`]];
  return (
    <div className="max-w-xl rounded border bg-white p-4 text-sm">
      <dl className="divide-y">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-2"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
      <p className="mt-2 text-slate-600">Only submitted registers are counted. For each day, see <Link to="/dashboard/admin/attendance-reports" className="text-blue-700 underline">Attendance reports</Link>.</p>
    </div>
  );
}

function NotesTab({ id, record, onSaved }) {
  const [note, setNote] = useState("");
  const [health, setHealth] = useState(record.healthNotes);
  const [message, setMessage] = useState("");
  const save = async (action, done) => {
    try {
      await action();
      setMessage(done);
      await onSaved();
      return true;
    } catch {
      setMessage("This was not saved. Try again.");
      return false;
    }
  };
  const addNote = async (event) => {
    event.preventDefault();
    if (await save(() => apiClient.post(`/students/${id}/contact-log`, { message: note.trim() }), "The note was saved.")) setNote("");
  };

  return (
    <div className="grid max-w-4xl gap-4 lg:grid-cols-2">
      <p role="status" className="text-sm font-medium lg:col-span-2">{message}</p>
      <form onSubmit={addNote} className="rounded border bg-white p-4">
        <h2 className="font-semibold">Contact with parents</h2>
        <label className="field-label mt-2">New note<input required className="field" value={note} onChange={(event) => setNote(event.target.value)} /></label>
        <button type="submit" className="btn btn-main mt-2" disabled={!note.trim()}>Save note</button>
        <ul className="mt-3 divide-y text-sm">
          {record.logs.map((log) => <li key={log.id} className="py-2">{log.message}<span className="block text-xs text-slate-500">{formatDateTime(log.createdAt)}</span></li>)}
          {!record.logs.length && <li className="text-slate-500">No notes yet</li>}
        </ul>
      </form>
      <form onSubmit={(event) => { event.preventDefault(); save(() => apiClient.put(`/students/${id}/health`, { healthNotes: health }), "The health notes were saved."); }} className="rounded border bg-white p-4">
        <h2 className="font-semibold">Health</h2>
        <label className="field-label mt-2">Health notes, such as allergies or medication<textarea rows={5} className="field" value={health} onChange={(event) => setHealth(event.target.value)} /></label>
        <button type="submit" className="btn btn-main mt-2">Save health notes</button>
      </form>
    </div>
  );
}

/* =========================
   FEES TAB
========================= */
function FeesTab({ studentId }) {
  const [fees, setFees] = useState([]);
  const [showOnlyBalance, setShowOnlyBalance] = useState(false);

  useEffect(() => {
    fetchFees();
  }, [studentId, showOnlyBalance]);

  const fetchFees = async () => {
    try {
      const res = await apiClient.get("/fees");

      const filtered = res.data.filter((f) => {
        if (f.studentId != studentId) return false;
        if (showOnlyBalance && f.amount - f.paid <= 0) return false;
        return true;
      });

      setFees(filtered);
    } catch (err) {
      (void ["Failed to fetch fees:",err], console.error("School operation event: AdminStudentProfile.jsx"));
    }
  };

  return (
    <div>
      <h2 className="mb-2 font-semibold">Fees</h2>

      {/* FILTER */}
      <label className="block mb-2">
        <input
          type="checkbox"
          checked={showOnlyBalance}
          onChange={() => setShowOnlyBalance(!showOnlyBalance)}
        />{" "}
        Show only outstanding balance
      </label>

      {fees.length === 0 ? (
        <p className="text-gray-500">No fee records</p>
      ) : (
        fees.map((f) => (
          <div key={f.id} className="mb-2 max-w-xl rounded border bg-white p-3">
            <p>Total: {f.amount}</p>
            <p>Paid: {f.paid}</p>
            <p>Balance: {f.amount - f.paid}</p>
          </div>
        ))
      )}
      <p className="mt-3 text-sm"><Link to="/dashboard/admin/fees" className="text-blue-700 underline">Add or change fees</Link></p>
    </div>
  );
}

/* =========================
   DISCIPLINE TAB
========================= */
function DisciplineTab({ studentId }) {
  const [records, setRecords] = useState([]);
  const [termId, setTermId] = useState("");
  const [terms, setTerms] = useState([]);

  useEffect(() => {
    fetchTerms();
  }, []);

  useEffect(() => {
    fetchData();
  }, [studentId, termId]);

  const fetchTerms = async () => {
    try {
      const res = await apiClient.get("/terms");
      setTerms(res.data);
    } catch (err) {
      (void ["Failed to fetch terms:",err], console.error("School operation event: AdminStudentProfile.jsx"));
    }
  };

  const fetchData = async () => {
    try {
      const res = await apiClient.get("/discipline");

      const filtered = res.data.filter((r) => {
        if (r.studentId != studentId) return false;
        if (termId && String(r.termId) !== String(termId)) return false;
        return true;
      });

      setRecords(filtered);
    } catch (err) {
      (void ["Failed to fetch discipline:",err], console.error("School operation event: AdminStudentProfile.jsx"));
    }
  };

  return (
    <div>
      <h2 className="mb-2 font-semibold">Discipline</h2>

      {/* TERM FILTER */}
      <select
        aria-label="Term"
        value={termId}
        onChange={(e) => setTermId(e.target.value)}
        className="field mb-3 sm:w-72"
      >
        <option value="">All terms</option>

        {terms.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} —{" "}
            {formatDate(t.startDate, "no start date")}{" "}
            to{" "}
            {formatDate(t.endDate, "no end date")}
          </option>
        ))}
      </select>

      {records.length === 0 ? (
        <p className="text-gray-500">No discipline records</p>
      ) : (
        records.map((r) => (
          <div key={r.id} className="mb-2 max-w-xl rounded border bg-white p-3">
            <p className="font-semibold">{r.type}</p>
            <p>{r.notes || "-"}</p>
            <p className="text-sm text-gray-500">
              {formatDate(r.date)}
            </p>
          </div>
        ))
      )}
      <p className="mt-3 text-sm"><Link to="/dashboard/admin/discipline" className="text-blue-700 underline">Add or change discipline records</Link></p>
    </div>
  );
}

/* =========================
   SPONSORSHIP TAB
========================= */
function SponsorshipTab({ studentId }) {
  const [data, setData] = useState([]);
  const [typeFilter, setTypeFilter] = useState("");

  useEffect(() => {
    fetchData();
  }, [studentId, typeFilter]);

  const fetchData = async () => {
    try {
      const res = await apiClient.get("/sponsorship");

      const filtered = res.data.filter((s) => {
        if (s.studentId != studentId) return false;
        if (typeFilter && s.type !== typeFilter) return false;
        return true;
      });

      setData(filtered);
    } catch (err) {
      (void ["Failed to fetch sponsorship:",err], console.error("School operation event: AdminStudentProfile.jsx"));
    }
  };

  return (
    <div>
      <h2 className="mb-2 font-semibold">Sponsors</h2>

      {/* 🔥 TYPE FILTER */}
      <select
        aria-label="Type of sponsorship"
        value={typeFilter}
        onChange={(e) => setTypeFilter(e.target.value)}
        className="field mb-3 sm:w-72"
      >
        <option value="">All</option>
        <option value="FULL">Full</option>
        <option value="HALF">Half</option>
      </select>

      {data.length === 0 ? (
        <p className="text-gray-500">No sponsors</p>
      ) : (
        data.map((s) => (
          <div key={s.id} className="mb-2 max-w-xl rounded border bg-white p-3">
            <p className="font-semibold">
              {s.sponsor?.name || "Unknown Sponsor"}
            </p>
            <p className="text-sm text-gray-500">{inWords(s.type)}</p>
          </div>
        ))
      )}
      <p className="mt-3 text-sm"><Link to="/dashboard/admin/sponsorship" className="text-blue-700 underline">Add or change sponsors</Link></p>
    </div>
  );
}
