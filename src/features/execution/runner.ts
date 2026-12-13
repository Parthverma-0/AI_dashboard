/**
 * Code execution boundary. The browser runner below keeps student code in a
 * sandboxed iframe on the student's own device. A remote, isolated runner for
 * Java/C++ can implement the same interface later (see docs/ARCHITECTURE.md).
 */
export type Language = 'python' | 'javascript';

export const LANGUAGES: [Language, string][] = [['python', 'Python'], ['javascript', 'JavaScript']];

export interface RunResult { output: string; error: string | null; ms: number }

export interface CodeRunner {
  run(language: Language, source: string, inputs: string[], timeLimitMs: number): Promise<RunResult[]>;
  dispose(): void;
}

export function createBrowserRunner(): CodeRunner {
  let frame: HTMLIFrameElement | null = null;
  let ready: Promise<void> | null = null;

  const boot = () => {
    if (ready) return ready;
    const el = document.createElement('iframe');
    el.setAttribute('sandbox', 'allow-scripts'); // no allow-same-origin: cannot reach the session
    el.src = '/sandbox.html';
    el.hidden = true;
    el.title = 'Code sandbox';
    frame = el;
    ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { ready = null; el.remove(); reject(new Error('The code sandbox did not start')); }, 15_000);
      const listen = (event: MessageEvent) => {
        if (event.source !== el.contentWindow || !event.data?.sandboxReady) return;
        clearTimeout(timer);
        window.removeEventListener('message', listen);
        resolve();
      };
      window.addEventListener('message', listen);
    });
    document.body.appendChild(el);
    return ready;
  };

  return {
    async run(language, source, inputs, timeLimit) {
      await boot();
      const id = crypto.randomUUID();
      const target = frame!.contentWindow!;
      return new Promise<RunResult[]>((resolve, reject) => {
        const listen = (event: MessageEvent) => {
          if (event.source !== target || event.data?.id !== id) return;
          window.removeEventListener('message', listen);
          if (event.data.failure) reject(new Error(event.data.failure));
          else resolve(event.data.results);
        };
        window.addEventListener('message', listen);
        // The frame has an opaque origin, so '*' is the only possible target.
        target.postMessage({ id, language, source, inputs, timeLimit }, '*');
      });
    },
    dispose() {
      frame?.remove();
      frame = null;
      ready = null;
    },
  };
}
