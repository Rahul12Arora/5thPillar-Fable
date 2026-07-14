import type { MediaDto } from '../lib/types';
import { GeoMatchBadge } from './badges';

export function EvidenceGallery({ media }: { media: MediaDto[] }) {
  if (media.length === 0) {
    return <p className="py-6 text-center text-sm text-neutral-400">No evidence uploaded yet.</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
      {media.map((m) => (
        <a
          key={m.id}
          href={m.url}
          target="_blank"
          rel="noreferrer"
          className="group relative overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50"
        >
          {m.kind === 'image' ? (
            // Plain img: media comes from MinIO/S3, not Next image optimization
            <img
              src={m.thumbUrl ?? m.url}
              alt="Evidence"
              className="aspect-square w-full object-cover transition group-hover:scale-105"
            />
          ) : (
            <div className="flex aspect-square items-center justify-center text-3xl">🎞️</div>
          )}
          <div className="absolute bottom-1 left-1">
            <GeoMatchBadge geoMatch={m.geoMatch} />
          </div>
        </a>
      ))}
    </div>
  );
}
