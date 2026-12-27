import { setTimeout as sleep } from 'node:timers/promises';

export function discord(token, send = fetch, wait = sleep) {
  if (!token) throw Error('Set DISCORD_BOT_TOKEN in this shell.');
  let resume = 0;
  return async function request(path, method = 'GET', body) {
    for (let retries = 0; retries <= 5; retries++) {
      if (resume > Date.now()) await wait(resume - Date.now());
      const response = await send('https://discord.com/api/v10' + path, {
        method,
        redirect: 'error',
        headers: {
          Authorization: 'Bot ' + token,
          'Content-Type': 'application/json',
          'User-Agent': 'DiscordBot (https://github.com/Arizes/MessageHarbor, 1.0)',
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (response.status === 429) {
        const delay = Number(
          response.headers.get('Retry-After') ?? (await response.json()).retry_after,
        );
        if (!Number.isFinite(delay) || delay <= 0 || delay > 86400)
          throw Error('Rate limited. Try again later.');
        await wait(Math.ceil(delay * 1000) + 100);
        continue;
      }
      if (!response.ok)
        throw Error(
          'Discord returned HTTP ' +
            response.status +
            '. Check channel access and bot permissions.',
        );
      if (response.headers.get('X-RateLimit-Remaining') === '0')
        resume =
          Date.now() +
          Math.ceil(Number(response.headers.get('X-RateLimit-Reset-After') ?? 1) * 1000) +
          100;
      return response.status === 204 ? null : response.json();
    }
    throw Error('Discord is still rate limiting requests. Try again later.');
  };
}

const valid = (id) => typeof id === 'string' && /^[1-9]\d{15,19}$/.test(id);
export async function serverChannel(api, id) {
  if (!valid(id)) throw Error('Use a numeric server channel ID.');
  const channel = await api('/channels/' + id);
  if (!valid(channel.guild_id) || channel.id !== id)
    throw Error('Only server channels are supported.');
  return channel;
}

function normalize(m, channel) {
  if (!valid(m.id) || m.channel_id !== channel.id || typeof m.content !== 'string')
    throw Error('Unexpected message data.');
  return {
    id: m.id,
    channel: channel.id,
    guild: channel.guild_id,
    label: channel.name,
    author: m.author.id,
    timestamp: m.timestamp,
    content: m.content,
    attachments: m.attachments.map((a) => a.url),
  };
}

export async function snapshot(api, channel, limit) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('Choose a positive message count.');
  const rows = [];
  let before = '';
  while (rows.length < limit) {
    const size = Math.min(100, limit - rows.length);
    const batch = await api('/channels/' + channel.id + '/messages?limit=' + size + before);
    for (const m of batch) rows.push(normalize(m, channel));
    if (batch.length < size) break;
    before = '&before=' + rows.at(-1).id;
  }
  return { format: 'harbor-1', rows };
}

export async function review(api, channel, data) {
  if (data.selected !== true)
    throw Error('Use Export selected in MessageHarbor to prepare a moderation file.');
  const rows = data.rows;
  if (
    data.format !== 'harbor-1' ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.some((r) => !valid(r.id) || r.guild !== channel.guild_id || r.channel !== channel.id) ||
    new Set(rows.map((r) => r.id)).size !== rows.length
  )
    throw Error('Select unique messages from this server channel only.');
  const pending = new Map(rows.map((r) => [r.id, r]));
  const verified = [];
  // Fetch up to 100 neighboring messages per read, keeping only selected IDs.
  for (const row of [...rows].sort((a, b) =>
    a.id === b.id ? 0 : BigInt(a.id) > BigInt(b.id) ? -1 : 1,
  )) {
    if (!pending.has(row.id)) continue;
    const batch = await api(
      '/channels/' + channel.id + '/messages?limit=100&before=' + (BigInt(row.id) + 1n),
    );
    for (const m of batch) {
      const expected = pending.get(m.id);
      if (!expected) continue;
      const live = normalize(m, channel);
      if (!live.content && !live.attachments.length)
        throw Error('Cannot review empty or hidden content. Check the Message Content intent.');
      const paths = (urls) => urls.map((url) => new URL(url).pathname);
      if (
        live.content !== expected.content ||
        (expected.author && live.author !== expected.author) ||
        JSON.stringify(paths(live.attachments)) !== JSON.stringify(paths(expected.attachments))
      )
        throw Error('Message ' + m.id + ' changed. Export a fresh selection.');
      verified.push(live);
      pending.delete(m.id);
    }
    if (pending.has(row.id))
      throw Error('Message ' + row.id + ' is unavailable. Review a fresh selection.');
  }
  return verified;
}

export async function removeReviewed(api, channel, rows, report) {
  const base = '/channels/' + channel.id + '/messages';
  const recent = (id) =>
    Number(BigInt(id) >> 22n) + 1420070400000 > Date.now() - 14 * 86400000 + 60000;
  for (let i = 0; i < rows.length;) {
    const batch = rows
      .slice(i, i + 100)
      .map((r) => r.id)
      .filter(recent);
    if (batch.length >= 2) {
      await api(base + '/bulk-delete', 'POST', { messages: batch });
      i += batch.length;
      report(batch);
    } else {
      await api(base + '/' + rows[i].id, 'DELETE');
      report([rows[i++].id]);
    }
  }
}
