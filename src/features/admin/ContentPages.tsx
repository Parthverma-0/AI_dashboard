import { useState } from 'react';
import { Badge, Button, PageHeader } from '../../components/ui';
import { CrudSection, options, useTable } from './Crud';

const text = (key: string, header: string) => ({ header, value: (r: any) => r[key], cell: (r: any) => r[key] });
const active = { header: 'State', cell: (r: any) => <Badge tone={r.is_active ? 'good' : 'neutral'}>{r.is_active ? 'Active' : 'Off'}</Badge> };

export function CodingAdminPage() {
  const modules = useTable('modules', 'title');
  const [problem, setProblem] = useState<{ id: string; title: string } | null>(null);
  return (
    <>
      <PageHeader title="Coding problems" subtitle="Programs read standard input and write standard output, so one set of tests serves every language." />
      <div className="space-y-4">
        <CrudSection title="Problems" tableName="coding_problems" order="title"
          fields={[
            { name: 'title', label: 'Title', required: true },
            { name: 'statement_md', label: 'Statement (Markdown, include examples)', type: 'textarea', required: true },
            { name: 'difficulty', label: 'Difficulty', type: 'select', required: true, options: [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']] },
            { name: 'category', label: 'Track', type: 'select', required: true, initial: 'course', options: [['course', 'Course'], ['dsa', 'DSA practice'], ['programming', 'Programming practice']] },
            { name: 'module_id', label: 'Module (required for class exercises)', type: 'select', options: options(modules.data, (m) => m.title) },
            { name: 'topic', label: 'Topic' },
            { name: 'marks', label: 'Marks', type: 'number', required: true, initial: 10 },
            { name: 'time_limit_ms', label: 'Time limit per test (milliseconds)', type: 'number', required: true, initial: 3000 },
            { name: 'starter_python', label: 'Python starter code', type: 'textarea' },
            { name: 'starter_javascript', label: 'JavaScript starter code', type: 'textarea' },
            { name: 'is_active', label: 'Active', type: 'checkbox', initial: true },
          ]}
          columns={[text('title', 'Title'), text('category', 'Track'), text('difficulty', 'Difficulty'), active]}
          rowActions={(r) => <Button size="sm" variant="ghost" onClick={() => setProblem(r)}>Test cases</Button>} />
        {problem && (
          <CrudSection key={problem.id} title={`Test cases: ${problem.title}`} tableName="coding_test_cases" order="position"
            filters={{ problem_id: problem.id }} fixed={{ problem_id: problem.id }} searchable={false} empty="Add at least one test before using this problem"
            fields={[
              { name: 'position', label: 'Order', type: 'number', required: true, initial: 1 },
              { name: 'stdin', label: 'Input', type: 'textarea' },
              { name: 'expected', label: 'Expected output', type: 'textarea', required: true },
              { name: 'is_hidden', label: 'Hidden from students', type: 'checkbox' },
            ]}
            columns={[text('position', 'Order'), { header: 'Input', cell: (r) => <code className="text-xs">{r.stdin.slice(0, 60)}</code> }, { header: 'Expected', cell: (r) => <code className="text-xs">{r.expected.slice(0, 60)}</code> }, { header: '', cell: (r) => r.is_hidden && <Badge>Hidden</Badge> }]} />
        )}
      </div>
    </>
  );
}

export function PlacementAdminPage() {
  const tracks = useTable('placement_tracks', 'name');
  return (
    <>
      <PageHeader title="Placement tracks" subtitle="Tracks group a preparation guide with timed mock assessments." />
      <div className="space-y-4">
        <CrudSection title="Tracks" tableName="placement_tracks" order="name"
          fields={[
            { name: 'name', label: 'Name', required: true },
            { name: 'company', label: 'Company (blank for general)' },
            { name: 'guide_md', label: 'Preparation and interview guide (Markdown)', type: 'textarea' },
            { name: 'is_active', label: 'Active', type: 'checkbox', initial: true },
          ]}
          columns={[text('name', 'Track'), text('company', 'Company'), active]} />
        <CrudSection title="Mock assessments" tableName="placement_assessments" order="title"
          fields={[
            { name: 'track_id', label: 'Track', type: 'select', required: true, options: options(tracks.data, (t) => t.name) },
            { name: 'title', label: 'Title', required: true },
            { name: 'duration_minutes', label: 'Duration (minutes)', type: 'number', required: true, initial: 20 },
            { name: 'aptitude_count', label: 'Aptitude questions', type: 'number', required: true, initial: 2 },
            { name: 'logical_count', label: 'Logical reasoning questions', type: 'number', required: true, initial: 2 },
            { name: 'quantitative_count', label: 'Quantitative questions', type: 'number', required: true, initial: 2 },
            { name: 'technical_count', label: 'Technical questions', type: 'number', required: true, initial: 2 },
            { name: 'is_active', label: 'Active', type: 'checkbox', initial: true },
          ]}
          columns={[text('title', 'Title'), { header: 'Track', cell: (r) => tracks.data?.find((t) => t.id === r.track_id)?.name }, text('duration_minutes', 'Minutes'), active]} />
      </div>
    </>
  );
}
