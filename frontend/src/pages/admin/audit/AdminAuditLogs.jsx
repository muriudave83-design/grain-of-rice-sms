import { useEffect, useState } from "react";
import apiClient from "../../../services/apiClient";
import { formatDateTime, inWords } from "../../../utils/adminDisplay";

const ACTIONS = ["USER_CREATED", "USER_UPDATED", "USER_DELETED", "USER_PASSWORD_RESET", "USER_LOGIN", "PASSWORD_CHANGED", "REPORT_CARDS_PUBLISHED", "REPORT_CARDS_UNPUBLISHED", "ATTENDANCE_SUBMITTED", "ASSIGNMENT_GRADE_CONTRIBUTION_REVIEWED", "GRADE_CONTRIBUTION_SCOPE_ACTIVATED"];
const WORDS = { ASSIGNMENT_GRADE_CONTRIBUTION_REVIEWED: "Assignment approved or left out", GRADE_CONTRIBUTION_SCOPE_ACTIVATED: "Approved marks used on report cards", USER_LOGIN: "Signed in", USER_CREATED: "Account added", USER_UPDATED: "Account changed", USER_DELETED: "Account deleted", USER_PASSWORD_RESET: "Password reset" };
const say = (action) => WORDS[action] || inWords(action);
const describe = (log) => (log.metadata?.event === "ISSUED" ? "Private password link made" : say(log.action));

/** Who did what, newest first. Nothing can be changed here. */
export default function AdminAuditLogs() {
  const [people, setPeople] = useState({});
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiClient.get("/admin/users").then(({ data }) => setPeople(Object.fromEntries(data.map((person) => [String(person.id), person.name])))).catch(() => setPeople({}));
  }, []);
  useEffect(() => {
    let current = true;
    setError("");
    apiClient.get("/admin/audit-logs", { params: { page, limit: 50, ...(action ? { action } : {}) } })
      .then(({ data }) => { if (current) setResult(data); })
      .catch(() => { if (current) setError("The activity record could not be loaded. Reload the page."); });
    return () => { current = false; };
  }, [action, page]);

  const pages = Math.max(1, result?.meta.totalPages || 1);
  return (
    <div>
      <h1 className="text-xl font-semibold">Activity record</h1>
      <p className="mb-4 mt-1 text-sm text-slate-600">Important actions and who did them, newest first. Not every action in the system is recorded.</p>
      <label className="field-label mb-4 max-w-xs">Show
        <select className="field" value={action} onChange={(event) => { setAction(event.target.value); setPage(1); }}>
          <option value="">Everything</option>
          {ACTIONS.map((name) => <option key={name} value={name}>{say(name)}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      <div className="rounded border bg-white">
        <table className="stack-table w-full text-left text-sm">
          <thead className="bg-gray-100"><tr><th className="p-3">What</th><th className="p-3">Who</th><th className="p-3">Role</th><th className="p-3">When</th></tr></thead>
          <tbody>
            {(result?.data || []).map((log) => (
              <tr key={log.id} className="border-t">
                <td className="stack-title p-3">{describe(log)}</td>
                <td data-label="Who" className="p-3">{people[log.actorUserId] || "Not known"}</td>
                <td data-label="Role" className="p-3">{inWords(log.actorRole)}</td>
                <td data-label="When" className="p-3">{formatDateTime(log.createdAt)}</td>
              </tr>
            ))}
            {!result?.data.length && <tr><td colSpan="4" className="p-4 text-slate-500">{result ? "Nothing recorded yet" : "Loading…"}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-3 text-sm">
        <button type="button" className="btn btn-plain" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {pages}</span>
        <button type="button" className="btn btn-plain" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}
