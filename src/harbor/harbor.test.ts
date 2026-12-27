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
