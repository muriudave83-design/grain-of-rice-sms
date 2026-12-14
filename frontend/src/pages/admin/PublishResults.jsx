import { useCallback, useEffect, useState } from "react";
import api from "../../services/apiClient";

const STATUS = { READY: "Ready", PUBLISHED: "Already published", NOT_READY: "Left out" };
const address = (classId, termId) => `/admin/result-publication/${classId}/${termId}`;
const errorText = (error) => error.response?.data?.message || "Could not confirm the request. Open the preview again before retrying.";

export default function PublishResults() {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [termId, setTermId] = useState("");
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/admin/result-publication").then(({ data }) => setClasses(data.classes)).catch((error) => setMessage(errorText(error)));
  }, []);

  const load = useCallback(async () => {
    setPreview(null);
    if (classId && termId) setPreview((await api.get(address(classId, termId))).data);
  }, [classId, termId]);

  useEffect(() => {
    load().catch((error) => setMessage(errorText(error)));
  }, [load]);

  const terms = classes.find((entry) => String(entry.id) === classId)?.terms ?? [];
  const leftOut = preview?.pupils.filter((pupil) => pupil.status === "NOT_READY").length ?? 0;

  function chooseClass(id) {
    const open = classes.find((entry) => String(entry.id) === id)?.terms ?? [];
    setMessage("");
    setPreview(null);
    setClassId(id);
    setTermId(open.length === 1 ? String(open[0].id) : "");
  }

  async function publish() {
    if (busy || !window.confirm(`Publish results for ${preview.ready} pupil${preview.ready === 1 ? "" : "s"} in ${preview.class.name}? They and their parents will be able to see them.`)) return;
    setBusy(true);
    setMessage("");
    try {
      const { data } = await api.post(address(classId, termId), { fingerprint: preview.fingerprint });
      setMessage(`Results published for ${data.published} pupil${data.published === 1 ? "" : "s"}.${data.leftOut.length ? ` ${data.leftOut.length} left out. The reasons are below.` : ""}`);
    } catch (error) {
      setMessage(errorText(error));
    }
    await load().catch(() => setMessage("The preview could not be refreshed. Reload the page."));
    setBusy(false);
  }

  return (
    <div className="space-y-4 text-slate-900">
      <h1 className="text-xl font-semibold">Publish results</h1>
      <p className="text-sm text-slate-600">This publishes grades and report cards for every pupil who is ready. Pupils with something missing are left out and can be published later. Grades and report cards already published are not changed.</p>
      <p role="status" className="text-sm font-medium">{message}</p>

      <div className="flex flex-wrap gap-4">
        <label className="block w-full max-w-xs text-sm font-medium">Class
          <select className="mt-1 block w-full rounded border p-2" value={classId} disabled={busy} onChange={(event) => chooseClass(event.target.value)}>
            <option value="">Choose a class</option>
            {classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <label className="block w-full max-w-xs text-sm font-medium">Term
          <select className="mt-1 block w-full rounded border p-2" value={termId} disabled={busy || !classId} onChange={(event) => { setMessage(""); setTermId(event.target.value); }}>
            <option value="">Choose a term</option>
            {terms.map((term) => <option key={term.id} value={term.id}>{term.academicYear}, {term.name}</option>)}
          </select>
        </label>
      </div>

      {preview && (
        <>
          <p><strong>{preview.ready}</strong> ready, <strong>{leftOut}</strong> left out, <strong>{preview.pupils.length - preview.ready - leftOut}</strong> already published.</p>
          <button type="button" disabled={busy || preview.ready === 0} onClick={publish} className="rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50">
            {busy ? "Publishing..." : preview.ready ? `Publish results for ${preview.ready} pupil${preview.ready === 1 ? "" : "s"}` : "No pupil is ready"}
          </button>
          <ul className="divide-y rounded border bg-white">
            {preview.pupils.map((pupil) => (
              <li key={pupil.studentId} className="p-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{pupil.name}</span><span>{STATUS[pupil.status]}</span></div>
                {pupil.reasons.length > 0 && <ul className="mt-1 list-disc pl-5 text-slate-600">{pupil.reasons.map((entry) => <li key={entry.subject}>{entry.subject}: {entry.reason}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
