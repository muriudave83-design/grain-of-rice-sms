import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import apiClient from "../../../services/apiClient";
import { formatDate, inWords } from "../../../utils/adminDisplay";

const STATUSES = ["PRESENT", "ABSENT", "LATE", "EXCUSED"];

function PeriodControls({ status, disabled, closed, onMark }) {
  if (closed) return <span>{inWords(status) || "Not marked"}</span>;
  if (disabled) return <span className="text-gray-500">Not started</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {STATUSES.map((value) => (
        <button
          key={value}
          onClick={() => onMark(value)}
          className={`rounded border px-2 py-1 text-xs ${
            status === value ? "border-blue-600 bg-blue-600 text-white" : "bg-white hover:bg-gray-100"
          }`}
        >
          {inWords(value)}
        </button>
      ))}
    </div>
  );
}

function periodCounts(students, key) {
  const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, NOT_MARKED: 0 };
  for (const student of students) counts[student[key] ?? "NOT_MARKED"]++;
  return counts;
}

export default function AdminAttendanceClass() {
  const { classId } = useParams();
  const navigate = useNavigate();
  const [students, setStudents] = useState([]);
  const [className, setClassName] = useState("");
  const [afternoonInitialized, setAfternoonInitialized] = useState(false);
  const [legacyOnly, setLegacyOnly] = useState(false);
  const [session, setSession] = useState({ id: null, status: null });
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split("T")[0]);

  const fetchStudents = useCallback(async () => {
    try {
      const res = await apiClient.get(
        `/admin/attendance/class/${classId}?date=${selectedDate}`,
      );
      setStudents(res.data.students ?? res.data ?? []);
      setAfternoonInitialized(Boolean(res.data.afternoonInitialized));
      setLegacyOnly(Boolean(res.data.legacyOnly));
      setSession({ id: res.data.sessionId ?? null, status: res.data.sessionStatus ?? null });
    } finally {
      setLoading(false);
    }
  }, [classId, selectedDate]);

  useEffect(() => {
    setLoading(true);
    fetchStudents().catch((error) => (void ["Failed to fetch attendance",error], console.error("School operation event: AdminAttendanceClass.jsx")));
  }, [fetchStudents]);

  useEffect(() => {
    apiClient.get("/admin/attendance/classes")
      .then((res) => setClassName(res.data.find((item) => String(item.id) === classId)?.name || ""))
      .catch(() => setClassName(""));
  }, [classId]);

  // The list is read again even after a refusal, so the page always shows what is really saved.
  const save = async (url, body) => {
    setMessage("");
    try {
      await apiClient.post(url, body);
    } catch (error) {
      setMessage(error?.message || "The register could not be saved. Try again.");
    }
    await fetchStudents().catch(() => setMessage("The register could not be loaded. Reload the page."));
  };

  const markAttendance = (studentId, status, period) =>
    save("/admin/attendance/mark", { studentId, classId: Number(classId), status, period, date: selectedDate });

  const markAllPresent = (period) =>
    save("/admin/attendance/mark-all", { classId: Number(classId), period, date: selectedDate });

  const startAfternoon = () =>
    save(`/admin/attendance/class/${classId}/start-afternoon`, { date: selectedDate });

  const submitRegister = () => {
    const missing = [
      morning.NOT_MARKED && `${morning.NOT_MARKED} not marked for the morning`,
      afternoon.NOT_MARKED && `${afternoon.NOT_MARKED} not marked for the afternoon`,
    ].filter(Boolean).join(" and ");
    if (!window.confirm(`Submit the ${className} register for ${formatDate(selectedDate)}?\n\n${missing ? `Pupils: ${missing}.\n\n` : ""}Once submitted, it cannot be changed.`)) return;
    save(`/attendance/sessions/${session.id}/submit`, {});
  };

  if (loading) return <p className="p-6">Loading class attendance...</p>;

  const closed = session.status === "SUBMITTED";

  const morning = periodCounts(students, "morningStatus");
  const afternoon = periodCounts(students, "afternoonStatus");
  const dailyAbsent = students.filter(
    (student) => student.morningStatus === "ABSENT" && student.afternoonStatus === "ABSENT",
  ).length;

  return (
    <div>
      <button
        onClick={() => navigate("/dashboard/admin/attendance")}
        className="btn btn-plain mb-4"
      >
        ← Back to Attendance
      </button>

      <h1 className="text-xl font-semibold mb-4">{className ? `Register for ${className}` : "Class register"}</h1>
      <label className="field-label mb-4 sm:w-60">Date
      <input
        type="date"
        value={selectedDate}
        onChange={(event) => { setMessage(""); setSelectedDate(event.target.value); }}
        className="field"
      />
      </label>
      <p className="mb-4 text-sm text-gray-600">
        Register: {closed ? "Submitted. It can no longer be changed." : session.id ? "Not submitted yet" : "Not started"}
      </p>
      {message && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-800">{message}</p>}

      {legacyOnly && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-300 rounded">
          This is an older register with one mark for the whole day, so it is not split into morning and afternoon.
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-4 mb-6">
        <div className="border rounded p-4">
          <h2 className="font-semibold">Morning</h2>
          <p>Present {morning.PRESENT} · Absent {morning.ABSENT} · Late {morning.LATE}</p>
          <p>Excused {morning.EXCUSED} · Not marked {morning.NOT_MARKED}</p>
        </div>
        <div className="border rounded p-4">
          <h2 className="font-semibold">Afternoon</h2>
          <p>Present {afternoon.PRESENT} · Absent {afternoon.ABSENT} · Late {afternoon.LATE}</p>
          <p>Excused {afternoon.EXCUSED} · Not marked {afternoon.NOT_MARKED}</p>
        </div>
        <div className="border rounded p-4">
          <h2 className="font-semibold">Daily result</h2>
          <p>Full-day absent: {dailyAbsent}</p>
          <p>Pupils in class: {students.length}</p>
        </div>
      </div>

      {!closed && <div className="flex flex-wrap gap-2 mb-4">
        <button
          onClick={() => markAllPresent("MORNING")}
          className="btn btn-plain"
        >
          Mark everyone present, morning
        </button>
        {!afternoonInitialized ? (
          <button onClick={startAfternoon} className="btn btn-plain">
            Start afternoon
          </button>
        ) : (
          <button
            onClick={() => markAllPresent("AFTERNOON")}
            className="btn btn-plain"
          >
            Mark everyone present, afternoon
          </button>
        )}
        {session.id && (
          <button onClick={submitRegister} className="btn btn-main">
            Submit register
          </button>
        )}
      </div>}

      <table className="stack-table stack-narrow w-full border bg-white">
        <thead className="bg-gray-100">
          <tr>
            <th className="p-3 border text-left">Pupil</th>
            <th className="p-3 border text-left">Morning</th>
            <th className="p-3 border text-left">Afternoon</th>
          </tr>
        </thead>
        <tbody>
          {students.map((student) => (
            <tr key={student.studentId} className="border-t">
              <td className="stack-title p-3 border">{student.name}</td>
              <td data-label="Morning" className="p-3 border">
                <PeriodControls
                  status={student.morningStatus}
                  closed={closed}
                  onMark={(status) => markAttendance(student.studentId, status, "MORNING")}
                />
              </td>
              <td data-label="Afternoon" className="p-3 border">
                <PeriodControls
                  status={student.afternoonStatus}
                  disabled={!afternoonInitialized}
                  closed={closed}
                  onMark={(status) => markAttendance(student.studentId, status, "AFTERNOON")}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
