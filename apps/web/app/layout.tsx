import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import './globals.css';
import { Providers } from '../components/providers';
import { Header } from '../components/header';

export const metadata: Metadata = {
  title: {
    default: 'Fifth Pillar of Democracy',
    template: '%s · Fifth Pillar',
  },
  description:
    'Verified, quantified public consensus with a permanent public record — from your ward to the whole nation.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-neutral-50 text-neutral-900 antialiased">
        <Providers>
          <Header />
          <div className="flex-1">{children}</div>
          <footer className="border-t border-neutral-200 bg-white py-8 text-sm text-neutral-500">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4">
              <p>
                <b className="text-emerald-700">Fifth Pillar</b> — public consensus, on the record.
              </p>
              <nav className="flex gap-4">
                <Link href="/about" className="hover:text-neutral-800">
                  About
                </Link>
                <Link href="/how-it-works" className="hover:text-neutral-800">
                  How it works
                </Link>
                <Link href="/privacy" className="hover:text-neutral-800">
                  Privacy
                </Link>
              </nav>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
