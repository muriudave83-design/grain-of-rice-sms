import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import apiClient from "../../services/apiClient";
import { formatDate } from "../../utils/adminDisplay";

export default function AttendancePage() {
  const navigate = useNavigate();

  // ✅ summary state
  const [summary, setSummary] = useState(null);

  // ✅ classes state
  const [classes, setClasses] = useState([]);

  // ✅ today label
  const today = formatDate(new Date());

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [summaryRes, classRes] = await Promise.all([
          apiClient.get("/admin/attendance/summary"),
          apiClient.get("/admin/attendance/by-class"),
        ]);

        setSummary(summaryRes.data);
        setClasses(classRes.data);

        (void ["SUMMARY:",summaryRes.data], console.info("School operation event: AttendancePage.jsx"));
        (void ["CLASSES:",classRes.data], console.info("School operation event: AttendancePage.jsx"));
      } catch (err) {
        (void ["Failed to fetch attendance data:",err], console.error("School operation event: AttendancePage.jsx"));
      }
    };

    fetchData();
  }, []);

  return (
    <div>
      <h1 className="text-xl font-semibold mb-2">
        Attendance
      </h1>

      {/* ✅ SHOW TODAY */}
      <div className="mb-4 text-sm text-gray-500">
        Showing attendance for:{" "}
        <span className="font-medium text-gray-700">{today}</span>
      </div>

      {/* ✅ SUMMARY CARDS */}
      {!summary ? (
        <p>Loading summary...</p>
      ) : (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <div className="bg-white border rounded-lg p-4 shadow-sm">
            <p className="text-gray-500 text-sm">Total pupils</p>
            <h2 className="text-xl font-semibold">
              {summary.totalStudents}
            </h2>
          </div>

          <div className="bg-white border rounded-lg p-4 shadow-sm">
            <p className="text-gray-500 text-sm">Attended</p>
            <h2 className="text-xl text-green-600 font-semibold">
              {summary.present}
            </h2>
          </div>

          <div className="bg-white border rounded-lg p-4 shadow-sm">
            <p className="text-gray-500 text-sm">Absent</p>
            <h2 className="text-xl text-red-600 font-semibold">
              {summary.absent}
            </h2>
          </div>

          <div className="bg-white border rounded-lg p-4 shadow-sm">
            <p className="text-gray-500 text-sm">Attendance rate</p>
            <h2 className="text-xl text-blue-600 font-semibold">
              {summary.attendanceRate === null
                ? "Incomplete"
                : `${summary.attendanceRate}%`}
            </h2>
          </div>
        </div>
      )}

      {/* ✅ TABLE UI */}
      <div className="mt-6 rounded-lg border bg-white p-3 shadow-sm sm:p-4">
        <h2 className="font-semibold">By class</h2>

        <p className="mb-3 mt-1 text-sm text-slate-600">Press a class to open its register.</p>

        <table className="w-full border text-sm sm:text-base rounded overflow-hidden">
          <thead>
            <tr className="bg-gray-100 text-left text-xs sm:text-sm">
              <th className="border p-2 sm:p-3">Class</th>
              <th className="border p-2 sm:p-3">Total</th>
              <th className="border p-2 sm:p-3">Attended</th>
              <th className="border p-2 sm:p-3">Absent</th>
              <th className="border p-2 sm:p-3">Not marked</th>
            </tr>
          </thead>
          <tbody>
            {classes.map((cls) => (
              <tr
                key={cls.classId}
                onClick={() =>
                  navigate(`/dashboard/admin/attendance/${cls.classId}`)
                }
                className="cursor-pointer hover:bg-gray-50 transition"
              >
                <td className="border p-2 sm:p-3">{cls.className}</td>
                <td className="border p-2 sm:p-3">{cls.totalStudents}</td>
                <td className="border p-2 sm:p-3 text-green-600 font-medium">
                  {cls.present}
                </td>
                <td className="border p-2 sm:p-3 text-red-600 font-medium">
                  {cls.absent}
                </td>
                <td className="border p-2 sm:p-3 text-gray-500">
                  {cls.notMarked}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
