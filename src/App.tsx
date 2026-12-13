import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { Button, ErrorNote, Spinner } from './components/ui';
import { ForgotPasswordPage, LoginPage, MessagePage, ResetPasswordPage } from './features/auth/AuthPages';
import { useAuth } from './features/auth/AuthProvider';
import { NotificationsPage } from './features/notifications/Notifications';
import type { Role } from './types/domain';

// Each workspace is its own bundle: students never download teacher or admin code.
const page = <M extends Record<string, any>>(load: () => Promise<M>, name: keyof M) =>
  lazy(async () => ({ default: (await load())[name] }));

const student = () => import('./features/student/StudentPages');
const classroom = () => import('./features/student/ClassroomPages');
const coding = () => import('./features/coding/CodingPages');
const placement = () => import('./features/placement/PlacementPages');
const teacher = () => import('./features/teacher/TeacherPages');
const teach = () => import('./features/teacher/TeachPages');
const observe = () => import('./features/teacher/ObservePages');
const analytics = () => import('./features/teacher/AnalyticsPages');
const overview = () => import('./features/admin/OverviewPages');
const people = () => import('./features/admin/PeoplePages');
const academic = () => import('./features/admin/AcademicPages');
const content = () => import('./features/admin/ContentPages');

const ROUTES: Record<Role, [string, React.ComponentType][]> = {
  student: [
    ['', page(student, 'StudentLessons')], ['modules/:moduleId', page(student, 'ModulePage')],
    ['classroom/:sessionId', page(classroom, 'LiveSession')], ['activities/:activityId', page(classroom, 'ActivityPage')],
    ['coding', page(coding, 'CodingList')], ['coding/:problemId', page(coding, 'CodingProblemPage')],
    ['placement', page(placement, 'PlacementHome')], ['placement/:attemptId', page(placement, 'AttemptPage')],
  ],
  teacher: [
    ['', page(teach, 'TeachHome')], ['present/:sessionId', page(teach, 'PresentPage')],
    ['observe', page(observe, 'ObservePage')], ['live/:sessionId', page(observe, 'LiveConsole')],
    ['sessions', page(teacher, 'SessionHistory')], ['sessions/:sessionId', page(analytics, 'SessionReport')],
    ['analytics', page(analytics, 'TeacherAnalytics')],
  ],
  admin: [
    ['', page(overview, 'AdminOverview')], ['students', page(people, 'StudentsPage')], ['teachers', page(people, 'TeachersPage')],
    ['structure', page(academic, 'StructurePage')], ['curriculum', page(academic, 'CurriculumPage')],
    ['questions', page(academic, 'QuestionsPage')], ['coding', page(content, 'CodingAdminPage')],
    ['placement', page(content, 'PlacementAdminPage')], ['audit', page(overview, 'AuditLog')],
  ],
};

/** Route guard for convenience only; the database enforces access. */
function Protected({ role }: { role: Role }) {
  const { ready, session, me, error, recovering, refresh, signOut } = useAuth();
  if (!ready) return <Spinner label="Signing in" />;
  if (!session) return <Navigate to="/login" replace />;
  if (error && !me) {
    return (
      <div className="mx-auto max-w-md space-y-3 p-8">
        <ErrorNote error={error} retry={() => void refresh()} />
        <Button onClick={() => void signOut()}>Sign out</Button>
      </div>
    );
  }
  if (!me || !me.is_active) return <MessagePage title="No access" message="This account is not active. Contact your college administrator." />;
  if (me.must_change_password || recovering) return <Navigate to="/reset-password" replace />;
  if (me.role !== role) return <Navigate to="/unauthorized" replace />;
  return <AppShell />;
}

function Home() {
  const { ready, session, me } = useAuth();
  if (!ready) return <Spinner />;
  if (!session) return <Navigate to="/login" replace />;
  return me ? <Navigate to={`/${me.role}`} replace /> : <MessagePage title="No access" message="No college profile is linked to this account." />;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/unauthorized" element={<MessagePage title="Not permitted" message="Your account does not have access to that page." />} />
      {(Object.keys(ROUTES) as Role[]).map((role) => (
        <Route key={role} path={`/${role}`} element={<Protected role={role} />}>
          {ROUTES[role].map(([path, Page]) => path
            ? <Route key={path} path={path} element={<Page />} />
            : <Route key="index" index element={<Page />} />)}
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>
      ))}
      <Route path="*" element={<MessagePage title="Page not found" message="There is nothing at this address." />} />
    </Routes>
  );
}
