/// <reference types="vite/client" />
import { type ReactNode, StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Device, Pages, Summary } from '../../src/dashboard/server.ts';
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
  const [sites, setSites] = useState<string[] | Error>([]);
  // `to` is fixed when site or range changes, so every section reads the same window.
  const query = useMemo(() => {
    const to = Date.now();
    return String(new URLSearchParams({ site, from: String(to - ranges[range]), to: String(to) }));
  }, [site, range]);

  useEffect(() => {
    getJson<string[]>('/api/sites').then(setSites, setSites);
  }, []);
  useEffect(() => history.replaceState(null, '', `?${new URLSearchParams({ site, range })}`), [site, range]);

  const summary = useApi<Summary>('/api/summary', query);
  const pages = useApi<Pages>('/api/pages', query);
  const device = useApi<Device>('/api/device', query);
  const showSite = site === 'all';

  return (
    <>
      <header>
        <h1>jacket</h1>
        <label>
          Site{' '}
          <select value={site} onChange={e => setSite(e.target.value)}>
            <option value="all">All sites</option>
            {Array.isArray(sites) && sites.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Date range" className="ranges">
          {(Object.keys(ranges) as Range[]).map(r => (
            <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)}>{r}</button>
          ))}
        </div>
      </header>
      {sites instanceof Error && <p className="note error" role="alert">Could not load sites: {sites.message}</p>}
      <main>
        <Section id="summary" title="Events" data={summary}>
          {s => (s.bySite.length === 0 ? <p className="note">No events in this range.</p> : (
            <>
              <LineChart labels={s.points.map(p => bucketLabel(s.bucket, p.ts))} series={[
                { label: 'Page views', className: 'series-page', values: s.points.map(p => p.page) },
                { label: 'API calls', className: 'series-api', values: s.points.map(p => p.api) },
              ]} />
              <BarTable head={['Site', 'Events']} rows={s.bySite.map(row => ({ label: row.site, value: row.page + row.api }))} />
            </>
          ))}
        </Section>
        <Section id="pages" title="Pages" data={pages}>
          {p => (p.pages.length === 0 ? <p className="note">No page views in this range.</p> : (
            <>
              <LineChart labels={p.points.map(point => bucketLabel(p.bucket, point.ts))}
                series={[{ label: 'Page views', className: 'series-page', values: p.points.map(point => point.page) }]} />
              <div className="grid">
                <BarTable head={['Page', 'Views']}
                  rows={p.pages.map(row => ({ label: showSite ? `${row.site} ${row.path}` : row.path, value: row.views }))} />
                {p.referrers.length === 0 ? <p className="note">No outside referrers in this range.</p>
                  : <BarTable head={['Referrer', 'Views']} rows={p.referrers.map(row => ({ label: row.referrer, value: row.views }))} />}
              </div>
            </>
          ))}
        </Section>
        <Section id="device" title="Device" data={device}>
          {d => (d.views === 0 ? <p className="note">No page views in this range.</p> : (
            <div className="grid">
              {deviceLists.map(([list, head]) => (
                <BarTable key={list} head={[head, 'Share']} total={d.views}
                  rows={d[list].map(row => ({ label: row.value, value: row.views }))} />
              ))}
            </div>
          ))}
        </Section>
      </main>
    </>
  );
}

const deviceLists = [
  ['browser', 'Browser'], ['os', 'OS'], ['device', 'Device type'],
  ['screen', 'Screen'], ['viewport', 'Viewport'], ['lang', 'Language'],
] as const;

function useApi<T>(path: string, query: string): T | Error | undefined {
  const [data, setData] = useState<T | Error>();
  useEffect(() => {
    let current = true;
    setData(undefined);
    getJson<T>(`${path}?${query}`).then(result => current && setData(result), (error: Error) => current && setData(error));
    return () => void (current = false);
  }, [path, query]);
  return data;
}

function Section<T>({ id, title, data, children }: { id: string; title: string; data: T | Error | undefined; children: (data: T) => ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {data === undefined ? <p className="note">Loading…</p>
        : data instanceof Error ? <p className="note error" role="alert">Could not load: {data.message}</p>
        : children(data)}
    </section>
  );
}

const bucketLabel = (bucket: number, ts: number) =>
  bucket < day ? new Date(ts).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
