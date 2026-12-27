import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, review, removeReviewed, checkRemoved, deletionPlan } from './harbor-api.mjs';

export const channel = {
  id: '123456789012345678',
  guild_id: '234567890123456789',
  name: 'benchmark',
  type: 0,
};
export function simulated(count, older = 0) {
  const now = BigInt(Date.now() - 1420070400000) << 22n;
  const old = BigInt(21 * 86400000) << 22n;
  const messages = Array.from({ length: count + 1 }, (_, i) => ({
    id: String(now - BigInt(i) - (i >= count - older ? old : 0n)),
    channel_id: channel.id,
    author: { id: '345678901234567890' },
    content: 'invoice number ' + i,
    timestamp: new Date().toISOString(),
    attachments: [],
  }));
  const deleted = new Set();
  const counts = { reads: 0, bulk: 0, single: 0 };
  async function api(path, method = 'GET', body) {
    if (path === '/channels/' + channel.id) return channel;
    const url = new URL(path, 'http://localhost');
    if (method === 'GET') {
      counts.reads++;
      const before = url.searchParams.get('before');
      const limit = Number(url.searchParams.get('limit'));
      let lo = 0,
        hi = messages.length;
      if (before)
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (BigInt(messages[mid].id) >= BigInt(before)) lo = mid + 1;
          else hi = mid;
        }
      const data = [];
      for (let i = lo; i < messages.length && data.length < limit; i++)
        if (!deleted.has(messages[i].id)) data.push(messages[i]);
      return data;
    }
    const batch = method === 'POST' ? body.messages : [url.pathname.split('/').pop()];
    if (method === 'POST') {
      assert.ok(batch.length >= 2 && batch.length <= 100);
      counts.bulk++;
    } else {
      assert.equal(method, 'DELETE');
      counts.single++;
    }
    for (const id of batch) {
      assert.ok(!deleted.has(id));
      assert.notEqual(id, messages.at(-1).id);
      deleted.add(id);
    }
  }
  return { api, counts, deleted };
}
for (const [count, older] of [
  [10000, 0],
  [50000, 0],
  [50000, 25000],
  [10000, 10000],
]) {
  test(
    'simulated channel with ' + count + ' selected, ' + older + ' older than 14 days',
    async () => {
      const { api, counts, deleted } = simulated(count, older);
      const data = await snapshot(api, channel, count);
      assert.equal(data.rows.length, count);
      assert.equal(counts.reads, count / 100);
      const rows = await review(api, channel, { ...data, selected: true });
      assert.equal(counts.reads, count / 50);
      assert.equal(deletionPlan(rows).single, older);
      const current = await review(api, channel, { format: 'harbor-1', selected: true, rows });
      await removeReviewed(api, channel, current, () => {});
      assert.equal(counts.single, older);
      assert.equal(counts.bulk, (count - older) / 100);
      assert.equal(deleted.size, count);
      assert.deepEqual(await checkRemoved(api, channel, current), []);
    },
  );
}
