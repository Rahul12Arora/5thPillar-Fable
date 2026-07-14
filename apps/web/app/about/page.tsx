import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'About' };

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">The Fifth Pillar</h1>
      <div className="mt-6 space-y-4 text-neutral-700">
        <p>
          Legislature, executive, judiciary, press — and then everyone else, shouting into the void.
          Complaints get forwarded and forgotten. Outrage trends and evaporates. Nobody can point to a number
          and say: <em>this many verified citizens, in this place, agree this matters this much.</em>
        </p>
        <p>
          Fifth Pillar of Democracy exists to produce exactly that number, and to keep it on the record. Citizens
          report issues at any scale — a single ward’s footpath or a nationwide policy — verify each other’s
          reports, and vote in structured polls with strict, scope-aware quorums. Every step lands on a
          permanent, append-only public timeline.
        </p>
        <p>
          When an issue clears every bar — enough votes, enough verified residents, enough geographic breadth
          for national questions — it becomes <b>Mandated</b>: documented public consensus. A mandate is not a
          law, an order, or a legal instrument. It is something politics has never had to face before: a
          precise, verified, permanent measurement of public will. In later phases, mandated issues will be
          escalated further — including toward public-interest litigation.
        </p>
        <p>
          The platform is fully pseudonymous by design — read{' '}
          <Link href="/privacy" className="font-medium text-emerald-700 hover:underline">
            how we protect identity
          </Link>
          . Participation is free. Contribution means evidence, verification, votes, and discussion.
        </p>
      </div>
    </main>
  );
}
