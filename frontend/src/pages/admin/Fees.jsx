import { useEffect, useState } from "react";
import apiClient from "../../services/apiClient";
import { fullName } from "../../utils/adminDisplay";
import { schoolIsLocked } from "../../utils/schoolLock";

export default function Fees() {
  const [fees, setFees] = useState([]);
  const [students, setStudents] = useState([]);

  const [studentId, setStudentId] = useState("");
  const [amount, setAmount] = useState("");

  const [payingId, setPayingId] = useState(null);
  const [payAmount, setPayAmount] = useState("");

  const [editingId, setEditingId] = useState(null);
  const [editAmount, setEditAmount] = useState("");

  // 🔒 LOCK STATE
  const [isLocked, setIsLocked] = useState(false);

  const fetchLock = async () => {
    try {
      const res = await apiClient.get("/terms");
      setIsLocked(schoolIsLocked(res.data));
    } catch (err) {
      (void ["Failed to fetch lock:",err], console.error("School operation event: Fees.jsx"));
    }
  };

  const fetchData = async () => {
    try {
      const feesRes = await apiClient.get("/fees");
      const studentsRes = await apiClient.get("/students");

      setFees(feesRes.data);
      setStudents(studentsRes.data);
    } catch (err) {
      (void ["Failed to fetch fees data:",err], console.error("School operation event: Fees.jsx"));
    }
  };

  useEffect(() => {
    fetchData();
    fetchLock();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();

    if (isLocked) {
      alert("System locked");
      return;
    }

    if (!studentId || !amount) {
      alert("Fill all fields");
      return;
    }

    try {
      await apiClient.post("/fees", {
        studentId: Number(studentId),
        amount: Number(amount),
      });

      setStudentId("");
      setAmount("");
      alert("Fee created");

      fetchData();
    } catch (err) {
      (void ["Failed to create fee:",err], console.error("School operation event: Fees.jsx"));
      alert(err?.message || "Error creating fee");
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Fees</h1>

      {/* CREATE FEE */}
      <form
        onSubmit={handleCreate}
        className="grid items-end gap-3 sm:flex sm:flex-wrap"
      >
        <label className="field-label">Pupil
        <select
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          className="field sm:w-64"
          disabled={isLocked}
        >
          <option value="">Choose a pupil</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {fullName(s)} ({s.admissionNo})
            </option>
          ))}
        </select>
        </label>

        <label className="field-label">Total fee
        <input
          type="number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="field sm:w-40"
          disabled={isLocked}
        />
        </label>

        {isLocked ? (
          <span className="text-gray-400 px-4 py-2">Locked</span>
        ) : (
          <button className="btn btn-main py-2">
            Add fee
          </button>
        )}
      </form>
            {/* EMPTY STATE */}
      {fees.length === 0 ? (
        <p className="text-gray-500">No fees found</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="stack-table w-full rounded border bg-white">
            <thead className="bg-gray-100">
              <tr>
                <th className="p-2 text-left">Pupil</th>
                <th className="p-2 text-left">Total</th>
                <th className="p-2 text-left">Paid</th>
                <th className="p-2 text-left">Balance</th>
                <th className="p-2 text-left">Actions</th>
              </tr>
            </thead>

            <tbody>
              {fees.map((f) => (
                <tr key={f.id} className="border-t">
                  <td className="stack-title p-2">
                    {fullName(f.student)} ({f.student?.admissionNo})
                  </td>

                  {/* EDITABLE AMOUNT */}
                  <td data-label="Total" className="p-2">
                    {editingId === f.id ? (
                      <input
                        type="number"
                        aria-label="Total fee"
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        className="border p-1 w-20 rounded"
                        disabled={isLocked}
                      />
                    ) : (
                      f.amount
                    )}
                  </td>

                  <td data-label="Paid" className="p-2">{f.paid}</td>

                  <td data-label="Balance" className="p-2 font-medium">
                    {Math.round((f.amount - f.paid) * 100) / 100}
                  </td>

                  <td className="stack-actions p-2">
                    <div className="flex flex-wrap gap-2">
                    {/* EDIT */}
                    {isLocked ? (
                      <span className="text-gray-400">Locked</span>
                    ) : (
                      <button
                        onClick={() => {
                          setEditingId(f.id);
                          setEditAmount(f.amount);
                        }}
                        className="btn btn-plain"
                      >
                        Edit
                      </button>
                    )}

                    {/* SAVE EDIT */}
                    {editingId === f.id && !isLocked && (
                      <button
                        onClick={async () => {
                          try {
                            await apiClient.put(`/fees/${f.id}`, {
                              amount: Number(editAmount),
                            });

                            setEditingId(null);
                            setEditAmount("");
                            fetchData();
                            alert("Updated");
                          } catch (err) {
                            (void ["Update failed:",err], console.error("School operation event: Fees.jsx"));
                            alert(err?.message || "Update failed");
                          }
                        }}
                        className="btn btn-main"
                      >
                        Save
                      </button>
                    )}
                                        {/* PAY */}
                    {isLocked ? null : payingId === f.id ? (
                      <div className="flex gap-2 items-center">
                        <input
                          type="number"
                          aria-label="Amount paid"
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          className="border p-1 w-20 rounded"
                        />
                        <button
                          onClick={async () => {
                            if (!payAmount) return;

                            try {
                              await apiClient.put(`/fees/${f.id}/pay`, {
                                amount: Number(payAmount),
                              });

                              setPayingId(null);
                              setPayAmount("");
                              fetchData();
                              alert("Payment added");
                            } catch (err) {
                              (void ["Payment failed:",err], console.error("School operation event: Fees.jsx"));
                              alert(err?.message || "Payment failed");
                            }
                          }}
                          className="btn btn-main"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setPayingId(f.id)}
                        className="btn btn-plain"
                      >
                        Pay
                      </button>
                    )}

                    {/* DELETE */}
                    {!isLocked && (
                      <button
                        onClick={async () => {
                          if (!confirm("Delete this fee?")) return;

                          try {
                            await apiClient.delete(`/fees/${f.id}`);
                            fetchData();
                            alert("Deleted");
                          } catch (err) {
                            (void ["Delete failed:",err], console.error("School operation event: Fees.jsx"));
                            alert(err?.message || "Delete failed");
                          }
                        }}
                        className="btn btn-danger"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
