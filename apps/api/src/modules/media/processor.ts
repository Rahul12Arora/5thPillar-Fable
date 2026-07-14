import exifr from 'exifr';
import sharp from 'sharp';
import type { GeoMatch } from '@fifth-pillar/shared';
import { getStorage } from '../../lib/storage.js';
import { registerProcessor } from '../../lib/queue.js';
import { eventBus } from '../../lib/event-bus.js';
import { logger } from '../../lib/logger.js';
import { unitCentroid, unitContainsPoint } from '../geo/service.js';
import { getIssueById } from '../issues/service.js';
import { haversineMeters } from '../issues/similarity.js';
import { Media } from './model.js';

const NEARBY_RADIUS_METERS = 5000;

/** §8.6: truncate EXIF GPS to 3 decimals (~110 m) before storage. */
function truncateCoord(value: number): number {
  return Math.trunc(value * 1000) / 1000;
}

/**
 * §5.14 geoMatch: computed against the issue's tagged location when present;
 * `no_gps` when the photo has no GPS or the issue is national/unattached.
 */
export async function classifyGeoMatch(
  gps: [number, number] | null,
  issueGeoUnitId: string | null,
): Promise<GeoMatch> {
  if (!gps || !issueGeoUnitId) return 'no_gps';
  const inside = await unitContainsPoint(issueGeoUnitId, gps);
  if (inside === true) return 'inside_scope';
  const centroid = await unitCentroid(issueGeoUnitId);
  if (inside === null && !centroid) return 'no_gps'; // unit has no geometry to compare against
  if (centroid && haversineMeters(gps, centroid) <= NEARBY_RADIUS_METERS) return 'nearby';
  return 'mismatch';
}

/**
 * EXIF/geoMatch job (§6 media): extract EXIF, truncate GPS, re-encode the
 * public copy so served files carry no metadata (§8.6), generate a thumbnail,
 * classify geoMatch, then announce via the event bus (issues module bumps
 * evidenceCount; timeline appends EVIDENCE_ADDED).
 */
export async function processMedia(mediaId: string): Promise<void> {
  const media = await Media.findById(mediaId);
  if (!media) return;
  const storage = getStorage();
  const original = await storage.getBytes(media.s3Key);

  let gps: [number, number] | null = null;

  if (media.kind === 'image') {
    try {
      const exif = (await exifr.parse(original, { gps: true })) as
        | { latitude?: number; longitude?: number; DateTimeOriginal?: Date; Make?: string; Model?: string }
        | undefined;
      if (exif?.latitude !== undefined && exif?.longitude !== undefined) {
        gps = [truncateCoord(exif.longitude), truncateCoord(exif.latitude)];
      }
      media.exif = {
        takenAt: exif?.DateTimeOriginal ?? null,
        gps: gps ? { type: 'Point', coordinates: gps } : null,
        device: [exif?.Make, exif?.Model].filter(Boolean).join(' ') || null,
      };
    } catch (err) {
      logger.debug({ err: (err as Error).message, mediaId }, 'exif parse failed');
    }

    try {
      // Re-encode (strips ALL metadata incl. EXIF) and overwrite the stored copy.
      const sanitized = await sharp(original).rotate().toBuffer();
      await storage.put(media.s3Key, sanitized, media.mime);
      const thumb = await sharp(original).rotate().resize(512, 512, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
      media.thumbKey = `${media.s3Key}.thumb.jpg`;
      await storage.put(media.thumbKey, thumb, 'image/jpeg');
    } catch (err) {
      logger.warn({ err: (err as Error).message, mediaId }, 'image sanitize failed');
    }
  }

  let issueGeoUnitId: string | null = null;
  if (media.issueId) {
    const issue = await getIssueById(media.issueId.toString()).catch(() => null);
    issueGeoUnitId = issue?.location?.geoUnitId.toString() ?? null;
  }
  media.geoMatch = await classifyGeoMatch(gps, issueGeoUnitId);
  media.processedAt = new Date();
  await media.save();

  await eventBus.emit('media.processed', {
    mediaId: media.id as string,
    issueId: media.issueId?.toString() ?? null,
    ownerId: media.ownerId.toString(),
    kind: media.kind,
    geoMatch: media.geoMatch,
  });
}

export function registerMediaProcessor(): void {
  registerProcessor('media.process', async ({ mediaId }) => processMedia(mediaId));
}
