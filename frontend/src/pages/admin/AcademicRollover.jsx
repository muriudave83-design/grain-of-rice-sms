import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../services/apiClient";

const BASE = "/admin/academic-rollover";
const ACTIONS = { PROMOTE: "Move up", REPEAT: "Repeat", GRADUATE: "Graduate", LEAVE: "Leave the school", HOLD: "Hold" };
const NEEDS_CLASS = ["PROMOTE", "REPEAT"];
const errorText = (error) => error.response?.data?.message || "The result is not confirmed. Refresh this page and check before trying again.";
const newId = () => crypto.randomUUID();
const nameOf = (pupil) => `${pupil.firstName} ${pupil.lastName ?? ""}`.trim();
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const dayOf = (value) => (value ? String(value).slice(0, 10) : "");

const field = "mt-1 block w-full rounded border p-2";
const button = "rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50";
const quiet = "rounded border px-3 py-1 text-sm disabled:opacity-50";

function Section({ title, intro, children }) {
  return (
    <section className="space-y-3 rounded border bg-white p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {intro && <p className="text-sm text-slate-600">{intro}</p>}
      {children}
    </section>
  );
}

/** The button stays off until the exact words are typed. */
function TypedConfirmation({ words, label, busy, disabled, onConfirm }) {
  const [typed, setTyped] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="block text-sm font-medium">Type {words} to confirm
        <input className={field} value={typed} autoComplete="off" disabled={busy} onChange={(event) => setTyped(event.target.value)} />
      </label>
      <button type="button" className={button} disabled={busy || disabled || typed !== words} onClick={() => onConfirm(typed)}>{label}</button>
    </div>
  );
}

function ClassSelect({ label, value, classes, disabled, onChange }) {
  return (
    <select aria-label={label} className="rounded border p-2" value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}>
      <option value="">Choose a class</option>
      {classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
    </select>
  );
}

function PrepareYear({ year, terms, busy, act }) {
  const prepared = terms.filter((term) => term.academicYear === year);
  const [dates, setDates] = useState(() => ["Term 1", "Term 2", "Term 3"].map((name) => {
    const existing = prepared.find((term) => term.name === name);
    return { name, startDate: dayOf(existing?.startDate), endDate: dayOf(existing?.endDate) };
  }));
  const [seen, setSeen] = useState(null);
  const body = { academicYear: year, terms: dates.filter((term) => term.startDate || term.endDate) };
  const change = (name, key, value) => { setSeen(null); setDates(dates.map((term) => (term.name === name ? { ...term, [key]: value } : term))); };
  return (
    <Section title={`1. Prepare ${year}`} intro="Enter the dates of the terms you know. This makes the terms for every class but does not open them, and no pupil moves.">
      {dates.map((term) => (
        <div key={term.name} className="flex flex-wrap items-end gap-3">
          <span className="w-16 pb-2 text-sm font-medium">{term.name}</span>
          <label className="text-sm">Starts<input type="date" aria-label={`${term.name} starts`} className={field} value={term.startDate} disabled={busy} onChange={(event) => change(term.name, "startDate", event.target.value)} /></label>
          <label className="text-sm">Ends<input type="date" aria-label={`${term.name} ends`} className={field} value={term.endDate} disabled={busy} onChange={(event) => change(term.name, "endDate", event.target.value)} /></label>
        </div>
      ))}
      <button type="button" className={quiet} disabled={busy || !body.terms.length} onClick={() => act(async () => { setSeen((await api.post(`${BASE}/year/preview`, body)).data); })}>Check these dates</button>
      {seen && (
        <div className="space-y-2 text-sm">
          <p>{plural(seen.create.length, "class term")} will be made, {seen.change.length} will have new dates and {seen.unchanged} stay as they are.</p>
          {seen.reminders.map((text) => <p key={text}>Reminder: {text}</p>)}
          {seen.conflicts.map((text) => <p key={text} role="alert" className="text-red-700">{text}</p>)}
          {seen.conflicts.length === 0 && seen.create.length + seen.change.length > 0 && (
            <TypedConfirmation words={seen.confirmation} label={`Prepare ${year}`} busy={busy} onConfirm={(confirmation) => act(async () => {
              const { data } = await api.post(`${BASE}/year/prepare`, { ...body, confirmation });
              setSeen(null);
              return `${year} is prepared: ${data.created} class terms made, ${data.changed} changed. Nothing is open yet.`;
            }, true)} />
          )}
        </div>
      )}
    </Section>
  );
}

function PupilDecision({ pupil, decision, classes, className, busy, onChange }) {
  return (
    <tr className="border-t align-top">
      <td className="p-2">{nameOf(pupil)}<span className="block text-xs text-slate-500">{className}</span></td>
      <td className="p-2">
        <select aria-label={`Decision for ${nameOf(pupil)}`} className="rounded border p-2" value={decision?.action ?? ""} disabled={busy}
          onChange={(event) => onChange(event.target.value ? { ...decision, action: event.target.value, destinationClassId: event.target.value === "REPEAT" ? pupil.classId : null } : null)}>
          <option value="">Same as the class</option>
          {Object.entries(ACTIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </td>
      <td className="p-2">{NEEDS_CLASS.includes(decision?.action) && <ClassSelect label={`Class for ${nameOf(pupil)}`} value={decision.destinationClassId} classes={classes} disabled={busy} onChange={(destinationClassId) => onChange({ ...decision, destinationClassId })} />}</td>
      <td className="p-2">{decision && <input aria-label={`Reason for ${nameOf(pupil)}`} placeholder={decision.action === "REPEAT" ? "Reason (needed)" : "Reason"} className="w-full rounded border p-2" value={decision.reason ?? ""} disabled={busy} onChange={(event) => onChange({ ...decision, reason: event.target.value })} />}</td>
    </tr>
  );
}

/** Tick everyone who repeats and give one reason. Used before the move and, for a repeater found late, after it. */
function Repeaters({ title, intro, pupils, classes, marked, busy, button: label, onSave, onRemove }) {
  const [classId, setClassId] = useState("");
  const [ticked, setTicked] = useState([]);
  const [reason, setReason] = useState("");
  const free = pupils.filter((pupil) => !marked.some((entry) => entry.id === pupil.id));
  const chosen = free.filter((pupil) => ticked.includes(pupil.id));
  const listed = free.filter((pupil) => pupil.classId === Number(classId));
  return (
    <Section title={title} intro={intro}>
      <label className="block max-w-xs text-sm">Class they are repeating
        <select className={field} value={classId} disabled={busy} onChange={(event) => setClassId(event.target.value)}>
          <option value="">Choose a class</option>
          {classes.filter((entry) => pupils.some((pupil) => pupil.classId === entry.id)).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      {classId && <ul className="grid max-h-72 gap-1 overflow-y-auto text-sm sm:grid-cols-2">
        {listed.map((pupil) => (
          <li key={pupil.id}><label className="flex items-start gap-2 rounded border p-2"><input type="checkbox" className="mt-1" checked={ticked.includes(pupil.id)} disabled={busy}
            onChange={(event) => setTicked(event.target.checked ? [...ticked, pupil.id] : ticked.filter((id) => id !== pupil.id))} /><span>{pupil.name}<span className="block text-xs text-slate-500">{pupil.admissionNo}{pupil.note ? `, ${pupil.note}` : ""}</span></span></label></li>
        ))}
        {!listed.length && <li>No other pupil in this class.</li>}
      </ul>}
      {chosen.length > 0 && <div className="space-y-2 text-sm">
        <p>Ticked: {chosen.map((pupil) => pupil.name).join(", ")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label>One reason for all of them<input className={field} aria-label="Reason for repeating" value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} /></label>
          <button type="button" className={button} disabled={busy || !reason.trim()} onClick={() => onSave(chosen, reason.trim(), () => { setTicked([]); setReason(""); })}>{label} ({chosen.length})</button>
        </div>
      </div>}
      <div className="text-sm"><h3 className="font-semibold">Repeating: {marked.length}</h3>
        <ul className="mt-1 max-h-72 space-y-1 overflow-y-auto">{marked.map((pupil) => (
          <li key={pupil.id} className="flex flex-wrap items-center gap-2"><span>{pupil.name}, {pupil.className}{pupil.reason ? `: ${pupil.reason}` : ""}</span>
            {onRemove && <button type="button" className={quiet} disabled={busy} aria-label={`Remove ${pupil.name}`} onClick={() => onRemove(pupil.id)}>Remove</button>}</li>
        ))}</ul></div>
    </Section>
  );
}

function Graduates({ graduates, left = false, correctYear, year, classes, busy, act }) {
  const years = [...new Set(graduates.map((entry) => entry.year ?? "Year not recorded"))].sort().reverse();
  const [chosen, setChosen] = useState("");
  const [fixing, setFixing] = useState(null);
  const shownYear = years.includes(chosen) ? chosen : years[0];
  const list = graduates.filter((entry) => (entry.year ?? "Year not recorded") === shownYear);
  return (
    <Section title={left ? "Pupils who left" : "Graduates"} intro={left ? "Their marks, registers and report cards are kept." : "Graduates keep their account, marks, registers and report cards."}>
      <label className="block max-w-xs text-sm">Year<select aria-label={left ? "Year they left" : "Graduation year"} className={field} value={shownYear} onChange={(event) => { setChosen(event.target.value); setFixing(null); }}>{years.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label>
      <p className="text-sm">{plural(list.length, left ? "leaver" : "graduate")}</p>
      <ul className="max-h-96 overflow-y-auto text-sm">{list.map((pupil) => (
        <li key={pupil.studentId} className="space-y-2 border-t py-2">
          <div className="flex flex-wrap items-center gap-2"><span>{pupil.name}, {pupil.admissionNo}, {pupil.className ?? "no class"}</span>
            {shownYear === correctYear && !pupil.isArchived && fixing?.id !== pupil.studentId && <button type="button" className={quiet} disabled={busy} aria-label={`Correct ${pupil.name}`} onClick={() => setFixing({ id: pupil.studentId, classId: classes.find((entry) => entry.name === pupil.className)?.id ?? null, reason: "" })}>{left ? "Did not leave" : "Did not graduate"}</button>}</div>
          {fixing?.id === pupil.studentId && <div className="flex flex-wrap items-center gap-2">
            <ClassSelect label={`${year} class for ${pupil.name}`} value={fixing.classId} classes={classes} disabled={busy} onChange={(classId) => setFixing({ ...fixing, classId })} />
            <input aria-label={`Reason for correcting ${pupil.name}`} placeholder="Reason" className="rounded border p-2" value={fixing.reason} disabled={busy} onChange={(event) => setFixing({ ...fixing, reason: event.target.value })} />
            <button type="button" className={quiet} disabled={busy || !fixing.classId || !fixing.reason.trim()} onClick={() => {
              const room = classes.find((entry) => entry.id === fixing.classId);
              if (!window.confirm(`Put ${pupil.name} back in ${room.name} for ${year}?`)) return;
              act(async () => {
                await api.post(`${BASE}/place`, { studentId: pupil.studentId, action: room.name === pupil.className ? "REPEAT" : "PROMOTE", destinationClassId: room.id, reason: fixing.reason });
                setFixing(null);
                return `${pupil.name} is back in ${room.name} for ${year}.`;
              }, true);
            }}>Save the correction</button>
            <button type="button" className={quiet} disabled={busy} onClick={() => setFixing(null)}>Cancel</button>
          </div>}
        </li>
      ))}</ul>
    </Section>
  );
}

function FinishYears({ years, finished, busy, act }) {
  const [seen, setSeen] = useState(null);
  return (
    <Section title="Finish a past year" intro="Do this last, when every mark, register and report card of that year is complete. After it, nobody can change or delete anything in that year. Everyone can still view it. This cannot be undone.">
      {years.map((year) => {
        const done = finished.find((entry) => entry.academicYear === year);
        return (
          <div key={year} className="space-y-2 border-t pt-2 text-sm">
            <p><span className="font-medium">{year}</span>: {done ? `finished on ${new Date(done.finishedAt).toLocaleDateString()}, view only` : "can still be changed"}</p>
            {!done && seen?.academicYear !== year && <button type="button" className={quiet} disabled={busy} onClick={() => act(async () => { setSeen((await api.post(`${BASE}/year/finish/preview`, { academicYear: year })).data); })}>Check {year}</button>}
            {!done && seen?.academicYear === year && <>
              {seen.blockers.map((text) => <p key={text} role="alert" className="text-red-700">{text}</p>)}
              {seen.reminders.map((text) => <p key={text}>Reminder: {text}</p>)}
              {seen.blockers.length ? <button type="button" className={quiet} disabled={busy} onClick={() => setSeen(null)}>Close</button>
                : <TypedConfirmation words={seen.confirmation} label={`Finish ${year} for good`} busy={busy} onConfirm={(confirmation) => act(async () => {
                  await api.post(`${BASE}/year/finish`, { academicYear: year, confirmation, acknowledged: seen.counts });
                  setSeen(null);
                  return `${year} is finished. Its records can be viewed but not changed or deleted.`;
                }, true)} />}
            </>}
          </div>
        );
      })}
    </Section>
  );
}

function Preview({ op, busy, onConfirm, onDecide }) {
  const { preview } = op;
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(null);
  const held = preview.rows.filter((row) => row.action === "HOLD");
  const graduating = preview.rows.filter((row) => row.action === "GRADUATE");
  const leaving = preview.rows.filter((row) => row.action === "LEAVE");
  const repeating = preview.rows.filter((row) => row.action === "REPEAT");
  const list = (rows) => (
    <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-sm">
      {rows.map((row) => <li key={row.studentId}>{row.name}, {row.sourceClassName ?? "no class"}{row.destinationClassName ? ` to ${row.destinationClassName}` : ""}{row.action === "REPEAT" ? " (repeating)" : ""}{row.notes.length ? <span className="text-slate-500"> ({row.notes.join(". ")})</span> : null}</li>)}
    </ul>
  );
  return (
    <Section title="3. Check the preview" intro="Nothing has moved yet.">
      <p className="font-medium">{preview.total} pupils: {preview.moving} will change. Held: {preview.counts.HOLD}.</p>
      <div className="overflow-x-auto"><table className="text-sm"><tbody>
        {preview.destinations.map((entry) => (
          <tr key={entry.classId} className="border-t">
            <td className="p-2">{entry.className} in {op.destinationYear}</td>
            <td className="p-2">{plural(entry.incoming, "pupil")}</td>
            <td className="p-2"><button type="button" className={quiet} aria-expanded={open === entry.classId} onClick={() => setOpen(open === entry.classId ? null : entry.classId)}>{open === entry.classId ? "Hide names" : "Show names"}</button></td>
          </tr>
        ))}
        <tr className="border-t"><td className="p-2">Graduating</td><td className="p-2">{plural(graduating.length, "pupil")}</td><td className="p-2">{graduating.length > 0 && <button type="button" className={quiet} aria-expanded={open === "graduate"} onClick={() => setOpen(open === "graduate" ? null : "graduate")}>{open === "graduate" ? "Hide names" : "Show names"}</button>}</td></tr>
        <tr className="border-t"><td className="p-2">Repeating (counted in the classes above)</td><td className="p-2">{plural(repeating.length, "pupil")}</td><td className="p-2">{repeating.map((row) => `${row.name}, ${row.destinationClassName}`).join("; ")}</td></tr>
        {leaving.length > 0 && <tr className="border-t"><td className="p-2">Leaving the school</td><td className="p-2">{plural(leaving.length, "pupil")}</td><td className="p-2">{leaving.map((row) => row.name).join(", ")}</td></tr>}
      </tbody></table></div>
      {open && list(open === "graduate" ? graduating : preview.rows.filter((row) => row.destinationClassId === open))}
      {held.length > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <h3 className="font-semibold">Held for a decision: {held.length}</h3>
          <p>Everyone else can move without them. You can place a held pupil now or after the move.</p>
          <ul className="mt-2 space-y-2">{held.map((row) => (
            <li key={row.studentId} className="flex flex-wrap items-center gap-2"><span>{row.name}, {row.sourceClassName ?? "no class"}: {row.reason}</span>
              {row.verified && <button type="button" className={quiet} disabled={busy} onClick={() => onDecide(row)}>Decide now</button>}</li>
          ))}</ul>
        </div>
      )}
      {preview.reminders.length > 0 && (
        <div className="text-sm"><h3 className="font-semibold">Unfinished work in {op.sourceYear}</h3><p>These are reminders. They do not stop the move, and this work can still be finished afterwards while the {op.sourceYear} term is open.</p>
          <ul className="mt-1 list-disc pl-5">{preview.reminders.map((text) => <li key={text}>{text}</li>)}</ul></div>
      )}
      {preview.errors.map((text) => <p key={text} role="alert" className="text-sm text-red-700">{text}</p>)}
      {preview.errors.length === 0 && preview.moving > 0 && (
        <div className="space-y-3 border-t pt-3">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} />
            I have checked this: {preview.moving} pupils change, of whom {preview.counts.REPEAT} repeat, {preview.counts.GRADUATE} graduate and {preview.counts.LEAVE} leave. Held: {preview.counts.HOLD}.</label>
          <TypedConfirmation words={preview.confirmation} label="Move pupils" busy={busy} disabled={!checked} onConfirm={onConfirm} />
        </div>
      )}
    </Section>
  );
}

function HeldPupils({ held, year, classes, busy, act }) {
  const [choices, setChoices] = useState({});
  if (!held.length) return <Section title="Held pupils"><p className="text-sm">No pupil is waiting for a {year} class.</p></Section>;
  const change = (id, patch) => setChoices({ ...choices, [id]: { ...choices[id], ...patch } });
  return (
    <Section title={`Held pupils: ${held.length}`} intro={`These pupils are not in ${year} yet. Their earlier records are safe.`}>
      {held.map((pupil) => {
        const choice = { action: "PROMOTE", destinationClassId: pupil.suggestion?.destinationClassId ?? null, reason: "", ...choices[pupil.studentId] };
        const ready = choice.reason.trim() && (!NEEDS_CLASS.includes(choice.action) || choice.destinationClassId);
        return (
          <div key={pupil.studentId} className="flex flex-wrap items-center gap-2 border-t pt-2 text-sm">
            <span className="min-w-48">{pupil.name}, {pupil.class?.name ?? "no class"}</span>
            <select aria-label={`Decision for ${pupil.name}`} className="rounded border p-2" value={choice.action} disabled={busy} onChange={(event) => change(pupil.studentId, { action: event.target.value, ...(event.target.value === "REPEAT" ? { destinationClassId: pupil.class?.id ?? null } : {}) })}>
              {Object.entries(ACTIONS).filter(([key]) => key !== "HOLD").map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            {NEEDS_CLASS.includes(choice.action) && <ClassSelect label={`Class for ${pupil.name}`} value={choice.destinationClassId} classes={classes} disabled={busy} onChange={(destinationClassId) => change(pupil.studentId, { destinationClassId })} />}
            <input aria-label={`Reason for ${pupil.name}`} placeholder="Reason" className="rounded border p-2" value={choice.reason} disabled={busy} onChange={(event) => change(pupil.studentId, { reason: event.target.value })} />
            <button type="button" className={quiet} disabled={busy || !ready} onClick={() => {
              if (!window.confirm(`${ACTIONS[choice.action]}: ${pupil.name}${NEEDS_CLASS.includes(choice.action) ? `, ${classes.find((entry) => entry.id === choice.destinationClassId)?.name} in ${year}` : ""}?`)) return;
              act(async () => { await api.post(`${BASE}/place`, { studentId: pupil.studentId, ...choice }); return `${pupil.name} is placed.`; }, true);
            }}>Save</button>
          </div>
        );
      })}
    </Section>
  );
}

function Terms({ terms, busy, act }) {
  const [closing, setClosing] = useState(null);
  return (
    <Section title="Open and close terms" intro="Opening lets teachers enter work. Closing makes a term read-only. Unfinished work never stops you from opening the next term.">
      {terms.map((term) => {
        const key = `${term.name} ${term.academicYear}`;
        const body = { academicYear: term.academicYear, name: term.name };
        const send = (open, confirmation) => act(async () => {
          const { data } = await api.post(`${BASE}/term/${open ? "open" : "close"}`, { ...body, confirmation });
          setClosing(null);
          return `${key} is ${open ? "open" : "closed"} for ${data.classes} classes.`;
        }, true);
        return (
          <div key={key} className="space-y-2 border-t pt-2 text-sm">
            <p><span className="font-medium">{key}</span>: {[[term.prepared, "prepared, not open"], [term.open, "open"], [term.closed, "closed"]].filter(([count]) => count).map(([count, label]) => `${count} ${count === 1 ? "class" : "classes"} ${label}`).join(", ")}</p>
            {term.prepared > 0 && <TypedConfirmation words={`OPEN ${term.name.toUpperCase()} ${term.academicYear}`} label="Open" busy={busy} onConfirm={(words) => send(true, words)} />}
            {term.open > 0 && closing?.key !== key && <button type="button" className={quiet} disabled={busy} onClick={() => act(async () => { setClosing({ key, ...(await api.post(`${BASE}/term/reminders`, body)).data }); })}>Close this term</button>}
            {term.open > 0 && closing?.key === key && <>
              {closing.reminders.map((text) => <p key={text}>Reminder: {text}</p>)}
              <TypedConfirmation words={`CLOSE ${term.name.toUpperCase()} ${term.academicYear}`} label="Close" busy={busy} onConfirm={(words) => send(false, words)} />
            </>}
          </div>
        );
      })}
    </Section>
  );
}

export default function AcademicRollover() {
  const [options, setOptions] = useState(null);
  const [history, setHistory] = useState([]);
  const [choices, setChoices] = useState({});
  const [decisions, setDecisions] = useState({});
  const [filter, setFilter] = useState({ classId: "", text: "" });
  const [op, setOp] = useState(null);
  const [message, setMessage] = useState({ text: "", bad: false });
  const [busy, setBusy] = useState(false);
  const gate = useRef(false);
  const draft = useRef({ revision: null, saved: null, stopped: false, queue: Promise.resolve() });
  const [saving, setSaving] = useState("");
  const [startNext, setStartNext] = useState(false);

  const load = useCallback(async () => {
    const [next, past] = await Promise.all([api.get(`${BASE}/options`), api.get(`${BASE}/history`)]);
    setOptions(next.data);
    setHistory(past.data);
    if (draft.current.saved !== null) return;
    // Suggestions fill the form, then any choices saved earlier. A class whose next grade is unclear stays empty until the administrator chooses.
    const { classes, students, draft: kept } = next.data;
    const startChoices = Object.fromEntries(classes.map(({ id, suggestion }) => [id, kept?.plan.choices[id] ?? { action: suggestion.action === "UNCLEAR" ? "" : suggestion.action, destinationClassId: suggestion.destinationClassId }]));
    const startDecisions = Object.fromEntries(students.filter(({ id }) => kept?.plan.decisions[id]).map(({ id }) => [id, kept.plan.decisions[id]]));
    draft.current.revision = kept?.revision ?? null;
    draft.current.saved = JSON.stringify({ choices: startChoices, decisions: startDecisions });
    setChoices(startChoices);
    setDecisions(startDecisions);
    if (kept) setSaving(`Your choices from ${new Date(kept.updatedAt).toLocaleString()} were kept (saved by ${kept.savedBy.name}).`);
  }, []);
  useEffect(() => { load().catch((error) => setMessage({ text: errorText(error), bad: true })); }, [load]);

  // Choices are saved a moment after each change, one save at a time.
  const sourceYear = options?.currentYear;
  const saveChoices = useCallback((body) => {
    const kept = draft.current;
    kept.queue = kept.queue.then(async () => {
      if (kept.stopped || kept.saved === null || kept.saved === body) return;
      try {
        const { data } = await api.post(`${BASE}/draft`, { sourceYear, revision: kept.revision, plan: JSON.parse(body) });
        kept.revision = data.revision;
        kept.saved = body;
        setSaving("Your choices are saved. You can close this page and continue later.");
      } catch (error) {
        kept.stopped = error.response?.status === 409;
        setSaving(`Your last choice is NOT saved. ${errorText(error)}`);
      }
    });
    return kept.queue;
  }, [sourceYear]);
  useEffect(() => {
    const body = JSON.stringify({ choices, decisions });
    if (draft.current.saved === null || draft.current.stopped || body === draft.current.saved) return undefined;
    setSaving("Saving your choices");
    const timer = setTimeout(() => saveChoices(body), 600);
    const warn = (event) => { if (draft.current.saved !== body) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { clearTimeout(timer); window.removeEventListener("beforeunload", warn); };
  }, [choices, decisions, saveChoices]);

  /** One request at a time, so a double click cannot send anything twice. */
  async function act(work, refresh = false) {
    if (gate.current) return;
    gate.current = true;
    setBusy(true);
    setMessage({ text: "", bad: false });
    try {
      const text = await work();
      if (refresh) await load();
      setMessage({ text: text ?? "", bad: false });
    } catch (error) {
      setMessage({ text: errorText(error), bad: true });
    } finally {
      gate.current = false;
      setBusy(false);
    }
  }

  if (!options) return <p role="status" className="p-4">{message.text || "Loading"}</p>;

  const { classes, students, currentYear, nextYear, completed, held, terms, moved, graduates, leavers, finished } = options;
  const done = completed && completed.destinationYear === currentYear;
  const classNames = Object.fromEntries(classes.map((entry) => [entry.id, entry.name]));
  const ready = terms.some((term) => term.academicYear === nextYear);
  // After a move the following year stays out of the way until the administrator asks for it.
  const planning = !done || startNext || ready;
  const changed = (update) => { setOp(null); update(); };
  const decide = (studentId, decision) => changed(() => setDecisions((current) => { const next = { ...current }; if (decision) next[studentId] = decision; else delete next[studentId]; return next; }));
  const text = filter.text.trim().toLowerCase();
  const shown = students.filter((pupil) => (text || filter.classId) ? (!filter.classId || pupil.classId === Number(filter.classId)) && (!text || `${nameOf(pupil)} ${pupil.admissionNo}`.toLowerCase().includes(text)) : decisions[pupil.id]);

  const pastYears = [...new Set(terms.map((term) => term.academicYear))].filter((year) => currentYear && year < currentYear).sort().reverse();
  const pupilList = students.map((pupil) => ({ id: pupil.id, name: nameOf(pupil), admissionNo: pupil.admissionNo, classId: pupil.classId }));
  const repeating = pupilList.filter((pupil) => decisions[pupil.id]?.action === "REPEAT").map((pupil) => ({ ...pupil, className: classNames[decisions[pupil.id].destinationClassId] ?? "no class chosen", reason: decisions[pupil.id].reason }));
  const movedList = moved.map((pupil) => ({ id: pupil.studentId, name: pupil.name, admissionNo: pupil.admissionNo, classId: pupil.fromClassId, className: pupil.className, note: `now in ${pupil.className}`, repeating: pupil.repeating }));

  const preview = () => act(async () => {
    const plan = {
      sourceYear: currentYear, destinationYear: nextYear,
      classes: Object.entries(choices).filter(([, choice]) => choice.action && (choice.action !== "PROMOTE" || choice.destinationClassId)).map(([id, choice]) => ({ sourceClassId: Number(id), ...choice })),
      decisions: Object.entries(decisions).map(([id, decision]) => ({ studentId: Number(id), ...decision })),
    };
    setOp(null);
    setOp((await api.post(`${BASE}/preview`, { commandId: newId(), plan })).data);
  });
  const confirm = (confirmation) => act(async () => {
    const { data } = await api.post(`${BASE}/${op.id}/execute`, { previewHash: op.previewHash, confirmation, acknowledged: { moving: op.preview.moving, graduating: op.preview.counts.GRADUATE, held: op.preview.counts.HOLD } });
    draft.current.saved = null; // the plan is carried out, so nothing more is saved for this year
    setSaving(""); setStartNext(false); setOp(null);
    return `Done. ${data.result.moving} pupils changed. Held: ${data.result.counts.HOLD}. ${data.sourceYear} records were not changed. Open Term 1 ${data.destinationYear} when you are ready.`;
  }, true);

  return (
    <div className="max-w-5xl space-y-4 text-slate-900">
      <h1 className="text-xl font-semibold">Academic Year Rollover</h1>
      <p className="text-sm">The school is working in {currentYear ?? "no year yet"}. Marks, registers and report cards of earlier years always stay where they are.</p>
      <p role={message.bad ? "alert" : "status"} className={`text-sm font-medium ${message.bad ? "text-red-700" : "text-green-700"}`}>{busy ? "Working" : message.text}</p>

      {done && <HeldPupils key={held.length} held={held} year={currentYear} classes={classes} busy={busy} act={act} />}
      {done && moved.length > 0 && <Repeaters title="Change a pupil to repeating" intro={`Everyone has moved into ${currentYear}. If you learn that a pupil is repeating, tick them under the class they were in during ${completed.sourceYear}. Their ${completed.sourceYear} records do not change.`}
        pupils={movedList} marked={movedList.filter((pupil) => pupil.repeating)} classes={classes} busy={busy} button="Change to repeating"
        onSave={(chosen, reason, clear) => { if (window.confirm(`Put ${chosen.map((pupil) => pupil.name).join(", ")} back in the class of ${completed.sourceYear}?`)) act(async () => {
          const { data } = await api.post(`${BASE}/repeat`, { studentIds: chosen.map((pupil) => pupil.id), reason });
          clear();
          return `${plural(data.changed, "pupil")} changed to repeating in ${data.academicYear}.`;
        }, true); }} />}
      {nextYear && !planning && <button type="button" className={quiet} onClick={() => setStartNext(true)}>Start preparing {nextYear}</button>}
      {nextYear && planning && <PrepareYear key={nextYear} year={nextYear} terms={terms} busy={busy} act={act} />}

      {nextYear && planning && ready && (
        <Section title="2. Choose where pupils go" intro="Each class starts with the usual next grade. Change any that are wrong. A class left empty is held.">
          <div className="overflow-x-auto"><table className="text-sm"><thead><tr className="text-left"><th className="p-2">Class in {currentYear}</th><th className="p-2">Pupils</th><th className="p-2">Next step</th><th className="p-2">Class in {nextYear}</th></tr></thead><tbody>
            {classes.filter((entry) => entry.pupils > 0).map((entry) => {
              const choice = choices[entry.id] ?? { action: "" };
              return (
                <tr key={entry.id} className="border-t">
                  <td className="p-2">{entry.name}</td><td className="p-2">{entry.pupils}</td>
                  <td className="p-2"><select aria-label={`Next step for ${entry.name}`} className="rounded border p-2" value={choice.action} disabled={busy} onChange={(event) => changed(() => setChoices({ ...choices, [entry.id]: { action: event.target.value, destinationClassId: event.target.value === "PROMOTE" ? entry.suggestion.destinationClassId : null } }))}>
                    <option value="">Not chosen</option><option value="PROMOTE">Move up</option><option value="GRADUATE">Graduate</option><option value="HOLD">Hold the class</option></select></td>
                  <td className="p-2">{choice.action === "PROMOTE" && <ClassSelect label={`Next class for ${entry.name}`} value={choice.destinationClassId} classes={classes.filter((item) => item.id !== entry.id)} disabled={busy} onChange={(destinationClassId) => changed(() => setChoices({ ...choices, [entry.id]: { ...choice, destinationClassId } }))} />}
                    {entry.suggestion.action === "UNCLEAR" && !choice.action && <span className="text-amber-700">{entry.suggestion.reason}</span>}</td>
                </tr>
              );
            })}
          </tbody></table></div>
          <p className="text-sm">Everyone in a class moves together, except pupils who repeat or have their own decision below.</p>
        </Section>
      )}

      {nextYear && planning && ready && <Repeaters title="Pupils who repeat" intro="Tick the pupils who stay in the same class. Everyone else moves up." pupils={pupilList} marked={repeating} classes={classes} busy={busy} button="Mark as repeating"
        onSave={(chosen, reason, clear) => { changed(() => setDecisions((current) => ({ ...current, ...Object.fromEntries(chosen.map((pupil) => [pupil.id, { action: "REPEAT", destinationClassId: pupil.classId, reason }])) }))); clear(); }}
        onRemove={(id) => decide(id, null)} />}

      {nextYear && planning && ready && (
        <Section title="Pupils who need another decision" intro="For a pupil who graduates early, leaves, is held, or goes to an unusual class.">
          <div className="flex flex-wrap gap-3">
            <label className="text-sm">Class<select className={field} value={filter.classId} onChange={(event) => setFilter({ ...filter, classId: event.target.value })}><option value="">Any class</option>{classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
            <label className="text-sm">Name or admission number<input className={field} value={filter.text} onChange={(event) => setFilter({ ...filter, text: event.target.value })} /></label>
          </div>
          {shown.length > 0 && <div className="max-h-96 overflow-auto"><table className="w-full text-sm"><tbody>{shown.map((pupil) => <PupilDecision key={pupil.id} pupil={pupil} decision={decisions[pupil.id]} classes={classes} className={classNames[pupil.classId] ?? "No class"} busy={busy} onChange={(decision) => decide(pupil.id, decision)} />)}</tbody></table></div>}
          <p className="text-sm">{plural(Object.keys(decisions).length, "pupil")} with their own decision.</p>
          <p role="status" className={`text-sm ${saving.includes("NOT saved") ? "text-red-700" : "text-slate-600"}`}>{saving}</p>
          <button type="button" className={button} disabled={busy} onClick={preview}>Show the preview</button>
        </Section>
      )}

      {op && <Preview key={op.id} op={op} busy={busy} onConfirm={confirm} onDecide={(row) => { setFilter({ classId: "", text: "" }); decide(row.studentId, { action: "PROMOTE", destinationClassId: choices[row.sourceClassId]?.destinationClassId ?? null, reason: "" }); }} />}

      <Terms terms={terms} busy={busy} act={act} />

      {graduates.length > 0 && <Graduates graduates={graduates} correctYear={done ? completed.sourceYear : null} year={currentYear} classes={classes} busy={busy} act={act} />}
      {leavers.length > 0 && <Graduates left graduates={leavers} correctYear={done ? completed.sourceYear : null} year={currentYear} classes={classes} busy={busy} act={act} />}
      {pastYears.length > 0 && <FinishYears years={pastYears} finished={finished} busy={busy} act={act} />}

      {history.length > 0 && <Section title="Earlier moves"><ul className="text-sm">{history.map((entry) => <li key={entry.id}>{entry.sourceYear} to {entry.destinationYear}: {entry.result?.moving ?? 0} pupils changed, {entry.result?.counts?.HOLD ?? 0} held, confirmed by {entry.actor?.name ?? "an administrator"} on {new Date(entry.completedAt).toLocaleString()}</li>)}</ul></Section>}
    </div>
  );
}
