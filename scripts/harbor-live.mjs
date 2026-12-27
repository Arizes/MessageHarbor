import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { discord, review, removeReviewed, serverChannel } from './harbor-api.mjs';

async function verifyGone(api, path) {
  try {
    await api(path);
  } catch (error) {
    if (error.status === 404 && error.discordCode === 10008) return;
    throw error;
  }
  throw Error('Discord still returned a deleted test message.');
}

export async function liveTest(api, id, log = console.log) {
  const channel = await serverChannel(api, id);
  if (channel.type !== 0) throw Error('Use a dedicated server text channel.');
  const me = await api('/users/@me');
  if (me.bot !== true) throw Error('A bot account is required.');
  const base = '/channels/' + id + '/messages';
  const prefix = randomBytes(10).toString('hex');
  const created = new Map();
  const plan = (rows) => ({ format: 'harbor-1', selected: true, rows });
  const pending = new Set();
  async function checkRemoved(rows) {
    for (const row of rows) {
      await verifyGone(api, base + '/' + row.id);
      pending.delete(row.id);
    }
  }
  try {
    for (let i = 1; i <= 3; i++) {
      const nonce = prefix + '-' + i;
      const content = 'MessageHarbor deletion test ' + nonce;
      const m = await api(base, 'POST', {
        content,
        nonce,
        enforce_nonce: true,
        allowed_mentions: { parse: [] },
        flags: 4096,
      });
      if (typeof m.id !== 'string' || !/^[1-9]\d{15,19}$/.test(m.id) || created.has(m.id))
        throw Error('Discord did not return a unique bot-owned test message.');
      created.set(m.id, {
        id: m.id,
        author: me.id,
        channel: id,
        guild: channel.guild_id,
        content,
        attachments: [],
      });
      pending.add(m.id);
      if (m.author?.id !== me.id || m.channel_id !== id || m.content !== content)
        throw Error('Unexpected response for test message ' + m.id + '. Check the test channel.');
    }
    const [first, control, last] = created.values();
    const bulk = await review(api, channel, plan([first, last]));
    await removeReviewed(api, channel, bulk, () => {});
    await checkRemoved(bulk);
    const single = await review(api, channel, plan([control]));
    log('Verified both bulk deletions and the untouched control message.');
    await removeReviewed(api, channel, single, () => {});
    await checkRemoved(single);
    log('Verified the single deletion. All three test messages are gone.');
  } finally {
    for (const messageId of pending) {
      const path = base + '/' + messageId;
      try {
        const live = await api(path);
        if (
          live.id !== messageId ||
          live.channel_id !== id ||
          live.author.id !== me.id ||
          live.content !== created.get(messageId).content
        )
          throw Error('Unexpected test message.');
        await api(path, 'DELETE');
        await verifyGone(api, path);
      } catch (error) {
        if (error.status !== 404 || error.discordCode !== 10008)
          log('Could not verify cleanup for test message ' + messageId + '.');
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  liveTest(discord(process.env.DISCORD_BOT_TOKEN), process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
