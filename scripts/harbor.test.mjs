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
import { liveTest } from './harbor-live.mjs';

test('mixed ages are sent exactly once even if the response is unordered', async () => {
  const rows = [{ id: '123456789012345678' }, ...batch];
  const sent = [];
  await removeReviewed(
    async (path, method, body) => {
      if (method === 'DELETE') sent.push(path.split('/').pop());
      else sent.push(...body.messages);
    },
    channel,
    rows,
    () => {},
  );
  assert.deepEqual(
    sent,
    rows.map((r) => r.id),
  );
});

function simulatedDiscord({ failBulk = false, wrong404 = false } = {}) {
  const me = { id: '345678901234567890', bot: true };
  const stored = new Map([[batch[0].id, batch[0]]]);
  const writes = [];
  const request = discord('fixture', async (url, options) => {
    const path = new URL(url).pathname;
    const id = path.split('/').pop();
    const body = options.body && JSON.parse(options.body);
    if (path.endsWith('/users/@me')) return Response.json(me);
    if (id === channel.id) return Response.json({ ...channel, type: 0 });
    if (options.method === 'POST' && id === 'messages') {
      const m = { ...message(stored.size), author: me, content: body.content };
      stored.set(m.id, m);
      return Response.json(m);
    }
    if (id === 'messages') return Response.json([...stored.values()]);
    if (id === 'bulk-delete' || options.method === 'DELETE') {
      if (id === 'bulk-delete' && failBulk) return Response.json({ code: 50013 }, { status: 403 });
      const ids = body?.messages ?? [id];
      writes.push(ids);
      for (const key of ids) stored.delete(key);
      return new Response(null, { status: 204 });
    }
    return stored.has(id)
      ? Response.json(stored.get(id))
      : Response.json({ code: wrong404 ? 10003 : 10008 }, { status: 404 });
  });
  return { request, stored, writes };
}
test('smoke test preserves preexisting messages and confirms control survived bulk deletion', async () => {
  const { request, stored, writes } = simulatedDiscord();
  await liveTest(request, channel.id, () => {});
  assert.deepEqual(
    writes.map((ids) => ids.length),
    [2, 1],
  );
  assert.deepEqual([...stored.keys()], [batch[0].id]);
});
test('failed bulk request cleans up only the three fixture IDs', async () => {
  const { request, stored, writes } = simulatedDiscord({ failBulk: true });
  await assert.rejects(
    liveTest(request, channel.id, () => {}),
    /403/,
  );
  assert.deepEqual(
    writes.map((ids) => ids.length),
    [1, 1, 1],
  );
  assert.deepEqual([...stored.keys()], [batch[0].id]);
});
test('missing channel does not count as verified deletion', async () => {
  const { request } = simulatedDiscord({ wrong404: true });
  await assert.rejects(
    liveTest(request, channel.id, () => {}),
    (e) => e.discordCode === 10003,
  );
});

test('review reports each blank message by ID', async () => {
  const hidden = async () => batch.map((m) => ({ ...m, content: '' }));
  const data = await snapshot(hidden, channel, 10);
  data.selected = true;
  await assert.rejects(review(hidden, channel, data), (error) =>
    batch.every((m) => error.message.includes(m.id)),
  );
});

test('lost second response separates uncertain IDs from unsent rows', async () => {
  const rows = Array.from({ length: 205 }, (_, i) => message(i));
  const accepted = [];
  let calls = 0;
  await assert.rejects(
    removeReviewed(
      async () => {
        if (++calls === 2) throw Error('lost response');
      },
      channel,
      rows,
      (ids) => accepted.push(...ids),
    ),
    (error) => {
      assert.deepEqual(
        error.uncertain,
        rows.slice(100, 200).map((r) => r.id),
      );
      assert.deepEqual(error.unattempted, rows.slice(200));
      return true;
    },
  );
  assert.deepEqual(
    accepted,
    rows.slice(0, 100).map((r) => r.id),
  );
});
test('distinguishes already absent messages from missing channels', async () => {
  const statuses = [];
  const fail = (code) => async () => {
    throw Object.assign(Error('missing'), { status: 404, discordCode: code });
  };
  await removeReviewed(fail(10008), channel, [batch[0]], (_, status) => statuses.push(status));
  assert.deepEqual(statuses, ['already absent']);
  await assert.rejects(
    removeReviewed(fail(10003), channel, [batch[0]], () => {}),
    /missing/,
  );
});
test('malformed create response identifies the fixture without deleting unrelated content', async () => {
  const { request, stored, writes } = simulatedDiscord();
  const logs = [];
  await assert.rejects(
    liveTest(
      async (...args) => {
        const result = await request(...args);
        if (args[1] === 'POST') {
          stored.get(result.id).content = 'unexpected content';
          result.content = 'unexpected content';
        }
        return result;
      },
      channel.id,
      (msg) => logs.push(msg),
    ),
    /Unexpected response/,
  );
  assert.equal(writes.length, 0);
  assert.ok(logs.some((line) => line.includes(message(1).id)));
});
