import { useState } from "react";
import { Link, NavLink, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/apiClient";
import { ATTENDANCE_NOT_FINALIZED, hasConfirmedAttendance } from "../../utils/reportCardPresentation";
import { useRead } from "./useRead";

const percentage = (value) => value === null || value === undefined
  ? "Not available"
  : `${Number(value).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
const termLabel = (term) => `${term.academicYear}, ${term.name}, ${term.class.name}`;

const MARK = {
  PUBLISHED: { label: "Published", style: "bg-green-100 text-green-900" },
  PROVISIONAL: { label: "Provisional", style: "bg-amber-100 text-amber-900" },
  MISSING: { label: "Missing", style: "bg-slate-200 text-slate-800" },
};
const GRADE = { BEING_REVIEWED: "Being reviewed", NOT_YET_PUBLISHED: "Not yet published" };
const PERIOD = { LEGACY: "Whole day", MORNING: "Morning", AFTERNOON: "Afternoon" };
const ATTENDANCE = { PRESENT: "Present", ABSENT: "Absent", LATE: "Late", EXCUSED: "Excused" };
const STATE = {
  CONFIRMED: { label: "Confirmed", style: "bg-green-100 text-green-900" },
  NOT_YET_CONFIRMED: { label: "Not yet confirmed", style: "bg-amber-100 text-amber-900" },
  BEING_CHECKED: { label: "Being checked", style: "bg-slate-200 text-slate-800" },
};

const PAGES = [
  ["/student/dashboard", "Home"],
  ["/student/grades", "Marks and grades"],
  ["/student/attendance", "Attendance"],
  ["/student/report-cards", "Report cards"],
  ["/student/profile", "My profile"],
];

export function Frame({ children }) {
  const { logout } = useAuth();
  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-5 bg-white p-4 text-slate-900">
      <h1 className="text-2xl font-bold">My school records</h1>
      <nav aria-label="Student navigation" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {PAGES.map(([to, label]) => (
          <NavLink key={to} to={to} className={({ isActive }) => `rounded px-3 py-2 text-sm ${isActive ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-900"}`}>{label}</NavLink>
        ))}
        <button type="button" onClick={logout} className="rounded border border-slate-300 px-3 py-2 text-sm">Sign out</button>
      </nav>
      {children}
    </main>
  );
}

export function Status({ state }) {
  if (state.loading) return <p role="status">Loading your records...</p>;
  if (!state.error) return null;
  return (
    <div role="alert" className="rounded border border-red-300 bg-red-50 p-3">
      <p>{state.error}</p>
      <button type="button" className="mt-2 underline" onClick={state.retry}>Try again</button>
    </div>
  );
}

const Badge = ({ value }) => <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${value.style}`}>{value.label}</span>;

/** The chosen term lives in the address, so a reload or the back button keeps it. */
function useTerm() {
  const overview = useRead("/student-portal/overview");
  const [params, setParams] = useSearchParams();
  const terms = overview.data?.terms ?? [];
  const termId = params.get("termId") || (terms.length ? String(terms[0].id) : "");
  const picker = (
    <>
      <Status state={overview} />
      {overview.data && terms.length === 0 && <p>Not available yet. Your school has not recorded a term for you.</p>}
      {terms.length > 0 && (
        <label className="block text-sm font-medium">
          School year and term
          <select className="mt-1 block w-full max-w-md rounded border border-slate-300 bg-white p-2" value={termId} onChange={(event) => setParams({ termId: event.target.value })}>
            {!terms.some((term) => String(term.id) === termId) && <option value={termId}>Choose a term</option>}
            {terms.map((term) => <option key={term.id} value={term.id}>{termLabel(term)}</option>)}
          </select>
        </label>
      )}
    </>
  );
  return { termId: overview.data ? termId : "", picker };
}

export function StudentDashboard() {
  const state = useRead("/student-portal/overview");
  const data = state.data;
  return (
    <Frame>
      <Status state={state} />
      {data && (
        <>
          <section>
            <h2 className="text-xl font-semibold">{data.name}</h2>
            <p>Admission number: {data.admissionNo}</p>
            <p>Class: {data.class?.name || "Not available"}</p>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">My terms</h2>
            {data.terms.length === 0 && <p>Not available yet. Your records will appear here as your school enters them.</p>}
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.terms.map((term) => (
                <li key={term.id} className="rounded border border-slate-300 p-3">
                  <p className="font-medium">{termLabel(term)}</p>
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-blue-700">
                    <Link className="underline" to={`/student/grades?termId=${term.id}`}>Marks and grades</Link>
                    <Link className="underline" to={`/student/attendance?termId=${term.id}`}>Attendance</Link>
                    {term.reportCard === "PUBLISHED"
                      ? <Link className="underline" to={`/student/report-cards/${term.id}`}>Report card</Link>
                      : <span className="text-slate-600">Report card: not yet published</span>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="text-lg font-semibold">My subjects</h2>
            <p>{data.subjects.length ? data.subjects.map((subject) => subject.name).join(", ") : "Not available yet."}</p>
          </section>
        </>
      )}
    </Frame>
  );
}

export function StudentGrades() {
  const { termId, picker } = useTerm();
  const state = useRead(termId ? `/student-portal/grades?termId=${encodeURIComponent(termId)}` : "");
  return (
    <Frame>
      <h2 className="text-xl font-semibold">Marks and grades</h2>
      {picker}
      <p className="text-sm text-slate-600">Provisional marks may still change. Missing means no mark has been entered; it is not a zero.</p>
      {termId && <Status state={state} />}
      {state.data?.subjects.length === 0 && <p>Not available. No subjects are recorded for this term.</p>}
      {state.data?.subjects.map((subject) => (
        <section key={subject.subjectId} className="space-y-2 rounded border border-slate-300 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-semibold">{subject.subjectName}</h3>
            <p>Grade: <strong>{subject.gradeStatus === "PUBLISHED" ? `${subject.grade} (${percentage(subject.gradePercentage)})` : GRADE[subject.gradeStatus]}</strong></p>
          </div>
          {subject.assignments.length === 0
            ? <p className="text-sm">No assignments recorded.</p>
            : (
              <ul className="divide-y divide-slate-200">
                {subject.assignments.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                    <span className="min-w-0 break-words">{item.title}</span>
                    <span className="flex items-center gap-3">
                      {item.status !== "MISSING" && <span>{item.marks} out of {item.maximum} ({percentage(item.percentage)})</span>}
                      <Badge value={MARK[item.status]} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
        </section>
      ))}
    </Frame>
  );
}

export function StudentAttendanceRecords() {
  const { termId, picker } = useTerm();
  const state = useRead(termId ? `/student-portal/attendance?termId=${encodeURIComponent(termId)}` : "");
  const data = state.data;
  const totals = data?.confirmed;
  return (
    <Frame>
      <h2 className="text-xl font-semibold">Attendance</h2>
      {picker}
      {termId && <Status state={state} />}
      {data && (
        <>
          <section className="rounded border border-slate-300 p-3">
            <h3 className="font-semibold">Confirmed totals</h3>
            {totals ? (
              <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[["School days", totals.days], ["Present", totals.present], ["Absent", totals.absent], ["Late", totals.late], ["Excused", totals.excused]].map(([label, value]) => (
                  <div key={label}><dt className="text-sm text-slate-600">{label}</dt><dd className="text-lg font-semibold">{value}</dd></div>
                ))}
              </dl>
            ) : <p>Not available. The school has not confirmed any full days for this term yet.</p>}
            <p className="mt-2 text-sm text-slate-600">Only registers confirmed by the school are counted. A day without a record is not an absence.</p>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">Each session</h3>
            {data.sessions.length === 0 && <p>Not available. No attendance has been recorded for this term.</p>}
            <ul className="divide-y divide-slate-200">
              {data.sessions.map((row) => (
                <li key={`${row.date}-${row.period}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                  <span>{new Date(`${row.date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}, {PERIOD[row.period]}</span>
                  <span className="flex items-center gap-3">{row.status && <span>{ATTENDANCE[row.status]}</span>}<Badge value={STATE[row.state]} /></span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </Frame>
  );
}

export function StudentReportCards() {
  const state = useRead("/student-portal/overview");
  const terms = state.data?.terms ?? [];
  return (
    <Frame>
      <h2 className="text-xl font-semibold">Report cards</h2>
      <Status state={state} />
      {state.data && terms.length === 0 && <p>Not available yet.</p>}
      <ul className="divide-y divide-slate-200">
        {terms.map((term) => (
          <li key={term.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span>{termLabel(term)}</span>
            {term.reportCard === "PUBLISHED"
              ? <Link className="text-blue-700 underline" to={`/student/report-cards/${term.id}`}>View report card</Link>
              : <span className="text-slate-600">Not yet published</span>}
          </li>
        ))}
      </ul>
    </Frame>
  );
}

export function StudentPublishedCard() {
  const { termId } = useParams();
  const state = useRead(`/student-portal/report-cards/${encodeURIComponent(termId)}`);
  const [error, setError] = useState("");
  const card = state.data;

  async function download() {
    setError("");
    try {
      const response = await api.get(`/report-cards/${card.id}/pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = "my-report-card.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      setError("The PDF could not be downloaded. Try again.");
    }
  }

  return (
    <Frame>
      <h2 className="text-xl font-semibold">Report card</h2>
      <Status state={state} />
      {card && (
        <>
          <p>{termLabel({ ...card.term, class: card.class })}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr className="border-b border-slate-300"><th className="py-2">Subject</th><th>Percentage</th><th>Grade</th></tr></thead>
              <tbody>{card.subjects.map((entry) => <tr key={entry.subjectId} className="border-b border-slate-200"><td className="py-2">{entry.subject.name}</td><td>{percentage(entry.finalScore)}</td><td>{entry.grade}</td></tr>)}</tbody>
            </table>
          </div>
          <section>
            <h3 className="font-semibold">Attendance</h3>
            {hasConfirmedAttendance(card)
              ? <p>Present: {card.attendancePresent}, Absent: {card.attendanceAbsent}, Late: {card.attendanceLate}</p>
              : <p>{ATTENDANCE_NOT_FINALIZED}</p>}
          </section>
          <button type="button" onClick={download} className="rounded bg-blue-700 px-4 py-2 text-white">Download PDF</button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </Frame>
  );
}
