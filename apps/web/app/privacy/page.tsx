import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy & pseudonymity' };

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">Privacy & pseudonymity</h1>
      <p className="mt-2 text-neutral-600">Plain answers about what we hold and what we show.</p>

      <div className="prose prose-neutral mt-8 max-w-none space-y-6 text-sm text-neutral-700">
        <section className="rounded-lg border border-neutral-200 bg-white p-5">
          <h2 className="font-semibold">You are pseudonymous, everywhere, always</h2>
          <p className="mt-1">
            There is no real-name field anywhere on this platform — not in the app, not in our database, not
            in any form. You appear publicly only as an auto-generated pseudonym (like{' '}
            <code>SilentLake_4821</code>) with a generated avatar. You can customise the pseudonym; you cannot
            attach your real name.
          </p>
        </section>
        <section className="rounded-lg border border-neutral-200 bg-white p-5">
          <h2 className="font-semibold">Your phone number is a key, not an identity</h2>
          <p className="mt-1">
            One phone number = one account = one vote. That is the only reason we ask for it. The number is
            stored as a one-way hash plus an encrypted copy that no API can return — not even to
            administrators. It is never displayed to anyone. Disclosure is possible only under a lawful legal
            demand, through a manual, documented procedure.
          </p>
        </section>
        <section className="rounded-lg border border-neutral-200 bg-white p-5">
          <h2 className="font-semibold">Your votes are secret</h2>
          <p className="mt-1">
            No API response, log line, or export ever pairs your account with a vote choice. You alone can see
            your own vote. While a poll is open, even the aggregate distribution is hidden; after it closes,
            only aggregates are published.
          </p>
        </section>
        <section className="rounded-lg border border-neutral-200 bg-white p-5">
          <h2 className="font-semibold">Photos are scrubbed</h2>
          <p className="mt-1">
            Uploaded evidence is re-encoded before serving, which strips all hidden metadata (EXIF). GPS
            coordinates from photos are truncated to ~110&nbsp;m precision before storage and are used only to
            verify the photo matches the issue’s area.
          </p>
        </section>
        <section className="rounded-lg border border-neutral-200 bg-white p-5">
          <h2 className="font-semibold">What is public</h2>
          <p className="mt-1">
            Your pseudonym, generated avatar, credibility level, coarse location name (only if you set one),
            and contribution counts. Nothing else. Your email (optional, for digests), phone, precise
            location, and IP are never public.
          </p>
        </section>
      </div>
    </main>
  );
}
