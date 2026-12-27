import { readPackageEntries } from '../services/packageZipReader';
import { parseMessagesJsonDetailed, parseSnowflakeJson } from '../utils/jsonParser';
import { parseMessagesCsv } from '../utils/csvParser';
import type { Row } from './search';

const entry = /(?:^|\/)c?(\d+)\/(channel\.json|messages\.(?:json|csv))$/i;
const id = /^\d{1,20}$/;
type Channel = { id: string; name?: string; guild?: { id: string; name?: string } };

export async function readArchive(file: File, progress: (percent: number) => void) {
  const rows: Row[] = [];
  const channels = new Map<string, Channel>();
  let skipped = 0;
  if (/\.json$/i.test(file.name)) {
    const data = JSON.parse(await file.text());
    if (data.format !== 'harbor-1' || !Array.isArray(data.rows))
      throw Error('Choose a MessageHarbor JSON export.');
    for (const row of data.rows) {
      if (
        !['id', 'channel', 'timestamp', 'label', 'content'].every(
          (k) => typeof row[k] === 'string',
        ) ||
        !Array.isArray(row.attachments) ||
        row.attachments.some((a: unknown) => typeof a !== 'string') ||
        (row.author != null && typeof row.author !== 'string')
      )
        throw Error('Invalid message data.');
      rows.push(row);
    }
  } else {
    let last = -1;
    await readPackageEntries(file, {
      want: (path) => entry.test(path),
      onBytes: (n, total) => {
        const p = Math.floor((100 * n) / total);
        if (last !== p) progress((last = p));
      },
      onEntry: (path, bytes) => {
        const [, channel, name] = entry.exec(path)!;
        const text = new TextDecoder().decode(bytes);
        if (name.toLowerCase() === 'channel.json') {
          const meta = parseSnowflakeJson<Channel>(text);
          if (String(meta.id) === channel) channels.set(channel, meta);
          return;
        }
        const json = name.toLowerCase().endsWith('.json');
        const parsed = json ? parseMessagesJsonDetailed(text) : null;
        if (parsed && !parsed.rawCount && !/^\s*\[\s*\]\s*$/.test(text))
          throw Error('Unreadable messages in channel ' + channel);
        const messages = parsed ? parsed.messages : parseMessagesCsv(text);
        if (parsed) skipped += parsed.rawCount - messages.length;
        for (const m of messages) rows.push({ ...m, channel, label: '' });
      },
    });
    for (const row of rows) {
      const meta = channels.get(row.channel);
      row.guild = meta?.guild?.id;
      row.label =
        [meta?.guild?.name, meta?.name].filter(Boolean).join(' / ') ||
        'Conversation ' + row.channel;
    }
  }
  if (!rows.length)
    throw Error('No messages found. Choose a Discord data package or a MessageHarbor export.');
  const seen = new Set<string>();
  for (const r of rows) {
    if (
      ![r.id, r.channel, r.guild ?? '0'].every((v) => typeof v === 'string' && id.test(v)) ||
      seen.has(r.id)
    )
      throw Error('Invalid or duplicate message or channel ID.');
    seen.add(r.id);
  }
  rows.sort((a, b) => b.id.length - a.id.length || (a.id < b.id ? 1 : -1));
  return { rows, skipped };
}
