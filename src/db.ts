import { DatabaseSync } from 'node:sqlite';

export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY,
      ts INTEGER NOT NULL,
      site TEXT NOT NULL,
      type TEXT NOT NULL,
      name TEXT,
      path TEXT,
      referrer TEXT,
      screen_w INTEGER,
      screen_h INTEGER,
      viewport_w INTEGER,
      viewport_h INTEGER,
      lang TEXT,
      ua TEXT,
      browser TEXT,
      browser_version INTEGER,
      os TEXT,
      device TEXT,
      method TEXT,
      status INTEGER,
      duration_ms INTEGER
    );
    CREATE INDEX IF NOT EXISTS events_site_ts ON events (site, ts);
    CREATE TABLE IF NOT EXISTS bot_hits (
      day TEXT NOT NULL,
      site TEXT NOT NULL,
      bot TEXT NOT NULL,
      path TEXT NOT NULL,
      hits INTEGER NOT NULL,
      PRIMARY KEY (day, site, bot, path)
    );
  `);
  return db;
}

export const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

const retentionMonths = 12;

export function prune(db: DatabaseSync, now = Date.now()): void {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - retentionMonths);
  db.prepare('DELETE FROM events WHERE ts < ?').run(cutoff.getTime());
  db.prepare('DELETE FROM bot_hits WHERE day < ?').run(day(cutoff.getTime()));
}
