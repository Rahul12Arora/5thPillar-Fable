import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { GEO_LEVELS, type GeoLevel } from '@fifth-pillar/shared';

/**
 * §5.4 geo_units — the whole geographic hierarchy (country → state → city →
 * zone → ward). The country unit (India) is the resolution target for all
 * national issues; "ward" is simply the lowest level.
 */
export interface GeoUnitDoc extends Document<Types.ObjectId> {
  level: GeoLevel;
  name: string;
  /** Level-appropriate code: ISO state code, BBMP ward number, etc. */
  code: string;
  parentId: Types.ObjectId | null;
  boundary?: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown } | null;
  centroid?: { type: 'Point'; coordinates: [number, number] } | null;
  stats: { registeredUsers: number; l2Users: number; activeUsers30d: number };
  createdAt: Date;
  updatedAt: Date;
}

const geoUnitSchema = new Schema<GeoUnitDoc>(
  {
    level: { type: String, enum: GEO_LEVELS, required: true, index: true },
    name: { type: String, required: true },
    code: { type: String, required: true, index: true },
    parentId: { type: Schema.Types.ObjectId, ref: 'GeoUnit', default: null, index: true },
    boundary: {
      type: { type: String, enum: ['Polygon', 'MultiPolygon'] },
      coordinates: { type: Schema.Types.Mixed },
    },
    centroid: {
      type: { type: String, enum: ['Point'] },
      coordinates: { type: [Number] },
    },
    stats: {
      registeredUsers: { type: Number, default: 0 },
      l2Users: { type: Number, default: 0 },
      activeUsers30d: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

geoUnitSchema.index({ boundary: '2dsphere' }, { sparse: true });
geoUnitSchema.index({ level: 1, code: 1 }, { unique: true });

export const GeoUnit = mongoose.model<GeoUnitDoc>('GeoUnit', geoUnitSchema, 'geo_units');
