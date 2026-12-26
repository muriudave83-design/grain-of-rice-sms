import { useState } from "react";
import { DoorOpen, GraduationCap, Hand, History, Lock, LogOut } from "lucide-react";
import api from "../../../services/apiClient";
import { ACTIONS, NEEDS_CLASS, moment, plural, termDates } from "./plan";
import { Badge } from "../../../components/admin/ui";
import { field, quiet } from "./styles";
import { ClassSelect, Note, Section, TypedConfirmation } from "./ui";

const BASE = "/admin/academic-rollover";

export function HeldPupils({ held, year, classes, busy, act }) {
  const [choices, setChoices] = useState({});
  if (!held.length) return <Section icon={Hand} tone="emerald" title="Held pupils" badge={<Badge tone="emerald">None</Badge>}><p className="text-sm text-slate-500">No pupil is waiting for a {year} class.</p></Section>;
  const change = (id, patch) => setChoices({ ...choices, [id]: { ...choices[id], ...patch } });
  return (
    <Section id="held" icon={Hand} tone="amber" title={`Held pupils: ${held.length}`} intro={`These pupils are not in ${year} yet. Their earlier records are safe. Choose what happens and give the reason.`}>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {held.map((pupil) => {
          const choice = { action: "PROMOTE", destinationClassId: pupil.suggestion?.destinationClassId ?? null, reason: "", ...choices[pupil.studentId] };
          const ready = choice.reason.trim() && (!NEEDS_CLASS.includes(choice.action) || choice.destinationClassId);
          return (
            <li key={pupil.studentId} className="grid items-center gap-2 p-3 text-sm sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto]">
              <span><span className="font-medium">{pupil.name}</span><span className="block text-xs text-slate-500">{pupil.class?.name ?? "no class"}, {pupil.admissionNo}</span></span>
              <select aria-label={`Decision for ${pupil.name}`} className={field} value={choice.action} disabled={busy} onChange={(event) => change(pupil.studentId, { action: event.target.value, ...(event.target.value === "REPEAT" ? { destinationClassId: pupil.class?.id ?? null } : {}) })}>
                {Object.entries(ACTIONS).filter(([key]) => key !== "HOLD").map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
              {NEEDS_CLASS.includes(choice.action) ? <ClassSelect label={`Class for ${pupil.name}`} value={choice.destinationClassId} classes={classes} disabled={busy} onChange={(destinationClassId) => change(pupil.studentId, { destinationClassId })} /> : <span className="hidden lg:block" />}
              <input aria-label={`Reason for ${pupil.name}`} placeholder="Reason (needed)" className={field} value={choice.reason} disabled={busy} onChange={(event) => change(pupil.studentId, { reason: event.target.value })} />
              <button type="button" className={quiet} disabled={busy || !ready} onClick={() => {
                if (!window.confirm(`${ACTIONS[choice.action]}: ${pupil.name}${NEEDS_CLASS.includes(choice.action) ? `, ${classes.find((entry) => entry.id === choice.destinationClassId)?.name} in ${year}` : ""}?`)) return;
                act(async () => { await api.post(`${BASE}/place`, { studentId: pupil.studentId, ...choice }); return `${pupil.name} is placed.`; }, true);
              }}>Save</button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

const STATES = [["open", "open", "emerald"], ["prepared", "prepared, not open", "blue"], ["closed", "closed", "slate"]];

export function Terms({ terms, currentYear, folds, busy, act }) {
  const [asked, setAsked] = useState(null);
  const [older, setOlder] = useState(false);
  const recent = (term) => !currentYear || term.academicYear >= String(Number(currentYear) - 1);
  const shown = terms.filter((term) => older || recent(term));
  const first = terms.find((term) => term.prepared > 0 && (!currentYear || term.academicYear === currentYear));
  return (
    <Section id="terms" icon={DoorOpen} title="Open and close terms" folds={folds} intro="Opening lets teachers enter work. Closing makes a term read-only. Unfinished work never stops you from opening the next term.">
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {shown.map((term) => {
          const key = `${term.name} ${term.academicYear}`;
          const body = { academicYear: term.academicYear, name: term.name };
          const early = Boolean(currentYear) && term.academicYear > currentYear;
          const opening = term.prepared > 0 && !early && (term === first || asked?.key === key);
          const send = (open, confirmation) => act(async () => {
            const { data } = await api.post(`${BASE}/term/${open ? "open" : "close"}`, { ...body, confirmation });
            setAsked(null);
            return `${key} is ${open ? "open" : "closed"} for ${data.classes} classes.`;
          }, true);
          return (
            <li key={key} className="space-y-3 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="font-semibold">{key}</p><p className="text-xs text-slate-500">{termDates(term)}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  {STATES.filter(([state]) => term[state]).map(([state, label, tone]) => <Badge key={state} tone={tone}>{term[state]} {term[state] === 1 ? "class" : "classes"} {label}</Badge>)}
                  {term.open > 0 && asked?.key !== key && <button type="button" className={quiet} disabled={busy} onClick={() => act(async () => { setAsked({ key, ...(await api.post(`${BASE}/term/reminders`, body)).data }); })}>Close this term</button>}
                  {term.prepared > 0 && !early && !opening && <button type="button" className={quiet} disabled={busy} onClick={() => setAsked({ key, reminders: [] })}>Open this term</button>}
                </div>
              </div>
              {term.prepared > 0 && early && <p className="text-slate-500">This can be opened after pupils move into {term.academicYear}.</p>}
              {opening && <>
                {first && term !== first && <Note tone="amber">{first.name} {first.academicYear} has not been opened yet. Terms are usually opened in order.</Note>}
                <TypedConfirmation words={`OPEN ${term.name.toUpperCase()} ${term.academicYear}`} label="Open" busy={busy} onConfirm={(words) => send(true, words)} />
              </>}
              {term.open > 0 && asked?.key === key && <>
                {asked.reminders.map((text) => <Note key={text} tone="amber">Reminder: {text}</Note>)}
                <div className="flex flex-wrap items-end gap-3"><TypedConfirmation words={`CLOSE ${term.name.toUpperCase()} ${term.academicYear}`} label="Close" busy={busy} onConfirm={(words) => send(false, words)} />
                  <button type="button" className={quiet} disabled={busy} onClick={() => setAsked(null)}>Keep it open</button></div>
              </>}
            </li>
          );
        })}
      </ul>
      {!older && terms.some((term) => !recent(term)) && <button type="button" className={quiet} onClick={() => setOlder(true)}>Show older years</button>}
    </Section>
  );
}

const NO_YEAR = "Year not recorded";

export function Graduates({ graduates, left = false, correctYear, year, classes, busy, act }) {
  const years = [...new Set(graduates.map((entry) => entry.year ?? NO_YEAR))].sort().reverse();
  const [chosen, setChosen] = useState("");
  const [fixing, setFixing] = useState(null);
  const shownYear = years.includes(chosen) ? chosen : years[0];
  const list = graduates.filter((entry) => (entry.year ?? NO_YEAR) === shownYear);
  return (
    <Section icon={left ? LogOut : GraduationCap} tone={left ? "slate" : "emerald"} title={left ? "Pupils who left" : "Graduates"} folds badge={<Badge tone={left ? "slate" : "emerald"}>{plural(list.length, left ? "leaver" : "graduate")} in {shownYear}</Badge>}
      intro={left ? "Their marks, registers and report cards are kept." : "Graduates keep their account, marks, registers and report cards."}>
      {years.length > 1 && <label className="block max-w-xs text-sm font-medium text-slate-600">Year<select aria-label={left ? "Year they left" : "Graduation year"} className={`${field} mt-1`} value={shownYear} onChange={(event) => { setChosen(event.target.value); setFixing(null); }}>{years.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label>}
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-sm">{list.map((pupil) => (
        <li key={pupil.studentId} className="space-y-3 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><span><span className="font-medium">{pupil.name}</span><span className="block text-xs text-slate-500">{pupil.className ?? "no class"}, {pupil.admissionNo}</span></span>
            {shownYear === correctYear && !pupil.isArchived && fixing?.id !== pupil.studentId && <button type="button" className={quiet} disabled={busy} aria-label={`Correct ${pupil.name}`} onClick={() => setFixing({ id: pupil.studentId, classId: classes.find((entry) => entry.name === pupil.className)?.id ?? null, reason: "" })}>{left ? "Did not leave" : "Did not graduate"}</button>}</div>
          {fixing?.id === pupil.studentId && <div className="grid items-center gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto_auto]">
            <ClassSelect label={`${year} class for ${pupil.name}`} value={fixing.classId} classes={classes} disabled={busy} onChange={(classId) => setFixing({ ...fixing, classId })} />
            <input aria-label={`Reason for correcting ${pupil.name}`} placeholder="Reason (needed)" className={field} value={fixing.reason} disabled={busy} onChange={(event) => setFixing({ ...fixing, reason: event.target.value })} />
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

export function FinishYears({ years, finished, busy, act }) {
  const [seen, setSeen] = useState(null);
  const waiting = years.filter((year) => !finished.some((entry) => entry.academicYear === year));
  return (
    <Section id="finish" icon={Lock} tone="slate" title="Finish a past year" folds badge={waiting.length ? <Badge>Not finished: {waiting.join(", ")}</Badge> : <Badge tone="emerald">All finished</Badge>}
      intro="Do this last, when every mark, register and report card of that year is complete. After it, nobody can change or delete anything in that year. Everyone can still view it. This cannot be undone.">
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
        {years.map((year) => {
          const done = finished.find((entry) => entry.academicYear === year);
          return (
            <li key={year} className="space-y-3 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3"><p><span className="font-semibold">{year}</span>: {done ? `finished on ${moment(done.finishedAt)}, view only` : "can still be changed"}</p>
                {!done && seen?.academicYear !== year && <button type="button" className={quiet} disabled={busy} onClick={() => act(async () => { setSeen((await api.post(`${BASE}/year/finish/preview`, { academicYear: year })).data); })}>Check {year}</button>}</div>
              {!done && seen?.academicYear === year && <>
                {seen.blockers.map((text) => <Note key={text} tone="rose" role="alert">{text}</Note>)}
                {seen.reminders.map((text) => <Note key={text} tone="amber">Reminder: {text}</Note>)}
                {!seen.blockers.length && <TypedConfirmation words={seen.confirmation} label={`Finish ${year} for good`} busy={busy} onConfirm={(confirmation) => act(async () => {
                  await api.post(`${BASE}/year/finish`, { academicYear: year, confirmation, acknowledged: seen.counts });
                  setSeen(null);
                  return `${year} is finished. Its records can be viewed but not changed or deleted.`;
                }, true)} />}
                <button type="button" className={quiet} disabled={busy} onClick={() => setSeen(null)}>Close</button>
              </>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function EarlierMoves({ history }) {
  return (
    <Section icon={History} tone="slate" title="Earlier moves" folds badge={<Badge>{history.length}</Badge>}>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">{history.map((entry) => (
        <li key={entry.id} className="p-3"><p className="font-semibold">{entry.sourceYear} to {entry.destinationYear}</p><p className="text-slate-600">{entry.result?.moving ?? 0} pupils changed, {entry.result?.counts?.HOLD ?? 0} held. Confirmed by {entry.actor?.name ?? "an administrator"} on {moment(entry.completedAt)}.</p></li>
      ))}</ul>
    </Section>
  );
}
