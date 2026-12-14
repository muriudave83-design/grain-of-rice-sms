// The shared print rules hide the rest of the page but keep its space, which adds blank sheets. Remove the space too.
const PRINT_ONLY_SLIPS = `@media print {
  body:has(.slip-sheet) *:not(:has(.slip-sheet), .slip-sheet, .slip-sheet *) { display: none !important; }
  body:has(.slip-sheet) *:has(.slip-sheet) { display: block !important; min-height: 0 !important; height: auto !important; margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; }
  .slip-sheet { position: static !important; display: grid !important; grid-template-columns: 1fr 1fr; }
}`;

/** Printable sign-in slips. Passwords live only in the page's memory: they are never saved in the browser. */
export default function StudentSlips({ slips, onClose }) {
  if (!slips?.length) return null;
  const address = `${window.location.origin}/login`;

  return (
    <section aria-label="Pupil sign-in slips" className="rounded border-2 border-amber-400 bg-amber-50 p-4 text-slate-900">
      <h2 className="text-lg font-semibold">
        {slips.length === 1 ? "Sign-in slip" : `${slips.length} sign-in slips`}
      </h2>
      <p className="mt-1 text-sm">
        Print these now and give each pupil only their own slip. The passwords are shown once and cannot be looked up later. If a slip is lost, give that pupil a new password.
      </p>
      <div className="my-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => window.print()} className="rounded bg-blue-600 px-4 py-2 text-sm text-white">Print slips</button>
        <button type="button" onClick={onClose} className="rounded border border-slate-400 bg-white px-4 py-2 text-sm">I have printed them, hide</button>
      </div>
      <style>{PRINT_ONLY_SLIPS}</style>
      <div className="print-area slip-sheet grid gap-3 sm:grid-cols-2">
        {slips.map((slip) => (
          <article key={slip.studentId} className="rounded border border-dashed border-slate-500 bg-white p-3 text-sm" style={{ breakInside: "avoid" }}>
            <p className="font-semibold">Grain of Rice Academy: my school records</p>
            <p>{slip.name}{slip.className ? `, ${slip.className}` : ""}</p>
            <p className="mt-2">Sign in at: <span className="break-all">{address}</span></p>
            <p>Admission number: <strong className="font-mono">{slip.admissionNo}</strong></p>
            <p>Password: <strong className="break-all font-mono">{slip.password}</strong></p>
            <p className="mt-2 text-xs">Keep this private. You can change the password after signing in.</p>
          </article>
        ))}
      </div>
    </section>
  );
}
