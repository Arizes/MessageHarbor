import { access, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import {
  discord,
  serverChannel,
  snapshot,
  review,
  removeReviewed,
  checkRemoved,
  deletionPlan,
} from './harbor-api.mjs';

async function run() {
  const [action, id, path, limit] = process.argv.slice(2);
  if (!['export', 'review', 'delete'].includes(action) || !path)
    throw Error(
      'Usage: npm run moderate -- export|review|delete CHANNEL_ID FILE.harbor.json [COUNT]',
    );
  const api = discord(process.env.DISCORD_BOT_TOKEN);
  const channel = await serverChannel(api, id);
  if (action === 'export') {
    const exists = await access(path).then(
      () => true,
      (error) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    );
    if (exists) throw Error('Choose a new file name. The export already exists.');
    const data = await snapshot(api, channel, Number(limit ?? 1000));
    const blank = data.rows.filter((row) => !row.content && !row.attachments.length).length;
    if (blank)
      console.warn(
        blank,
        'messages have no visible text or files. Check the Message Content intent.',
      );
    await writeFile(path, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    console.log('Saved', data.rows.length, 'messages. Open this file in MessageHarbor.');
    return;
  }
  const rows = await review(api, channel, JSON.parse(await readFile(path, 'utf8')));
  for (const row of rows)
    console.log(
      JSON.stringify({
        id: row.id,
        author: row.author,
        text: row.content,
        files: row.attachments.map((url) => new URL(url).pathname),
      }),
    );
  console.log(rows.length, 'messages in server', channel.guild_id, 'channel', channel.id);
  console.log('Estimated requests', deletionPlan(rows));
  if (action === 'review') return;
  if (!process.stdin.isTTY) throw Error('Deletion requires an interactive terminal.');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const phrase = 'DELETE ' + rows.length + ' FROM ' + channel.id;
  try {
    if (
      (await terminal.question('Permanent deletion. Type ' + phrase + ' to continue: ')) !== phrase
    ) {
      console.log('Cancelled.');
      return;
    }
  } finally {
    terminal.close();
  }
  const current = await review(api, channel, { format: 'harbor-1', selected: true, rows });
  try {
    await removeReviewed(
      api,
      channel,
      current,
      (ids, state) => console.log('Deletion', state, ids.join(', ')),
      (ids) => console.log('Requesting deletion for', ids.join(', ')),
    );
  } catch (error) {
    if (error.uncertain)
      console.error('Check these IDs in Discord before retrying', error.uncertain.join(', '));
    if (error.unattempted?.length) {
      const remaining = path + '.' + Date.now() + '.remaining.harbor.json';
      await writeFile(
        remaining,
        JSON.stringify({ format: 'harbor-1', selected: false, rows: error.unattempted }),
        { flag: 'wx', mode: 0o600 },
      );
      console.error('Open the unsent rows in MessageHarbor and select them again', remaining);
    }
    throw error;
  }
  const unresolved = await checkRemoved(api, channel, current);
  if (unresolved.length)
    throw Error(
      'Still visible after verification. Check these IDs in Discord: ' + unresolved.join(', '),
    );
  console.log('Checked channel history. No selected messages remain visible.');
}

run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
