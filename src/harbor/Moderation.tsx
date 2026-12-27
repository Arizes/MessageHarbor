import { useEffect, useMemo, useState } from 'react';
import { local } from './local';
import type { Row } from './search';

export type Plan = {
  key: string;
  rows: Row[];
  total: number;
  single: number;
  batches: number;
  phrase: string;
};
type Outcome = {
  accepted: string[];
  unresolved?: string[];
  error?: string;
  uncertain?: string[];
  unsent?: string[];
};

export function Moderation({ plan, close }: { plan: Plan; close: (refresh: boolean) => void }) {
  const [phrase, setPhrase] = useState('');
  const authors = useMemo(() => new Set(plan.rows.map((row) => row.author)), [plan.rows]);
  const [working, setWorking] = useState(false);
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<{ stage: string; processed: number; stop: boolean }>();
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => {
      local<NonNullable<typeof status>>('status', { key: plan.key })
        .then(setStatus)
        .catch(() => {});
    }, 1000);
    return () => clearInterval(timer);
  }, [working, plan.key]);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Outcome>();
  async function commit() {
    if (working || phrase !== plan.phrase) return;
    setWorking(true);
    try {
      setResult(await local<Outcome>('delete', { key: plan.key, phrase }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setWorking(false);
    }
  }
  const pending = result?.unresolved ?? result?.uncertain ?? [];
  return (
    <section className="review">
      <h1>{result || error ? 'Deletion report' : 'Review permanent deletion'}</h1>
      <p>
        Server {plan.rows[0].guild} · Channel {plan.rows[0].channel}
      </p>
      {result || error ? (
        <div role="status">
          {error && <p>{error} Check live history before retrying.</p>}
          {result && (
            <>
              <p>
                {result.accepted.length} of {plan.total} processed.{' '}
                {result.error ||
                  (!pending.length
                    ? 'None of the selected messages remain visible in channel history.'
                    : 'Some messages still need verification.')}
              </p>
              {pending.length > 0 && (
                <p>Check {pending.length} uncertain IDs in Discord before retrying.</p>
              )}
              {!!result.unsent?.length && (
                <p>{result.unsent.length} messages were never submitted.</p>
              )}
              <button
                onClick={() => {
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(
                    new Blob([JSON.stringify(result)], { type: 'application/json' }),
                  );
                  a.download = 'deletion-report.json';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
                }}
              >
                Save report with IDs
              </button>
            </>
          )}
          <button onClick={() => close(true)}>Close and clear archive</button>
        </div>
      ) : (
        <>
          <p>
            {plan.total.toLocaleString()} messages · {plan.batches} bulk requests ·{' '}
            {plan.single.toLocaleString()} individual requests. Older messages can take longer. This
            cannot be undone.
          </p>
          {authors.size > 1 ? (
            <p role="alert">
              <strong>This selection includes {authors.size.toLocaleString()} authors.</strong> To
              remove only your own posts, cancel and filter by your Discord user ID.
            </p>
          ) : (
            <p>Author ID · {plan.rows[0].author}</p>
          )}
          {plan.total > 100 && (
            <div className="actions">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              {page * 100 + 1}–{Math.min(plan.total, (page + 1) * 100)} of {plan.total}
              <button disabled={(page + 1) * 100 >= plan.total} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          )}
          <div key={page} className="reviewRows" tabIndex={0}>
            {plan.rows.slice(page * 100, page * 100 + 100).map((r) => (
              <article key={r.id}>
                <div>
                  <small>
                    {r.timestamp} · Author {r.author} · ID {r.id}
                  </small>
                  <p>{r.content}</p>
                  {r.attachments.map((a, i) => (
                    <small key={i}>{new URL(a).pathname} </small>
                  ))}
                </div>
              </article>
            ))}
          </div>
          <label>
            Type <strong>{plan.phrase}</strong> to confirm
            <input
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              disabled={working}
              autoComplete="off"
            />
          </label>
          <div className="actions">
            {!working && (
              <button
                onClick={() => {
                  void local('cancel', { key: plan.key }).catch(() => {});
                  close(false);
                }}
              >
                Cancel
              </button>
            )}
            {working && status && (
              <span role="status">
                {status.stage} · {status.processed} / {plan.total}
              </span>
            )}
            {working && status && status.stage !== 'Verifying' && (
              <button
                disabled={status.stop}
                onClick={() => {
                  local<NonNullable<typeof status>>('stop', { key: plan.key })
                    .then(setStatus)
                    .catch(() => {});
                }}
              >
                {status.stop ? 'Stopping…' : 'Stop after current request'}
              </button>
            )}
            <button
              className="danger"
              disabled={working || phrase !== plan.phrase}
              onClick={commit}
            >
              {working ? 'Rechecking, deleting and verifying…' : 'Delete permanently'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
