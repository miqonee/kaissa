import { describe, expect, it, vi } from 'vitest';
import { loadLocalCountryLookup, makeLocalCountryResolver } from '../src/geo/localCountry.js';

const token = 'd'.repeat(64);
const headers = (address: string, presented = token) => ({
  'x-duochess-local-geo-token': presented,
  'x-duochess-local-geo-address': address,
  'cf-ipcountry': 'RU',
});

describe('local country lookup', () => {
  it('resolves only the trusted forwarded address, for either IP family', () => {
    const lookup = vi.fn().mockReturnValueOnce('FI').mockReturnValueOnce('JP');
    const resolve = makeLocalCountryResolver(token, lookup);
    expect(resolve(headers('1.1.1.1'))).toBe('FI');
    expect(resolve(headers('2606:4700::1111'))).toBe('JP');
    expect(lookup.mock.calls).toEqual([['1.1.1.1'], ['2606:4700::1111']]);
  });

  it('does not look up unauthenticated, malformed or multi-valued headers', () => {
    const lookup = vi.fn();
    const resolve = makeLocalCountryResolver(token, lookup);
    expect(resolve(headers('1.1.1.1', 'wrong'))).toBe('ZZ');
    expect(resolve(headers('1.1.1.1, 8.8.8.8'))).toBe('ZZ');
    expect(resolve({ ...headers('1.1.1.1'), 'x-duochess-local-geo-token': [token, token] })).toBe('ZZ');
    expect(resolve({ 'cf-ipcountry': 'RU' })).toBe('ZZ');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('does not use external country on a missing, invalid or failed local result', () => {
    const lookup = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce('private');
    lookup.mockImplementationOnce(() => { throw new Error('unavailable'); });
    const resolve = makeLocalCountryResolver(token, lookup);
    for (let i = 0; i < 3; i++) expect(resolve(headers('1.1.1.1'))).toBe('ZZ');
  });

  it('refuses a missing database', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(loadLocalCountryLookup('/missing/duochess-test-country.mmdb')).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });
});
