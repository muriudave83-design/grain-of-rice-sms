import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import apiClient from "../../../services/apiClient";

const STATUSES = ["PRESENT", "ABSENT", "LATE", "EXCUSED"];

function PeriodControls({ status, disabled, closed, onMark }) {
  if (closed) return <span>{status ? status[0] + status.slice(1).toLowerCase() : "Not marked"}</span>;
  if (disabled) return <span className="text-gray-500">Not Started</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {STATUSES.map((value) => (
        <button
          key={value}
          onClick={() => onMark(value)}
          className={`px-2 py-1 rounded text-xs border ${
            status === value ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-100"
          }`}
        >
          {value[0] + value.slice(1).toLowerCase()}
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
    if (!window.confirm(`Submit the register for ${selectedDate}?\n\n${missing ? `Pupils: ${missing}.\n\n` : ""}Once submitted, it cannot be changed.`)) return;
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
    <div className="p-6">
      <button
        onClick={() => navigate("/dashboard/admin/attendance")}
        className="mb-4 px-4 py-2 bg-gray-700 text-white rounded"
      >
        ← Back to Attendance
      </button>

      <h1 className="text-xl font-semibold mb-4">Class Attendance</h1>
      <input
        type="date"
        value={selectedDate}
        onChange={(event) => { setMessage(""); setSelectedDate(event.target.value); }}
        className="border rounded px-3 py-2 mb-4"
      />
      <p className="mb-4 text-sm text-gray-600">
        Register: {closed ? "Submitted. It can no longer be changed." : session.id ? "Not submitted yet" : "Not started"}
      </p>
      {message && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-800">{message}</p>}

      {legacyOnly && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-300 rounded">
          Historical single-session attendance is shown as legacy data and has not been
          converted to Morning or Afternoon.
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
          <p>Total active students: {students.length}</p>
        </div>
      </div>

      {!closed && <div className="flex flex-wrap gap-2 mb-4">
        <button
          onClick={() => markAllPresent("MORNING")}
          className="px-4 py-2 bg-blue-600 text-white rounded"
        >
          Mark All Morning Present
        </button>
        {!afternoonInitialized ? (
          <button onClick={startAfternoon} className="px-4 py-2 bg-purple-600 text-white rounded">
            Start Afternoon
          </button>
        ) : (
          <button
            onClick={() => markAllPresent("AFTERNOON")}
            className="px-4 py-2 bg-indigo-600 text-white rounded"
          >
            Mark All Afternoon Present
          </button>
        )}
        {session.id && (
          <button onClick={submitRegister} className="px-4 py-2 bg-red-600 text-white rounded">
            Submit Register
          </button>
        )}
      </div>}

      <table className="w-full border bg-white">
        <thead className="bg-gray-100">
          <tr>
            <th className="p-3 border text-left">Student</th>
            <th className="p-3 border text-left">Morning</th>
            <th className="p-3 border text-left">Afternoon</th>
          </tr>
        </thead>
        <tbody>
          {students.map((student) => (
            <tr key={student.studentId}>
              <td className="p-3 border">{student.name}</td>
              <td className="p-3 border">
                <PeriodControls
                  status={student.morningStatus}
                  closed={closed}
                  onMark={(status) => markAttendance(student.studentId, status, "MORNING")}
                />
              </td>
              <td className="p-3 border">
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
