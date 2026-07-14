import { Types } from 'mongoose';
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, type MediaKind } from '@fifth-pillar/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/error.js';
import { getStorage } from '../../lib/storage.js';
import { randomToken } from '../../lib/crypto.js';
import { enqueue } from '../../lib/queue.js';
import { Media, type MediaDoc } from './model.js';

const ALLOWED_MIMES: Record<string, { kind: MediaKind; ext: string }> = {
  'image/jpeg': { kind: 'image', ext: '.jpg' },
  'image/png': { kind: 'image', ext: '.png' },
  'image/webp': { kind: 'image', ext: '.webp' },
  'video/mp4': { kind: 'video', ext: '.mp4' },
};

function limitFor(kind: MediaKind): number {
  return kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
}

/** §6 POST /media/presign — validates mime/size before handing out a PUT URL. */
export async function presignUpload(userId: string, input: { mime: string; bytes: number }) {
  const allowed = ALLOWED_MIMES[input.mime];
  if (!allowed) throw new AppError(400, 'MIME_NOT_ALLOWED', 'Allowed: JPEG, PNG, WebP images; MP4 video');
  if (input.bytes > limitFor(allowed.kind)) {
    throw new AppError(413, 'FILE_TOO_LARGE', `${allowed.kind} uploads are capped at ${limitFor(allowed.kind) / 1024 / 1024} MB`);
  }
  const key = `uploads/${userId}/${randomToken(12)}${allowed.ext}`;
  const url = await getStorage().presignPut(key, input.mime);
  return { key, url, maxBytes: limitFor(allowed.kind) };
}

/** Magic-number sniff (§11: presigned uploads re-validated server-side). */
function sniffMime(head: Buffer): string | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 4 && head.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (head.length >= 12 && head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (head.length >= 8 && head.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  return null;
}

/** §6 POST /media/complete — verifies the object, creates the doc, queues processing. */
export async function completeUpload(userId: string, input: { s3Key: string; issueId?: string }): Promise<MediaDoc> {
  if (!input.s3Key.startsWith(`uploads/${userId}/`)) {
    throw new AppError(403, 'KEY_FORBIDDEN', 'That upload key does not belong to you');
  }
  const storage = getStorage();
  const head = await storage.head(input.s3Key);
  if (!head) throw new AppError(404, 'OBJECT_NOT_FOUND', 'Upload the file first, then call complete');

  const sniffed = sniffMime(await storage.getBytes(input.s3Key, 16));
  const allowed = sniffed ? ALLOWED_MIMES[sniffed] : undefined;
  if (!allowed) throw new AppError(400, 'MIME_NOT_ALLOWED', 'File content is not an allowed format');
  if (head.bytes > limitFor(allowed.kind)) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'File exceeds the size limit');
  }

  const existing = await Media.findOne({ s3Key: input.s3Key });
  if (existing) throw new AppError(409, 'ALREADY_COMPLETED', 'This upload is already registered');

  const media = await Media.create({
    ownerId: new Types.ObjectId(userId),
    issueId: input.issueId ? new Types.ObjectId(input.issueId) : null,
    kind: allowed.kind,
    s3Key: input.s3Key,
    mime: sniffed!,
    bytes: head.bytes,
    exif: { takenAt: null, gps: null, device: null },
  });

  await enqueue('media.process', { mediaId: media.id as string });
  return media;
}

/**
 * Attach pending media to an issue (called by the issues module on create /
 * confirm). Only the owner's unattached media can be claimed; processing is
 * re-queued so geoMatch is computed against the issue's location.
 */
export async function attachMediaToIssue(mediaIds: string[], issueId: string, ownerId: string): Promise<void> {
  const docs = await Media.find({
    _id: { $in: mediaIds.map((id) => new Types.ObjectId(id)) },
    ownerId: new Types.ObjectId(ownerId),
    issueId: null,
  });
  for (const doc of docs) {
    doc.issueId = new Types.ObjectId(issueId);
    await doc.save();
    await enqueue('media.process', { mediaId: doc.id as string });
  }
}

export function toPublicMedia(media: MediaDoc) {
  return {
    id: media.id as string,
    kind: media.kind,
    s3Key: media.s3Key,
    thumbKey: media.thumbKey,
    // Served copies are the sanitized re-encodes (EXIF stripped, §8.6).
    url: `${env.S3_PUBLIC_URL}/${media.s3Key}`,
    thumbUrl: media.thumbKey ? `${env.S3_PUBLIC_URL}/${media.thumbKey}` : null,
    geoMatch: media.geoMatch,
    moderationStatus: media.moderationStatus,
    createdAt: media.createdAt,
  };
}

/** Evidence gallery source (approved + pending; rejected never shows). */
export async function listIssueMedia(issueId: string) {
  const docs = await Media.find({
    issueId: new Types.ObjectId(issueId),
    moderationStatus: { $in: ['approved', 'pending'] },
  })
    .sort({ createdAt: 1 })
    .limit(50);
  return docs.map(toPublicMedia);
}

/** Moderation queue (§6 GET /mod/media). */
export async function listMediaByStatus(status: 'pending' | 'approved' | 'rejected', limit: number) {
  const docs = await Media.find({ moderationStatus: status }).sort({ createdAt: 1 }).limit(limit);
  return docs;
}

/** §6 POST /mod/media/:id/review. Returns the doc for credibility handling. */
export async function reviewMedia(
  mediaId: string,
  approve: boolean,
  rejectionReason: string | null,
): Promise<MediaDoc> {
  const media = Types.ObjectId.isValid(mediaId) ? await Media.findById(mediaId) : null;
  if (!media) throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
  if (media.moderationStatus !== 'pending') {
    throw new AppError(409, 'ALREADY_REVIEWED', `Media is already ${media.moderationStatus}`);
  }
  media.moderationStatus = approve ? 'approved' : 'rejected';
  media.rejectionReason = approve ? null : rejectionReason;
  await media.save();
  return media;
}

/** Flag-upheld action: reject outright. */
export async function rejectMedia(mediaId: string, reason: string): Promise<MediaDoc | null> {
  return Media.findByIdAndUpdate(mediaId, { moderationStatus: 'rejected', rejectionReason: reason }, { new: true });
}

export async function getMediaOwner(mediaId: string): Promise<string | null> {
  const media = Types.ObjectId.isValid(mediaId) ? await Media.findById(mediaId) : null;
  return media ? media.ownerId.toString() : null;
}

/** Merge support (§7.2). */
export async function repointMedia(fromIssueId: string, intoIssueId: string): Promise<number> {
  await Media.updateMany(
    { issueId: new Types.ObjectId(fromIssueId) },
    { issueId: new Types.ObjectId(intoIssueId) },
  );
  return Media.countDocuments({
    issueId: new Types.ObjectId(intoIssueId),
    moderationStatus: { $in: ['approved', 'pending'] },
  });
}
