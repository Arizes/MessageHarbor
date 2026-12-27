import { Archive, type Query } from './search';
import { readArchive } from './import';
import { TopicRanker } from './topic';
import { local } from './local';
import { demoRows } from './demo';
import type { Plan } from './Moderation';

let archive: Archive;
let hits: number[] = [];
let latest = 0;
let demo = false;
const ranker = new TopicRanker();
let ranking = Promise.resolve();
self.onmessage = async ({
  data,
}: MessageEvent<{
  file?: File;
  demoCount?: number;
  simulate?: number[];
  query?: Query;
  page: number;
  exportIds?: number[];
  selectAll?: boolean;
  reviewIds?: number[];
  request: number;
}>) => {
  const { file, query, page, exportIds, request } = data;
  try {
    if (file || (demo && data.simulate)) {
      const removed = new Set(data.simulate);
      if (file) demo = !!data.demoCount;
      const { rows, skipped } = demo
        ? {
            rows: file ? demoRows(data.demoCount!) : archive.rows.filter((_, i) => !removed.has(i)),
            skipped: 0,
          }
        : await readArchive(file!, (progress) => self.postMessage({ progress }));
      archive = new Archive(rows);
      const channels = Array.from(new Map(rows.map((r) => [r.channel, r.label])));
      self.postMessage({
        channels,
        total: rows.length,
        skipped,
        hasAuthors: rows.some((r) => r.author),
      });
    } else if (data.selectAll) {
      if (request === latest) self.postMessage({ request, selection: hits });
    } else if (data.reviewIds) {
      if (demo) throw Error('Demo messages cannot be sent to Discord.');
      const plan = await local<Plan>('review', {
        format: 'harbor-1',
        selected: true,
        rows: data.reviewIds.map((i) => archive.rows[i]),
      });
      self.postMessage({ plan });
    } else if (exportIds) {
      const parts: BlobPart[] = [
        '{"format":"harbor-1","selected":' + Boolean(exportIds.length) + ',"rows":[',
      ];
      const ids = exportIds.length ? exportIds : hits;
      for (let i = 0; i < ids.length; i += 1000) {
        if (i) parts.push(',');
        parts.push(
          ids
            .slice(i, i + 1000)
            .map((j) => JSON.stringify(archive.rows[j]))
            .join(','),
        );
      }
      parts.push(']}');
      self.postMessage({ blob: new Blob(parts, { type: 'application/json' }) });
    } else {
      latest = request;
      if (query) {
        let next = archive.search(query);
        if (query.topic) {
          const topic = query.topic;
          const task = ranking.then(() =>
            ranker.rank(
              archive.rows,
              next,
              topic,
              (done, total) => self.postMessage({ request, scoring: { done, total } }),
              () => latest !== request,
            ),
          );
          ranking = task.then(
            () => {},
            () => {},
          );
          next = await task;
          if (latest !== request) return;
        }
        hits = next;
      }
      const results = hits.slice(page * 50, page * 50 + 50).map((i) => ({ ...archive.rows[i], i }));
      self.postMessage({ request, results, count: hits.length });
    }
  } catch (error) {
    if (data.reviewIds || query?.topic) {
      self.postMessage({
        request,
        reviewFailed: !!data.reviewIds,
        operationError: error instanceof Error ? error.message : 'Local operation failed.',
      });
      return;
    }
    if (data.exportIds) {
      self.postMessage({ exportError: 'Try selecting fewer messages.' });
      return;
    }
    self.postMessage({
      error: error instanceof Error ? error.message : 'Unable to read this archive.',
    });
  }
};
