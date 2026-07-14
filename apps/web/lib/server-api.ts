/** Server-side fetch helpers (SSR/ISR). Never sends credentials. */

const API_URL = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export async function apiGet<T>(
  path: string,
  opts: { revalidate?: number } = {},
): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...(opts.revalidate !== undefined ? { next: { revalidate: opts.revalidate } } : { cache: 'no-store' }),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null; // API down: pages render their empty states rather than 500
  }
}
