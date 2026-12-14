import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../services/apiClient";
import StudentSlips from "../../components/StudentSlips";

const STATUS = { NONE: "No account", ON: "On", OFF: "Switched off", NEEDS_PASSWORD: "Needs a new password" };
const button = "rounded border border-slate-300 bg-white px-3 py-1 text-sm disabled:opacity-50";
const errorText = (error) => error.response?.data?.message || "Could not confirm the request. Reload the list before trying again.";

export default function StudentAccess() {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [students, setStudents] = useState([]);
  const [slips, setSlips] = useState([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef("");

  const load = useCallback(async (id) => {
    latest.current = id;
    const { data } = await api.get("/admin/student-accounts", { params: id ? { classId: id } : {} });
    if (latest.current !== id) return;
    setClasses(data.classes);
    setStudents(data.students);
  }, []);

  useEffect(() => {
    load(classId).catch(() => setMessage("Accounts could not be loaded. Reload to try again."));
  }, [classId, load]);

  async function run(action) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
    await load(classId).catch(() => setMessage("The list could not be refreshed. Reload the page."));
  }

  const create = (body) => run(async () => {
    const { data } = await api.post("/admin/student-accounts", body);
    setSlips(data.slips);
    setMessage(
      `${data.slips.length} account${data.slips.length === 1 ? "" : "s"} created.` +
      (data.alreadyHadAccount ? ` ${data.alreadyHadAccount} already had one and were left alone.` : "") +
      (data.remaining ? ` ${data.remaining} still to do. Print these slips, then create accounts again.` : ""),
    );
  });

  const reset = (student) => {
    if (!window.confirm(`Give ${student.name} a new password? The old one stops working straight away.`)) return;
    run(async () => {
      const { data } = await api.post(`/admin/student-accounts/${student.studentId}/reset-password`);
      setSlips([data.slip]);
      setMessage(`New password made for ${student.name}.`);
    });
  };

  const setActive = (student, active) => run(async () => {
    await api.post(`/admin/student-accounts/${student.studentId}/active`, { active });
    setMessage(`${student.name}'s account is switched ${active ? "on" : "off"}.`);
  });

  const chosen = classes.find((entry) => String(entry.id) === classId);
  const missing = chosen ? chosen.pupils - chosen.withAccount : 0;

  return (
    <div className="space-y-4 text-slate-900">
      <h1 className="text-xl font-semibold">Pupil accounts</h1>
      <p className="text-sm text-slate-600">Pupils sign in with their admission number and the password on their slip. No email address is needed.</p>
      <p role="status" className="text-sm font-medium">{message}</p>

      <StudentSlips slips={slips} onClose={() => setSlips([])} />

      <label className="block text-sm font-medium">
        Class
        <select className="mt-1 block w-full max-w-sm rounded border p-2" value={classId} disabled={busy} onChange={(event) => { setClassId(event.target.value); setStudents([]); }}>
          <option value="">Choose a class</option>
          {classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({entry.withAccount} of {entry.pupils} have accounts)</option>)}
        </select>
      </label>

      {chosen && (
        <>
          <button type="button" disabled={busy || missing === 0} onClick={() => create({ classId: chosen.id })} className="rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50">
            {busy ? "Working..." : missing ? `Create accounts for the ${missing} pupil${missing === 1 ? "" : "s"} without one` : "Every pupil has an account"}
          </button>
          <div className="overflow-x-auto rounded border bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-100"><tr><th className="p-3">Pupil</th><th className="p-3">Admission number</th><th className="p-3">Account</th><th className="p-3">Last signed in</th><th className="p-3">Actions</th></tr></thead>
              <tbody>
                {students.map((student) => (
                  <tr key={student.studentId} className="border-t">
                    <td className="p-3">{student.name}</td>
                    <td className="p-3">{student.admissionNo}</td>
                    <td className="p-3">{STATUS[student.status]}</td>
                    <td className="p-3">{student.lastLoginAt ? new Date(student.lastLoginAt).toLocaleDateString() : "Never"}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        {student.status === "NONE"
                          ? <button type="button" className={button} disabled={busy} onClick={() => create({ studentIds: [student.studentId] })}>Create account</button>
                          : <>
                              <button type="button" className={button} disabled={busy} onClick={() => reset(student)}>New password</button>
                              <button type="button" className={button} disabled={busy} onClick={() => setActive(student, student.status === "OFF")}>{student.status === "OFF" ? "Switch on" : "Switch off"}</button>
                            </>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <StaffLinks />
    </div>
  );
}

/** Staff and parents keep the private single-use link they already use. */
function StaffLinks() {
  const [accounts, setAccounts] = useState(null);
  const [link, setLink] = useState(null);
  const [message, setMessage] = useState("");

  const load = () => api.get("/admin/accounts").then(({ data }) => setAccounts(data)).catch(() => setMessage("Accounts could not be loaded. Close and open this section to try again."));

  async function issue(account) {
    setLink(null);
    setMessage("");
    try {
      const { data } = await api.post(`/admin/accounts/${account.id}/access-link`, { purpose: account.mustChangePassword ? "ACTIVATE" : "RESET" });
      setLink({ name: account.name, url: window.location.origin + data.activationPath, expires: data.expiresAt });
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  }

  return (
    <details className="rounded border bg-white p-4 text-sm" onToggle={(event) => event.currentTarget.open && !accounts && load()}>
      <summary className="cursor-pointer font-medium">Staff and parent sign-in links</summary>
      <p className="mt-2">Send each private link only to its owner. It works once and expires in 30 minutes. A recovery link does not change the existing password until it is used.</p>
      <p role="status">{message}</p>
      {link && (
        <div className="my-3 rounded border p-3">
          <p>Private link for {link.name}, expires {new Date(link.expires).toLocaleString()}</p>
          <a className="break-all text-blue-700 underline" href={link.url}>{link.url}</a>
          <div><button type="button" className={`${button} mt-2`} onClick={() => setLink(null)}>Hide link</button></div>
        </div>
      )}
      <ul className="mt-2 divide-y">
        {accounts?.map((account) => (
          <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{account.name} ({account.role}){!account.isActive || account.isArchived ? ", switched off" : account.mustChangePassword ? ", not activated" : ""}</span>
            <button type="button" className={button} disabled={!account.isActive || account.isArchived} onClick={() => issue(account)}>{account.mustChangePassword ? "Issue activation link" : "Issue recovery link"}</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
