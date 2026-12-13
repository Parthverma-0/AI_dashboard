import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeader, Query } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { pollEvery, useRealtime } from '../realtime/useRealtime';

interface Note { id: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }

function useNotifications(connected = false) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['notifications'],
    refetchInterval: pollEvery(connected),
    queryFn: async () => {
      const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(50);
      if (error) throw new Error(error.message);
      return data as Note[];
    },
  });
  const markRead = async (ids: string[]) => {
    if (!ids.length) return;
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
    if (!error) await client.invalidateQueries({ queryKey: ['notifications'] });
  };
  return { query, markRead };
}

function NoteList({ notes, onOpen }: { notes: Note[]; onOpen: (note: Note) => void }) {
  if (!notes.length) return <EmptyState title="No notifications">Class activity will appear here.</EmptyState>;
  return (
    <ul>
      {notes.map((n) => (
        <li key={n.id} className="border-b border-line last:border-0">
          <button type="button" onClick={() => onOpen(n)} className="flex w-full gap-2 px-4 py-2.5 text-left hover:bg-canvas">
            <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-accent'}`} aria-label={n.read_at ? 'Read' : 'Unread'} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{n.title}</span>
              <span className="block text-xs text-muted">{n.body}</span>
              <span className="block text-xs text-muted">{formatDateTime(n.created_at)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { me } = useAuth();
  // The only subscriber to the personal channel. A new notice also refreshes the
  // student's live-class list, so a session appears as soon as the teacher starts it.
  const connected = useRealtime(me ? [`user:${me.id}`] : [], ['notifications', 'student_overview']);
  const { query, markRead } = useNotifications(connected);
  const unread = query.data?.filter((n) => !n.read_at).length ?? 0;
  const openNote = (n: Note) => {
    setOpen(false);
    void markRead([n.id]);
    if (n.link) navigate(n.link);
  };
  return (
    <div className="relative">
      <Button variant="ghost" onClick={() => setOpen((o) => !o)} aria-label={`Notifications, ${unread} unread`} aria-expanded={open}>
        <Bell className="size-5" />
        {unread > 0 && <span className="rounded bg-accent px-1 text-xs font-semibold text-white">{unread}</span>}
      </Button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 max-h-[70vh] w-80 overflow-y-auto rounded-lg border border-line bg-surface shadow-lg">
          <NoteList notes={query.data?.slice(0, 10) ?? []} onOpen={openNote} />
          <button type="button" className="w-full border-t border-line px-4 py-2 text-xs font-medium text-accent"
            onClick={() => { setOpen(false); navigate(`/${me!.role}/notifications`); }}>View all</button>
        </div>
      )}
    </div>
  );
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const { query, markRead } = useNotifications();
  const unread = query.data?.filter((n) => !n.read_at).map((n) => n.id) ?? [];
  return (
    <>
      <PageHeader title="Notifications" actions={<Button disabled={!unread.length} onClick={() => void markRead(unread)}>Mark all read</Button>} />
      <Card flush>
        <Query query={query}>
          {(notes) => <NoteList notes={notes} onOpen={(n) => { void markRead([n.id]); if (n.link) navigate(n.link); }} />}
        </Query>
      </Card>
    </>
  );
}
