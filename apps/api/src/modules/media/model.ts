import mongoose, { Schema, type Document, type Types } from 'mongoose';
import {
  GEO_MATCHES,
  MEDIA_KINDS,
  MODERATION_STATUSES,
  type GeoMatch,
  type MediaKind,
  type ModerationStatus,
} from '@fifth-pillar/shared';

/** §5.14 media. EXIF GPS truncated to 3 decimals before storage (§8.6). */
export interface MediaDoc extends Document<Types.ObjectId> {
  ownerId: Types.ObjectId;
  issueId: Types.ObjectId | null;
  kind: MediaKind;
  s3Key: string;
  thumbKey: string | null;
  mime: string;
  bytes: number;
  exif: {
    takenAt: Date | null;
    gps: { type: 'Point'; coordinates: [number, number] } | null;
    device: string | null;
  };
  geoMatch: GeoMatch | null;
  processedAt: Date | null;
  moderationStatus: ModerationStatus;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const mediaSchema = new Schema<MediaDoc>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', default: null },
    kind: { type: String, enum: MEDIA_KINDS, required: true },
    s3Key: { type: String, required: true, unique: true },
    thumbKey: { type: String, default: null },
    mime: { type: String, required: true },
    bytes: { type: Number, required: true },
    exif: {
      takenAt: { type: Date, default: null },
      gps: {
        type: { type: String, enum: ['Point'] },
        coordinates: { type: [Number] },
      },
      device: { type: String, default: null },
    },
    geoMatch: { type: String, enum: GEO_MATCHES, default: null },
    processedAt: { type: Date, default: null },
    moderationStatus: { type: String, enum: MODERATION_STATUSES, default: 'pending' },
    rejectionReason: { type: String, default: null },
  },
  { timestamps: true },
);
mediaSchema.index({ issueId: 1, moderationStatus: 1 });

export const Media = mongoose.model<MediaDoc>('Media', mediaSchema, 'media');
