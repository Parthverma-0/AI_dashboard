import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';

/** Every classroom read and write goes through a database function that authorises the caller. */
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

type Options<T> = Omit<UseQueryOptions<T, Error>, 'queryKey' | 'queryFn'>;

export function useRpc<T = any>(fn: string, args: Record<string, unknown> = {}, options: Options<T> = {}) {
  return useQuery<T, Error>({ queryKey: [fn, args], queryFn: () => rpc<T>(fn, args), ...options });
}

export function usePagedRpc<T = any>(fn: string, args: Record<string, unknown>) {
  return useQuery<T, Error>({ queryKey: [fn, args], queryFn: () => rpc<T>(fn, args), placeholderData: keepPreviousData });
}

/** Runs a command, then refreshes whatever is on screen. */
export function useCommand<V = void, R = unknown>(run: (vars: V) => Promise<R>, onDone?: (result: R) => void) {
  const client = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: run,
    onSuccess: async (result) => {
      await client.invalidateQueries();
      onDone?.(result);
    },
  });
}

/** Plain table access, used by administrator screens (guarded by RLS). */
export const table = {
  async list<T = any>(name: string, order = 'created_at', filters: Record<string, string> = {}): Promise<T[]> {
    // A leading "-" sorts newest or highest first.
    let query = supabase.from(name).select('*').order(order.replace(/^-/, ''), { ascending: !order.startsWith('-') });
    for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
    const { data, error } = await query.limit(500);
    if (error) throw new Error(error.message);
    return data as T[];
  },
  async insert(name: string, row: Record<string, unknown>) {
    const { data, error } = await supabase.from(name).insert(row).select('*').single();
    if (error) throw new Error(error.message);
    return data as any;
  },
  async update(name: string, match: Record<string, string>, patch: Record<string, unknown>) {
    const { data, error } = await supabase.from(name).update(patch).match(match).select('*');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Nothing was updated. You may not have permission.');
  },
  async remove(name: string, match: Record<string, string>) {
    const { error } = await supabase.from(name).delete().match(match);
    if (error) {
      throw new Error(error.message.includes('foreign key')
        ? 'This record is still in use (for example by sessions or enrolments) and cannot be deleted.'
        : error.message);
    }
  },
};
