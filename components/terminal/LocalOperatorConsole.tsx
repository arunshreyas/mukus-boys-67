import { useState } from "react";

interface Workstation {
  id: string;
  code: string;
  operationalStatus: string;
  candidate: { id: string; fullName: string; rollNumber: string; attendanceStatus: string; attemptStatus: string | null } | null;
}

interface Dashboard {
  health: { examName: string; centreCode: string; unlocked: boolean; submittedAttempts: number; syncStatus?: string | null };
  workstations: Workstation[];
}

export function LocalOperatorConsole({ basePath = "" }: { basePath?: string }) {
  const [credential, setCredential] = useState("");
  const [releaseToken, setReleaseToken] = useState("");
  const [channel, setChannel] = useState("OFFLINE_SMS_COMPACT");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [message, setMessage] = useState("");

  async function request(action: string, body?: Record<string, unknown>) {
    const response = await fetch(`${basePath}/local/operator/${action}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message ?? "Centre runtime request failed");
    return result;
  }

  async function run(action: string, body?: Record<string, unknown>) {
    setMessage("");
    try {
      const result = await request(action, body);
      if (action === "export-sync") {
        const url = URL.createObjectURL(new Blob([JSON.stringify(result)], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `${result.batchId}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
        setMessage("Sync batch exported. Upload it from the central centre portal when connected.");
        return;
      }
      setDashboard(action === "status" ? result : await request("status"));
      if (action === "unlock") setReleaseToken("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Centre runtime unavailable");
    }
  }

  const control = "rounded border border-zinc-700 bg-zinc-900 px-3 py-2";
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6">
      <h1 className="text-2xl font-semibold">Centre operator console</h1>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void run("status"); }}>
        <label className="grid gap-1">Local operator credential
          <input className={control} type="password" value={credential} autoComplete="off"
            onChange={(event) => { setCredential(event.target.value); setDashboard(null); }} required />
        </label>
        <button className={control}>Refresh status</button>
      </form>
      {message && <p role="status">{message}</p>}
      {dashboard && (
        <>
          <h2 className="text-lg">{dashboard.health.centreCode} · {dashboard.health.examName}</h2>
          <p>{dashboard.health.unlocked ? "Paper unlocked" : "Paper awaiting release"} · {dashboard.health.submittedAttempts} submissions</p>
          <p>Synchronisation {dashboard.health.syncStatus ?? "awaiting exam completion"}</p>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            void run("unlock", { compactPayload: releaseToken, channel });
          }}>
            <label className="grid gap-1">Release channel
              <select className={control} value={channel} onChange={(event) => setChannel(event.target.value)}>
                <option value="OFFLINE_SMS_COMPACT">Alternate channel</option>
                <option value="ONLINE_API">Authenticated central API</option>
              </select>
            </label>
            <label className="grid gap-1">Compact release token
              <input className={control} type="password" autoComplete="off" value={releaseToken}
                onChange={(event) => setReleaseToken(event.target.value)} required />
            </label>
            <button className={control}>Unlock paper</button>
          </form>
          <button className={control} onClick={() => void run("export-sync")}>Export sync batch</button>
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead><tr><th scope="col">Workstation</th><th scope="col">Status</th><th scope="col">Candidate</th><th scope="col">Attendance</th><th scope="col">Seat reassignment</th></tr></thead>
              <tbody>{dashboard.workstations.map((station) => (
                <tr key={station.id} className="border-t border-zinc-800">
                  <td className="py-2">{station.code}</td><td>{station.operationalStatus}</td>
                  <td>{station.candidate ? `${station.candidate.fullName} · ${station.candidate.rollNumber}` : "Unassigned"}</td>
                  <td>{station.candidate && <button className={control}
                    disabled={station.candidate.attendanceStatus === "PRESENT"}
                    onClick={() => void run("confirm", { candidateId: station.candidate?.id, attendanceStatus: "PRESENT" })}>
                    {station.candidate.attendanceStatus === "PRESENT" ? "Confirmed" : "Confirm identity and attendance"}
                  </button>}</td>
                  <td>{station.candidate && !station.candidate.attemptStatus && (
                    <form className="flex flex-wrap gap-2" onSubmit={(event) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      void run("reassign", {
                        candidateId: station.candidate?.id,
                        workstationId: form.get("workstation"),
                        reason: form.get("reason"),
                      });
                    }}>
                      <select name="workstation" aria-label={`New workstation for ${station.candidate.rollNumber}`} className={control} required>
                        <option value="">Choose vacant seat</option>
                        {dashboard.workstations.filter((vacant) => !vacant.candidate).map((vacant) =>
                          <option key={vacant.id} value={vacant.id}>{vacant.code}</option>
                        )}
                      </select>
                      <input name="reason" className={control} aria-label="Reason for reassignment"
                        placeholder="Reason" minLength={5} maxLength={300} required />
                      <button className={control}>Reassign</button>
                    </form>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
