import { BarSeries } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Card, PageHeader, ProgressBar, Query, Stat, StatRow, StatusBadge } from '../../components/ui';
import { formatDateTime, percentText, ratio } from '../../lib/format';
import { useRpc } from '../../services/api';
import { useTable } from './Crud';

interface Overview {
  students: number; teachers: number; departments: number; classes: number; live_sessions: number; sessions_total: number;
  engagement: number | null; completed_modules: number; planned_modules: number;
  placement: { attempts: number; students: number; avg_percent: number | null; coding_solved: number };
  daily_sessions: { day: string; sessions: number }[];
  by_department: { id: string; code: string; name: string; students: number; teachers: number; avg_percent: number | null }[];
  by_class: { assignment_id: string; section: string; subject: string; teacher: string; sessions: number; completed: number; total: number; avg_percent: number | null }[];
  recent_sessions: { id: string; status: string; started_at: string; teacher: string; section: string; subject: string; module: string; participants: number }[];
}

export function AdminOverview() {
  const query = useRpc<Overview>('admin_overview', {}, { refetchInterval: 20_000 });
  return (
    <>
      <PageHeader title="College overview" />
      <Query query={query}>
        {(d) => (
          <>
            <StatRow>
              <Stat label="Active students" value={d.students} />
              <Stat label="Active teachers" value={d.teachers} />
              <Stat label="Departments / sections" value={`${d.departments} / ${d.classes}`} />
              <Stat label="Live sessions" value={d.live_sessions} hint={`${d.sessions_total} held in total`} />
              <Stat label="Activity submission rate" value={percentText(d.engagement)} />
              <Stat label="Modules completed" value={`${ratio(d.completed_modules, d.planned_modules)}%`} hint={`${d.completed_modules} of ${d.planned_modules} class-modules`} />
              <Stat label="Placement tests taken" value={d.placement.attempts} hint={`${d.placement.students} students · average ${percentText(d.placement.avg_percent)}`} />
              <Stat label="Coding problems solved" value={d.placement.coding_solved} />
            </StatRow>
            <div className="mb-4 grid gap-4 lg:grid-cols-2">
              <Card title="Sessions per day, last 14 days">
                <BarSeries data={d.daily_sessions.map((x) => ({ label: x.day.slice(5), value: x.sessions }))} />
              </Card>
              <Card title="Average assessment score by department">
                <BarSeries unit="%" max={100} emptyText="No submitted assessments yet" data={d.by_department.map((x) => ({ label: x.code, value: x.avg_percent }))} />
              </Card>
            </div>
            <Card title="Departments" className="mb-4" flush>
              <DataTable rows={d.by_department} rowKey={(x) => x.id} empty="No departments yet" emptyHint="Create one under Academic structure."
                columns={[
                  { header: 'Department', value: (x) => x.name, cell: (x) => `${x.code} · ${x.name}` },
                  { header: 'Students', align: 'right', value: (x) => x.students, cell: (x) => x.students },
                  { header: 'Teachers', align: 'right', value: (x) => x.teachers, cell: (x) => x.teachers },
                  { header: 'Average score', align: 'right', value: (x) => x.avg_percent, cell: (x) => percentText(x.avg_percent) },
                ]} />
            </Card>
            <Card title="Class and teacher progress" className="mb-4" flush>
              <DataTable rows={d.by_class} rowKey={(x) => x.assignment_id} searchable pageSize={20} empty="No teaching assignments yet"
                columns={[
                  { header: 'Class', value: (x) => x.section, cell: (x) => x.section },
                  { header: 'Subject', value: (x) => x.subject, cell: (x) => x.subject },
                  { header: 'Teacher', value: (x) => x.teacher, cell: (x) => x.teacher },
                  { header: 'Sessions', align: 'right', value: (x) => x.sessions, cell: (x) => x.sessions },
                  { header: 'Modules', value: (x) => ratio(x.completed, x.total), cell: (x) => <ProgressBar done={x.completed} total={x.total} /> },
                  { header: 'Average score', align: 'right', value: (x) => x.avg_percent, cell: (x) => percentText(x.avg_percent) },
                ]} />
            </Card>
            <Card title="Session history" flush>
              <DataTable rows={d.recent_sessions} rowKey={(x) => x.id} searchable empty="No sessions yet"
                columns={[
                  { header: 'Started', value: (x) => x.started_at, cell: (x) => formatDateTime(x.started_at) },
                  { header: 'Teacher', value: (x) => x.teacher, cell: (x) => x.teacher },
                  { header: 'Class', value: (x) => x.section, cell: (x) => x.section },
                  { header: 'Subject', value: (x) => x.subject, cell: (x) => x.subject },
                  { header: 'Module', value: (x) => x.module, cell: (x) => x.module },
                  { header: 'Joined', align: 'right', value: (x) => x.participants, cell: (x) => x.participants },
                  { header: 'Status', value: (x) => x.status, cell: (x) => <StatusBadge status={x.status} /> },
                ]} />
            </Card>
          </>
        )}
      </Query>
    </>
  );
}

export function AuditLog() {
  const logs = useTable<{ id: number; actor_id: string | null; action: string; entity: string; entity_id: string | null; created_at: string }>('audit_logs', '-id');
  const admins = useTable<{ id: string; full_name: string }>('profiles', 'full_name', { role: 'admin' });
  const who = (id: string | null) => admins.data?.find((a) => a.id === id)?.full_name ?? (id ? 'Unknown' : 'System setup');
  return (
    <>
      <PageHeader title="Audit log" subtitle="Administrative changes. The 500 most recent entries, newest first." />
      <Card flush>
        <Query query={logs}>
          {(rows) => (
            <DataTable rows={rows} rowKey={(r) => String(r.id)} searchable empty="No administrative actions yet"
              columns={[
                { header: 'When', value: (r) => r.created_at, cell: (r) => formatDateTime(r.created_at) },
                { header: 'Who', value: (r) => who(r.actor_id), cell: (r) => who(r.actor_id) },
                { header: 'Action', value: (r) => r.action, cell: (r) => r.action },
                { header: 'Record type', value: (r) => r.entity, cell: (r) => r.entity },
                { header: 'Record', value: (r) => r.entity_id, cell: (r) => <code className="text-xs">{r.entity_id?.slice(0, 8)}</code> },
              ]} />
          )}
        </Query>
      </Card>
    </>
  );
}
