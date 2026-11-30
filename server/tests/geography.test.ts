import { describe, expect, it } from 'vitest';
import { geographyDay, makeCountryResolver, UNKNOWN_COUNTRY } from '../src/geo/country.js';

const secret = 'test-geography-edge-token-never-use-in-prod';
const country = makeCountryResolver(secret);

describe('geography privacy boundary', () => {
  it('disables collection if no sufficiently long trusted edge secret is configured', () => {
    expect(makeCountryResolver('')(secret, 'DE')).toBeUndefined();
    expect(makeCountryResolver('short')('short', 'US')).toBeUndefined();
  });
  it('accepts the edge country only with the expected token', () => {
    expect(country(secret, 'US')).toBe('US');
    expect(country(secret, 'KZ')).toBe('KZ');
    expect(country('wrong', 'US')).toBe(UNKNOWN_COUNTRY);
    expect(country(undefined, 'US')).toBe(UNKNOWN_COUNTRY);
    expect(country([secret], 'US')).toBe(UNKNOWN_COUNTRY);
  });
  it('keeps unsupported or unknown signals in one bucket', () => {
    for (const x of ['XX', 'T1', 'us', 'QQ', ['RU'], undefined, 'US, GB', 'EU']) {
      expect(country(secret, x)).toBe(UNKNOWN_COUNTRY);
    }
  });
  it('buckets by UTC calendar day rather than server timezone', () => {
    expect(geographyDay(Date.parse('2026-11-30T23:55:00-05:00')).toISOString())
      .toBe('2026-12-01T00:00:00.000Z');
  });
});
