import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";
import { formatDate, inWords } from "../../utils/adminDisplay";

export default function AttendanceReport() {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [summary, setSummary] = useState(null);
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiClient.get("/admin/attendance/classes")
      .then((response) => setClasses(response.data ?? []))
      .catch((error) => (void ["Failed to load classes",error], console.error("School operation event: AttendanceReport.jsx")));
  }, []);

  const resetReport = () => {
    setData([]);
    setSummary(null);
  };

  const fetchReport = async () => {
    if (!classId || !startDate || !endDate) {
      alert("Please select class and date range");
      return;
    }
    try {
      setLoading(true);
      const response = await apiClient.get("/admin/attendance/report", {
        params: { classId, startDate, endDate },
      });
      setData(response.data.records ?? []);
      setSummary(response.data.summary ?? null);
    } catch (error) {
      (void [error], console.error("School operation event: AttendanceReport.jsx"));
      alert(error.response?.data?.message ?? "Unable to generate attendance report");
      resetReport();
    } finally {
      setLoading(false);
    }
  };

  const exportCSV = () => {
    if (!data.length) return;
    const escapeCSV = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows = [
      ["Student Name", "Admission No", "Date", "Daily Result", "Morning", "Afternoon", "Full-day Absent"],
      ...data.map((record) => [
        record.studentName,
        record.admissionNumber,
        String(record.date).slice(0, 10),
        record.status,
        record.morningStatus ?? record.legacyStatus ?? "",
        record.afternoonStatus ?? "",
        record.absentForDay ? "Yes" : "No",
      ]),
    ];
    const csv = rows.map((row) => row.map(escapeCSV).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    const className = classes.find((schoolClass) => String(schoolClass.id) === classId)?.name ?? `class-${classId}`;
    const safeClassName = className.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "");
    link.href = url;
    link.download = `attendance-${safeClassName}-${startDate}-to-${endDate}.csv`;
    link.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <div>
      <h1 className="mb-4 text-xl font-semibold">Attendance reports</h1>
      <div className="mb-5 grid items-end gap-3 sm:grid-cols-2 lg:flex">
        <label className="field-label">Class
        <select
          value={classId}
          onChange={(event) => { setClassId(event.target.value); resetReport(); }}
          className="field"
        >
          <option value="">Select class</option>
          {classes.map((schoolClass) => (
            <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}</option>
          ))}
        </select>
        </label>
        <label className="field-label">From
        <input
          type="date"
          value={startDate}
          onChange={(event) => { setStartDate(event.target.value); resetReport(); }}
          className="field"
        />
        </label>
        <label className="field-label">To
        <input
          type="date"
          value={endDate}
          onChange={(event) => { setEndDate(event.target.value); resetReport(); }}
          className="field"
        />
        </label>
        <button onClick={fetchReport} className="btn btn-main">
          Show report
        </button>
        <button
          onClick={exportCSV}
          disabled={!data.length}
          className="btn btn-plain"
        >
          Download as a spreadsheet (CSV)
        </button>
      </div>

      {loading ? <p>Loading...</p> : data.length === 0 ? <p className="text-slate-600">{summary ? "No attendance records found." : "Choose a class and dates, then press Show report."}</p> : (
        <div className="overflow-x-auto rounded border bg-white">
          <table className="stack-table w-full text-sm">
            <thead>
              <tr className="bg-gray-100 text-left">
                <th className="p-3">Name</th>
                <th className="p-3">Admission number</th>
                <th className="p-3">Date</th>
                <th className="p-3">Result for the day</th>
                <th className="p-3">Morning</th>
                <th className="p-3">Afternoon</th>
                <th className="p-3">Absent all day</th>
              </tr>
            </thead>
            <tbody>
              {data.map((record) => (
                <tr key={`${record.studentId}-${record.date}`} className="border-t">
                  <td className="stack-title p-3">{record.studentName}</td>
                  <td data-label="Admission no." className="p-3">{record.admissionNumber}</td>
                  <td data-label="Date" className="p-3">{formatDate(record.date)}</td>
                  <td data-label="Result" className="p-3 font-semibold">{inWords(record.status)}</td>
                  <td data-label="Morning" className="p-3">{inWords(record.morningStatus ?? record.legacyStatus) || "—"}</td>
                  <td data-label="Afternoon" className="p-3">{inWords(record.afternoonStatus) || "—"}</td>
                  <td data-label="Absent all day" className="p-3">{record.absentForDay ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {summary && (
        <div className="mt-6">
          <h2 className="font-semibold">Summary</h2>
          <p className="mt-1 text-sm text-slate-700">
            Pupils {summary.totalStudents} · Days marked, all pupils added together {summary.totalStudentDays} · Present {summary.present} · Absent {summary.absent} · Late {summary.late} · Excused {summary.excused} · Incomplete {summary.incomplete}
          </p>
        </div>
      )}
    </div>
  );
}
