import { useState } from "react";

/** The one-time link a new staff member or parent uses to choose their own password. It lives only in the page's memory. */
export default function PrivateLink({ link, onClose }) {
  const [copied, setCopied] = useState("");
  if (!link) return null;
  const url = window.location.origin + link.activationPath;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("Copied.");
    } catch {
      setCopied("Copying did not work. Select the link and copy it.");
    }
  };

  return (
    <section aria-label="Private sign-in link" className="mb-6 max-w-2xl rounded border-2 border-amber-400 bg-amber-50 p-4 text-sm text-slate-900">
      <h2 className="text-lg font-semibold">Send this private link to {link.name}</h2>
      <p className="mt-1">
        {link.name} opens it to choose a password, then signs in with {link.email}. It works once and stops working at{" "}
        {new Date(link.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. Send it only to {link.name}.
      </p>
      <p className="my-3 break-all rounded border bg-white p-2 font-mono text-xs">{url}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={copy} className="rounded bg-blue-600 px-4 py-2 text-white">Copy link</button>
        <button type="button" onClick={onClose} className="rounded border border-slate-400 bg-white px-4 py-2">I have sent it, hide</button>
        <span role="status">{copied}</span>
      </div>
      <p className="mt-3">If the time runs out, make a new link on the Pupil accounts page, under “Staff and parent sign-in links”.</p>
    </section>
  );
}
