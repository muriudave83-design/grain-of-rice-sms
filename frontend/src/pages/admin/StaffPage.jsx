import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../services/apiClient";
import PrivateLink from "../../components/PrivateLink";
import { formatDate } from "../../utils/adminDisplay";

const WORDS = {
  TEACHER: { title: "Teachers", one: "teacher", add: "/admin/users/teacher" },
  ADMIN: { title: "Administrators", one: "administrator", add: "/admin/users/admin" },
};
const problem = (error, fallback) => error?.response?.data?.message || fallback;

/** Teachers and administrators: add, edit, archive, and make a private password link. */
export default function StaffPage({ role }) {
  const words = WORDS[role];
  const [people, setPeople] = useState(null);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(null);
  const [link, setLink] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.get("/admin/users", { params: { role } })
    .then(({ data }) => setPeople(data.filter((person) => person.role === role)))
    .catch(() => setError("The list could not be loaded. Reload the page.")), [role]);
  useEffect(() => { load(); }, [load]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (form.id) await api.patch(`/admin/users/${form.id}`, { name: form.name, email: form.email });
      else setLink((await api.post(words.add, { name: form.name, email: form.email })).data);
      setForm(null);
      await load();
    } catch (failure) {
      setError(problem(failure, "This could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const change = async (person, action) => {
    const question = action === "archive"
      ? `Archive ${person.name}?\n\nThey will no longer be able to sign in. Their records are kept, and you can restore them.`
      : `Restore ${person.name}? They will be able to sign in again.`;
    if (!window.confirm(question)) return;
    try {
      await api.patch(`/admin/users/${person.id}/${action}`);
      await load();
    } catch (failure) {
      window.alert(problem(failure, "Nothing was changed."));
    }
  };

  const newPassword = async (person) => {
    if (!window.confirm(`Make a private link so ${person.name} can choose a new password?\n\nTheir present password keeps working until they use the link.`)) return;
    try {
      const { data } = await api.patch(`/admin/users/${person.id}/reset-password`);
      setLink({ name: person.name, email: person.email, ...data });
      window.scrollTo(0, 0);
    } catch (failure) {
      window.alert(problem(failure, "The link could not be made."));
    }
  };

  const query = search.trim().toLowerCase();
  // Teachers who left are on the Archived page. That page has no list of administrators, so they stay here.
  const kept = (people || []).filter((person) => role === "ADMIN" || !person.isArchived);
  const shown = kept.filter((person) => `${person.name} ${person.email}`.toLowerCase().includes(query));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{words.title}</h1>
        <button type="button" className="btn btn-main" onClick={() => { setError(""); setForm({ name: "", email: "" }); }}>+ Add {words.one}</button>
      </div>

      <PrivateLink link={link} onClose={() => setLink(null)} />
      {error && !form && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}

      <input type="search" aria-label={`Search ${words.title.toLowerCase()}`} placeholder="Search by name or email" value={search} onChange={(event) => setSearch(event.target.value)} className="field mb-4 max-w-md" />

      <div className="rounded border bg-white">
        <table className="stack-table w-full text-left text-sm">
          <thead className="bg-gray-100"><tr><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Added</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr></thead>
          <tbody>
            {shown.map((person) => (
              <tr key={person.id} className="border-t">
                <td className="stack-title p-3">{person.name}</td>
                <td data-label="Email" className="p-3">{person.email}</td>
                <td data-label="Added" className="p-3">{formatDate(person.createdAt)}</td>
                <td data-label="Status" className={`p-3 ${person.isArchived ? "text-red-600" : person.isActive ? "text-green-700" : "text-slate-500"}`}>{person.isArchived ? "Archived" : person.isActive ? "Active" : "Inactive"}</td>
                <td className="stack-actions p-3">
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-plain" onClick={() => { setError(""); setForm({ id: person.id, name: person.name, email: person.email }); }}>Edit</button>
                    {!person.isArchived && <button type="button" className="btn btn-plain" onClick={() => newPassword(person)}>New password link</button>}
                    {person.isArchived
                      ? <button type="button" className="btn btn-plain" onClick={() => change(person, "restore")}>Restore</button>
                      : <button type="button" className="btn btn-danger" onClick={() => change(person, "archive")}>Archive</button>}
                  </div>
                </td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan="5" className="p-4 text-center text-slate-500">{people ? (query ? "No one matches this search" : "No one here yet") : "Loading…"}</td></tr>}
          </tbody>
        </table>
      </div>
      {role === "TEACHER" && <p className="mt-3 text-sm text-slate-600">Teachers who have left are on the <Link to="/dashboard/admin/archived" className="text-blue-700 underline">Archived page</Link>, where you can restore them.</p>}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <form onSubmit={save} className="max-h-[90vh] w-full max-w-sm space-y-3 overflow-y-auto rounded bg-white p-5 shadow">
            <h2 className="text-lg font-semibold">{form.id ? "Edit" : "Add"} {words.one}</h2>
            <label className="field-label">Full name<input required className="field" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
            <label className="field-label">Email<input required type="email" className="field" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
            {!form.id && <p className="text-sm text-slate-600">After you save, a private link appears. Send it to this person so they can choose their own password.</p>}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-plain" onClick={() => setForm(null)}>Cancel</button>
              <button type="submit" className="btn btn-main" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
