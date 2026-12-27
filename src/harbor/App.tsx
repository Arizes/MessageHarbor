import { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Row, Query } from './search';
import { extension, local, type Features } from './local';
import { Moderation, type Plan } from './Moderation';
import './style.css';

const initial: Query = { text: '', channel: '', files: false, examples: [] };

function App() {
  const [demoCount, setDemoCount] = useState(1000);
  const [demo, setDemo] = useState(location.search === '?demo');
  const [file, setFile] = useState<File | undefined>(() =>
    demo ? new File([], 'demo') : undefined,
  );
  const [removed, setRemoved] = useState(0);
  const [simulate, setSimulate] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  async function connect() {
    try {
      setFeatures(await local<Features>('config'));
      setConnected(true);
      setConnectionError(false);
    } catch {
      setConnectionError(true);
    }
  }
  const [progress, setProgress] = useState(0);
  const [info, setInfo] = useState<{
    channels: string[][];
    total: number;
    skipped: number;
    hasAuthors: boolean;
  }>();
  const [features, setFeatures] = useState<Features>({});
  const [limit, setLimit] = useState(1000);
  const [loading, setLoading] = useState(false);
  const [topic, setTopic] = useState('');
  const [scoring, setScoring] = useState<{ done: number; total: number }>();
  const [reviewing, setReviewing] = useState(false);
  const [plan, setPlan] = useState<Plan>();
  useEffect(() => {
    if (extension) return;
    local<Features>('config')
      .then(setFeatures)
      .catch(() => {});
  }, []);
  async function loadChannel() {
    setLoading(true);
    setExportError('');
    try {
      const history = await local<{ rows: Row[] }>('history', { count: limit });
      if (!history.rows.length)
        throw Error('No messages available. Check the channel and history permissions.');
      setFile(new File([JSON.stringify(history)], 'channel.harbor.json'));
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Unable to load history.');
    } finally {
      setLoading(false);
    }
  }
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
      if (data.plan) {
        setPlan(data.plan);
        setReviewing(false);
        return;
      }
      if (data.operationError) {
        if (data.reviewFailed) setReviewing(false);
        else if (data.request !== request.current) return;
        else {
          setResults([]);
          setCount(0);
          setBusy(false);
          setScoring(undefined);
        }
        setExportError(data.operationError);
        return;
      }
      if (data.selection || data.scoring) {
        if (data.request === request.current) {
          if (data.selection) setSelected(new Set<number>(data.selection));
          else setScoring(data.scoring);
        }
        return;
      }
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
        setScoring(undefined);
        setBusy(false);
      }
    };
    w.postMessage({ file, demoCount: demo ? demoCount : undefined });
    return () => w.terminate();
  }, [file, demo, demoCount]);

  useEffect(() => {
    if (!info) return;
    setBusy(true);
    const id = ++request.current;
    const timer = setTimeout(
      () => {
        worker.current?.postMessage({
          query: last.current === query ? undefined : query,
          page,
          request: id,
        });
        last.current = query;
      },
      last.current?.text === query.text ? 0 : 30,
    );
    return () => clearTimeout(timer);
  }, [query, page, info]);

  function filter(change: Partial<Query>) {
    setExportError('');
    setScoring(undefined);
    setBusy(true);
    setQuery({ ...query, ...(features.remote ? { topic: '' } : {}), ...change });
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
        {file && !plan && !reviewing && (
          <button onClick={() => location.assign(location.pathname)}>
            {demo ? 'Exit demo' : 'Close archive'}
          </button>
        )}
      </header>
      {error ? (
        <section role="alert">
          <h1>Couldn’t open the archive</h1>
          <p>{error}</p>
        </section>
      ) : simulate ? (
        <section>
          <small>DEMO ONLY</small>
          <h1>Remove {selected.size.toLocaleString()} sample messages?</h1>
          <p>
            This changes only the demo in this tab. No messages will be sent to Discord. Reload the
            demo to restore the samples.
          </p>
          <div className="actions">
            <button onClick={() => setSimulate(false)}>Cancel</button>
            <button
              className="primary"
              onClick={() => {
                worker.current?.postMessage({ simulate: [...selected] });
                setRemoved(selected.size);
                setSimulate(false);
                filter({ ...initial, author: '', topic: '' });
              }}
            >
              Remove from demo
            </button>
          </div>
        </section>
      ) : plan ? (
        <Moderation
          plan={plan}
          close={(refresh) => (refresh ? location.reload() : setPlan(undefined))}
        />
      ) : reviewing ? (
        <section role="status">Checking {selected.size} selected messages against Discord…</section>
      ) : !file ? (
        <section
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!loading) setFile(e.dataTransfer.files[0]);
          }}
        >
          <small>DISCORD ARCHIVE</small>
          <h1>Search your messages</h1>
          <p>
            Drop a Discord data ZIP or MessageHarbor JSON file here. Keyword search runs on your
            device.
          </p>
          <label className="primary picker">
            Choose archive
            <input
              disabled={loading}
              type="file"
              accept=".zip,.json"
              onChange={(e) => setFile(e.target.files?.[0])}
            />
          </label>
          <div className="demoTools">
            <button
              disabled={loading}
              onClick={() => {
                setDemo(true);
                setFile(new File([], 'demo'));
              }}
            >
              Try the demo
            </button>
            <select
              disabled={loading}
              aria-label="Demo size"
              value={demoCount}
              onChange={(e) => setDemoCount(Number(e.target.value))}
            >
              {[1000, 10000, 50000].map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString()} sample messages
                </option>
              ))}
            </select>
          </div>
          {extension && (
            <details>
              <summary>
                {connected
                  ? 'Local service connected'
                  : 'Connect the local service for bots and Laya'}
              </summary>
              <p>
                From your MessageHarbor project folder, start the local service with this command.
                Only use the ID shown in your own extension.
              </p>
              <code>npm start -- --extension={location.hostname}</code>
              <div className="actions">
                <button onClick={connect}>Connect</button>
                <a
                  href="https://github.com/Arizes/MessageHarbor#server-moderation"
                  target="_blank"
                  rel="noreferrer"
                >
                  Setup guide
                </a>
              </div>
              {connectionError && (
                <p role="alert">
                  Couldn’t connect. Check the extension ID and restart the local service on port
                  4174.
                </p>
              )}
              {connected && !features.channel && !features.laya && (
                <p>Connected. Configure a bot channel or Laya to enable more features.</p>
              )}
            </details>
          )}
          {features.channel && (
            <div className="live">
              <small>BOT CHANNEL · {features.channel}</small>
              <div className="actions">
                <label>
                  Latest{' '}
                  <input
                    type="number"
                    min="1"
                    max="50000"
                    value={limit}
                    onChange={(e) => setLimit(Number(e.target.value))}
                  />
                </label>
                <button onClick={loadChannel} disabled={loading || limit < 1 || limit > 50000}>
                  {loading ? 'Loading…' : 'Load channel'}
                </button>
              </div>
            </div>
          )}
          {exportError && <p role="alert">{exportError}</p>}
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
            <h1>{demo ? 'Demo messages' : 'Messages'}</h1>
            <span>
              {info.total.toLocaleString()} total in {info.channels.length.toLocaleString()}{' '}
              {info.channels.length === 1 ? 'conversation' : 'conversations'}
            </span>
          </div>
          {demo && (
            <aside role="status">
              {removed > 0 ? 'Removed ' + removed.toLocaleString() + ' sample messages. ' : ''}This
              demo uses fictional messages.{' '}
              {info.total > 0
                ? 'Try searching for “refund”, then select all matches.'
                : 'Exit and reopen the demo to start again.'}
            </aside>
          )}
          {info.skipped > 0 && (
            <p role="alert">{info.skipped} invalid or duplicate rows skipped.</p>
          )}
          {exportError && <p role="alert">{exportError}</p>}
          <div className="controls">
            <input
              type="search"
              placeholder="Search all words"
              aria-label="Search all words"
              value={query.text}
              onChange={(e) => filter({ text: e.target.value })}
            />
            {info.hasAuthors && (
              <input
                className="author"
                aria-label="Author ID"
                placeholder="Author ID"
                value={query.author ?? ''}
                onChange={(e) => filter({ author: e.target.value })}
              />
            )}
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
          {features.remote && (
            <aside>
              Search with Laya sends the topic and matching message text to {features.remote}. Use
              keyword search to keep text on this device.
            </aside>
          )}
          {features.laya && (
            <form
              className="controls topic"
              onSubmit={(e) => {
                e.preventDefault();
                if (topic.trim()) filter({ topic: topic.trim(), examples: [] });
              }}
            >
              <input
                type="search"
                maxLength={180}
                aria-label="Topic"
                placeholder="Find a topic, e.g. refund requests"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
              <button disabled={!topic.trim() || busy}>Search with Laya</button>
              {query.topic && (
                <button type="button" onClick={() => filter({ topic: '' })}>
                  Clear topic · {query.topic}
                </button>
              )}
            </form>
          )}
          {query.topic && (
            <aside>
              Model suggestions can miss messages. Review the matches before selecting them.
            </aside>
          )}
          <div className="actions">
            <span role="status">
              {busy
                ? scoring
                  ? 'Laya · ' + scoring.done + ' / ' + scoring.total + ' unique texts'
                  : 'Searching…'
                : count.toLocaleString() + (count === 1 ? ' match' : ' matches')}
            </span>
            <button disabled={busy || saving || !count} onClick={() => save([])}>
              Export matches
            </button>
            {count > 0 && selected.size < count && (
              <button
                disabled={busy}
                onClick={() =>
                  worker.current?.postMessage({ selectAll: true, request: request.current })
                }
              >
                Select all {count.toLocaleString()} matches
              </button>
            )}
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
                  onClick={() => filter({ examples: [...selected], text: '', topic: '' })}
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
                {demo ? (
                  <button disabled={busy || saving} onClick={() => setSimulate(true)}>
                    Simulate deletion
                  </button>
                ) : (
                  features.channel && (
                    <button
                      className="danger"
                      disabled={busy || saving || selected.size > 50000}
                      onClick={() => {
                        setReviewing(true);
                        setExportError('');
                        worker.current?.postMessage({ reviewIds: [...selected] });
                      }}
                    >
                      Review deletion · {selected.size}
                    </button>
                  )
                )}
              </>
            )}
          </div>
          <aside>
            {query.examples.length
              ? 'Ranked by shared words. Examples are hidden.'
              : 'Select examples to find similar messages. Changing filters clears selections.'}{' '}
            {demo
              ? 'Demo deletion only changes the sample data.'
              : features.channel
                ? 'Review up to 50,000 selected messages from the configured server channel.'
                : 'Open a message in Discord to delete it manually. For server moderation, export the selected rows for review.'}
          </aside>
          {!busy && !count && info.total > 0 && (
            <p>No matches. Try fewer words or clear a filter.</p>
          )}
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
                  {!demo && (
                    <a
                      href={`https://discord.com/channels/${r.guild ?? '@me'}/${r.channel}/${r.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open in Discord ↗
                    </a>
                  )}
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
