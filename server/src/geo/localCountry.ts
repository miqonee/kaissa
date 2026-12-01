import type { IncomingHttpHeaders } from 'node:http';
import { isIP } from 'node:net';
import { open, type CountryResponse } from 'maxmind';
import { makeTokenVerifier, normalizeCountry, UNKNOWN_COUNTRY } from './country.js';

export type CountryLookup = (address: string) => unknown;

export async function loadLocalCountryLookup(path: string): Promise<CountryLookup | undefined> {
  try {
    const database = await open<CountryResponse>(path);
    if (!/country/i.test(database.metadata.databaseType)) throw new Error('Expected a country database');
    return address => database.get(address)?.country?.iso_code;
  } catch {
    // Never log an address or fall back to headers when local lookup was requested.
    console.warn('[geography] Local country database unavailable; collection stays disabled');
    return undefined;
  }
}

export function makeLocalCountryResolver(secret: string, lookup: CountryLookup) {
  const verifyToken = makeTokenVerifier(secret);
  // Reuse the existing token check before allowing any local lookup.
  return (headers: IncomingHttpHeaders): string | undefined => {
    if (!verifyToken(headers['x-duochess-local-geo-token'])) return UNKNOWN_COUNTRY;
    const address = headers['x-duochess-local-geo-address'];
    if (typeof address !== 'string' || address.length > 45 || !isIP(address)) return UNKNOWN_COUNTRY;
    try {
      return normalizeCountry(lookup(address));
    } catch {
      return UNKNOWN_COUNTRY;
    }
  };
}
