// One list + form + delete pattern for administrator-managed tables.
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { DataTable, type Column } from '../../components/DataTable';
import { Button, Card, ErrorNote, Field, Modal, Query } from '../../components/ui';
import { table, useCommand } from '../../services/api';

export interface FieldSpec {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'textarea' | 'select' | 'checkbox';
  options?: [string, string][];
  required?: boolean;
  initial?: string | number | boolean;
  hint?: string;
  /** Converts the stored value for the form and back. */
  format?: (stored: any) => string;
  parse?: (input: string) => unknown;
}

export function useTable<T = any>(name: string, order?: string, filters?: Record<string, string>, enabled = true) {
  return useQuery<T[], Error>({ queryKey: ['table', name, order, filters], queryFn: () => table.list<T>(name, order, filters), enabled });
}

export const options = (rows: any[] | undefined, label: (r: any) => string): [string, string][] =>
  (rows ?? []).map((r) => [r.id, label(r)]);

export function RecordForm({ fields, initial, onSubmit, busy, error, submitLabel = 'Save', children }:
  { fields: FieldSpec[]; initial?: Record<string, any>; onSubmit: (values: Record<string, unknown>) => void; busy: boolean; error: unknown; submitLabel?: string; children?: ReactNode }) {
  const [values, setValues] = useState<Record<string, any>>(() => Object.fromEntries(fields.map((f) => {
    const stored = initial?.[f.name] ?? f.initial;
    return [f.name, f.type === 'checkbox' ? !!stored : f.format && stored !== undefined ? f.format(stored) : stored ?? ''];
  })));
  const set = (name: string, value: unknown) => setValues((v) => ({ ...v, [name]: value }));
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      onSubmit(Object.fromEntries(fields.map((f) => {
        const raw = values[f.name];
        if (f.type === 'checkbox') return [f.name, raw];
        const text = String(raw).trim();
        if (f.parse) return [f.name, f.parse(String(raw))];
        if (f.type === 'number') return [f.name, text === '' ? null : Number(text)];
        return [f.name, text === '' && !f.required ? (f.type === 'textarea' || f.type === undefined ? '' : null) : f.type === 'textarea' ? raw : text];
      })));
    }}>
      {fields.map((f) => f.type === 'checkbox' ? (
        <label key={f.name} className="flex items-center gap-2"><input type="checkbox" checked={values[f.name]} onChange={(e) => set(f.name, e.target.checked)} /> {f.label}</label>
      ) : (
        <Field key={f.name} label={f.label} hint={f.hint}>
          {f.type === 'select' ? (
            <select className="input" required={f.required} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)}>
              <option value="">{f.required ? 'Select…' : 'None'}</option>
              {f.options?.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          ) : f.type === 'textarea' ? (
            <textarea className="input min-h-32 font-mono text-xs" required={f.required} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />
          ) : (
            <input className="input" type={f.type ?? 'text'} step={f.type === 'number' ? 'any' : undefined} required={f.required} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />
          )}
        </Field>
      ))}
      {children}
      <ErrorNote error={error} />
      <Button type="submit" variant="primary" busy={busy}>{submitLabel}</Button>
    </form>
  );
}

export function CrudSection({ title, tableName, fields, columns, order = 'created_at', filters, keys = ['id'], fixed, rowActions, editable = true, empty, searchable = true }:
  {
    title: string; tableName: string; fields: FieldSpec[]; columns: Column<any>[]; order?: string; filters?: Record<string, string>;
    keys?: string[]; fixed?: Record<string, unknown>; rowActions?: (row: any) => ReactNode; editable?: boolean; empty?: string; searchable?: boolean;
  }) {
  const query = useTable(tableName, order, filters);
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const match = (row: any) => Object.fromEntries(keys.map((k) => [k, row[k]]));
  const save = useCommand<Record<string, unknown>>(
    async (values) => { if (editing === 'new') await table.insert(tableName, { ...values, ...fixed }); else await table.update(tableName, match(editing), values); },
    () => setEditing(null));
  const remove = useCommand<any>((row) => table.remove(tableName, match(row)));
  const open = (value: any) => { save.reset(); setEditing(value); };

  return (
    <Card title={title} flush actions={<Button size="sm" onClick={() => open('new')}><Plus className="size-3.5" /> Add</Button>}>
      {remove.error && <div className="p-3"><ErrorNote error={remove.error} /></div>}
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} rowKey={(r) => keys.map((k) => r[k]).join(':')} searchable={searchable} pageSize={25} empty={empty ?? 'No records yet'} emptyHint="Use Add to create one."
            columns={[...columns, {
              header: '', cell: (row) => (
                <span className="flex justify-end gap-1">
                  {rowActions?.(row)}
                  {editable && <Button size="sm" variant="ghost" onClick={() => open(row)}>Edit</Button>}
                  <Button size="sm" variant="ghost" className="text-bad" disabled={remove.isPending}
                    onClick={() => { if (confirm('Delete this record? Related content may be removed with it.')) remove.mutate(row); }}>Delete</Button>
                </span>
              ),
            }]} />
        )}
      </Query>
      {editing && (
        <Modal title={editing === 'new' ? `Add to ${title.toLowerCase()}` : `Edit ${title.toLowerCase()}`} onClose={() => setEditing(null)}>
          <RecordForm fields={fields} initial={editing === 'new' ? undefined : editing} onSubmit={(v) => save.mutate(v)} busy={save.isPending} error={save.error} />
        </Modal>
      )}
    </Card>
  );
}
