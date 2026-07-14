import mongoose, { Schema } from 'mongoose';

/**
 * Runtime-configurable platform settings (admin, §6): quorum defaults per
 * scope family, scope-creation credibility gates, confirmation thresholds,
 * mandate floors. Values fall back to the locked §3 defaults in
 * @fifth-pillar/shared when unset. Infra-level (like logger/redis) so any
 * module may read without crossing module model boundaries.
 */
interface PlatformSettingDoc {
  key: string;
  value: unknown;
}

const settingSchema = new Schema<PlatformSettingDoc>(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed },
  },
  { timestamps: true },
);

const PlatformSetting = mongoose.model<PlatformSettingDoc>('PlatformSetting', settingSchema, 'platform_settings');

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { value: unknown; at: number }>();

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return (hit.value as T) ?? fallback;
  }
  const doc = await PlatformSetting.findOne({ key }).catch(() => null);
  const value = doc ? (doc.value as T) : undefined;
  cache.set(key, { value, at: Date.now() });
  return value ?? fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await PlatformSetting.findOneAndUpdate({ key }, { $set: { value } }, { upsert: true });
  cache.delete(key);
}

/** Test hook. */
export function clearSettingsCache(): void {
  cache.clear();
}

export const SETTING_KEYS = {
  quorumLocation: 'quorum.location',
  quorumNational: 'quorum.national',
  scopeCreationRules: 'issues.scopeCreationRules',
  confirmationsToVerify: 'issues.confirmationsToVerify',
  confirmationsToAutoPoll: 'issues.confirmationsToAutoPoll',
  mandateFloors: 'polls.mandateFloors',
  phonePurgeRetentionDays: 'privacy.phonePurgeRetentionDays',
} as const;
