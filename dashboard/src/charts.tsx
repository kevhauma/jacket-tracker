import type { CSSProperties, ReactNode } from 'react';

type Series = { label: string; className: string; values: number[] };

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Hand-written SVG line chart: one polyline per series over shared x labels. */
export function LineChart({ series, labels }: { series: Series[]; labels: string[] }) {
  const [width, height] = [600, 160];
  const max = Math.max(1, ...series.flatMap(s => s.values));
  const x = (i: number) => (labels.length > 1 ? (i / (labels.length - 1)) * width : width / 2);
  const y = (v: number) => height - (v / max) * (height - 4) - 2;
  return (
    <figure className="chart">
      <span className="chart-max">{max.toLocaleString()}</span>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img"
        aria-label={series.map(s => `${s.label}: ${sum(s.values).toLocaleString()}`).join(', ')}>
        {series.map(s => (
          <polyline key={s.label} className={s.className} vectorEffect="non-scaling-stroke"
            points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        ))}
      </svg>
      <figcaption>
        <span>{labels[0]}</span>
        <span className="legend">
          {series.map(s => <span key={s.label} className={s.className}>{s.label} {sum(s.values).toLocaleString()}</span>)}
        </span>
        <span>{labels.at(-1)}</span>
      </figcaption>
    </figure>
  );
}

type Row = { label: string; value: number } | { key: string; label: ReactNode; value: number };

/** A two-column table whose first cell carries a bar sized against the largest row; with `total`, values show as a share. */
export function BarTable({ head, rows, total }: { head: [string, string]; rows: Row[]; total?: number }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <table className="bars">
      <thead>
        <tr><th scope="col">{head[0]}</th><th scope="col">{head[1]}</th></tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={'key' in r ? r.key : r.label}>
            <td style={{ '--bar-width': `${(r.value / max) * 100}%` } as CSSProperties}>{r.label}</td>
            <td title={r.value.toLocaleString()}>
              {total ? (r.value / total).toLocaleString([], { style: 'percent', maximumFractionDigits: 1 }) : r.value.toLocaleString()}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
