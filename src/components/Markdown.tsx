import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const TOKEN = /(\/\/.*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])')|(@\w+)|\b(abstract|boolean|break|case|catch|char|class|continue|default|do|double|else|extends|final|float|for|if|implements|import|instanceof|int|interface|long|new|null|package|private|protected|public|return|short|static|super|switch|this|throw|throws|try|void|while|true|false)\b|\b([A-Z]\w*)\b|\b(\d+(?:\.\d+)?)\b/g;
const COLORS = ['text-emerald-700 italic', 'text-amber-800', 'text-violet-700', 'text-blue-700 font-semibold', 'text-teal-700', 'text-rose-700'];

/** A small Java colouriser; code is rendered as text nodes, never as HTML. */
function java(source: string) {
  const out: ReactNode[] = [];
  let end = 0;
  for (const match of source.matchAll(TOKEN)) {
    out.push(source.slice(end, match.index));
    const group = match.slice(1).findIndex((g) => g !== undefined);
    out.push(<span key={match.index} className={COLORS[group]}>{match[0]}</span>);
    end = match.index + match[0].length;
  }
  out.push(source.slice(end));
  return out;
}

// react-markdown does not render raw HTML, so stored content cannot inject scripts.
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-doc">
      <ReactMarkdown remarkPlugins={[remarkGfm]}
        components={{
          code: ({ className, children: code }) => (
            <code className={className}>{className === 'language-java' ? java(String(code)) : code}</code>
          ),
        }}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
