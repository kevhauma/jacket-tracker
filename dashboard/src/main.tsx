/// <reference types="vite/client" />
import { type FormEvent, type ReactNode, StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Bots, Dimension, EventType, Group, Routes, Series, TopList } from '../../src/dashboard/server.ts';
import { type Bar, BarList, Heatmap, type Key, sum, TimeChart } from './charts.tsx';
import { RouteSpeeds } from './routes.tsx';
import { bucketEdges, fromDateInput, presets, resolveRange, startOfDay, type TimeWindow, toDateInput, windowLabel } from './time.ts';
import { defaultRange, dimensionLabels, dimensionNames, type Filters, groupLabels, readView, toQuery, type View, writeView } from './view.ts';
import './style.css';

const getJson = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url);
  if (response.ok) return response.json() as Promise<T>;
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  throw new Error(body?.error ?? response.statusText);
};

type Loaded<T> = { data?: T; error?: Error; isStale?: boolean };

/** Keeps the last answer, marked stale, while the next one loads. */
const useApi = <T,>(url: string | undefined): Loaded<T> => {
  const [loaded, setLoaded] = useState<{ url: string; data?: T; error?: Error }>();
  useEffect(() => {
    if (!url) return;
    let isCurrent = true;
    getJson<T>(url).then(data => isCurrent && setLoaded({ url, data }), (error: Error) => isCurrent && setLoaded({ url, error }));
    return () => void (isCurrent = false);
  }, [url]);
  return { ...loaded, isStale: loaded?.url !== url };
};

// shortcut: five site colours that stay apart for colour-blind readers, later sites share grey; add more when a sixth site is tracked
const siteColors = 5;
const siteKey = (name: string, index: number): Key => ({ name, label: name, color: index < siteColors ? `var(--site-${index + 1})` : 'var(--site-other)' });

// Fixed orders, so a filter never repaints what is left.
const groupValues: Record<Exclude<Group, 'site'>, string[]> = {
  device: ['desktop', 'mobile', 'tablet'],
  browser: ['Chrome', 'Safari', 'Firefox', 'Edge', 'Samsung', 'Opera', 'Other'],
  os: ['Windows', 'iOS', 'Android', 'macOS', 'Linux', 'Other'],
  status: ['success', '4xx', '5xx'],
};
const statusLabels: Record<string, string> = { success: '2xx and 3xx' };

const seriesKeys = ({ group, counts }: Series, sites: Key[]): Key[] => {
  if (group === 'site') return sites.filter(site => counts[site.name]);
  const values = groupValues[group];
  return values.map((name, i) => {
    const shade = 100 - (i * 85) / values.length;
    const color = group === 'status' ? `var(--status-${name})` : `color-mix(in oklab, var(--accent) ${shade}%, var(--panel))`;
    return { name, label: statusLabels[name] ?? name, color };
  }).filter(key => counts[key.name]);
};

const typeLabels: Record<EventType, string> = { page: 'Page views', api: 'API calls' };
const typeNouns: Record<EventType, string> = { page: 'page views', api: 'API calls' };
const filterLabels = { ...dimensionLabels, path: 'Page', referrer: 'Referrer' };
const withoutScheme = (referrer: string) => referrer.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const valueLabel = (dimension: Dimension, value: string) => (dimension === 'referrer' ? withoutScheme(value) : value);

const App = () => {
  const [view, setView] = useState(() => readView(location.search));
  const [siteList, setSiteList] = useState<string[] | Error>([]);
  const { site, filters, type, group, list } = view;
  const update = (patch: Partial<View>) => setView(current => ({ ...current, ...patch }));
  const zoom = (range: TimeWindow) => update({ range });
  const toggleFilter = (dimension: Dimension, value: string) =>
    update({ filters: { ...filters, [dimension]: filters[dimension] === value ? undefined : value } });

  useEffect(() => {
    getJson<string[]>('/api/sites').then(setSiteList, setSiteList);
  }, []);
  useEffect(() => history.replaceState(null, '', `?${writeView(view)}`), [view]);

  // `to` is fixed when the range is set, so every section reads the same window.
  const timeWindow = useMemo(() => {
    const now = Date.now();
    return resolveRange(view.range, now);
  }, [view.range]);
  const edges = useMemo(() => bucketEdges(timeWindow).join(), [timeWindow]);

  const scope = { site, ...timeWindow };
  const pageFilters = type === 'page' ? filters : {};
  const bySiteQuery = toQuery({ ...scope, ...pageFilters, site: 'all', type, group: 'site', edges });
  const groupedQuery = toQuery({ ...scope, ...pageFilters, type, group, edges });
  const topQuery = toQuery({ ...scope, ...filters, [list]: undefined, list });
  const statusQuery = toQuery({ ...scope, type: 'api', group: 'status', edges });
  const scopeQuery = toQuery(scope);
  const bySite = useApi<Series>(`/api/series?${bySiteQuery}`);
  const grouped = useApi<Series>(group === 'site' ? undefined : `/api/series?${groupedQuery}`);
  const top = useApi<TopList>(`/api/top?${topQuery}`);
  const routes = useApi<Routes>(`/api/routes?${scopeQuery}`);
  const status = useApi<Series>(`/api/series?${statusQuery}`);
  const bots = useApi<Bots>(`/api/bots?${scopeQuery}`);

  // A site that left sites.json still has events: it comes after the known ones.
  const knownSites = Array.isArray(siteList) ? siteList : [];
  const removedSites = Object.keys(bySite.data?.counts ?? {}).filter(name => !knownSites.includes(name));
  const sites = [...knownSites, ...removedSites].map(siteKey);
  // Until the first grouped answer arrives, the per-site chart stays up.
  const isGroupedReady = grouped.data !== undefined || grouped.error !== undefined;
  const chart = group === 'site' ? bySite : isGroupedReady ? grouped : { ...bySite, isStale: true };
  const chartSites = site === 'all' ? sites : sites.filter(key => key.name === site);
  const hasPageFilters = Object.values(filters).some(value => value !== undefined);

  return (
    <>
      <header>
        <h1>jacket</h1>
        <select aria-label="Site" value={site} onChange={event => update({ site: event.target.value })}>
          <option value="all">All sites</option>
          {knownSites.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <RangePicker view={view} timeWindow={timeWindow} update={update} />
      </header>
      <main>
        {siteList instanceof Error && <p className="note error" role="alert">Could not load sites: {siteList.message}</p>}
        <ActiveFilters view={view} timeWindow={timeWindow} update={update} />
        <div className="main-column">
          <Section title="Traffic" className="traffic" loaded={chart}>
            {series => {
              const keys = seriesKeys(series, chartSites);
              const total = sum(keys.flatMap(key => series.counts[key.name]!));
              return (
                <>
                  <div className="toolbar">
                    <p className="total"><strong>{total.toLocaleString()}</strong> {typeNouns[series.type]}</p>
                    <Segments label="Count" options={typeLabels} value={type} onChange={value => update({ type: value, group: 'site' })} />
                    <label>
                      <span>Stack by </span>
                      <select value={group} onChange={event => update({ group: event.target.value as Group })}>
                        {Object.entries(groupLabels[type]).map(([name, label]) => <option key={name} value={name}>{label}</option>)}
                      </select>
                    </label>
                  </div>
                  {type === 'api' && hasPageFilters && <ScopeNote />}
                  {bySite.data && (
                    <Heatmap series={bySite.data} sites={sites} selected={site}
                      onSelect={name => update({ site: site === name || !knownSites.includes(name) ? 'all' : name })}
                      onZoom={(name, range) => update({ ...(knownSites.includes(name) && { site: name }), ...(range && { range }) })} />
                  )}
                  {total === 0 ? <p className="note">No {typeNouns[series.type]} match. Remove a filter or widen the dates.</p>
                    : <TimeChart series={series} keys={keys} name={typeLabels[series.type]} onZoom={zoom} />}
                  {series.group !== 'site' && (
                    <Legend series={series} keys={keys} selected={filters}
                      onSelect={series.group === 'status' ? undefined : value => toggleFilter(series.group as Dimension, value)} />
                  )}
                </>
              );
            }}
          </Section>
          <Section title="API routes" className="api" loaded={routes}>
            {({ routes: rows }) => (
              <>
                {hasPageFilters && <ScopeNote />}
                {rows.length === 0 ? <p className="note">No API calls{site !== 'all' && ` from ${site}`} in this range.</p>
                  : <RouteSpeeds routes={rows} sites={sites} showSite={site === 'all'} />}
              </>
            )}
          </Section>
          <Section title="API calls by status" className="api" loaded={status}>
            {series => {
              const keys = seriesKeys(series, sites);
              return keys.length === 0 ? <p className="note">No API calls in this range.</p> : (
                <>
                  <TimeChart series={series} keys={keys} name="API calls by status" onZoom={zoom} />
                  <Legend series={series} keys={keys} />
                </>
              );
            }}
          </Section>
        </div>
        <div className="side-column">
          <Section title="Page view breakdown" loaded={top}>
            {data => (
              <>
                <div className="tabs" role="group" aria-label="Breakdown">
                  {dimensionNames.map(name => (
                    <button key={name} type="button" aria-pressed={list === name} onClick={() => update({ list: name })}>{dimensionLabels[name]}</button>
                  ))}
                </div>
                <Breakdown key={data.list} data={data} view={view} sites={sites} update={update} toggleFilter={toggleFilter} />
              </>
            )}
          </Section>
          <Section title="Bots" className="bots" loaded={bots}>
            {data => <BotList data={data} sites={sites} showSite={site === 'all'} />}
          </Section>
        </div>
      </main>
    </>
  );
};

type ViewControl = { view: View; timeWindow: TimeWindow; update: (patch: Partial<View>) => void };

const RangePicker = ({ view, timeWindow, update }: ViewControl) => {
  const [isOpen, setIsOpen] = useState(false);
  const { range } = view;
  const isCustom = !('preset' in range);
  const { from, to } = timeWindow;
  const today = Date.now();
  const oldest = startOfDay(today, -364);
  const [fromDay, toDay, firstDay, lastDay] = [from, to - 1, oldest, today].map(toDateInput);
  const submitDates = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const picked = ['from', 'to'].map(name => fromDateInput(`${form.get(name)}`));
    const end = startOfDay(Math.max(...picked), 1);
    update({ range: { from: Math.min(...picked), to: Math.min(end, today) } });
  };
  return (
    <>
      <div className="segments" role="group" aria-label="Date range">
        {presets.map(preset => (
          <button key={preset} type="button" aria-pressed={'preset' in range && range.preset === preset}
            onClick={() => { setIsOpen(false); update({ range: { preset } }); }}>{preset}</button>
        ))}
        <button type="button" aria-pressed={isCustom} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>Custom</button>
      </div>
      {isOpen && (
        <form className="dates" key={`${fromDay} ${toDay}`} onSubmit={submitDates}>
          <input type="date" name="from" aria-label="From" defaultValue={fromDay} min={firstDay} max={lastDay} required />
          to
          <input type="date" name="to" aria-label="To" defaultValue={toDay} min={firstDay} max={lastDay} required />
          <button type="submit">Show</button>
        </form>
      )}
    </>
  );
};

const ActiveFilters = ({ view, timeWindow, update }: ViewControl) => {
  const { site, range, filters } = view;
  const active = dimensionNames.filter(name => filters[name] !== undefined);
  const isCustom = !('preset' in range);
  if (site === 'all' && active.length === 0 && !isCustom) return null;
  const chip = (label: string, value: string, patch: Partial<View>) => (
    <button key={label} type="button" className="chip" aria-label={`Remove filter ${label} ${value}`} onClick={() => update(patch)}>
      <small>{label}</small> {value}
      <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1l-8 8" /></svg>
    </button>
  );
  return (
    <div className="chips">
      {site !== 'all' && chip('Site', site, { site: 'all' })}
      {active.map(name => chip(filterLabels[name], valueLabel(name, filters[name]!), { filters: { ...filters, [name]: undefined } }))}
      {isCustom && chip('Dates', windowLabel(timeWindow), { range: defaultRange })}
      <button type="button" className="text-button" onClick={() => update({ site: 'all', filters: {}, range: isCustom ? defaultRange : range })}>Clear all</button>
    </div>
  );
};

type SegmentsProps<T extends string> = { label: string; options: Record<T, string>; value: T; onChange: (value: T) => void };

const Segments = <T extends string>({ label, options, value, onChange }: SegmentsProps<T>) => (
  <div className="segments" role="group" aria-label={label}>
    {(Object.keys(options) as T[]).map(name => (
      <button key={name} type="button" aria-pressed={name === value} onClick={() => onChange(name)}>{options[name]}</button>
    ))}
  </div>
);

const ScopeNote = () => <p className="note">Only the site and dates apply here: page views and API calls are not linked in the data.</p>;

type LegendProps = { series: Series; keys: Key[]; selected?: Filters; onSelect?: (value: string) => void };

const Legend = ({ series, keys, selected, onSelect }: LegendProps) => (
  <div className="legend">
    {keys.map(({ name, label, color }) => {
      const total = sum(series.counts[name]!);
      const content = <><i className="swatch" style={{ background: color }} />{label} <b>{total.toLocaleString()}</b></>;
      return onSelect
        ? <button key={name} type="button" aria-pressed={selected?.[series.group as Dimension] === name} onClick={() => onSelect(name)}>{content}</button>
        : <span key={name}>{content}</span>;
    })}
  </div>
);

type BreakdownProps = { data: TopList; view: View; sites: Key[]; update: (patch: Partial<View>) => void; toggleFilter: (dimension: Dimension, value: string) => void };

/** One top list. Pages and referrers show counts, the device lists a share of all page views. */
const Breakdown = ({ data, view, sites, update, toggleFilter }: BreakdownProps) => {
  const { list, views, rows } = data;
  if (rows.length === 0) {
    return <p className="note">{list === 'referrer' && views > 0 ? 'No outside referrers in this range.' : 'No page views match. Remove a filter or widen the dates.'}</p>;
  }
  const isCount = list === 'path' || list === 'referrer';
  const bars = rows.map(({ value, total, sites: split }): Bar => {
    // The server lists a path once per site, so its split holds that one site.
    const pathSite = list === 'path' && view.site === 'all' ? Object.keys(split)[0] : undefined;
    const share = (total / views).toLocaleString([], { style: 'percent', maximumFractionDigits: 1 });
    return {
      key: `${pathSite} ${value}`,
      label: <>{pathSite && <small>{pathSite} </small>}{valueLabel(list, value)}</>,
      text: isCount ? total.toLocaleString() : share,
      value: total,
      sites: split,
      isSelected: view.filters[list] === value,
      onSelect: () => (pathSite && view.filters.path !== value ? update({ site: pathSite, filters: { ...view.filters, path: value } }) : toggleFilter(list, value)),
    };
  });
  return <BarList bars={bars} sites={sites} />;
};

/** Top bots; the chosen one's top paths below. */
const BotList = ({ data, sites, showSite }: { data: Bots; sites: Key[]; showSite: boolean }) => {
  const [chosen, setChosen] = useState<string>();
  const bot = data.bots.find(candidate => candidate.bot === chosen) ?? data.bots[0];
  const days = data.firstDay === data.lastDay ? data.firstDay : `${data.firstDay} to ${data.lastDay}`;
  const botBars = data.bots.map((candidate): Bar => ({
    key: candidate.bot, label: candidate.bot, text: candidate.hits.toLocaleString(), value: candidate.hits, sites: candidate.sites,
    isSelected: candidate === bot, onSelect: () => setChosen(candidate.bot),
  }));
  const pathBars = bot?.paths.map(({ site, path, hits }): Bar => ({
    key: `${site} ${path}`, label: <>{showSite && <small>{site} </small>}{path}</>, text: hits.toLocaleString(), value: hits, sites: { [site]: hits },
  }));
  return (
    <>
      {!bot || !pathBars ? <p className="note">No bot hits in this range.</p> : (
        <>
          <BarList bars={botBars} sites={sites} />
          <h3>{bot.bot} paths</h3>
          <BarList bars={pathBars} sites={sites} />
        </>
      )}
      <p className="note">
        Daily counts, whole UTC days {days}. Page and device filters do not apply. Bots that fetch the HTML only run no script and are not counted.
      </p>
    </>
  );
};

type SectionProps<T> = { title: string; className?: string; loaded: Loaded<T>; children: (data: T) => ReactNode };

const Section = <T,>({ title, className = '', loaded: { data, error, isStale = false }, children }: SectionProps<T>) => (
  <section className={`panel ${className}`} aria-label={title} aria-busy={isStale}>
    <h2>{title}</h2>
    {error ? <p className="note error" role="alert">Could not load: {error.message}</p>
      : data === undefined ? <p className="note">Loading…</p>
      : children(data)}
  </section>
);

const root = createRoot(document.getElementById('root')!);
root.render(<StrictMode><App /></StrictMode>);
