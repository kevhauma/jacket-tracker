/// <reference types="vite/client" />
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Summary } from '../../src/dashboard/server.ts';
import { BarTable, LineChart } from './charts.tsx';
import './style.css';

const day = 86_400_000;
const ranges = { '24h': day, '7d': 7 * day, '30d': 30 * day, '12mo': 365 * day };
type Range = keyof typeof ranges;
const isRange = (value: string | null): value is Range => value !== null && Object.hasOwn(ranges, value);

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? res.statusText);
  return res.json() as Promise<T>;
}

// Site and range live in the URL query, so a view can be bookmarked and survives a reload.
const initial = new URLSearchParams(location.search);
const initialRange = initial.get('range');

function App() {
  const [site, setSite] = useState(initial.get('site') ?? 'all');
  const [range, setRange] = useState<Range>(isRange(initialRange) ? initialRange : '7d');
  const [sites, setSites] = useState<string[]>([]);
  const [summary, setSummary] = useState<Summary | Error>();

  useEffect(() => {
    getJson<string[]>('/api/sites').then(setSites, setSummary);
  }, []);

  useEffect(() => {
    history.replaceState(null, '', `?${new URLSearchParams({ site, range })}`);
    const to = Date.now();
    let current = true;
    setSummary(undefined);
    getJson<Summary>(`/api/summary?${new URLSearchParams({ site, from: String(to - ranges[range]), to: String(to) })}`)
      .then(result => current && setSummary(result), (error: Error) => current && setSummary(error));
    return () => void (current = false);
  }, [site, range]);

  return (
    <>
      <header>
        <h1>jacket</h1>
        <label>
          Site{' '}
          <select value={site} onChange={e => setSite(e.target.value)}>
            <option value="all">All sites</option>
            {sites.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Date range" className="ranges">
          {(Object.keys(ranges) as Range[]).map(r => (
            <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)}>{r}</button>
          ))}
        </div>
      </header>
      <main>
        <SummarySection summary={summary} />
      </main>
    </>
  );
}

function SummarySection({ summary }: { summary: Summary | Error | undefined }) {
  if (summary === undefined) return <p className="note">Loading…</p>;
  if (summary instanceof Error) return <p className="note error" role="alert">Could not load: {summary.message}</p>;
  const total = summary.bySite.reduce((n, s) => n + s.page + s.api, 0);
  if (total === 0) return <p className="note">No events in this range.</p>;
  const format = (ts: number) =>
    summary.bucket < day ? new Date(ts).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
      : new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <section aria-labelledby="summary">
      <h2 id="summary">Events</h2>
      <LineChart labels={summary.points.map(p => format(p.ts))} series={[
        { label: 'Page views', className: 'series-page', values: summary.points.map(p => p.page) },
        { label: 'API calls', className: 'series-api', values: summary.points.map(p => p.api) },
      ]} />
      <BarTable head={['Site', 'Events']} rows={summary.bySite.map(s => ({ label: s.site, value: s.page + s.api }))} />
    </section>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
