const hour = 3_600_000;
const day = 24 * hour;

export const presets = ['24h', '7d', '30d', '12mo'] as const;
export type Preset = (typeof presets)[number];
export type TimeWindow = { from: number; to: number };
export type Range = { preset: Preset } | TimeWindow;
type Unit = 'hour' | 'day' | 'week';

/** Local midnight, `offset` days away. Calendar days, because a day is 23 or 25 hours long when the clock changes. */
export const startOfDay = (ts: number, offset = 0): number => {
  const date = new Date(ts);
  const dayOfMonth = date.getDate();
  date.setHours(0, 0, 0, 0);
  date.setDate(dayOfMonth + offset);
  return date.getTime();
};

const presetStart: Record<Preset, (now: number) => number> = {
  '24h': now => new Date(now).setMinutes(0, 0, 0) - 23 * hour,
  '7d': now => startOfDay(now, -6),
  '30d': now => startOfDay(now, -29),
  '12mo': now => startOfDay(now, -363),
};

export const resolveRange = (range: Range, now: number): TimeWindow =>
  'preset' in range ? { from: presetStart[range.preset](now), to: now } : range;

// 49 hours: two days, one of them with the extra hour.
export const bucketUnit = ({ from, to }: TimeWindow): Unit =>
  to - from <= 49 * hour ? 'hour' : to - from <= 62 * day ? 'day' : 'week';

const nextEdge: Record<Unit, (edge: number) => number> = {
  hour: edge => edge + hour,
  day: edge => startOfDay(edge, 1),
  week: edge => startOfDay(edge, 7),
};

/** The start of every bucket in the window; the last bucket ends at `to`. */
export const bucketEdges = (timeWindow: TimeWindow): number[] => {
  const unit = bucketUnit(timeWindow);
  const edges = [];
  for (let edge = timeWindow.from; edge < timeWindow.to; edge = nextEdge[unit](edge)) edges.push(edge);
  return edges;
};

const shortDay = { day: 'numeric', month: 'short' } as const;
export const dayLabel = (ts: number) => new Date(ts).toLocaleDateString([], shortDay);

export const bucketLabel = (edge: number, unit: Unit): string => {
  const date = new Date(edge);
  if (unit === 'hour') return date.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  if (unit === 'day') return date.toLocaleDateString([], { weekday: 'short', ...shortDay });
  return `Week of ${dayLabel(edge)}`;
};

export const axisLabel = (edge: number, unit: Unit): string =>
  unit === 'hour' ? new Date(edge).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : dayLabel(edge);

export const windowLabel = ({ from, to }: TimeWindow): string => {
  const [first, last] = [dayLabel(from), dayLabel(to - 1)];
  return first === last ? first : `${first} to ${last}`;
};

/** The value format of `<input type="date">`, in local time. */
export const toDateInput = (ts: number): string => {
  const date = new Date(ts);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const dayOfMonth = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${dayOfMonth}`;
};

export const fromDateInput = (value: string): number => new Date(`${value}T00:00`).getTime();
