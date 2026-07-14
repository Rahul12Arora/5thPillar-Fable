'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ApiError, setToken } from '../../lib/client-api';
import { useAuth } from '../../lib/auth';
import type { MeDto } from '../../lib/types';
import { LocationPicker, type PickedLocation } from '../../components/location-picker';

type Step = 'phone' | 'otp' | 'welcome' | 'location' | 'done';

/** §9 onboarding: OTP signup → OPTIONAL location → done. Target < 2 minutes. */
export default function OnboardingPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('+91');
  const [otp, setOtp] = useState('');
  const [me, setMe] = useState<MeDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong — try again');
    } finally {
      setBusy(false);
    }
  }

  const requestOtp = () =>
    run(async () => {
      await api('/auth/otp/request', { method: 'POST', body: { phone } });
      setStep('otp');
    });

  const verifyOtp = () =>
    run(async () => {
      const res = await api<{ accessToken: string; isNewUser: boolean; user: MeDto }>('/auth/otp/verify', {
        method: 'POST',
        body: { phone, otp },
      });
      setToken(res.accessToken);
      setMe(res.user);
      await refresh();
      setStep(res.isNewUser ? 'welcome' : 'done');
    });

  const saveLocation = (loc: PickedLocation) =>
    run(async () => {
      await api('/users/me/location', {
        method: 'POST',
        body: loc.lat !== undefined ? { lat: loc.lat, lng: loc.lng } : { geoUnitId: loc.geoUnitId },
      });
      await refresh();
      setStep('done');
    });

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-bold">Join Fifth Pillar</h1>
      <p className="mt-1 text-sm text-neutral-500">One phone number, one citizen, one vote.</p>

      <div className="mt-8 rounded-lg border border-neutral-200 bg-white p-5">
        {step === 'phone' && (
          <div className="space-y-3">
            <label className="block text-sm font-medium">Your mobile number (+91)</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))}
              placeholder="+919876543210"
              inputMode="tel"
              className="w-full rounded-md border border-neutral-300 p-2.5 font-mono text-sm"
            />
            <button
              onClick={() => void requestOtp()}
              disabled={busy || phone.length < 13}
              className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? 'Sending…' : 'Send verification code'}
            </button>
            <p className="text-xs text-neutral-400">
              Used only to verify you are one real person in India. Never shown to anyone —{' '}
              <Link href="/privacy" className="underline">
                see how
              </Link>
              .
            </p>
          </div>
        )}

        {step === 'otp' && (
          <div className="space-y-3">
            <label className="block text-sm font-medium">Enter the 6-digit code sent to {phone}</label>
            <input
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              inputMode="numeric"
              className="w-full rounded-md border border-neutral-300 p-2.5 text-center font-mono text-lg tracking-[0.5em]"
            />
            <button
              onClick={() => void verifyOtp()}
              disabled={busy || otp.length !== 6}
              className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? 'Verifying…' : 'Verify'}
            </button>
            <p className="text-xs text-neutral-400">
              Dev note: the mock code is printed in the API console (<code>[MOCK SMS]</code>).
            </p>
          </div>
        )}

        {step === 'welcome' && me && (
          <div className="space-y-4 text-center">
            <div className="text-3xl">🎉</div>
            <h2 className="text-lg font-bold">You’re in, {me.handle}</h2>
            <p className="text-sm text-neutral-600">
              You appear publicly as <b>{me.handle}</b>. Your phone number is never shown to anyone.
            </p>
            <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
              You can already vote on every <b>national</b> issue. Adding a location is optional — it lets you
              vote on local issues where you live.
            </p>
            <button
              onClick={() => setStep('location')}
              className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white"
            >
              Continue
            </button>
          </div>
        )}

        {step === 'location' && (
          <div className="space-y-3">
            <h2 className="font-semibold">Set your location (optional)</h2>
            <p className="text-sm text-neutral-500">
              Your declared area unlocks voting on local issues. It can be changed once every 90 days. Skipping
              is a first-class choice — national participation needs no location.
            </p>
            <LocationPicker onPick={(loc) => void saveLocation(loc)} onSkip={() => setStep('done')} skipLabel="Skip for now — stay national" />
          </div>
        )}

        {step === 'done' && (
          <div className="space-y-4 text-center">
            <div className="text-3xl">🗳️</div>
            <h2 className="text-lg font-bold">All set</h2>
            <p className="text-sm text-neutral-600">Explore live issues, confirm the ones you face, and vote.</p>
            <button
              onClick={() => router.push('/issues')}
              className="w-full rounded-md bg-emerald-700 py-2.5 text-sm font-semibold text-white"
            >
              Explore issues
            </button>
          </div>
        )}

        {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
      </div>
    </main>
  );
}
