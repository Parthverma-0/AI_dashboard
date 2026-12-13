import { ChevronLeft, ChevronRight, Maximize, Minimize } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Markdown } from '../../components/Markdown';
import { Button, Card, EmptyState } from '../../components/ui';
import type { Material } from '../../types/domain';
import { AttachmentLink } from '../student/AttachmentLink';

/** A module's material as a slide deck, shared by teaching and reading. */
export function LessonDeck({ slides, currentId, onChange, presenting }:
  { slides: Material[]; currentId?: string | null; onChange: (id: string) => void; presenting?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const index = Math.max(0, slides.findIndex((s) => s.id === currentId));
  const slide = slides[index];

  const go = (i: number) => { const next = slides[i]; if (next) onChange(next.id); };
  const goRef = useRef(go);
  goRef.current = go;

  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [slide?.id]);
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === root.current);
    const keys = (e: KeyboardEvent) => {
      // Hidden decks and form fields keep their own arrow keys.
      if (!root.current?.offsetParent && !document.fullscreenElement) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') goRef.current(index + 1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') goRef.current(index - 1);
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('keydown', keys);
    return () => { document.removeEventListener('fullscreenchange', sync); document.removeEventListener('keydown', keys); };
  }, [index]);

  if (!slide) return <Card><EmptyState title="No material for this module" /></Card>;

  return (
    <div ref={root} className={`grid items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] ${full ? 'overflow-y-auto bg-canvas p-4' : ''}`}>
      <nav aria-label="Slides" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
        {slides.map((s, i) => (
          <button key={s.id} type="button" onClick={() => go(i)} aria-current={i === index ? 'step' : undefined}
            className={`flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-2 text-left text-sm ${i === index ? 'border-accent/30 bg-accent-soft font-medium text-accent' : 'border-transparent text-muted hover:bg-surface hover:text-ink'}`}>
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px]">{i + 1}</span>
            {s.title}
          </button>
        ))}
      </nav>
      <section aria-label="Slide" className="rounded-lg border border-line bg-surface">
        <div ref={scroller} className={`px-5 py-4 md:px-10 md:py-8 ${presenting ? 'slide-presenting' : 'slide'}`}>
          <Markdown>{slide.body_md}</Markdown>
          {slide.file_path && <AttachmentLink path={slide.file_path} />}
        </div>
        <footer className="sticky bottom-0 flex items-center justify-between gap-2 rounded-b-lg border-t border-line bg-surface px-4 py-2.5">
          <Button disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft className="size-4" /> Previous</Button>
          <span className="flex items-center gap-2 text-xs text-muted">
            Slide {index + 1} of {slides.length}
            <Button variant="ghost" size="sm" aria-label={full ? 'Leave full screen' : 'Full screen'}
              onClick={() => void (full ? document.exitFullscreen() : root.current?.requestFullscreen())}>
              {full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
            </Button>
          </span>
          <Button variant="primary" disabled={index === slides.length - 1} onClick={() => go(index + 1)}>Next <ChevronRight className="size-4" /></Button>
        </footer>
      </section>
    </div>
  );
}
