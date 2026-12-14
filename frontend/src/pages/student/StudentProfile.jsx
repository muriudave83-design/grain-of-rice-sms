import { Link } from "react-router-dom";
import { Frame, Status } from "./StudentPortal";
import { useRead } from "./useRead";

export default function StudentProfile() {
  const state = useRead("/student-portal/overview");
  return (
    <Frame>
      <h2 className="text-xl">My profile</h2>
      <Status state={state} />
      {state.data && (
        <dl className="space-y-2">
          <div><dt className="text-sm text-slate-600">Name</dt><dd>{state.data.name}</dd></div>
          <div><dt className="text-sm text-slate-600">Admission number</dt><dd>{state.data.admissionNo}</dd></div>
          <div><dt className="text-sm text-slate-600">Class</dt><dd>{state.data.class?.name || "Not available"}</dd></div>
        </dl>
      )}
      <p><Link className="text-blue-700 underline" to="/change-password">Change my password</Link></p>
    </Frame>
  );
}
