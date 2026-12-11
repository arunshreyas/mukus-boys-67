import { notFound } from "next/navigation";

const centres = ["CTR-001", "CTR-002"];

export default function DemoCentresPage() {
  if (process.env.NODE_ENV !== "development" || process.env.EXAM_DEMO_SCHEDULE !== "1") notFound();

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-6 sm:p-12">
      <h1 className="text-2xl font-semibold">Demo centre terminals</h1>
      <p className="text-sm text-zinc-400">
        Schedule an exam, import its roster, then run <code>npm run centres:demo -- EXAM_ID</code>.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {centres.map((centre) => (
          <section key={centre} className="space-y-3 rounded-lg border border-zinc-800 p-4">
            <h2 className="font-mono font-semibold">{centre}</h2>
            <a className="block underline" href={`/demo-centres/${centre}/operator`}>Operator console</a>
            <a className="block underline" href={`/demo-centres/${centre}/terminal`}>Student terminal</a>
          </section>
        ))}
      </div>
    </main>
  );
}
