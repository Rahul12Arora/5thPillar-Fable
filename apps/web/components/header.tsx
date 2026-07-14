'use client';

import Link from 'next/link';
import { useAuth } from '../lib/auth';

export function Header() {
  const { user, loading, logout } = useAuth();
  return (
    <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/" className="flex items-baseline gap-2 font-bold">
          <span className="text-emerald-700">Fifth Pillar</span>
          <span className="hidden text-xs font-normal text-neutral-400 sm:inline">of Democracy</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <Link href="/issues" className="rounded px-3 py-1.5 hover:bg-neutral-100">
            Issues
          </Link>
          <Link href="/how-it-works" className="hidden rounded px-3 py-1.5 hover:bg-neutral-100 sm:inline">
            How it works
          </Link>
          <Link
            href="/report"
            className="ml-1 rounded-md bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800"
          >
            Raise an issue
          </Link>
          {!loading &&
            (user ? (
              <div className="ml-2 flex items-center gap-2">
                <Link
                  href="/me"
                  className="rounded-full bg-neutral-100 px-3 py-1.5 text-xs font-medium hover:bg-neutral-200"
                  title="Your dashboard"
                >
                  {user.handle}
                </Link>
                <button onClick={() => void logout()} className="text-xs text-neutral-500 hover:text-neutral-800">
                  Log out
                </button>
              </div>
            ) : (
              <Link href="/onboarding" className="ml-2 rounded px-3 py-1.5 text-emerald-700 hover:bg-emerald-50">
                Join
              </Link>
            ))}
        </nav>
      </div>
    </header>
  );
}
