import { useState } from "react";
import { ArrowRight, CalendarDays, CircleCheck, GraduationCap, Hand, LogOut, Printer, Repeat, Route, Search, UserRoundCheck, Users } from "lucide-react";
import api from "../../../services/apiClient";
import { ACTIONS, NEEDS_CLASS, TERM_NAMES, dateNotes, dayOf, longDate, moment, nameOf, plural, termDates, unusualChoices } from "./plan";
import { printLists } from "./printLists";
import { Badge, StatCard } from "../../../components/admin/ui";
import { field, primary, quiet } from "./styles";
import { ClassSelect, Note, Section, TypedConfirmation } from "./ui";

const BASE = "/admin/academic-rollover";

/** Term dates of a year. `later` is the year the school already works in, where a missing term can still be added. */
export function PrepareYear({ year, terms, later = false, busy, act }) {
  const prepared = terms.filter((term) => term.academicYear === year);
  const inUse = (name) => prepared.some((term) => term.name === name && term.open + term.closed > 0);
  const [dates, setDates] = useState(() => TERM_NAMES.map((name) => {
    const existing = prepared.find((term) => term.name === name);
    return { name, startDate: dayOf(existing?.startDate), endDate: dayOf(existing?.endDate) };
  }));
  const [seen, setSeen] = useState(null);
  const body = { academicYear: year, terms: dates.filter((term) => term.startDate || term.endDate) };
  const change = (name, key, value) => { setSeen(null); setDates(dates.map((term) => (term.name === name ? { ...term, [key]: value } : term))); };
  const missing = TERM_NAMES.filter((name) => !prepared.some((term) => term.name === name));
  const notes = dateNotes(dates, year);
  const known = prepared.map((term) => `${term.name}: ${termDates(term)}`).join(". ");
  const badge = !prepared.length ? null : missing.length ? <Badge tone="amber">No dates yet: {missing.join(", ")}</Badge> : <Badge tone="emerald">All three terms have dates</Badge>;
  return (
    <Section id="prepare" icon={CalendarDays} title={later ? `Term dates of ${year}` : `1. Prepare ${year}`} badge={badge} folds={later || prepared.length > 0}
      intro={prepared.length ? `${known}. Open this part to add a term or to change the dates of a term that is not open yet.` : "Enter the dates of the terms you know. You can add the others later. This makes the terms for every class but does not open them, and no pupil moves."}>
      <div className="grid gap-3 lg:grid-cols-3">
        {dates.map((term) => (
          <fieldset key={term.name} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 p-3" disabled={busy || inUse(term.name)}>
            <legend className="px-1 text-sm font-semibold">{term.name}</legend>
            {[["startDate", "Starts", "starts"], ["endDate", "Ends", "ends"]].map(([key, label, word]) => (
              <label key={key} className="mt-1 block text-xs font-medium text-slate-500">{label}
                <input type="date" aria-label={`${term.name} ${later ? `${year} ` : ""}${word}`} className={`${field} mt-1`} min={`${year}-01-01`} max={`${year}-12-31`} value={term[key]} onChange={(event) => change(term.name, key, event.target.value)} />
                <span className="mt-1 block min-h-4 text-slate-700">{longDate(term[key])}</span>
              </label>
            ))}
            {inUse(term.name) && <p className="text-xs text-slate-500">Already opened, so these dates stay.</p>}
          </fieldset>
        ))}
      </div>
      {notes.length > 0 && <Note tone="amber" title="Look at these dates again">{notes.map((text) => <p key={text}>{text}</p>)}</Note>}
      <button type="button" className={quiet} disabled={busy || !body.terms.length} onClick={() => act(async () => { setSeen((await api.post(`${BASE}/year/preview`, body)).data); })}>Check these dates</button>
      {seen && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm">
          <p>{plural(seen.create.length, "class term")} will be made, {seen.change.length} will have new dates and {seen.unchanged} stay as they are.</p>
          {seen.reminders.map((text) => <Note key={text} tone="amber">Reminder: {text}</Note>)}
          {seen.conflicts.map((text) => <Note key={text} tone="rose" role="alert">{text}</Note>)}
          {seen.conflicts.length === 0 && seen.create.length + seen.change.length > 0 && (
            <TypedConfirmation words={seen.confirmation} label={later ? "Add these dates" : `Prepare ${year}`} busy={busy} onConfirm={(confirmation) => act(async () => {
              const { data } = await api.post(`${BASE}/year/prepare`, { ...body, confirmation });
              setSeen(null);
              return `${year} is prepared: ${data.created} class terms made, ${data.changed} changed. ${later ? "Open each term when it starts." : "Nothing is open yet."}`;
            }, true)} />
          )}
        </div>
      )}
    </Section>
  );
}

export function ClassChoices({ classes, choices, decisions, students, currentYear, nextYear, busy, onChoose }) {
  const notes = unusualChoices(classes, choices);
  const own = (id) => students.filter((pupil) => pupil.classId === id && decisions[pupil.id]).length;
  const columns = "md:grid md:grid-cols-[minmax(0,1.2fr)_1.5rem_minmax(0,1fr)_minmax(0,1.2fr)] md:items-center md:gap-4";
  return (
    <Section id="choose" icon={Route} title="2. Choose where pupils go" intro="Each class starts with the usual next grade. Change any that are wrong. A class left empty is held.">
      <div className={`hidden px-3 text-xs font-medium text-slate-500 ${columns}`}><span>Class in {currentYear}</span><span /><span>Next step</span><span>Class in {nextYear}</span></div>
      <ul className="space-y-2">
        {classes.filter((entry) => entry.pupils > 0).map((entry) => {
          const choice = choices[entry.id] ?? { action: "" };
          return (
            <li key={entry.id} className={`space-y-2 rounded-xl border border-slate-200 p-3 md:space-y-0 ${columns}`}>
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{entry.name}</span><Badge>{plural(entry.pupils, "pupil")}</Badge>{own(entry.id) > 0 && <Badge tone="amber">{own(entry.id)} decided separately</Badge>}</div>
              <ArrowRight className="hidden h-5 w-5 text-slate-300 md:block" aria-hidden="true" />
              <select aria-label={`Next step for ${entry.name}`} className={field} value={choice.action} disabled={busy} onChange={(event) => onChoose(entry.id, { action: event.target.value, destinationClassId: event.target.value === "PROMOTE" ? entry.suggestion.destinationClassId : null })}>
                <option value="">Not chosen</option><option value="PROMOTE">Move up</option><option value="GRADUATE">Graduate</option><option value="HOLD">Hold the class</option>
              </select>
              <div>
                {choice.action === "PROMOTE" && <ClassSelect label={`Next class for ${entry.name}`} value={choice.destinationClassId} classes={classes.filter((item) => item.id !== entry.id)} disabled={busy} onChange={(destinationClassId) => onChoose(entry.id, { ...choice, destinationClassId })} />}
                {choice.action === "GRADUATE" && <Badge tone="emerald"><GraduationCap className="mr-1 h-3.5 w-3.5" aria-hidden="true" />They finish school</Badge>}
                {choice.action === "HOLD" && <Badge tone="amber">Nobody in this class moves</Badge>}
                {entry.suggestion.action === "UNCLEAR" && !choice.action && <p className="text-sm text-amber-800">{entry.suggestion.reason}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {notes.length > 0 && <Note tone="amber" title="Unusual choices. Are these right?">{notes.map((text) => <p key={text}>{text}</p>)}</Note>}
      <p className="text-sm text-slate-500">Everyone in a class moves together, except pupils who repeat or have their own decision below. Add new pupils who join in {nextYear} after the move, so that they start in the right class.</p>
    </Section>
  );
}

/** Tick everyone who repeats and give one reason. Used before the move and, for a repeater found late, after it. */
export function Repeaters({ title, intro, folds, pupils, classes, marked, busy, button: label, onSave, onRemove }) {
  const [classId, setClassId] = useState("");
  const [ticked, setTicked] = useState([]);
  const [reason, setReason] = useState("");
  const free = pupils.filter((pupil) => !marked.some((entry) => entry.id === pupil.id));
  const chosen = free.filter((pupil) => ticked.includes(pupil.id));
  const listed = free.filter((pupil) => pupil.classId === Number(classId));
  return (
    <Section icon={Repeat} tone="amber" title={title} intro={intro} folds={folds} badge={<Badge tone={marked.length ? "amber" : "slate"}>Repeating: {marked.length}</Badge>}>
      <label className="block max-w-xs text-sm font-medium text-slate-600">Class they are repeating
        <select className={`${field} mt-1`} value={classId} disabled={busy} onChange={(event) => setClassId(event.target.value)}>
          <option value="">Choose a class</option>
          {classes.filter((entry) => pupils.some((pupil) => pupil.classId === entry.id)).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      {classId && <ul className="grid max-h-80 gap-2 overflow-y-auto p-0.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {listed.map((pupil) => (
          <li key={pupil.id}><label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${ticked.includes(pupil.id) ? "border-blue-400 bg-blue-50" : "border-slate-200 hover:bg-slate-50"}`}><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={ticked.includes(pupil.id)} disabled={busy}
            onChange={(event) => setTicked(event.target.checked ? [...ticked, pupil.id] : ticked.filter((id) => id !== pupil.id))} /><span className="min-w-0"><span className="block font-medium">{pupil.name}</span><span className="block text-xs text-slate-500">{pupil.admissionNo}{pupil.note ? `, ${pupil.note}` : ""}</span></span></label></li>
        ))}
        {!listed.length && <li className="text-slate-500">No other pupil in this class.</li>}
      </ul>}
      {chosen.length > 0 && <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
        <p><span className="font-medium">Ticked:</span> {chosen.map((pupil) => pupil.name).join(", ")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block w-full max-w-sm font-medium text-slate-600">One reason for all of them<input className={`${field} mt-1`} aria-label="Reason for repeating" value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} /></label>
          <button type="button" className={primary} disabled={busy || !reason.trim()} onClick={() => onSave(chosen, reason.trim(), () => { setTicked([]); setReason(""); })}>{label} ({chosen.length})</button>
        </div>
      </div>}
      {marked.length > 0 && <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-sm">{marked.map((pupil) => (
        <li key={pupil.id} className="flex flex-wrap items-center justify-between gap-2 p-3"><span><span className="font-medium">{pupil.name}</span>, {pupil.className}{pupil.reason ? <span className="block text-xs text-slate-500">{pupil.reason}</span> : null}</span>
          {onRemove && <button type="button" className={quiet} disabled={busy} aria-label={`Remove ${pupil.name}`} onClick={() => onRemove(pupil.id)}>Remove</button>}</li>
      ))}</ul>}
    </Section>
  );
}

function PupilDecision({ pupil, decision, classes, className, busy, onChange }) {
  return (
    <li className="grid items-start gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4">
      <div><span className="font-medium">{nameOf(pupil)}</span><span className="block text-xs text-slate-500">{className}, {pupil.admissionNo}</span></div>
      <select aria-label={`Decision for ${nameOf(pupil)}`} className={field} value={decision?.action ?? ""} disabled={busy}
        onChange={(event) => onChange(event.target.value ? { ...decision, action: event.target.value, destinationClassId: event.target.value === "REPEAT" ? pupil.classId : null } : null)}>
        <option value="">Same as the class</option>
        {Object.entries(ACTIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      {NEEDS_CLASS.includes(decision?.action) && <ClassSelect label={`Class for ${nameOf(pupil)}`} value={decision.destinationClassId} classes={classes} disabled={busy} onChange={(destinationClassId) => onChange({ ...decision, destinationClassId })} />}
      {decision && <input aria-label={`Reason for ${nameOf(pupil)}`} placeholder={decision.action === "REPEAT" ? "Reason (needed)" : "Reason"} className={field} value={decision.reason ?? ""} disabled={busy} onChange={(event) => onChange({ ...decision, reason: event.target.value })} />}
    </li>
  );
}

export function OtherDecisions({ students, decisions, classes, filter, setFilter, busy, onDecide }) {
  const names = Object.fromEntries(classes.map((entry) => [entry.id, entry.name]));
  const text = filter.text.trim().toLowerCase();
  const searching = Boolean(text || filter.classId);
  const shown = students.filter((pupil) => searching ? (!filter.classId || pupil.classId === Number(filter.classId)) && (!text || `${nameOf(pupil)} ${pupil.admissionNo}`.toLowerCase().includes(text)) : decisions[pupil.id]);
  return (
    <Section id="others" icon={UserRoundCheck} title="Pupils who need another decision" intro="For a pupil who graduates early, leaves, is held, or goes to an unusual class. Find the pupil first." badge={<Badge>{plural(Object.keys(decisions).length, "pupil")} with their own decision</Badge>}>
      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,20rem)]">
        <label className="text-sm font-medium text-slate-600">Class<select className={`${field} mt-1`} value={filter.classId} onChange={(event) => setFilter({ ...filter, classId: event.target.value })}><option value="">Any class</option>{classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
        <label className="text-sm font-medium text-slate-600">Name or admission number<input type="search" className={`${field} mt-1`} value={filter.text} onChange={(event) => setFilter({ ...filter, text: event.target.value })} /></label>
      </div>
      {shown.length > 0 && <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-sm">{shown.map((pupil) => <PupilDecision key={pupil.id} pupil={pupil} decision={decisions[pupil.id]} classes={classes} className={names[pupil.classId] ?? "No class"} busy={busy} onChange={(decision) => onDecide(pupil.id, decision)} />)}</ul>}
      {searching && !shown.length && <p className="text-sm text-slate-500">No pupil found.</p>}
    </Section>
  );
}

function PupilRows({ rows, year }) {
  return (
    <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white text-sm">
      {rows.map((row) => <li key={row.studentId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
        <span><span className="font-medium">{row.name}</span><span className="text-slate-500">, {row.sourceClassName ?? "no class"}{row.destinationClassName ? ` to ${row.destinationClassName}` : ""}</span>{row.notes.length > 0 && <span className="block text-xs text-slate-500">{row.notes.join(". ")}</span>}</span>
        {row.action !== "PROMOTE" && <Badge tone={row.action === "GRADUATE" ? "emerald" : "amber"}>{{ REPEAT: "Repeating", GRADUATE: "Graduating", LEAVE: "Leaving", HOLD: "Held" }[row.action]}</Badge>}
      </li>)}
      {!rows.length && <li className="px-3 py-2 text-slate-500">No pupil in the {year} preview matches.</li>}
    </ul>
  );
}

const OTHER_GROUPS = [["GRADUATE", "Graduating"], ["REPEAT", "Repeating"], ["LEAVE", "Leaving the school"]];

export function Preview({ op, classes, busy, onConfirm, onDecide }) {
  const { preview } = op;
  const [checked, setChecked] = useState(false);
  const [backup, setBackup] = useState(false);
  const [open, setOpen] = useState(null);
  const [search, setSearch] = useState("");
  const of = (action) => preview.rows.filter((row) => row.action === action);
  const into = (classId) => preview.rows.filter((row) => row.destinationClassId === classId);
  const held = of("HOLD");
  const biggest = Math.max(1, ...preview.destinations.map((entry) => entry.incoming));
  const today = Object.fromEntries(classes.map((entry) => [entry.id, entry.pupils]));
  const empty = classes.filter((entry) => entry.pupils > 0 && !preview.destinations.some((item) => item.classId === entry.id)).map((entry) => entry.name);
  const words = search.trim().toLowerCase();
  const show = (key) => setOpen(open === key ? null : key);
  const namesButton = (key, what) => <button type="button" className={quiet} aria-expanded={open === key} aria-label={`${open === key ? "Hide" : "Show"} names: ${what}`} onClick={() => show(key)}>{open === key ? "Hide names" : "Show names"}</button>;
  const print = () => printLists({
    title: `Class lists for ${op.destinationYear}, to be checked`,
    note: `Made on ${moment(new Date())}. Nobody has moved yet. Keep this list private.`,
    groups: [
      ...preview.destinations.map((entry) => ({ name: `${entry.className} in ${op.destinationYear}`, columns: [`Class in ${op.sourceYear}`, "Note"], rows: into(entry.classId).map((row) => [row.name, row.sourceClassName, row.action === "REPEAT" ? "Repeating" : ""]) })),
      ...[["GRADUATE", "Graduating"], ["LEAVE", "Leaving the school"], ["HOLD", "Held for a decision"]].map(([action, name]) => ({ name, columns: [`Class in ${op.sourceYear}`, "Note"], rows: of(action).map((row) => [row.name, row.sourceClassName, action === "GRADUATE" ? "" : row.reason]) })),
    ].filter((group) => group.rows.length),
  });
  return (
    <Section id="preview" icon={CircleCheck} title="3. Check the preview" intro="Nothing has moved yet." badge={<Badge tone="blue">Preview only</Badge>}>
      <p className="font-medium">{preview.total} pupils: {preview.moving} will change. Held: {preview.counts.HOLD}.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard icon={Users} label="Move up" value={preview.counts.PROMOTE} />
        <StatCard icon={Repeat} tone="amber" label="Repeat" value={preview.counts.REPEAT} />
        <StatCard icon={GraduationCap} tone="emerald" label="Graduate" value={preview.counts.GRADUATE} />
        <StatCard icon={LogOut} tone="slate" label="Leave" value={preview.counts.LEAVE} />
        <StatCard icon={Hand} tone="amber" label="Held" value={preview.counts.HOLD} />
      </div>

      {held.length > 0 && (
        <Note tone="amber" title={`Held for a decision: ${held.length}`}>
          <p>Everyone else can move without them. You can place a held pupil now or after the move. If a pupil is new for {op.destinationYear}, choose Repeat and write &quot;New in {op.destinationYear}&quot; as the reason, so that they start in the same class.</p>
          <ul className="space-y-2 pt-1">{held.map((row) => (
            <li key={row.studentId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 p-2 text-slate-900"><span><span className="font-medium">{row.name}</span>, {row.sourceClassName ?? "no class"}: {row.reason}</span>
              {row.verified ? <button type="button" className={quiet} disabled={busy} onClick={() => onDecide(row)}>Decide now</button> : <span className="text-xs text-slate-500">Place after the move</span>}</li>
          ))}</ul>
        </Note>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 className="font-semibold">Class sizes in {op.destinationYear}</h3>
          <button type="button" className={quiet} onClick={print}><Printer className="h-4 w-4" aria-hidden="true" />Print the lists</button>
        </div>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
          {preview.destinations.map((entry) => (
            <li key={entry.classId} className="space-y-2 p-3" title={`${entry.className}: ${plural(entry.incoming, "pupil")} in ${op.destinationYear}, ${today[entry.classId] ?? 0} in ${op.sourceYear}`}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[9rem_minmax(0,1fr)_11rem_auto]">
                <span className="font-medium">{entry.className}</span>
                <span className="order-last col-span-2 h-2.5 rounded-r bg-slate-100 md:order-none md:col-span-1" aria-hidden="true"><span className="block h-full rounded-r bg-blue-600" style={{ width: `${(entry.incoming / biggest) * 100}%` }} /></span>
                <span className="hidden text-slate-600 md:block">{plural(entry.incoming, "pupil")}, now {today[entry.classId] ?? 0}</span>
                <span className="flex items-center gap-3"><span className="text-slate-600 md:hidden">{plural(entry.incoming, "pupil")}</span>{namesButton(entry.classId, entry.className)}</span>
              </div>
              {open === entry.classId && <PupilRows rows={into(entry.classId)} year={op.destinationYear} />}
            </li>
          ))}
          {OTHER_GROUPS.filter(([action]) => preview.counts[action] > 0).map(([action, label]) => (
            <li key={action} className="space-y-2 bg-slate-50/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3"><span><span className="font-medium">{label}</span>: {plural(preview.counts[action], "pupil")}{action === "REPEAT" ? ", counted in the classes above" : ""}</span>{namesButton(action, label)}</div>
              {open === action && <PupilRows rows={of(action)} year={op.destinationYear} />}
            </li>
          ))}
        </ul>
        {empty.length > 0 && <p className="text-sm text-slate-500">No pupils yet in {op.destinationYear}: {empty.join(", ")}. Add new pupils there after the move.</p>}
        <label className="block max-w-sm text-sm font-medium text-slate-600"><span className="flex items-center gap-1.5"><Search className="h-4 w-4" aria-hidden="true" />Find one pupil in this preview</span>
          <input type="search" className={`${field} mt-1`} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        {words && <PupilRows rows={preview.rows.filter((row) => row.name.toLowerCase().includes(words))} year={op.destinationYear} />}
      </div>

      {preview.reminders.length > 0 && (
        <Note tone="slate" title={`Unfinished work in ${op.sourceYear}`}><p>These are reminders. They do not stop the move, and this work can still be finished afterwards while the {op.sourceYear} term is open.</p>
          <ul className="list-disc space-y-1 pl-5">{preview.reminders.map((text) => <li key={text}>{text}</li>)}</ul></Note>
      )}
      {preview.errors.map((text) => <Note key={text} tone="rose" role="alert">{text}</Note>)}
      {preview.errors.length === 0 && preview.moving > 0 && (
        <div className="space-y-4 rounded-xl border-2 border-blue-200 bg-blue-50/50 p-4">
          <div><h3 className="font-semibold">Move the pupils</h3><p className="text-sm text-slate-600">No button puts everyone back afterwards. Single pupils can still be corrected on this page.</p></div>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} />
            <span>I have checked this: {preview.moving} pupils change, of whom {preview.counts.REPEAT} repeat, {preview.counts.GRADUATE} graduate and {preview.counts.LEAVE} leave. Held: {preview.counts.HOLD}.</span></label>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={backup} disabled={busy} onChange={(event) => setBackup(event.target.checked)} />
            <span>A backup of the school&apos;s records was made today or yesterday. Ask the person who looks after the system if you are not sure.</span></label>
          <TypedConfirmation words={preview.confirmation} label="Move pupils" busy={busy} disabled={!checked || !backup} onConfirm={onConfirm} />
        </div>
      )}
    </Section>
  );
}
