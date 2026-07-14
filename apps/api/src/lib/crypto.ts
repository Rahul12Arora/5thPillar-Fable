import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'node:crypto';
import { env } from '../config/env.js';

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/** §5.1: phoneHash = SHA-256(E.164 phone + server pepper). One account per phone. */
export function hashPhone(phoneE164: string): string {
  return sha256(phoneE164 + env.PHONE_HASH_PEPPER);
}

export function hashOtp(otp: string): string {
  return sha256(otp + env.PHONE_HASH_PEPPER);
}

function encKey(): Buffer {
  const key = Buffer.from(env.PHONE_ENC_KEY_BASE64, 'base64');
  if (key.length !== 32) throw new Error('PHONE_ENC_KEY_BASE64 must decode to 32 bytes');
  return key;
}

/**
 * AES-256-GCM (§5.1). Output: base64(iv | authTag | ciphertext). Decrypted ONLY
 * for OTP resend and lawful requests — never in API responses.
 */
export function encryptPhone(phoneE164: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([cipher.update(phoneE164, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
}

export function decryptPhone(payload: string): string {
  const buf = Buffer.from(payload, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', encKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('hex');
}

/**
 * E.164 prefix → ISO country, for the in-country gate (§3 Decision 1).
 * Phase 1 only needs to recognize allow-listed prefixes; everything else is 'XX'.
 */
const PREFIX_COUNTRY: Record<string, string> = { '+91': 'IN' };

export function phoneCountryOf(phoneE164: string): string {
  for (const [prefix, country] of Object.entries(PREFIX_COUNTRY)) {
    if (phoneE164.startsWith(prefix)) return country;
  }
  return 'XX';
}
