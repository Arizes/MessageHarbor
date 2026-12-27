import test from 'node:test';
import assert from 'node:assert/strict';
import { discord, serverChannel, review, snapshot, removeReviewed } from './harbor-api.mjs';

const channel = { id: '123456789012345678', guild_id: '234567890123456789', name: 'general' };
const now = BigInt(Date.now() - 1420070400000) << 22n;
const message = (i) => ({
  id: String(now - BigInt(i)),
  channel_id: channel.id,
  content: 'post ' + i,
  author: { id: '345678901234567890' },
  attachments: [],
  timestamp: new Date().toISOString(),
});
const batch = [message(0), message(1), message(2)];
const api = async () => batch;
test('reject DMs and wrong channel selections', async () => {
  await assert.rejects(serverChannel(async () => ({ id: channel.id }), channel.id));
  const data = await snapshot(api, channel, 10);
  await assert.rejects(review(api, channel, data), /Export selected/);
  data.selected = true;
  await assert.rejects(review(api, { ...channel, id: '345678901234567890' }, data));
  data.rows.push(data.rows[0]);
  await assert.rejects(review(api, channel, data));
});
test('review ignores neighbors and stops on missing or edited messages', async () => {
  const data = await snapshot(api, channel, 10);
  await assert.rejects(review(api, channel, data), /Export selected/);
  data.selected = true;
  data.rows.splice(1, 1);
  const verified = await review(api, channel, data);
  assert.deepEqual(
    verified.map((r) => r.id),
    [batch[0].id, batch[2].id],
  );
  await assert.rejects(
    review(async () => [], channel, data),
    /unavailable/,
  );
  data.rows[0].content = 'edited';
  await assert.rejects(review(api, channel, data), /changed/);
});
test('recent groups of 100 and 2, then old single', async () => {
  const calls = [];
  const rows = Array.from({ length: 102 }, (_, i) => message(i));
  rows.push({ id: '123456789012345678' });
  await removeReviewed(
    async (path, method, body) => calls.push([method, body?.messages.length, path]),
    channel,
    rows,
    () => {},
  );
  assert.deepEqual(
    calls.map(([m, n]) => [m, n]),
    [
      ['POST', 100],
      ['POST', 2],
      ['DELETE', undefined],
    ],
  );
  assert.ok(calls[2][2].endsWith(rows.at(-1).id));
});
test('wait for retry_after and fail on forbidden', async () => {
  const waits = [];
  let count = 0;
  const request = discord(
    'fixture',
    async () =>
      ++count === 1
        ? Response.json({ retry_after: 2 }, { status: 429 })
        : new Response(null, { status: 403 }),
    async (ms) => waits.push(ms),
  );
  await assert.rejects(request('/test'), /403/);
  assert.deepEqual(waits, [2100]);
});
test('stop on failed batch', async () => {
  let calls = 0;
  await assert.rejects(
    removeReviewed(
      async () => {
        calls++;
        throw Error('failed');
      },
      channel,
      Array.from({ length: 105 }, (_, i) => message(i)),
      () => {},
    ),
  );
  assert.equal(calls, 1);
});
