import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from '../../lib/supabase';
import { rpc } from '../../services/api';
import type { Me } from '../../types/domain';

interface Auth {
  ready: boolean;
  session: Session | null;
  me: Me | null;
  error: Error | null;
  recovering: boolean;
  signOut: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'USER_UPDATED') setRecovering(false);
      if (event === 'SIGNED_OUT') client.clear(); // never show one user's cache to the next
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  const userId = session?.user.id;
  const me = useQuery({ queryKey: ['get_me', userId], queryFn: () => rpc<Me | null>('get_me'), enabled: !!userId, staleTime: 60_000 });

  const value: Auth = {
    ready: session !== undefined && (!userId || !me.isPending),
    session: session ?? null,
    me: userId ? me.data ?? null : null,
    error: me.error,
    recovering,
    refresh: () => me.refetch(),
    signOut: async () => {
      const { error } = await supabase.auth.signOut();
      if (error) await supabase.auth.signOut({ scope: 'local' }); // offline: still clear this device
      client.clear();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside AuthProvider');
  return auth;
}
