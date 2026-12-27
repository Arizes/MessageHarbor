import { Archive, type Query } from './search';
import { readArchive } from './import';

let archive: Archive;
let hits: number[] = [];
self.onmessage = async ({
  data,
}: MessageEvent<{
  file?: File;
  query?: Query;
  page: number;
  exportIds?: number[];
  request: number;
}>) => {
  const { file, query, page, exportIds, request } = data;
  try {
    if (file) {
      const { rows, skipped } = await readArchive(file, (progress) =>
        self.postMessage({ progress }),
      );
      archive = new Archive(rows);
      const channels = Array.from(new Map(rows.map((r) => [r.channel, r.label])));
      self.postMessage({ channels, total: rows.length, skipped });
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
      if (query) hits = archive.search(query);
      const results = hits.slice(page * 50, page * 50 + 50).map((i) => ({ ...archive.rows[i], i }));
      self.postMessage({ request, results, count: hits.length });
    }
  } catch (error) {
    if (data.exportIds) {
      self.postMessage({ exportError: 'Try selecting fewer messages.' });
      return;
    }
    self.postMessage({
      error: error instanceof Error ? error.message : 'Unable to read this archive.',
    });
  }
};
