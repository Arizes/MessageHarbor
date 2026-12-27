import { test, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { Archive, type Query } from './search';
import { readArchive } from './import';

const bytes = (s: string) => new Uint8Array(strToU8(s));
const q: Query = { text: '', channel: '', files: false, examples: [] };
test('ZIP with reversed entry order, snowflakes, DM CSV and server JSON', async () => {
  const zip = zipSync({
    'messages/c200/messages.json': bytes(
      '[{"ID":1234567890123456789,"Timestamp":"2026","Contents":"café train","Attachments":"https://example.org/train"}]',
    ),
    'messages/c200/channel.json': bytes(
      '{"id":200,"guild":{"id":"700","name":"Travel"},"name":"rail"}',
    ),
    'messages/c300/messages.csv': bytes(
      'ID,Timestamp,Contents,Attachments\n100,2025,"train, schedule",\n',
    ),
  });
  const { rows } = await readArchive(new File([zip as BlobPart], 'data.zip'), () => {});
  expect(rows[0]).toMatchObject({
    id: '1234567890123456789',
    guild: '700',
    label: 'Travel / rail',
  });
  expect(rows[1].guild).toBeUndefined();
  const db = new Archive(rows);
  expect(db.search({ ...q, text: 'TRAIN café' })).toEqual([0]);
  expect(db.search({ ...q, text: 'train', channel: '300' })).toEqual([1]);
  expect(db.search({ ...q, files: true })).toEqual([0]);
  expect(db.search({ ...q, text: 'train rail' })).toEqual([]);
});
test('rank similar rows without including examples or changing the original index', () => {
  const db = new Archive(
    ['ticket refund', 'refund please', 'hello', 'ok', 'yes'].map((content, i) => ({
      content,
      id: String(i),
      channel: '1',
      label: 'dm',
      timestamp: '',
      attachments: [],
    })),
  );
  expect(db.search({ ...q, examples: [0] })).toEqual([1]);
  expect(db.search({ ...q, text: 'refund' })).toEqual([0, 1]);
});
test('reject invalid or duplicate IDs', async () => {
  const row = {
    id: '1',
    content: 'word',
    timestamp: '',
    channel: '2',
    label: 'x',
    attachments: [],
  };
  const file = new File([JSON.stringify({ format: 'harbor-1', rows: [row, row] })], 'bad.json');
  Object.defineProperty(file, 'text', {
    value: async () => JSON.stringify({ format: 'harbor-1', rows: [row, row] }),
  });
  await expect(readArchive(file, () => {})).rejects.toThrow(/duplicate/);
});

test('emoji variation selectors do not link unrelated symbols', () => {
  const db = new Archive(
    ['love ❤️', 'warn ⚠️', '🔥', 'cafe\u0301', '$100', '100 people', 'C++', 'plan c'].map(
      (content, i) => ({
        content,
        id: String(i),
        channel: '1',
        label: 'dm',
        timestamp: '',
        attachments: [],
      }),
    ),
  );
  for (const [text, index] of [
    ['❤️', 0],
    ['🔥', 2],
    ['café', 3],
    ['$100', 4],
    ['C++', 6],
  ] as const)
    expect(db.search({ ...q, text })).toEqual([index]);
});
function readFixture(entries: Record<string, string>) {
  const zip = zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, text]) => ['messages/c200/' + name, bytes(text)]),
    ),
  );
  return readArchive(new File([zip as BlobPart], 'data.zip'), () => {});
}
test('CRLF attachments survive a missing timestamp and broken channel metadata', async () => {
  const result = await readFixture({
    'messages.csv':
      'ID,Timestamp,Contents,Attachments\r\n101,t,ok,https://example.org/file\r\n102,,bad,\r\n',
    'channel.json': '{',
  });
  expect(result.skipped).toBe(1);
  expect(result.rows[0]).toMatchObject({
    label: 'Conversation 200',
    attachments: ['https://example.org/file'],
  });
});
test('renamed headers identify the unreadable channel', async () => {
  await expect(
    readFixture({ 'messages.csv': 'Identifier,Timestamp,Contents,Attachments\n1,t,ok,\n' }),
  ).rejects.toThrow(/CSV in channel 200/);
});
test('ZIP skips invalid IDs and exact duplicates, keeping array attachments', async () => {
  const row = {
    ID: '1',
    Timestamp: 't',
    Contents: 'ok',
    Attachments: ['https://example.org/file'],
  };
  const result = await readFixture({
    'messages.json': JSON.stringify([row, { ...row, ID: null }]),
    'messages.csv': 'ID,Timestamp,Contents,Attachments\n1,t,ok,https://example.org/file\n',
  });
  expect(result.rows).toHaveLength(1);
  expect(result.skipped).toBe(2);
  expect(result.rows[0].attachments).toEqual(row.Attachments);
  await expect(
    readFixture({ 'messages.json': JSON.stringify([row, { ...row, Contents: 'changed' }]) }),
  ).rejects.toThrow(/duplicate/);
});

import { TopicRanker } from './topic';
test('topic search deduplicates texts, caches results, respects cancellation and author filters', async () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    id: String(i),
    timestamp: '',
    content: 'test ' + (i % 50),
    label: 'demo',
    channel: '1',
    author: String(i % 2),
    attachments: [],
  }));
  const db = new Archive(rows);
  const ranker = new TopicRanker();
  let count = 0;
  async function score(texts: string[]) {
    count += texts.length;
    return texts.map((t) => (t === 'test 2' ? 0.9 : 0.1));
  }
  const hits = db.search({ ...q, author: '0', text: 'test' });
  expect(hits).toHaveLength(500);
  const run = (topic: string, stop = false) =>
    ranker.rank(
      rows,
      hits,
      topic,
      () => {},
      () => stop,
      score,
    );
  expect(await run('example')).toHaveLength(20);
  expect(await run('example')).toHaveLength(20);
  expect(count).toBe(25);
  expect(await run('cancel', true)).toHaveLength(0);
  expect(count).toBe(25);
});
