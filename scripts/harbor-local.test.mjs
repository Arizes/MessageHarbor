import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harborServer } from './harbor-local.mjs';
import { checkRemoved, deletionPlan } from './harbor-api.mjs';

const channel = {
  id: '123456789012345678',
  guild_id: '234567890123456789',
  name: 'bench',
  type: 0,
};
const start = BigInt(Date.now() - 1420070400000) << 22n;
function history() {
  const msgs = Array.from({ length: 1001 }, (_, i) => ({
    id: String(start - BigInt(i)),
    channel_id: channel.id,
    content: 'invoice ' + i,
    author: { id: '345678901234567890' },
    timestamp: new Date().toISOString(),
    attachments: [],
  }));
  const batches = [];
  let reads = 0;
  const api = async (path, method = 'GET', body) => {
    if (path === '/channels/' + channel.id) return channel;
    if (method === 'POST') {
      assert.equal(path, '/channels/' + channel.id + '/messages/bulk-delete');
      batches.push(body.messages);
      const ids = new Set(body.messages);
      for (let i = msgs.length - 1; i >= 0; i--) if (ids.has(msgs[i].id)) msgs.splice(i, 1);
      return;
    }
    assert.equal(method, 'GET');
    const params = new URL(path, 'http://localhost').searchParams;
    const before = params.get('before');
    reads++;
    return msgs
      .filter((m) => !before || BigInt(m.id) < BigInt(before))
      .slice(0, Number(params.get('limit')));
  };
  return { api, msgs, batches, reads: () => reads };
}

async function setup(t, extensionId) {
  const fixture = history();
  const server = harborServer({ api: fixture.api, channelId: channel.id, extensionId });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function post(path, body = {}, source = origin) {
    const res = await fetch(origin + '/local/' + path, {
      method: 'POST',
      headers: { origin: source, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 403) throw Error('Forbidden');
    const value = await res.json();
    if (!res.ok) throw Error(value.error);
    return value;
  }
  return { ...fixture, post };
}
test('local service only allows an explicitly paired extension', async (t) => {
  const id = 'a'.repeat(32);
  const origin = 'chrome-extension://' + id;
  const unpaired = await setup(t);
  await assert.rejects(unpaired.post('config', {}, origin), /Forbidden/);
  const paired = await setup(t, id);
  assert.equal((await paired.post('config', {}, origin)).channel, channel.id);
  await assert.rejects(
    paired.post('history', { count: 1 }, 'chrome-extension://' + 'b'.repeat(32)),
    /Forbidden/,
  );
  assert.throws(() => harborServer({ extensionId: '*' }), /Invalid/);
});
test('1,000 selected messages use 10 history pages and 10 bulk deletes, preserving the neighbor', async (t) => {
  const { post, msgs, batches, reads } = await setup(t);
  const neighbor = msgs.at(-1).id;
  const data = await post('history', { count: 1000 });
  assert.equal(data.rows.length, 1000);
  assert.equal(reads(), 10);
  await assert.rejects(post('review', data), /selected/);
  const plan = await post('review', { ...data, selected: true });
  assert.equal(plan.batches, 10);
  assert.equal(plan.single, 0);
  assert.equal(reads(), 20);
  await assert.rejects(post('delete', { key: plan.key, phrase: 'DELETE' }), /confirmation/);
  assert.equal(batches.length, 0);
  const confirm = { key: plan.key, phrase: plan.phrase };
  const result = await post('delete', confirm);
  assert.deepEqual(result.unresolved, []);
  assert.equal(new Set(result.accepted).size, 1000);
  assert.deepEqual(
    batches.map((b) => b.length),
    Array(10).fill(100),
  );
  assert.deepEqual(
    msgs.map((m) => m.id),
    [neighbor],
  );
  await assert.rejects(post('delete', confirm), /confirmation/);
});
test('wrong origin, wrong channel and edits after review never delete', async (t) => {
  const { post, msgs, batches } = await setup(t);
  await assert.rejects(post('history', { count: 1 }, 'https://example.com'), /Forbidden/);
  const data = await post('history', { count: 5 });
  data.selected = true;
  await assert.rejects(
    post('review', { ...data, rows: [{ ...data.rows[0], channel: '1' }] }),
    /channel only/,
  );
  const plan = await post('review', data);
  msgs[0].content = 'edited';
  await assert.rejects(post('delete', plan), /changed/);
  assert.equal(batches.length, 0);
});
test('stale history retries reads only and reports persistent matches', async () => {
  const { msgs } = history();
  let calls = 0;
  const ids = msgs.slice(0, 3);
  const check = async (path, method = 'GET') => {
    assert.equal(method, 'GET');
    calls++;
    return calls === 1 ? msgs.slice(0, 100) : msgs.slice(3, 103);
  };
  assert.deepEqual(await checkRemoved(check, channel, ids, async () => {}), []);
  assert.equal(calls, 2);
  assert.deepEqual(
    await checkRemoved(
      async () => msgs.slice(0, 100),
      channel,
      ids,
      async () => {},
    ),
    ids.map((m) => m.id),
  );
  assert.deepEqual(deletionPlan([...msgs.slice(0, 101), { id: '123456789012345678' }]), {
    total: 102,
    single: 2,
    batches: 1,
  });
});
test('empty channel verification distinguishes permissions from unknown messages', async () => {
  const rows = history().msgs.slice(0, 4);
  const read = (code) => async (path) => {
    if (path.includes('?')) return [];
    throw Object.assign(Error('missing'), { status: 404, discordCode: code });
  };
  await assert.rejects(checkRemoved(read(10003), channel, rows), /missing/);
  assert.deepEqual(await checkRemoved(read(10008), channel, rows), []);
});

import { remoteEncoder } from './harbor-remote.mjs';

test('cloud requests send only message text and the topic to the configured HTTPS host', async () => {
  const key = 'x'.repeat(32);
  assert.throws(() => remoteEncoder('http://untrusted.example', key), /HTTPS/);
  assert.throws(() => remoteEncoder('https://example.com', 'short'), /shared/);
  const service = remoteEncoder('https://model.example', key, async (url, request) => {
    assert.equal(url.href, 'https://model.example/v1/systemone/batch');
    assert.equal(request.headers.Authorization, 'Bearer ' + key);
    assert.equal(request.redirect, 'error');
    const body = JSON.parse(request.body);
    assert.deepEqual(body.states, ['refund', 'hello']);
    assert.equal(body.author, undefined);
    assert.equal(body.channel, undefined);
    return Response.json({
      results: [0.9, 0.1].map((yes) => ({ answers: { match: { probabilities: { yes } } } })),
    });
  });
  assert.deepEqual(
    await service.score({ texts: ['refund', 'hello'], topic: 'refunds' }),
    [0.9, 0.1],
  );
  const broken = remoteEncoder('https://model.example', key, async () =>
    Response.json({ results: [] }),
  );
  await assert.rejects(broken.score({ texts: ['text'], topic: 'test' }), /Incomplete/);
});

test('stop during bulk deletion finishes only the current batch', async (t) => {
  const fixture = history();
  let release, signal;
  const firstStarted = new Promise((resolve) => {
    signal = resolve;
  });
  const ready = new Promise((resolve) => {
    release = resolve;
  });
  const server = harborServer({
    channelId: channel.id,
    api: async (...args) => {
      if (args[1] === 'POST') {
        signal();
        await ready;
      }
      return fixture.api(...args);
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, body) =>
    fetch(origin + '/local/' + path, {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => r.json());
  const data = await post('history', { count: 300 });
  const { key, phrase } = await post('review', { ...data, selected: true });
  const running = post('delete', { key, phrase });
  await firstStarted;
  const state = await post('stop', { key });
  release();
  assert.equal(state.stop, true);
  const result = await running;
  assert.equal(result.accepted.length, 100);
  assert.equal(fixture.batches.length, 1);
  assert.equal(result.unsent.length + result.uncertain.length, 200);
});
