import { randomInt } from 'node:crypto';

const ADJECTIVES = [
  'Silent', 'Bright', 'Steady', 'Swift', 'Honest', 'Bold', 'Quiet', 'Vivid',
  'Calm', 'Keen', 'Brave', 'Clear', 'Firm', 'Free', 'Kind', 'Sharp',
  'Vocal', 'Wise', 'Early', 'Golden', 'Iron', 'Emerald', 'Copper', 'Crimson',
];

const NOUNS = [
  'Lake', 'Banyan', 'River', 'Summit', 'Harbor', 'Meadow', 'Falcon', 'Lantern',
  'Compass', 'Bridge', 'Anchor', 'Beacon', 'Cedar', 'Monsoon', 'Peepal', 'Sparrow',
  'Gully', 'Bazaar', 'Chai', 'Lotus', 'Mango', 'Koel', 'Drongo', 'Tamarind',
];

/** §5.1: auto-generated adjective-noun-number handle, e.g. `SilentLake_4821`. */
export function generateHandle(): string {
  const adj = ADJECTIVES[randomInt(ADJECTIVES.length)];
  const noun = NOUNS[randomInt(NOUNS.length)];
  return `${adj}${noun}_${randomInt(1000, 10000)}`;
}

export const HANDLE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,29}$/;
