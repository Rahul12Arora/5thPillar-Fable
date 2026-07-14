import type { Types } from 'mongoose';
import { hashPhone, encryptPhone } from '../lib/crypto.js';
import { signAccessToken } from '../middleware/auth.js';
import { GeoUnit } from '../modules/geo/model.js';
import { User, type UserDoc } from '../modules/users/model.js';

/** Square polygon around a center point (degrees). */
function square(lng: number, lat: number, d = 0.01) {
  return {
    type: 'Polygon' as const,
    coordinates: [
      [
        [lng - d, lat - d],
        [lng + d, lat - d],
        [lng + d, lat + d],
        [lng - d, lat + d],
        [lng - d, lat - d],
      ],
    ],
  };
}

export interface GeoFixture {
  countryId: Types.ObjectId;
  stateId: Types.ObjectId;
  cityId: Types.ObjectId;
  zoneId: Types.ObjectId;
  wardId: Types.ObjectId;
  /** A point inside the ward boundary. */
  insideWard: { lat: number; lng: number };
}

/** Minimal 5-level hierarchy with a real 2dsphere ward boundary. */
export async function seedGeoFixture(): Promise<GeoFixture> {
  const country = await GeoUnit.create({ level: 'country', name: 'India', code: 'IN', parentId: null });
  const state = await GeoUnit.create({ level: 'state', name: 'Karnataka', code: 'IN-KA', parentId: country._id });
  const city = await GeoUnit.create({ level: 'city', name: 'Bengaluru', code: 'BBMP', parentId: state._id });
  const zone = await GeoUnit.create({ level: 'zone', name: 'East Zone', code: 'BBMP-EAST', parentId: city._id });
  const ward = await GeoUnit.create({
    level: 'ward',
    name: 'Testville',
    code: 'BBMP-W999',
    parentId: zone._id,
    boundary: square(77.6, 12.97),
  });
  return {
    countryId: country._id,
    stateId: state._id,
    cityId: city._id,
    zoneId: zone._id,
    wardId: ward._id,
    insideWard: { lat: 12.97, lng: 77.6 },
  };
}

let phoneCounter = 7000000000;

/** Creates an L1 user directly (bypassing the OTP flow) + a valid access token. */
export async function createTestUser(overrides: Partial<UserDoc> = {}): Promise<{ user: UserDoc; token: string }> {
  phoneCounter += 1;
  const phone = `+91${phoneCounter}`;
  const user = await User.create({
    handle: `TestUser_${phoneCounter}`,
    avatarSeed: 'deadbeef',
    phoneHash: hashPhone(phone),
    phoneEncrypted: encryptPhone(phone),
    phoneCountry: 'IN',
    verificationTier: 'L1',
    ...overrides,
  });
  const token = signAccessToken({ sub: user.id as string, roles: user.roles, tier: user.verificationTier });
  return { user, token };
}
