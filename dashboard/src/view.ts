import type { Dimension, EventType, Group } from '../../src/dashboard/server.ts';
import { presets, type Preset, type Range } from './time.ts';

export const dimensionLabels: Record<Dimension, string> = {
  path: 'Pages', referrer: 'Referrers', browser: 'Browser', os: 'OS',
  device: 'Device type', screen: 'Screen', viewport: 'Viewport', lang: 'Language',
};
export const dimensionNames = Object.keys(dimensionLabels) as Dimension[];

export const groupLabels: Record<EventType, Partial<Record<Group, string>>> = {
  page: { site: 'Site', device: 'Device type', browser: 'Browser', os: 'OS' },
  api: { site: 'Site', status: 'Status' },
};

export type Filters = Partial<Record<Dimension, string>>;
export type View = { site: string; range: Range; filters: Filters; type: EventType; group: Group; list: Dimension };

export const defaultRange: Range = { preset: '7d' };

const readRange = (params: URLSearchParams): Range => {
  const preset = params.get('range') as Preset;
  if (presets.includes(preset)) return { preset };
  const from = Number(params.get('from'));
  const to = Number(params.get('to'));
  return from > 0 && to > from ? { from, to } : defaultRange;
};

/** The view lives in the URL query, so it can be bookmarked and survives a reload. */
export const readView = (search: string): View => {
  const params = new URLSearchParams(search);
  const type = params.get('type') === 'api' ? 'api' : 'page';
  const group = params.get('group') as Group;
  const list = params.get('list') as Dimension;
  const filters = dimensionNames.flatMap(name => (params.has(name) ? [[name, params.get(name)]] : []));
  return {
    site: params.get('site') ?? 'all',
    range: readRange(params),
    filters: Object.fromEntries(filters) as Filters,
    type,
    group: Object.hasOwn(groupLabels[type], group) ? group : 'site',
    list: dimensionNames.includes(list) ? list : 'path',
  };
};

export const toQuery = (parameters: Record<string, string | number | undefined>): string => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(parameters)) if (value !== undefined) params.set(name, `${value}`);
  return `${params}`;
};

export const writeView = ({ site, range, filters, type, group, list }: View): string => {
  const rangeParameters = 'preset' in range ? { range: range.preset } : range;
  return toQuery({ site, ...rangeParameters, type, group, list, ...filters });
};
