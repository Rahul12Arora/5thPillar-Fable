import { describe, expect, it } from 'vitest';
import {
  cursorPaginationSchema,
  DEFAULT_LOCATION_QUORUM,
  DEFAULT_NATIONAL_QUORUM,
  DEFAULT_SCOPE_CREATION_RULES,
  ISSUE_SCOPES,
  locationQuorumSchema,
  nationalQuorumSchema,
  phoneE164Schema,
} from '../index.js';

describe('shared enums & constants', () => {
  it('national is a valid scope and the base case', () => {
    expect(ISSUE_SCOPES).toContain('national');
  });

  it('locked quorum defaults match §3 Decision 2', () => {
    expect(locationQuorumSchema.parse(DEFAULT_LOCATION_QUORUM)).toEqual({
      minTotalVotes: 1000,
      minVerifiedVotes: 100,
      minActiveAreaShare: 0.3,
    });
    expect(nationalQuorumSchema.parse(DEFAULT_NATIONAL_QUORUM)).toEqual({
      minTotalVotes: 25000,
      minVerifiedVotes: 2500,
      minDistinctRegions: 10,
      breadthLevel: 'state',
    });
  });

  it('scope creation gates match §3 Decision 10', () => {
    expect(DEFAULT_SCOPE_CREATION_RULES.ward).toBe('new');
    expect(DEFAULT_SCOPE_CREATION_RULES.state).toBe('trusted');
    expect(DEFAULT_SCOPE_CREATION_RULES.national).toBe('veteran');
  });
});

describe('common schemas', () => {
  it('caps pagination limit at 50', () => {
    expect(cursorPaginationSchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(cursorPaginationSchema.parse({}).limit).toBe(20);
  });

  it('validates E.164 phones', () => {
    expect(phoneE164Schema.safeParse('+919876543210').success).toBe(true);
    expect(phoneE164Schema.safeParse('9876543210').success).toBe(false);
  });
});
