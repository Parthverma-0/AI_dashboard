import { Link } from 'react-router-dom';
import { DataTable } from '../../components/DataTable';
import { Card, PageHeader, Query, StatusBadge } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import { useRpc } from '../../services/api';

export interface TeacherClass {
  assignment_id: string; section: string; semester: number; subject_id: string; subject: string; code: string;
  students: number; total_modules: number; completed_modules: number; sessions: number; avg_percent: number | null; live_session_id: string | null;
}
export interface SessionSummary {
  id: string; status: string; started_at: string; ended_at: string | null; section: string; subject: string; modules: string; participants: number; activities: number;
}
export interface AssignmentDetail {
  assignment_id: string; section: string; semester: number; subject: string;
  students: { id: string; name: string; roll_no: string; attended: number; assigned: number; submitted: number; percent: number | null }[];
  units: { id: string; position: number; title: string; modules: { id: string; position: number; title: string; summary: string; status: string; completed_at: string | null; problems: { id: string; title: string }[] }[] }[];
  sessions: SessionSummary[];
}

export function SessionTable({ sessions }: { sessions: SessionSummary[] }) {
  return (
    <DataTable rows={sessions} rowKey={(s) => s.id} searchable pageSize={20} empty="No sessions yet" emptyHint="Start teaching a module to create one."
      columns={[
        { header: 'Started', value: (s) => s.started_at, cell: (s) => formatDateTime(s.started_at) },
        { header: 'Class', value: (s) => s.section, cell: (s) => s.section },
        { header: 'Subject', value: (s) => s.subject, cell: (s) => s.subject },
        { header: 'Modules', value: (s) => s.modules, cell: (s) => s.modules },
        { header: 'Joined', align: 'right', value: (s) => s.participants, cell: (s) => s.participants },
        { header: 'Activities', align: 'right', value: (s) => s.activities, cell: (s) => s.activities },
        { header: 'Status', value: (s) => s.status, cell: (s) => <StatusBadge status={s.status} /> },
        { header: '', cell: (s) => <Link className="font-medium text-accent" to={s.status === 'live' ? `/teacher/live/${s.id}` : `/teacher/sessions/${s.id}`}>{s.status === 'live' ? 'Open' : 'Report'}</Link> },
      ]} />
  );
}

export function SessionHistory() {
  const query = useRpc<SessionSummary[]>('teacher_sessions');
  return (
    <>
      <PageHeader title="Session history" subtitle="Your 30 most recent sessions." />
      <Card flush><Query query={query}>{(rows) => <SessionTable sessions={rows} />}</Query></Card>
    </>
  );
}
