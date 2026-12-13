import { lazy } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DataTable } from '../../components/DataTable';
import { Badge, Card, PageHeader, Query } from '../../components/ui';
import { useRpc } from '../../services/api';

const CodingWorkspace = lazy(() => import('./CodingWorkspace').then((m) => ({ default: m.CodingWorkspace })));

interface Row { id: string; title: string; difficulty: string; category: string; topic: string; attempts: number; solved: boolean }

const CATEGORY: Record<string, string> = { course: 'Course', dsa: 'DSA', programming: 'Programming' };

export function CodingList() {
  const query = useRpc<Row[]>('coding_list');
  return (
    <>
      <PageHeader title="Coding practice" subtitle="Python and JavaScript run in your browser. Java and C++ are not available yet." />
      <Card flush>
        <Query query={query}>
          {(rows) => (
            <DataTable rows={rows} rowKey={(r) => r.id} searchable empty="No problems published yet"
              columns={[
                { header: 'Problem', value: (r) => r.title, cell: (r) => <Link className="font-medium text-accent hover:underline" to={`/student/coding/${r.id}`}>{r.title}</Link> },
                { header: 'Track', value: (r) => CATEGORY[r.category], cell: (r) => CATEGORY[r.category] },
                { header: 'Topic', value: (r) => r.topic, cell: (r) => r.topic },
                { header: 'Difficulty', value: (r) => ['easy', 'medium', 'hard'].indexOf(r.difficulty), cell: (r) => <Badge>{r.difficulty}</Badge> },
                { header: 'Status', value: (r) => (r.solved ? 'Solved' : r.attempts ? 'Attempted' : 'New'), cell: (r) => <Badge tone={r.solved ? 'good' : r.attempts ? 'warn' : 'neutral'}>{r.solved ? 'Solved' : r.attempts ? `${r.attempts} attempt(s)` : 'New'}</Badge> },
              ]} />
          )}
        </Query>
      </Card>
    </>
  );
}

export function CodingProblemPage() {
  const { problemId = '' } = useParams();
  return (
    <>
      <PageHeader title="Solve" crumbs={[['Coding practice', '/student/coding'], ['Problem']]} />
      <CodingWorkspace problemId={problemId} />
    </>
  );
}
