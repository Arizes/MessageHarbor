import { readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { discord, serverChannel, snapshot, review, removeReviewed } from './harbor-api.mjs';

async function run() {
  const [action, id, path, limit] = process.argv.slice(2);
  if (!['export', 'review', 'delete'].includes(action) || !path)
    throw Error(
      'Usage: npm run moderate -- export|review|delete CHANNEL_ID FILE.harbor.json [COUNT]',
    );
  const api = discord(process.env.DISCORD_BOT_TOKEN);
  const channel = await serverChannel(api, id);
  if (action === 'export') {
    const data = await snapshot(api, channel, Number(limit ?? 1000));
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
  await removeReviewed(api, channel, rows, (ids) =>
    console.log('Discord accepted deletion for', ids.join(', ')),
  );
}

run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
