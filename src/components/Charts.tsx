import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from './ui';

/** One chart form for the whole app: a single-series bar chart with a zero baseline. */
export function BarSeries({ data, unit = '', max, height = 220, emptyText = 'No data yet' }:
  { data: { label: string; value: number | null }[]; unit?: string; max?: number; height?: number; emptyText?: string }) {
  const rows = data.filter((d) => d.value != null);
  if (!rows.length) return <EmptyState title={emptyText} />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -16 }}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--color-line)' }} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} />
        <YAxis domain={[0, max ?? 'auto']} allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} />
        <Tooltip cursor={{ fill: 'var(--color-canvas)' }} formatter={(v) => [`${v}${unit}`, 'Value']} />
        <Bar dataKey="value" fill="var(--color-accent)" radius={[3, 3, 0, 0]} maxBarSize={44} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
