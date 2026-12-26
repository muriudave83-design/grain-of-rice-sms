import { useState } from "react";
import { IconTile } from "../../../components/admin/ui";
import { Check, ChevronDown, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { field, primary } from "./styles";

const ring = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
const TONES = {
  blue: "bg-blue-50 text-blue-700", emerald: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-800",
  rose: "bg-rose-50 text-rose-700", slate: "bg-slate-100 text-slate-600",
};

/** A coloured message. Colour is never the only sign: there is always an icon and words. */
export function Note({ tone = "blue", title, children, action, ...rest }) {
  const Icon = tone === "emerald" ? CircleCheck : tone === "blue" || tone === "slate" ? Info : TriangleAlert;
  const edge = { blue: "border-blue-200", emerald: "border-emerald-200", amber: "border-amber-200", rose: "border-rose-200", slate: "border-slate-200" }[tone];
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-3 text-sm ${edge} ${TONES[tone]}`} {...rest}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">{title && <p className="font-semibold">{title}</p>}{children}</div>
      {action}
    </div>
  );
}

/** One card of the page. With `folds`, it can be closed so that the page stays short. What is inside keeps its state. */
export function Section({ id, icon, tone, title, intro, badge, folds = false, startOpen = false, children }) {
  const [open, setOpen] = useState(startOpen);
  const shown = !folds || open;
  return (
    <section id={id} className="scroll-mt-20 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        {icon && <IconTile icon={icon} tone={tone} />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold sm:text-lg">{folds ? <button type="button" aria-expanded={open} className={`rounded text-left hover:text-blue-700 ${ring}`} onClick={() => setOpen(!open)}>{title}</button> : title}</h2>
            {badge}
          </div>
          {intro && <p className="mt-0.5 text-sm text-slate-500">{intro}</p>}
        </div>
        {folds && <button type="button" tabIndex={-1} aria-hidden="true" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={() => setOpen(!open)}><ChevronDown className={`h-5 w-5 transition ${open ? "rotate-180" : ""}`} /></button>}
      </div>
      <div className={shown ? "mt-4 space-y-4" : "hidden"}>{children}</div>
    </section>
  );
}

/** The button stays off until the exact words are typed. */
export function TypedConfirmation({ words, label, busy, disabled, onConfirm }) {
  const [typed, setTyped] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="block w-full max-w-xs text-sm text-slate-600">Type <strong className="font-semibold text-slate-900">{words}</strong> to confirm
        <input className={`${field} mt-1`} value={typed} autoComplete="off" disabled={busy} onChange={(event) => setTyped(event.target.value)} />
      </label>
      <button type="button" className={primary} disabled={busy || disabled || typed.trim() !== words} onClick={() => onConfirm(typed.trim())}>{label}</button>
    </div>
  );
}

export function ClassSelect({ label, value, classes, disabled, onChange }) {
  return (
    <select aria-label={label} className={field} value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}>
      <option value="">Choose a class</option>
      {classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
    </select>
  );
}

const DOTS = { done: "bg-emerald-400 text-emerald-950", now: "bg-white text-blue-700 ring-4 ring-white/25", later: "bg-white/15 text-blue-100" };
const WORDS = { done: "Done", now: "Now", later: "Later" };

export function Steps({ steps, can, onPick }) {
  return (
    <ol className="grid gap-1 sm:grid-cols-5 sm:gap-2">
      {steps.map((step, index) => (
        <li key={step.key} aria-current={step.state === "now" ? "step" : undefined}>
          <button type="button" disabled={!can[step.key]} onClick={() => onPick(step.key)} className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition enabled:hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex-col sm:items-start sm:gap-2 sm:p-3 ${step.state === "now" ? "bg-white/10" : ""}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${DOTS[step.state]}`}>{step.state === "done" ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}</span>
            <span className="min-w-0"><span className="block text-sm font-semibold text-white">{step.label}</span><span className="block text-xs text-blue-100">{WORDS[step.state]}{step.state === "done" ? "" : `: ${step.hint}`}</span></span>
          </button>
        </li>
      ))}
    </ol>
  );
}
