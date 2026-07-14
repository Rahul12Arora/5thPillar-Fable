import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'How it works' };

const STEPS = [
  {
    title: '1 · Report an issue — any scale',
    body: 'Describe the problem. Tag a location to make it a ward, city, or state issue — or skip the location entirely and it becomes a national issue every verified citizen in the country can vote on. No location is ever required.',
  },
  {
    title: '2 · Community verification',
    body: 'Other citizens confirm they face the same problem ("I face this too"). Ten independent confirmations move an issue to Community Verified. Photo and video evidence is checked against the tagged location automatically.',
  },
  {
    title: '3 · Structured polls',
    body: 'Polls measure severity or specific questions. Your individual vote is secret, and the running distribution stays hidden until the poll closes — so early votes cannot herd later ones. While a poll runs, only participation counts are public.',
  },
  {
    title: '4 · Scope-aware quorum',
    body: 'A local poll must reach minimum total votes, minimum verified-resident votes, AND a minimum share of active citizens in the area. A national poll instead requires geographic breadth — votes from many different states — so no single region can speak for the country.',
  },
  {
    title: '5 · Mandate & permanent record',
    body: 'If every quorum bar is met and severity is high enough, the issue becomes Mandated: documented, quantified public consensus. It is not a court order or legal instrument — it is a public record that is very hard to ignore. Every step stays on the issue timeline forever, including official silence ("Day 90: no response recorded").',
  },
];

export default function HowItWorksPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">How it works</h1>
      <p className="mt-2 text-neutral-600">
        Fifth Pillar turns scattered opinion into verified public consensus — with a permanent, public,
        append-only record.
      </p>
      <div className="mt-8 space-y-6">
        {STEPS.map((s) => (
          <section key={s.title} className="rounded-lg border border-neutral-200 bg-white p-5">
            <h2 className="font-semibold text-emerald-800">{s.title}</h2>
            <p className="mt-1 text-sm text-neutral-600">{s.body}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
