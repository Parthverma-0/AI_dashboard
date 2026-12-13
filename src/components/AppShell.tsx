import { BarChart3, BookOpen, Building2, ClipboardList, Code2, Eye, GraduationCap, History, LayoutDashboard, Library, LogOut, Menu, School, Target, WifiOff, X, type LucideIcon } from 'lucide-react';
import { Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthProvider';
import { NotificationBell } from '../features/notifications/Notifications';
import type { Role } from '../types/domain';
import { Button, Spinner } from './ui';

const NAV: Record<Role, [string, string, LucideIcon][]> = {
  student: [
    ['/student', 'Lessons', BookOpen], ['/student/coding', 'Coding practice', Code2],
    ['/student/placement', 'Placement prep', Target],
  ],
  teacher: [
    ['/teacher', 'Modules', BookOpen], ['/teacher/observe', 'Observe class', Eye],
    ['/teacher/sessions', 'Session history', History], ['/teacher/analytics', 'Analytics', BarChart3],
  ],
  admin: [
    ['/admin', 'College overview', LayoutDashboard], ['/admin/students', 'Students', GraduationCap],
    ['/admin/teachers', 'Teachers', School], ['/admin/structure', 'Academic structure', Building2],
    ['/admin/curriculum', 'Curriculum', BookOpen], ['/admin/questions', 'Question banks', Library],
    ['/admin/coding', 'Coding problems', Code2], ['/admin/placement', 'Placement tracks', Target],
    ['/admin/audit', 'Audit log', ClipboardList],
  ],
};

const useOnline = () => useSyncExternalStore(
  (notify) => {
    window.addEventListener('online', notify);
    window.addEventListener('offline', notify);
    return () => { window.removeEventListener('online', notify); window.removeEventListener('offline', notify); };
  },
  () => navigator.onLine,
);

export function AppShell() {
  const { me, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const online = useOnline();
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  if (!me) return null;

  return (
    <div className="min-h-screen lg:flex">
      {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-56 flex-col border-r border-line bg-surface lg:sticky lg:top-0 lg:h-screen ${open ? '' : 'max-lg:hidden'}`}>
        <div className="flex h-14 items-center justify-between border-b border-line px-4">
          <span className="flex items-center gap-2 font-semibold"><GraduationCap className="size-5 text-accent" aria-hidden /> Campus</span>
          <Button variant="ghost" size="sm" className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-4" /></Button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Main">
          {NAV[me.role].map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === `/${me.role}`}
              className={({ isActive }) => `flex items-center gap-2.5 rounded-md px-2.5 py-2 ${isActive ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-canvas hover:text-ink'}`}>
              <Icon className="size-4" aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-line p-3 text-xs">
          <div className="truncate font-medium">{me.full_name}</div>
          <div className="truncate text-muted">{me.role === 'student' ? `${me.roll_no} · ${me.section ?? 'No section'}` : me.role === 'teacher' ? `${me.employee_id} · ${me.department}` : me.email}</div>
          <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={() => void signOut()}><LogOut className="size-3.5" /> Sign out</Button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-surface px-4">
          <div className="flex items-center gap-2">
            <Button variant="ghost" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></Button>
            <span className="text-sm text-muted">{me.role === 'admin' ? 'Administration' : me.role === 'teacher' ? 'Teacher workspace' : 'Student workspace'}</span>
          </div>
          <NotificationBell />
        </header>
        {!online && (
          <div role="status" className="flex items-center justify-center gap-2 border-b border-warn/30 bg-amber-50 px-4 py-1.5 text-warn">
            <WifiOff className="size-4" aria-hidden /> You are offline. Saved work is kept; changes resume when you reconnect.
          </div>
        )}
        <main className="mx-auto max-w-7xl p-4 md:p-6">
          <Suspense fallback={<Spinner />}><Outlet /></Suspense>
        </main>
      </div>
    </div>
  );
}
