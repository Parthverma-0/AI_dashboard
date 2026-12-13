import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './features/auth/AuthProvider';
import { isConfigured } from './lib/supabase';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: (count, error) => count < 2 && /fetch|network/i.test(error.message) } },
});

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="p-8 text-center">
        <p className="mb-3 font-medium">This page failed to load. Your saved work is safe.</p>
        <button type="button" className="rounded-md border border-line bg-surface px-3 py-2" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isConfigured ? (
      <Boundary>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <AuthProvider><App /></AuthProvider>
          </BrowserRouter>
        </QueryClientProvider>
      </Boundary>
    ) : (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="mb-2 text-lg font-semibold">Configuration needed</h1>
        <p>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env.local</code>, then restart. See README.md.</p>
      </main>
    )}
  </StrictMode>,
);
