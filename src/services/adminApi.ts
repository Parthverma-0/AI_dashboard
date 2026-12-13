import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

/** Account operations run in the admin-users Edge Function with the service key. */
export async function adminUsers<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin-users', { body });
  if (error instanceof FunctionsHttpError) {
    const detail = await error.context.json().catch(() => null);
    throw new Error(detail?.error ?? 'The request failed');
  }
  if (error) throw new Error('Could not reach the account service. Check that the admin-users function is deployed.');
  return data as T;
}
