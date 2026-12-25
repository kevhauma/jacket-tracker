import { type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, useState } from 'react';
import type { Series } from '../../src/dashboard/server.ts';
import { heatLevel, heatLevels, heatStep, niceStep } from './scale.ts';
import { axisLabel, bucketLabel, bucketUnit, type TimeWindow } from './time.ts';

export type Key = { name: string; label: string; color: string };
type ReadoutRow = { label: string; value: number; color?: string };
type ReadoutState = { x: number; y: number; title: string; rows: ReadoutRow[] };

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const windowOf = ({ edges, to }: Series): TimeWindow => ({ from: edges[0]!, to });
const bucketWindow = ({ edges, to }: Series, first: number, last = first): TimeWindow => ({ from: edges[first]!, to: edges[last + 1] ?? to });

const bucketAt = (event: MouseEvent, count: number) => {
  const { left, width } = event.currentTarget.getBoundingClientRect();
  const index = Math.floor(((event.clientX - left) / width) * count);
  return Math.max(0, Math.min(count - 1, index));
};

/** The exact numbers beside the pointer, on whichever side has room. */
const Readout = ({ x, y, title, rows }: ReadoutState) => {
  const side = x > innerWidth / 2 ? { right: innerWidth - x + 14 } : { left: x + 14 };
  return (
    <div className="readout" role="status" style={{ top: y, ...side }}>
      <b>{title}</b>
      {rows.map(row => (
        <div key={row.label}><i style={{ background: row.color }} /><strong>{row.value.toLocaleString()}</strong>{row.label}</div>
      ))}
    </div>
  );
};

const TimeAxis = ({ series }: { series: Series }) => {
  const { edges } = series;
  const unit = bucketUnit(windowOf(series));
  const labelsFor = (count: number) => Math.ceil(edges.length / count);
  const [wide, narrow] = [labelsFor(9), labelsFor(4)];
  return (
    <div className="time-axis" aria-hidden="true">
      {edges.map((edge, i) => (i % wide === 0 || i % narrow === 0) && (
        <span key={edge} style={{ left: `${((i + 0.5) / edges.length) * 100}%` }}
          className={[i % wide === 0 ? 'wide' : '', i % narrow === 0 ? 'narrow' : ''].join(' ')}>{axisLabel(edge, unit)}</span>
      ))}
    </div>
  );
};

type TimeChartProps = { series: Series; keys: Key[]; name: string; onZoom: (timeWindow: TimeWindow) => void };

/** Stacked columns over time. Hover or arrow keys read a bucket; a drag, or Enter, zooms in. */
export const TimeChart = ({ series, keys, name, onZoom }: TimeChartProps) => {
  const [active, setActive] = useState<number>();
  const [dragStart, setDragStart] = useState<number>();
  const [readout, setReadout] = useState<{ x: number; y: number }>();
  const { edges, counts } = series;
  const unit = bucketUnit(windowOf(series));
  const totals = edges.map((_, i) => sum(keys.map(key => counts[key.name]![i]!)));
  const max = Math.max(1, ...totals);
  const step = niceStep(max / 4);
  const top = Math.max(max, step);
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);

  const clear = () => {
    setActive(undefined);
    setDragStart(undefined);
  };
  const read = (event: PointerEvent) => {
    const index = bucketAt(event, edges.length);
    const { top: y } = event.currentTarget.getBoundingClientRect();
    setActive(index);
    setReadout({ x: event.clientX, y });
    return index;
  };
  const startDrag = (event: PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const index = read(event);
    setDragStart(index);
  };
  const endDrag = (event: PointerEvent) => {
    const index = bucketAt(event, edges.length);
    setDragStart(undefined);
    if (dragStart === undefined || dragStart === index) return;
    const timeWindow = bucketWindow(series, Math.min(dragStart, index), Math.max(dragStart, index));
    clear();
    onZoom(timeWindow);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') return clear();
    if (event.key === 'Enter' && active !== undefined && unit !== 'hour') {
      clear();
      return onZoom(bucketWindow(series, active));
    }
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    const { left, top: y, width } = event.currentTarget.getBoundingClientRect();
    const index = Math.max(0, Math.min(edges.length - 1, (active ?? edges.length) + move));
    setActive(index);
    setReadout({ x: left + ((index + 0.5) / edges.length) * width, y });
  };
  const isDragged = (index: number) =>
    dragStart !== undefined && active !== undefined && index >= Math.min(dragStart, active) && index <= Math.max(dragStart, active);
  const rows = active === undefined ? [] : [
    ...keys.toReversed().map(key => ({ label: key.label, value: counts[key.name]![active]!, color: key.color })).filter(row => row.value > 0),
    { label: 'total', value: totals[active] ?? 0 },
  ];

  return (
    <div className="time-chart">
      <div className="plot" tabIndex={0} role="group"
        aria-label={`${name} over time, ${sum(totals).toLocaleString()} in total. Left and right arrows read each value${unit === 'hour' ? '' : ', Enter zooms in'}.`}
        onPointerDown={startDrag} onPointerMove={read} onPointerUp={endDrag} onPointerCancel={clear}
        onPointerLeave={() => dragStart === undefined && clear()} onBlur={clear} onKeyDown={onKeyDown}>
        {ticks.map(tick => <span key={tick} className="tick" style={{ bottom: `${(tick / top) * 100}%` }}><small>{tick.toLocaleString()}</small></span>)}
        {edges.map((edge, i) => (
          <span key={edge} className={['column', i === active ? 'active' : '', isDragged(i) ? 'dragged' : ''].join(' ')}>
            {keys.map(key => counts[key.name]![i]! > 0 && (
              <i key={key.name} style={{ height: `${(counts[key.name]![i]! / top) * 100}%`, background: key.color }} />
            ))}
          </span>
        ))}
      </div>
      <TimeAxis series={series} />
      {readout && active !== undefined && edges[active] !== undefined && <Readout {...readout} title={bucketLabel(edges[active], unit)} rows={rows} />}
    </div>
  );
};

type HeatmapProps = {
  series: Series;
  sites: Key[];
  selected: string;
  onSelect: (site: string) => void;
  onZoom: (site: string, timeWindow?: TimeWindow) => void;
};

/** One row per site, one cell per bucket, all on the same shade scale. A click on a cell opens that site and day. */
export const Heatmap = ({ series, sites, selected, onSelect, onZoom }: HeatmapProps) => {
  const [readout, setReadout] = useState<ReadoutState>();
  const { edges, counts } = series;
  const unit = bucketUnit(windowOf(series));
  const rows = sites.map(site => ({ site, values: counts[site.name] ?? edges.map(() => 0) }));
  const max = Math.max(0, ...rows.flatMap(row => row.values));
  const step = heatStep(max);
  const read = (event: PointerEvent, site: Key, values: number[]) => {
    const index = bucketAt(event, edges.length);
    const title = bucketLabel(edges[index]!, unit);
    setReadout({ x: event.clientX, y: event.clientY + 14, title, rows: [{ label: site.label, value: values[index]!, color: site.color }] });
  };
  const open = (event: MouseEvent, site: Key) => {
    const index = bucketAt(event, edges.length);
    setReadout(undefined);
    onZoom(site.name, unit === 'hour' ? undefined : bucketWindow(series, index));
  };
  return (
    <div className="heatmap">
      <div className="heat-axis"><TimeAxis series={series} /></div>
      {rows.map(({ site, values }) => (
        <div key={site.name} className={selected === 'all' || selected === site.name ? 'heat-row' : 'heat-row dimmed'}>
          <button type="button" aria-pressed={selected === site.name} onClick={() => onSelect(site.name)}>
            <i className="swatch" style={{ background: site.color }} /><span>{site.label}</span><b>{sum(values).toLocaleString()}</b>
          </button>
          <div className="cells" onPointerMove={event => read(event, site, values)} onPointerLeave={() => setReadout(undefined)}
            onClick={event => open(event, site)}>
            {values.map((value, i) => <i key={edges[i]} data-level={heatLevel(value, step)} style={{ '--shade': site.color } as CSSProperties} />)}
          </div>
        </div>
      ))}
      <p className="heat-key">
        Shade: 1 {Array.from({ length: heatLevels }, (_, i) => <i key={i} data-level={i + 1} />)} over {(step * (heatLevels - 1)).toLocaleString()} per {unit}
      </p>
      {readout && <Readout {...readout} />}
    </div>
  );
};

export type Bar = { key: string; label: ReactNode; text: string; value: number; sites: Record<string, number>; isSelected?: boolean; onSelect?: () => void };

const collapsedRows = 10;

/** Bars sized against the largest row, each split by site. */
export const BarList = ({ bars, sites }: { bars: Bar[]; sites: Key[] }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const max = Math.max(1, ...bars.map(bar => bar.value));
  const shown = isExpanded ? bars : bars.slice(0, collapsedRows);
  return (
    <>
      <ul className="bars">
        {shown.map(bar => {
          const content = (
            <>
              <span className="bar-label">{bar.label}</span>
              <span className="bar-value">{bar.text}</span>
              <span className="track">
                <span className="fill" style={{ width: `${(bar.value / max) * 100}%` }}>
                  {sites.map(site => bar.sites[site.name] && (
                    <i key={site.name} title={`${site.label}: ${bar.sites[site.name]!.toLocaleString()}`}
                      style={{ flexGrow: bar.sites[site.name], background: site.color }} />
                  ))}
                </span>
              </span>
            </>
          );
          return (
            <li key={bar.key}>
              {bar.onSelect ? <button type="button" aria-pressed={bar.isSelected} onClick={bar.onSelect}>{content}</button> : <div>{content}</div>}
            </li>
          );
        })}
      </ul>
      {bars.length > collapsedRows && (
        <button type="button" className="text-button" onClick={() => setIsExpanded(!isExpanded)}>
          {isExpanded ? 'Show fewer' : `Show ${bars.length}`}
        </button>
      )}
    </>
  );
};
