import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, GraduationCap, Hand, LoaderCircle, Printer, Repeat, Users, X } from "lucide-react";
import { StatCard } from "../../components/admin/ui";
import api from "../../services/apiClient";
import { EarlierMoves, FinishYears, Graduates, HeldPupils, Terms } from "./rollover/AfterMove";
import { ClassChoices, OtherDecisions, PrepareYear, Preview, Repeaters } from "./rollover/BeforeMove";
import { moment, nameOf, plural, rolloverSteps, tally } from "./rollover/plan";
import { printLists } from "./rollover/printLists";
import { primary, quiet } from "./rollover/styles";
import { Note, Steps } from "./rollover/ui";

const BASE = "/admin/academic-rollover";
const errorText = (error) => error.response?.data?.message || "The result is not confirmed. Refresh this page and check before trying again.";
const newId = () => crypto.randomUUID();
/** Shows a part of the page, and opens it when it is folded. */
const goTo = (id) => setTimeout(() => {
  const part = document.getElementById(id);
  part?.querySelector("h2 > button[aria-expanded=false]")?.click();
  part?.scrollIntoView({ behavior: "smooth", block: "start" });
}, 50);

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
    if (kept) setSaving(`Your choices from ${moment(kept.updatedAt)} were kept (saved by ${kept.savedBy.name}).`);
  }, []);
  const start = useCallback(() => load().catch((error) => setMessage({ text: errorText(error), bad: true })), [load]);
  useEffect(() => { start(); }, [start]);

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

  if (!options) return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
      <p role="status">{message.text || "Loading"}</p>
      {message.bad && <button type="button" className={quiet} onClick={() => { setMessage({ text: "", bad: false }); start(); }}>Try again</button>}
    </div>
  );

  const { classes, students, currentYear, nextYear, completed, held, terms, moved, graduates, leavers, finished } = options;
  const done = Boolean(completed && completed.destinationYear === currentYear);
  const classNames = Object.fromEntries(classes.map((entry) => [entry.id, entry.name]));
  const ready = terms.some((term) => term.academicYear === nextYear);
  // After a move the following year stays out of the way until the administrator asks for it.
  const planning = Boolean(nextYear) && (!done || startNext || ready);
  const changed = (update) => { setOp(null); update(); };
  const decide = (studentId, decision) => changed(() => setDecisions((current) => { const next = { ...current }; if (decision) next[studentId] = decision; else delete next[studentId]; return next; }));

  const pastYears = [...new Set(terms.map((term) => term.academicYear))].filter((year) => currentYear && year < currentYear).sort().reverse();
  const pupilList = students.map((pupil) => ({ id: pupil.id, name: nameOf(pupil), admissionNo: pupil.admissionNo, classId: pupil.classId }));
  const repeating = pupilList.filter((pupil) => decisions[pupil.id]?.action === "REPEAT").map((pupil) => ({ ...pupil, className: classNames[decisions[pupil.id].destinationClassId] ?? "no class chosen", reason: decisions[pupil.id].reason }));
  const movedList = moved.map((pupil) => ({ id: pupil.studentId, name: pupil.name, admissionNo: pupil.admissionNo, classId: pupil.fromClassId, className: pupil.className, note: `now in ${pupil.className}`, repeating: pupil.repeating }));

  const from = planning || !done ? currentYear : completed.sourceYear;
  const to = planning || !done ? nextYear : currentYear;
  const steps = rolloverSteps({ from, to, terms, finished, moved: done && !planning, previewing: Boolean(op) });
  const now = steps.find((step) => step.state === "now");
  const can = { prepare: planning || done, choose: planning && ready, preview: planning && Boolean(op), terms: terms.length > 0, finish: pastYears.length > 0 };
  const counts = tally(students, choices, decisions);
  const next = {
    prepare: `Enter the ${to} term dates`, choose: "Check where each class goes", preview: "Check the names and move the pupils",
    terms: `Open Term 1 ${to}`, finish: `Close and finish ${from}, when all its work is complete`,
  }[now?.key];

  const preview = () => act(async () => {
    const plan = {
      sourceYear: currentYear, destinationYear: nextYear,
      classes: Object.entries(choices).filter(([, choice]) => choice.action && (choice.action !== "PROMOTE" || choice.destinationClassId)).map(([id, choice]) => ({ sourceClassId: Number(id), ...choice })),
      decisions: Object.entries(decisions).map(([id, decision]) => ({ studentId: Number(id), ...decision })),
    };
    setOp(null);
    setOp((await api.post(`${BASE}/preview`, { commandId: newId(), plan })).data);
    goTo("preview");
  });
  const confirm = (confirmation) => act(async () => {
    const { data } = await api.post(`${BASE}/${op.id}/execute`, { previewHash: op.previewHash, confirmation, acknowledged: { moving: op.preview.moving, graduating: op.preview.counts.GRADUATE, held: op.preview.counts.HOLD } });
    draft.current.saved = null; // the plan is carried out, so nothing more is saved for this year
    setSaving(""); setStartNext(false); setOp(null);
    goTo("top");
    return `Done. ${data.result.moving} pupils changed. Held: ${data.result.counts.HOLD}. ${data.sourceYear} records were not changed. Open Term 1 ${data.destinationYear} when you are ready.`;
  }, true);
  const printMoved = () => printLists({
    title: `Class lists for ${currentYear}`,
    note: `Made on ${moment(new Date())}. Pupils who came from ${completed.sourceYear}. Keep this list private.`,
    groups: classes.map((room) => ({ name: room.name, columns: ["Admission number", `Class in ${completed.sourceYear}`], rows: moved.filter((pupil) => pupil.classId === room.id).map((pupil) => [pupil.name, pupil.admissionNo, pupil.fromClassName]) })).filter((group) => group.rows.length),
  });

  const shared = { classes, busy, act };
  const records = (
    <>
      {graduates.length > 0 && <Graduates graduates={graduates} correctYear={done ? completed.sourceYear : null} year={currentYear} {...shared} />}
      {leavers.length > 0 && <Graduates left graduates={leavers} correctYear={done ? completed.sourceYear : null} year={currentYear} {...shared} />}
      {pastYears.length > 0 && <FinishYears years={pastYears} finished={finished} busy={busy} act={act} />}
      {history.length > 0 && <EarlierMoves history={history} />}
    </>
  );

  return (
    <div id="top" className="mx-auto max-w-6xl scroll-mt-20 space-y-4 text-slate-900">
      <header className="overflow-hidden rounded-2xl bg-gradient-to-br from-blue-700 to-blue-900 p-4 text-white shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-sm font-medium text-blue-100">Academic Year Rollover</h1>
            <p className="mt-1 flex items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">{from ?? "No year yet"}{to && <><ArrowRight className="h-7 w-7 text-blue-300" aria-label="to" />{to}</>}</p>
            <p className="mt-2 max-w-xl text-sm text-blue-100">The school is working in {currentYear ?? "no year yet"}. Marks, registers and report cards of earlier years always stay where they are.</p>
          </div>
          {to && next && <button type="button" onClick={() => goTo(now.key)} className="flex w-full items-center justify-between gap-4 rounded-xl bg-white px-4 py-3 text-left text-blue-900 shadow-sm transition hover:bg-blue-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/40 sm:w-auto sm:max-w-xs">
            <span><span className="block text-xs font-medium text-blue-700">Your next step</span><span className="block text-sm font-semibold">{next}</span></span><ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" /></button>}
        </div>
        {to && <div className="mt-5 border-t border-white/15 pt-4"><Steps steps={steps} can={can} onPick={goTo} /></div>}
      </header>

      <div className="sticky top-2 z-20" role={message.bad ? "alert" : "status"}>
        {busy && <p className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-800 shadow-md"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Working</p>}
        {!busy && message.text && <div className="rounded-xl bg-white shadow-md"><Note tone={message.bad ? "rose" : "emerald"} action={<button type="button" aria-label="Hide this message" className="rounded p-0.5 hover:bg-black/5" onClick={() => setMessage({ text: "", bad: false })}><X className="h-4 w-4" aria-hidden="true" /></button>}><p className="font-medium">{message.text}</p></Note></div>}
      </div>

      {done && !planning ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard icon={Users} label={`Moved into ${currentYear}`} value={moved.length} />
          <StatCard icon={Repeat} tone="amber" label="Repeating" value={movedList.filter((pupil) => pupil.repeating).length} />
          <StatCard icon={GraduationCap} tone="emerald" label={`Graduated in ${completed.sourceYear}`} value={graduates.filter((pupil) => pupil.year === completed.sourceYear).length} />
          <StatCard icon={Hand} tone={held.length ? "amber" : "slate"} label="Waiting for a class" value={held.length} />
        </div>
      ) : !op && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard icon={Users} tone="slate" label={`Pupils in ${currentYear ?? "school"}`} value={students.length} />
          <StatCard icon={ArrowRight} label="Will move up" value={counts.PROMOTE} />
          <StatCard icon={Repeat} tone="amber" label="Will repeat" value={counts.REPEAT} />
          <StatCard icon={GraduationCap} tone="emerald" label="Will graduate" value={counts.GRADUATE} />
          <StatCard icon={Hand} tone={counts.HOLD ? "amber" : "slate"} label="Held or leaving" value={counts.HOLD + counts.LEAVE} />
        </div>
      )}

      {done && <HeldPupils key={held.length} held={held} year={currentYear} {...shared} />}
      {done && !planning && <Terms terms={terms} currentYear={currentYear} busy={busy} act={act} />}
      {done && moved.length > 0 && <Repeaters folds title="Change a pupil to repeating" intro={`Everyone has moved into ${currentYear}. If you learn that a pupil is repeating, tick them under the class they were in during ${completed.sourceYear}. Their ${completed.sourceYear} records do not change.`}
        pupils={movedList} marked={movedList.filter((pupil) => pupil.repeating)} classes={classes} busy={busy} button="Change to repeating"
        onSave={(chosen, reason, clear) => { if (window.confirm(`Put ${chosen.map((pupil) => pupil.name).join(", ")} back in the class of ${completed.sourceYear}?`)) act(async () => {
          const { data } = await api.post(`${BASE}/repeat`, { studentIds: chosen.map((pupil) => pupil.id), reason });
          clear();
          return `${plural(data.changed, "pupil")} changed to repeating in ${data.academicYear}.`;
        }, true); }} />}
      {done && <PrepareYear key={`later-${currentYear}`} later year={currentYear} terms={terms} busy={busy} act={act} />}
      {done && !planning && <Note tone="slate" title="Other corrections"
        action={moved.length > 0 && <button type="button" className={quiet} onClick={printMoved}><Printer className="h-4 w-4" aria-hidden="true" />Print the {currentYear} class lists</button>}>
        <p>To move one pupil to another class, use Edit on the Students page. If a pupil has left since the move, archive them there. Their records are kept.</p></Note>}

      {planning && <PrepareYear key={nextYear} year={nextYear} terms={terms} busy={busy} act={act} />}
      {planning && ready && <>
        <ClassChoices {...{ classes, choices, decisions, students, currentYear, nextYear, busy }} onChoose={(id, choice) => changed(() => setChoices((current) => ({ ...current, [id]: choice })))} />
        <Repeaters title="Pupils who repeat" intro="Tick the pupils who stay in the same class. Everyone else moves up." pupils={pupilList} marked={repeating} classes={classes} busy={busy} button="Mark as repeating"
          onSave={(chosen, reason, clear) => { changed(() => setDecisions((current) => ({ ...current, ...Object.fromEntries(chosen.map((pupil) => [pupil.id, { action: "REPEAT", destinationClassId: pupil.classId, reason }])) }))); clear(); }}
          onRemove={(id) => decide(id, null)} />
        <OtherDecisions {...{ students, decisions, classes, filter, setFilter, busy }} onDecide={decide} />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
          <div className="min-w-0 flex-1 text-sm"><p className="font-semibold">Ready to look at the result?</p><p className="text-slate-600">The preview shows every pupil and moves nobody.</p>
            <p role="status" className={saving.includes("NOT saved") ? "font-medium text-rose-700" : "text-slate-600"}>{saving}</p></div>
          <button type="button" className={primary} disabled={busy} onClick={preview}>Show the preview<ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      </>}
      {planning && op && <Preview key={op.id} op={op} classes={classes} busy={busy} onConfirm={confirm} onDecide={(row) => { setFilter({ classId: "", text: "" }); decide(row.studentId, { action: "PROMOTE", destinationClassId: choices[row.sourceClassId]?.destinationClassId ?? null, reason: "" }); goTo("others"); }} />}
      {!(done && !planning) && terms.length > 0 && <Terms folds terms={terms} currentYear={currentYear} busy={busy} act={act} />}
      {records}
      {nextYear && !planning && <button type="button" className={quiet} onClick={() => setStartNext(true)}>Start preparing {nextYear}</button>}
    </div>
  );
}
