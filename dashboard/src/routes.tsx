import { type ReactNode, useState } from 'react';
import type { Routes } from '../../src/dashboard/server.ts';
import type { Key } from './charts.tsx';

type Route = Routes['routes'][number];

// Above these a route gets a red or amber mark; the counts keep one stray error from raising it.
const failedShare = 0.01;
const refusedShare = 0.05;
const minimumErrors = 3;
const slowMs = 1000;

const isFailing = (route: Route) => route.serverErrors >= minimumErrors && route.serverErrors / route.count >= failedShare;
const isRefusing = (route: Route) => route.clientErrors >= minimumErrors && route.clientErrors / route.count >= refusedShare;

const percent = (part: number, whole: number) => (part / whole).toLocaleString([], { style: 'percent', maximumFractionDigits: 1 });
const duration = (ms: number) =>
  ms < 1000 ? `${ms.toLocaleString()} ms` : `${(ms / 1000).toLocaleString([], { maximumFractionDigits: 1 })} s`;

const sorts: Record<string, { label: string; value: (route: Route) => number }> = {
  p95: { label: 'Slowest 5% (p95)', value: route => route.p95 },
  p50: { label: 'Typical (p50)', value: route => route.p50 },
  failed: { label: 'Failed (5xx)', value: route => route.serverErrors / route.count },
  refused: { label: 'Refused (4xx)', value: route => route.clientErrors / route.count },
  calls: { label: 'Calls', value: route => route.count },
};

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div><dt>{label}</dt><dd>{children}</dd></div>;

type RouteSpeedsProps = { routes: Route[]; sites: Key[]; showSite: boolean };

/** Each route's p50 to p95 on one shared log scale, so slow ones stick out; the exact numbers open on click. */
export const RouteSpeeds = ({ routes, sites, showSite }: RouteSpeedsProps) => {
  const [sort, setSort] = useState('p95');
  const [opened, setOpened] = useState<string>();
  const sortValue = sorts[sort]!.value;
  const sorted = routes.toSorted((a, b) => sortValue(b) - sortValue(a));
  const mostCalls = Math.max(...routes.map(route => route.count));
  const slowest = Math.max(slowMs, ...routes.map(route => route.p95));
  const powers = Math.ceil(Math.log10(slowest));
  const position = (ms: number) => (ms <= 1 ? 0 : (Math.log10(ms) / powers) * 100);
  const ticks = Array.from({ length: powers + 1 }, (_, i) => 10 ** i);

  return (
    <>
      <div className="route-tools">
        <span className="dot hollow" />typical (p50)<span className="dot" />slowest 5% (p95)
        <label>Sort by{' '}
          <select value={sort} onChange={event => setSort(event.target.value)}>
            {Object.entries(sorts).map(([name, { label }]) => <option key={name} value={name}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="route-scale" aria-hidden="true">
        <span>Route</span>
        <span className="speed">{ticks.map(tick => <small key={tick} style={{ left: `${position(tick)}%` }}>{duration(tick)}</small>)}</span>
        <span>Calls</span>
      </div>
      <ul className="routes">
        {sorted.map(route => {
          const key = `${route.site} ${route.method} ${route.route}`;
          const color = sites.find(site => site.name === route.site)?.color;
          const isSlow = route.p95 >= slowMs;
          const [start, end] = [position(route.p50), position(route.p95)];
          const hasRoomBefore = start >= 25;
          return (
            <li key={key}>
              <button type="button" aria-expanded={opened === key} onClick={() => setOpened(opened === key ? undefined : key)}>
                <span className="route-name">
                  <i className="swatch" style={{ background: color }} />
                  <span>
                    <b>{route.method}</b> {route.route} {showSite && <small>{route.site}</small>}
                    {isFailing(route) && <b className="tag failed">{percent(route.serverErrors, route.count)} failed</b>}
                    {isRefusing(route) && <b className="tag refused">{percent(route.clientErrors, route.count)} refused</b>}
                  </span>
                </span>
                <span className={isSlow ? 'speed slow' : 'speed'} role="img" aria-label={`p50 ${duration(route.p50)}, p95 ${duration(route.p95)}`}>
                  {ticks.map(tick => <i key={tick} className="gridline" style={{ left: `${position(tick)}%` }} />)}
                  <i className="spread" style={{ left: `${start}%`, width: `${end - start}%` }} />
                  <i className="dot hollow" style={{ left: `${start}%` }} />
                  <i className="dot" style={{ left: `${end}%` }} />
                  {isSlow && <b className={hasRoomBefore ? 'before' : ''} style={{ left: `${hasRoomBefore ? start : end}%` }}>{duration(route.p95)}</b>}
                </span>
                <span className="calls">
                  {route.count.toLocaleString()}
                  <span className="track"><span className="fill" style={{ width: `${(route.count / mostCalls) * 100}%` }}><i style={{ flexGrow: 1, background: color }} /></span></span>
                </span>
              </button>
              {opened === key && (
                <dl className="facts">
                  <Fact label="Calls">{route.count.toLocaleString()}</Fact>
                  <Fact label="4xx">{percent(route.clientErrors, route.count)} <small>({route.clientErrors.toLocaleString()})</small></Fact>
                  <Fact label="5xx">{percent(route.serverErrors, route.count)} <small>({route.serverErrors.toLocaleString()})</small></Fact>
                  <Fact label="p50">{duration(route.p50)}</Fact>
                  <Fact label="p95">{duration(route.p95)}</Fact>
                </dl>
              )}
            </li>
          );
        })}
      </ul>
      <p className="note">
        Each step on the scale is ten times slower. Marked from {percent(failedShare, 1)} failed or {percent(refusedShare, 1)} refused, with
        at least {minimumErrors} such calls, and in red from {duration(slowMs)} at p95. Open a route for all five numbers.
      </p>
    </>
  );
};
