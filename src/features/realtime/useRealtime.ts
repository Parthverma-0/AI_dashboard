import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

/**
 * Subscribes to private broadcast topics. Messages carry no data: they only mark
 * queries stale, so duplicates are harmless and authorisation stays with RLS.
 * Returns false while disconnected; callers then poll faster.
 */
export function useRealtime(topics: string[], queryFns: string[]) {
  const client = useQueryClient();
  const [connected, setConnected] = useState(false);
  const key = topics.join('|');
  const fns = queryFns.join('|');

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const names = fns.split('|');
    const refresh = () => {
      // A short delay folds a burst of pings (a whole class submitting) into one refetch.
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void client.invalidateQueries({ predicate: (q) => names.includes(String(q.queryKey[0])) });
      }, 250);
    };

    const channels: ReturnType<typeof supabase.channel>[] = [];
    void (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      for (const topic of key.split('|')) {
        channels.push(
          supabase.channel(topic, { config: { private: true } })
            .on('broadcast', { event: '*' }, refresh)
            .subscribe((status) => {
              setConnected(status === 'SUBSCRIBED');
              if (status === 'SUBSCRIBED') refresh(); // catch up after (re)connecting
            }),
        );
      }
    })();

    const catchUp = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', catchUp);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', catchUp);
      for (const channel of channels) void supabase.removeChannel(channel);
    };
  }, [key, fns, client]);

  return connected;
}

/** Fallback polling interval: slow while realtime is healthy, quicker when it is not. */
export const pollEvery = (connected: boolean) => (connected ? 30_000 : 5_000);
