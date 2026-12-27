import { Archive, type Row } from './search';

const rows: Row[] = Array.from({ length: 100000 }, (_, i) => ({
  id: String(i),
  timestamp: '2026-01-01',
  channel: String(i % 50),
  label: 'Test',
  attachments: [],
  content:
    'project ' + (i % 997) + ' update ' + (i % 10 === 0 ? 'invoice' : 'meeting') + ' number ' + i,
}));
const start = performance.now();
const db = new Archive(rows);
const indexed = performance.now() - start;
const times: number[] = [];
for (let i = 0; i < 105; i++) {
  const before = performance.now();
  const hits = db.search({ text: 'invoice ' + (i % 997), channel: '', files: false, examples: [] });
  if (!hits.length) throw Error('Expected matches');
  if (i >= 5) times.push(performance.now() - before);
}
times.sort((a, b) => a - b);
console.log({ rows: rows.length, indexMs: indexed, medianMs: times[49], p95Ms: times[94] });
