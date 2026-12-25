// The clocks go back on 25 October 2026 and forward on 29 March 2026.
process.env.TZ = 'Europe/Brussels';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heatLevel, heatStep, niceStep } from './scale.ts';
import { bucketEdges, bucketUnit, fromDateInput, resolveRange, startOfDay, toDateInput } from './time.ts';
import { readView, type View, writeView } from './view.ts';

const hour = 3_600_000;
const now = new Date('2026-12-25T14:20:00').getTime();
const edgesOf = (from: string, to: string) => bucketEdges({ from: fromDateInput(from), to: fromDateInput(to) });

test('daily buckets start at local midnight on both sides of a clock change', () => {
  for (const [from, to, length] of [['2026-10-23', '2026-10-28', 25], ['2026-03-27', '2026-04-01', 23]] as const) {
    const edges = edgesOf(from, to);
    assert.equal(edges.length, 5);
    assert.ok(edges.every(edge => edge === startOfDay(edge)));
    assert.equal((edges[3]! - edges[2]!) / hour, length);
  }
});

test('the presets fit the server limits, and end now', () => {
  for (const [preset, unit, count] of [['24h', 'hour', 24], ['7d', 'day', 7], ['30d', 'day', 30], ['12mo', 'week', 52]] as const) {
    const timeWindow = resolveRange({ preset }, now);
    const edges = bucketEdges(timeWindow);
    assert.equal(bucketUnit(timeWindow), unit);
    assert.equal(edges.length, count);
    assert.equal(edges[0], timeWindow.from);
    assert.ok(edges.at(-1)! < timeWindow.to);
  }
  assert.ok(edgesOf('2026-10-24', '2026-10-26').length === 49, 'two days with the extra hour stay hourly');
});

test('a date input value survives the round trip', () => {
  assert.equal(toDateInput(fromDateInput('2026-03-29')), '2026-03-29');
});

test('a view survives the URL; a broken URL falls back', () => {
  const view: View = {
    site: 'a', range: { from: 1, to: 2 }, type: 'page', group: 'browser', list: 'referrer',
    filters: { referrer: 'https://news.test/?a=1&b=2', screen: '390×844' },
  };
  assert.deepEqual(readView(`?${writeView(view)}`), view);
  assert.deepEqual(readView('?site=b&range=30d').range, { preset: '30d' }, 'old bookmarks still work');
  assert.deepEqual(readView('?range=5y&from=9&to=1&type=x&group=status&list=ua'),
    { site: 'all', range: { preset: '7d' }, type: 'page', group: 'site', list: 'path', filters: {} });
});

test('the busiest cell gets the darkest shade, an empty one none', () => {
  for (const max of [1, 4, 6, 74, 3474]) {
    const step = heatStep(max);
    assert.equal(heatLevel(0, step), 0);
    assert.equal(heatLevel(1, step), 1);
    if (max >= 5) assert.ok(heatLevel(max, step) >= 3, `${max}`);
  }
  assert.equal(heatLevel(74, heatStep(74)), 5);
  assert.deepEqual([0, 1, 3, 49, 51].map(niceStep), [1, 1, 5, 50, 100]);
});
