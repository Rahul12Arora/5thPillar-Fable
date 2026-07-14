'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ApiError, getToken } from '../../lib/client-api';
import type { CategoryDto, IssueDto } from '../../lib/types';
import { LocationPicker, type PickedLocation } from '../../components/location-picker';

type Step = 'category' | 'details' | 'location' | 'evidence' | 'submit';
const STEPS: Step[] = ['category', 'details', 'location', 'evidence', 'submit'];

interface DuplicateDto {
  id: string;
  title: string;
  slug: string;
  scope: string;
  status: string;
  confirmations: number;
  distanceMeters: number | null;
}

interface UploadedMedia {
  id: string;
  name: string;
}

/** §9 report wizard. The optional-location step is a first-class choice. */
export default function ReportPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('category');
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState<PickedLocation | null>(null);
  const [locationDecided, setLocationDecided] = useState(false);
  const [authority, setAuthority] = useState('');
  const [uploads, setUploads] = useState<UploadedMedia[]>([]);
  const [uploading, setUploading] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loggedIn = typeof window !== 'undefined' && Boolean(getToken());

  useEffect(() => {
    void api<{ categories: CategoryDto[] }>('/categories').then((r) => setCategories(r.categories)).catch(() => undefined);
  }, []);

  async function uploadFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const presign = await api<{ key: string; url: string }>('/media/presign', {
        method: 'POST',
        body: { mime: file.type, bytes: file.size },
      });
      const put = await fetch(presign.url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!put.ok) throw new Error('upload failed');
      const complete = await api<{ media: { id: string } }>('/media/complete', {
        method: 'POST',
        body: { s3Key: presign.key },
      });
      setUploads((prev) => [...prev, { id: complete.media.id, name: file.name }]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed — check the file type and size');
    } finally {
      setUploading(false);
    }
  }

  async function submit(force = false) {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        title,
        description,
        categoryId,
        ...(uploads.length ? { mediaIds: uploads.map((u) => u.id) } : {}),
        ...(authority.trim() ? { accountableAuthority: authority.trim() } : {}),
      };
      if (location) {
        body.location =
          location.lat !== undefined
            ? { lat: location.lat, lng: location.lng }
            : { geoUnitId: location.geoUnitId };
      }
      const res = await api<{ issue?: IssueDto; duplicates?: DuplicateDto[] }>(
        `/issues${force ? '?force=true' : ''}`,
        { method: 'POST', body },
      );
      if (res.duplicates) {
        setDuplicates(res.duplicates);
        return;
      }
      router.push(`/issues/${res.issue!.slug}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the issue');
    } finally {
      setBusy(false);
    }
  }

  async function joinInstead(issue: DuplicateDto) {
    setBusy(true);
    try {
      await api(`/issues/${issue.id}/confirm`, { method: 'POST', body: { note: description.slice(0, 500) } }).catch(
        () => undefined, // already confirmed etc. — still take them there
      );
      router.push(`/issues/${issue.slug}`);
    } finally {
      setBusy(false);
    }
  }

  if (!loggedIn) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">Raise an issue</h1>
        <p className="mt-3 text-neutral-600">You need a verified account first — it takes under two minutes.</p>
        <Link href="/onboarding" className="mt-6 inline-block rounded-md bg-emerald-700 px-6 py-3 font-semibold text-white">
          Join with your phone number
        </Link>
      </main>
    );
  }

  const stepIndex = STEPS.indexOf(step);

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <h1 className="text-2xl font-bold">Raise an issue</h1>
      <div className="mt-3 flex gap-1">
        {STEPS.map((s, i) => (
          <div key={s} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-emerald-600' : 'bg-neutral-200'}`} />
        ))}
      </div>

      <div className="mt-6 rounded-lg border border-neutral-200 bg-white p-5">
        {step === 'category' && (
          <div>
            <h2 className="mb-3 font-semibold">What kind of issue is it?</h2>
            <div className="grid grid-cols-2 gap-2">
              {categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setCategoryId(c.id);
                    setStep('details');
                  }}
                  className={`rounded-md border p-3 text-left text-sm transition ${
                    categoryId === c.id ? 'border-emerald-600 bg-emerald-50' : 'border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 'details' && (
          <div className="space-y-3">
            <h2 className="font-semibold">Describe the issue</h2>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Clear, specific title (min 8 characters)"
              className="w-full rounded-md border border-neutral-300 p-2.5 text-sm"
              maxLength={140}
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is happening, since when, who is affected, what should change? (min 20 characters)"
              rows={6}
              className="w-full rounded-md border border-neutral-300 p-2.5 text-sm"
              maxLength={5000}
            />
            <input
              value={authority}
              onChange={(e) => setAuthority(e.target.value)}
              placeholder="Accountable authority (optional) — e.g. BBMP, Ministry of Road Transport"
              className="w-full rounded-md border border-neutral-300 p-2.5 text-sm"
              maxLength={200}
            />
            <button
              onClick={() => setStep('location')}
              disabled={title.trim().length < 8 || description.trim().length < 20}
              className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}

        {step === 'location' && (
          <div className="space-y-3">
            <h2 className="font-semibold">Tag a location — or don’t</h2>
            <p className="rounded-md bg-sky-50 p-3 text-sm text-sky-900">
              <b>No location? This becomes a national issue</b> that every verified citizen in the country can
              vote on. A location narrows it to the people who live there — both are equally valid.
            </p>
            {location ? (
              <div className="flex items-center justify-between rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm">
                <span>📍 {location.label}</span>
                <button onClick={() => setLocation(null)} className="text-xs text-neutral-500 underline">
                  remove
                </button>
              </div>
            ) : (
              <LocationPicker
                onPick={(loc) => {
                  setLocation(loc);
                  setLocationDecided(true);
                }}
                onSkip={() => {
                  setLocation(null);
                  setLocationDecided(true);
                  setStep('evidence');
                }}
              />
            )}
            {(location || locationDecided) && (
              <button
                onClick={() => setStep('evidence')}
                className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white"
              >
                Next
              </button>
            )}
          </div>
        )}

        {step === 'evidence' && (
          <div className="space-y-3">
            <h2 className="font-semibold">Add evidence (optional)</h2>
            <p className="text-sm text-neutral-500">
              Photos or short videos strengthen your report. Location metadata is checked against the tagged
              area, then stripped before anything is shown publicly.
            </p>
            <label className="block cursor-pointer rounded-md border-2 border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 hover:border-emerald-400">
              {uploading ? 'Uploading…' : '📷 Tap to add a photo or video'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadFile(file);
                  e.target.value = '';
                }}
              />
            </label>
            {uploads.length > 0 && (
              <ul className="space-y-1 text-sm text-neutral-600">
                {uploads.map((u) => (
                  <li key={u.id}>✓ {u.name}</li>
                ))}
              </ul>
            )}
            <button
              onClick={() => setStep('submit')}
              className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white"
            >
              Review & submit
            </button>
          </div>
        )}

        {step === 'submit' && !duplicates && (
          <div className="space-y-3">
            <h2 className="font-semibold">Review</h2>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-neutral-400">Title</dt>
                <dd className="font-medium">{title}</dd>
              </div>
              <div>
                <dt className="text-neutral-400">Scope</dt>
                <dd>{location ? `📍 ${location.label}` : '🇮🇳 National — open to every verified citizen'}</dd>
              </div>
              <div>
                <dt className="text-neutral-400">Evidence</dt>
                <dd>{uploads.length ? `${uploads.length} file(s)` : 'None'}</dd>
              </div>
            </dl>
            <button
              onClick={() => void submit()}
              disabled={busy}
              className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? 'Checking for duplicates…' : 'Submit issue'}
            </button>
          </div>
        )}

        {duplicates && (
          <div className="space-y-3">
            <h2 className="font-semibold">Looks like this may already exist</h2>
            <p className="text-sm text-neutral-500">
              Joining an existing issue makes it stronger — a hundred voices on one issue beat ten issues with
              ten voices.
            </p>
            {duplicates.map((d) => (
              <div key={d.id} className="rounded-md border border-neutral-200 p-3">
                <Link href={`/issues/${d.slug}`} className="text-sm font-medium text-emerald-700 hover:underline">
                  {d.title}
                </Link>
                <p className="mt-0.5 text-xs text-neutral-500">
                  {d.confirmations} confirmations · {d.status}
                  {d.distanceMeters !== null && ` · ${d.distanceMeters} m away`}
                </p>
                <button
                  onClick={() => void joinInstead(d)}
                  disabled={busy}
                  className="mt-2 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Join this issue instead
                </button>
              </div>
            ))}
            <button
              onClick={() => void submit(true)}
              disabled={busy}
              className="w-full rounded-md border border-neutral-300 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
            >
              Mine is different — create anyway
            </button>
          </div>
        )}

        {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
      </div>
    </main>
  );
}
