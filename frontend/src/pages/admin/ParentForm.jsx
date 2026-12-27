import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api from "../../services/apiClient";
import PrivateLink from "../../components/PrivateLink";
import { fullName } from "../../utils/adminDisplay";

const LIST = "/dashboard/admin/parents";
const FIELDS = [["name", "Full name"], ["email", "Email"], ["phone", "Phone"], ["relationship", "Relationship, such as mother, father or guardian"], ["address", "Address"], ["city", "City"]];
const EMPTY = { name: "", email: "", phone: "", relationship: "", address: "", city: "", notes: "" };
const problem = (error, fallback) => error?.response?.data?.message || fallback;

/** Adds a parent, or changes one. The same form does both. */
export default function ParentForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [parent, setParent] = useState(null);
  const [signIn, setSignIn] = useState(false);
  const [link, setLink] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await api.get(`/admin/parents/${id}`);
    setForm(Object.fromEntries(Object.keys(EMPTY).map((key) => [key, data[key] || ""])));
    setParent(data);
  }, [id]);
  useEffect(() => { if (id) load().catch(() => setMessage("This parent could not be loaded. Reload the page.")); }, [id, load]);

  const run = async (action, fallback) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(problem(error, fallback));
    } finally {
      setBusy(false);
    }
  };

  const save = (event) => {
    event.preventDefault();
    run(async () => {
      if (id) await api.put(`/admin/parents/${id}`, form);
      else if (signIn) {
        const { data } = await api.post("/admin/users/parent", form);
        setForm(EMPTY);
        setSignIn(false);
        return setLink(data);
      } else await api.post("/admin/parents", form);
      navigate(LIST);
    }, "The parent could not be saved.");
  };

  const makeLink = () => run(async () => {
    const { data } = parent.userId
      ? await api.patch(`/admin/users/${parent.userId}/reset-password`)
      : await api.post(`/admin/parents/${id}/sign-in`, {});
    setLink({ name: parent.name, email: parent.email, ...data });
    await load();
  }, "The link could not be made.");

  const archive = () => {
    if (!window.confirm("Archive this parent?\n\nThey will no longer be able to sign in, and they leave the parent lists. Their details and links to their children are kept, and you can restore them from the Archived page.")) return;
    run(async () => { await api.put(`/admin/parents/${id}/archive`); navigate(LIST); }, "The parent could not be archived.");
  };

  if (id && !parent) return <p>{message || "Loading…"}</p>;

  return (
    <div className="max-w-xl">
      <Link to={LIST} className="text-sm text-blue-700 underline">← Back to Parents</Link>
      <h1 className="my-3 text-xl font-semibold">{id ? `Edit ${parent.name}` : "Add parent"}</h1>
      <PrivateLink link={link} onClose={() => setLink(null)} />

      <form onSubmit={save} className="space-y-3 rounded border bg-white p-4">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="field-label">{label}
            <input type={key === "email" ? "email" : "text"} required={key === "name" || (key === "email" && signIn)} className="field" value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
          </label>
        ))}
        <label className="field-label">Notes (optional)<textarea rows={3} className="field" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
        {!id && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-1" checked={signIn} onChange={(event) => setSignIn(event.target.checked)} />
            Let this parent sign in. Their email is needed, and a private link appears after you save.
          </label>
        )}
        {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn btn-main" disabled={busy}>{busy ? "Saving…" : id ? "Save changes" : "Save parent"}</button>
          {id && <button type="button" className="btn btn-danger" disabled={busy} onClick={archive}>Archive</button>}
        </div>
      </form>

      {id && (
        <>
          <section className="mt-4 rounded border bg-white p-4">
            <h2 className="font-semibold">Signing in</h2>
            <p className="mb-3 mt-1 text-sm text-slate-600">
              {parent.userId
                ? "This parent can sign in. If they forgot their password, make a private link so they can choose a new one."
                : "This parent cannot sign in yet. Save their email address first, then make a private link so they can choose a password."}
            </p>
            <button type="button" className="btn btn-plain" disabled={busy || (!parent.userId && !parent.email)} onClick={makeLink}>{parent.userId ? "New password link" : "Let this parent sign in"}</button>
          </section>
          <section className="mt-4 rounded border bg-white p-4">
            <h2 className="font-semibold">Children</h2>
            <ul className="mt-1 space-y-1 text-sm">
              {parent.students.map(({ student }) => <li key={student.id}><Link className="text-blue-700 underline" to={student.isArchived ? `/dashboard/admin/archived/students/${student.id}` : `/dashboard/admin/students/${student.id}`}>{fullName(student)}</Link></li>)}
            </ul>
            <p className="mt-1 text-sm text-slate-600">{parent.students.length ? "" : "No children linked. "}To link a child, open the pupil and tick this parent.</p>
          </section>
        </>
      )}
    </div>
  );
}
