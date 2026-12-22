/// <reference types="vite/client" />
import { type ReactNode, StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Bots, Device, Pages, Routes, Summary } from '../../src/dashboard/server.ts';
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
  const routes = useApi<Routes>('/api/routes', query);
  const bots = useApi<Bots>('/api/bots', query);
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
        <Section id="api" title="API" data={routes}>
          {r => (r.routes.length === 0 ? <p className="note">No API calls in this range.</p> : (
            <>
              <LineChart labels={r.points.map(point => bucketLabel(r.bucket, point.ts))}
                series={[{ label: 'API calls', className: 'series-api', values: r.points.map(point => point.api) }]} />
              <div className="scroll"><RouteTable routes={r.routes} showSite={showSite} /></div>
            </>
          ))}
        </Section>
        <Section id="bots" title="Bots" data={bots}>
          {b => <BotList data={b} showSite={showSite} />}
        </Section>
      </main>
    </>
  );
}

const deviceLists = [
  ['browser', 'Browser'], ['os', 'OS'], ['device', 'Device type'],
  ['screen', 'Screen'], ['viewport', 'Viewport'], ['lang', 'Language'],
] as const;

type Route = Routes['routes'][number];
const percent = (part: number, whole: number) => (part / whole).toLocaleString([], { style: 'percent', maximumFractionDigits: 1 });
const routeColumns: { label: string; value: (r: Route) => number }[] = [
  { label: 'Count', value: r => r.count },
  { label: '4xx', value: r => r.clientErrors / r.count },
  { label: '5xx', value: r => r.serverErrors / r.count },
  { label: 'p50 ms', value: r => r.p50 },
  { label: 'p95 ms', value: r => r.p95 },
];

/** Per (method, route): count, error rates and latency; a column header sorts by it, again to flip. */
function RouteTable({ routes, showSite }: { routes: Route[]; showSite: boolean }) {
  const [sort, setSort] = useState({ column: 0, descending: true });
  const key = routeColumns[sort.column]!.value;
  const sorted = routes.toSorted((a, b) => (sort.descending ? key(b) - key(a) : key(a) - key(b)));
  return (
    <table className="bars routes">
      <thead>
        <tr>
          <th scope="col">Route</th>
          {routeColumns.map((column, i) => (
            <th key={column.label} scope="col" aria-sort={i === sort.column ? (sort.descending ? 'descending' : 'ascending') : undefined}>
              <button type="button" onClick={() => setSort({ column: i, descending: i === sort.column ? !sort.descending : true })}>
                {column.label}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sorted.map(r => (
          <tr key={`${r.site} ${r.method} ${r.route}`}>
            <td>{showSite && `${r.site} `}<b>{r.method}</b> {r.route}</td>
            <td>{r.count.toLocaleString()}</td>
            <td>{percent(r.clientErrors, r.count)}</td>
            <td className={r.serverErrors ? 'error' : undefined}>{percent(r.serverErrors, r.count)}</td>
            <td>{r.p50.toLocaleString()}</td>
            <td>{r.p95.toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Top bots; the chosen one's top paths below. */
function BotList({ data, showSite }: { data: Bots; showSite: boolean }) {
  const [chosen, setChosen] = useState<string>();
  const bot = data.bots.find(b => b.bot === chosen) ?? data.bots[0];
  const days = data.firstDay === data.lastDay ? data.firstDay : `${data.firstDay} to ${data.lastDay}`;
  return (
    <>
      <p className="note">
        Daily counts, whole UTC days {days}. Bots that fetch the HTML only run no script and are not counted.
      </p>
      {!bot ? <p className="note">No bot hits in this range.</p> : (
        <div className="grid">
          <BarTable head={['Bot', 'Hits']} rows={data.bots.map(b => ({
            key: b.bot,
            value: b.hits,
            label: <button type="button" className="link" aria-pressed={b === bot} onClick={() => setChosen(b.bot)}>{b.bot}</button>,
          }))} />
          <BarTable head={[`${bot.bot} paths`, 'Hits']}
            rows={bot.paths.map(p => ({ label: showSite ? `${p.site} ${p.path}` : p.path, value: p.hits }))} />
        </div>
      )}
    </>
  );
}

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
