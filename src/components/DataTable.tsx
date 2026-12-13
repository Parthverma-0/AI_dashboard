import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { EmptyState } from './ui';

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** Provide to make the column sortable and searchable. */
  value?: (row: T) => string | number | null | undefined;
  align?: 'right';
}

export function DataTable<T>({ rows, columns, rowKey, empty = 'Nothing to show yet', emptyHint, searchable, toolbar, pageSize = 50 }:
  { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; empty?: string; emptyHint?: string; searchable?: boolean; toolbar?: ReactNode; pageSize?: number }) {
  const [sort, setSort] = useState<{ index: number; asc: boolean } | null>(null);
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(0);

  const visible = useMemo(() => {
    const needle = term.trim().toLowerCase();
    let out = needle
      ? rows.filter((r) => columns.some((c) => String(c.value?.(r) ?? '').toLowerCase().includes(needle)))
      : rows;
    const get = sort && columns[sort.index]?.value;
    if (sort && get) {
      out = [...out].sort((a, b) => {
        const x = get(a), y = get(b);
        if (x == null) return 1;
        if (y == null) return -1;
        const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return sort.asc ? order : -order;
      });
    }
    return out;
  }, [rows, columns, term, sort]);

  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const current = Math.min(page, pages - 1);

  return (
    <div>
      {(searchable || toolbar) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          {searchable && (
            <label className="relative">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted" aria-hidden />
              <input className="input w-64 pl-8" placeholder="Search" aria-label="Search table" value={term}
                onChange={(e) => { setTerm(e.target.value); setPage(0); }} />
            </label>
          )}
          {toolbar}
        </div>
      )}
      {visible.length === 0 ? (
        <EmptyState title={term ? 'No matches' : empty}>{term ? 'Try a different search.' : emptyHint}</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-canvas/60 text-xs text-muted">
              <tr>
                {columns.map((c, i) => (
                  <th key={c.header} scope="col" className={`px-3 py-2 font-medium whitespace-nowrap ${c.align === 'right' ? 'text-right' : ''}`}
                    aria-sort={sort?.index === i ? (sort.asc ? 'ascending' : 'descending') : undefined}>
                    {c.value ? (
                      <button type="button" className="inline-flex items-center gap-1 hover:text-ink"
                        onClick={() => setSort({ index: i, asc: sort?.index === i ? !sort.asc : true })}>
                        {c.header}
                        {sort?.index === i && (sort.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                      </button>
                    ) : c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.slice(current * pageSize, (current + 1) * pageSize).map((row) => (
                <tr key={rowKey(row)} className="border-b border-line last:border-0 hover:bg-canvas/50">
                  {columns.map((c) => (
                    <td key={c.header} className={`px-3 py-2 align-middle ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>{c.cell(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-end gap-3 border-t border-line px-3 py-2 text-xs text-muted">
          <button type="button" className="disabled:opacity-40" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
          <span>Page {current + 1} of {pages}</span>
          <button type="button" className="disabled:opacity-40" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
