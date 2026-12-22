import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type Sites = {
  names: string[];
  byOrigin(origin: string): string | undefined;
  byToken(token: string): string | undefined;
};

type Site = { name: string; origins: string[]; token?: string };

const sha256 = (text: string) => createHash('sha256').update(text).digest();

export function loadSites(file: string): Sites {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read sites file ${file}: ${(error as Error).message}`);
  }
  const sites = validate(raw, file);
  const origins = new Map(sites.flatMap(site => site.origins.map(origin => [origin, site.name] as const)));
  const tokens = sites.flatMap(site => (site.token ? [{ name: site.name, digest: sha256(site.token) }] : []));
  return {
    names: sites.map(site => site.name),
    byOrigin: origin => origins.get(origin),
    byToken(token) {
      // Hashing gives equal lengths; the loop never exits early, so timing says nothing about which site.
      const digest = sha256(token);
      let match: string | undefined;
      for (const t of tokens) if (timingSafeEqual(t.digest, digest)) match ??= t.name;
      return match;
    },
  };
}

function validate(raw: unknown, file: string): Site[] {
  const fail = (why: string): never => {
    throw new Error(`Invalid sites file ${file}: ${why}`);
  };
  if (!Array.isArray(raw) || raw.length === 0) fail('expected a non-empty array');
  return (raw as unknown[]).map((entry, i) => {
    const site = entry as Partial<Site>;
    if (typeof site.name !== 'string' || site.name === '') fail(`entry ${i}: name must be a non-empty string`);
    if (site.name === 'all') fail(`entry ${i}: "all" is reserved for the dashboard's every-site view`);
    if (!Array.isArray(site.origins) || !site.origins.every(isOrigin)) {
      fail(`entry ${i}: origins must be an array of origins like "https://example.com" (no path, no trailing slash)`);
    }
    if (site.token !== undefined && (typeof site.token !== 'string' || site.token.length < 16)) {
      fail(`entry ${i}: token must be a string of at least 16 characters`);
    }
    return site as Site;
  });
}

function isOrigin(value: unknown): boolean {
  try {
    return typeof value === 'string' && new URL(value).origin === value;
  } catch {
    return false;
  }
}
