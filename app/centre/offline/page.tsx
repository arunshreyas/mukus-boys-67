import Link from "next/link";

export default function OfflineCentrePage() {
  return (
    <main className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Centre LAN release</h1>
      <ol className="list-decimal space-y-3 pl-6 text-zinc-300">
        <li>Export the centre bundle and stage it on the centre server before release.</li>
        <li>Open the operator console at the centre server’s local address using the /operator path.</li>
        <li>At release, apply the GP1 token from the authenticated API or the approved alternate channel.</li>
        <li>Confirm each candidate’s identity and attendance. Candidates use the /terminal path on their assigned workstation.</li>
        <li>Export submissions from the local console and upload the batch when external connectivity returns.</li>
      </ol>
      <Link className="text-blue-400 underline" href="/centre">Return to centre operations</Link>
    </main>
  );
}
