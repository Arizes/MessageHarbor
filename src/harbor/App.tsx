import { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Row, Query } from './search';
import './style.css';

const initial: Query = { text: '', channel: '', files: false, examples: [] };

function App() {
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState(0);
  const [info, setInfo] = useState<{ channels: string[][]; total: number; skipped: number }>();
  const [query, setQuery] = useState(initial);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportError, setExportError] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<(Row & { i: number })[]>([]);
  const [count, setCount] = useState(0);
  const [selected, setSelected] = useState(new Set<number>());
  const worker = useRef<Worker>();
  const request = useRef(0);
  const last = useRef<Query>();

  useEffect(() => {
    if (!file) return;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onerror = () =>
      setError('The archive worker stopped. Try a smaller file or reopen this tab.');
    w.onmessage = ({ data }) => {
      if (data.exportError) {
        setSaving(false);
        setExportError(data.exportError);
      } else if (data.error) setError(data.error);
      else if (data.progress != null) setProgress(data.progress);
      else if (data.channels) setInfo(data);
      else if (data.blob) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(data.blob);
        a.download = 'messages.harbor.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        setSaving(false);
      } else if (data.request === request.current) {
        setCount(data.count);
        setResults(data.results);
        setBusy(false);
      }
    };
    w.postMessage({ file });
    return () => w.terminate();
  }, [file]);

  useEffect(() => {
    if (!info) return;
    setBusy(true);
    const id = ++request.current;
    const timer = setTimeout(() => {
      worker.current?.postMessage({
        query: last.current === query ? undefined : query,
        page,
        request: id,
      });
      last.current = query;
    }, 60);
    return () => clearTimeout(timer);
  }, [query, page, info]);

  function filter(change: Partial<Query>) {
    setQuery({ ...query, ...change });
    setSelected(new Set());
    setPage(0);
  }

  function save(ids: number[]) {
    setExportError('');
    setSaving(true);
    worker.current?.postMessage({ exportIds: ids });
  }

  return (
    <main>
      <header>
        <svg
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          aria-hidden="true"
        >
          <path d="M3 23V6l13 10L29 6v17M3 27q6-6 13-1t13-1" />
        </svg>
        <strong>MessageHarbor</strong>
        <span className="grow" />
        {file && <button onClick={() => location.reload()}>Close archive</button>}
      </header>
      {error ? (
        <section role="alert">
          <h1>Couldn’t open the archive</h1>
          <p>{error}</p>
        </section>
      ) : !file ? (
        <section
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            setFile(e.dataTransfer.files[0]);
          }}
        >
          <small>DISCORD ARCHIVE</small>
          <h1>Search your messages</h1>
          <p>
            Drop your Discord data ZIP or a MessageHarbor JSON file here. The archive stays in this
            tab.
          </p>
          <label className="primary picker">
            Choose archive
            <input type="file" accept=".zip,.json" onChange={(e) => setFile(e.target.files?.[0])} />
          </label>
          <details>
            <summary>Where do I get my messages?</summary>
            <p>
              Request a{' '}
              <a
                href="https://support.discord.com/hc/en-us/articles/360004957991"
                target="_blank"
                rel="noreferrer"
              >
                Discord data package
              </a>{' '}
              for your own messages. For server history, import a JSON file from the{' '}
              <a
                href="https://github.com/Arizes/MessageHarbor#server-moderation"
                target="_blank"
                rel="noreferrer"
              >
                moderation tool
              </a>
              .
            </p>
          </details>
        </section>
      ) : !info ? (
        <section role="status">
          <h1>{progress === 100 ? 'Indexing messages…' : 'Reading archive…'}</h1>
          <progress value={progress} max="100" />
        </section>
      ) : (
        <>
          <div className="heading">
            <h1>Messages</h1>
            <span>
              {info.total.toLocaleString()} total in {info.channels.length.toLocaleString()}{' '}
              {info.channels.length === 1 ? 'conversation' : 'conversations'}
            </span>
          </div>
          {info.skipped > 0 && (
            <p role="alert">{info.skipped} invalid or duplicate rows skipped.</p>
          )}
          {exportError && <p role="alert">Export failed. {exportError}</p>}
          <div className="controls">
            <input
              type="search"
              placeholder="Search all words"
              aria-label="Search all words"
              value={query.text}
              onChange={(e) => filter({ text: e.target.value })}
            />
            <select
              aria-label="Conversation"
              value={query.channel}
              onChange={(e) => filter({ channel: e.target.value })}
            >
              <option value="">All conversations</option>
              {info.channels.map(([id, label]) => (
                <option key={id} value={id}>
                  {label} · {id}
                </option>
              ))}
            </select>
            <label>
              <input
                type="checkbox"
                checked={query.files}
                onChange={(e) => filter({ files: e.target.checked })}
              />{' '}
              Has files
            </label>
          </div>
          <div className="actions">
            <span role="status">
              {busy ? 'Searching…' : count.toLocaleString() + (count === 1 ? ' match' : ' matches')}
            </span>
            <button disabled={busy || saving || !count} onClick={() => save([])}>
              Export matches
            </button>
            <span className="grow" />
            {query.examples.length > 0 && (
              <button onClick={() => filter({ examples: [] })}>
                Stop ranking ({query.examples.length} examples)
              </button>
            )}
            {selected.size > 0 && (
              <>
                <button onClick={() => setSelected(new Set())}>Clear selection</button>
                <button
                  disabled={busy}
                  onClick={() => filter({ examples: [...selected], text: '' })}
                >
                  Find similar
                </button>
                <button
                  className="primary"
                  disabled={busy || saving}
                  onClick={() => save([...selected])}
                >
                  Export {selected.size} selected
                </button>
              </>
            )}
          </div>
          <aside>
            {query.examples.length
              ? 'Ranked by shared words. Examples are hidden.'
              : 'Select examples to find similar messages. Changing filters clears selections.'}{' '}
            Open a message in Discord to delete it manually. For server moderation, export the
            selected rows for review.
          </aside>
          {!busy && !count && <p>No matches. Try fewer words or clear a filter.</p>}
          {!busy &&
            results.map((r) => (
              <article key={r.id}>
                <input
                  type="checkbox"
                  aria-label={'Select message ' + r.id}
                  checked={selected.has(r.i)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (!next.delete(r.i)) next.add(r.i);
                    setSelected(next);
                  }}
                />
                <div>
                  <small>
                    {r.label} {r.author && ' · ' + r.author}
                  </small>
                  <p>{r.content}</p>
                  {r.attachments.length > 0 && <small>{r.attachments.length} attached</small>}
                </div>
                <div className="meta">
                  <time>{r.timestamp.slice(0, 16).replace('T', ' ')}</time>
                  <a
                    href={`https://discord.com/channels/${r.guild ?? '@me'}/${r.channel}/${r.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open in Discord ↗
                  </a>
                </div>
              </article>
            ))}
          {count > 50 && (
            <footer>
              <button
                disabled={busy || !page}
                onClick={() => {
                  setPage(page - 1);
                  window.scrollTo(0, 0);
                }}
              >
                Previous
              </button>
              {page + 1} / {Math.ceil(count / 50)}
              <button
                disabled={busy || (page + 1) * 50 >= count}
                onClick={() => {
                  setPage(page + 1);
                  window.scrollTo(0, 0);
                }}
              >
                Next
              </button>
            </footer>
          )}
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
