import { createServer } from 'node:http';
import { remoteEncoder } from './harbor-remote.mjs';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  discord,
  serverChannel,
  snapshot,
  review,
  removeReviewed,
  checkRemoved,
  deletionPlan,
} from './harbor-api.mjs';

const python =
  process.env.HARBOR_PYTHON ||
  (process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
function encoder() {
  let child, pending;
  function stop() {
    if (pending) pending(null);
    child?.kill();
    child = undefined;
  }
  async function score({ topic, texts }) {
    if (
      typeof topic !== 'string' ||
      !topic.trim() ||
      topic.length > 180 ||
      !Array.isArray(texts) ||
      !texts.length ||
      texts.length > 128 ||
      texts.some((t) => typeof t !== 'string' || t.length > 4000)
    )
      throw Error('Invalid topic or batch.');
    if (pending) throw Error('Laya is busy. Try again shortly.');
    if (!child) {
      const env = { ...process.env, PYTHONUTF8: '1' };
      delete env.DISCORD_BOT_TOKEN;
      const proc = spawn(python, ['scripts/harbor-laya.py'], {
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'inherit'],
      });
      child = proc;
      const ended = () => {
        if (child === proc) stop();
      };
      proc.on('error', ended);
      proc.stdin.on('error', ended);
      proc.on('exit', ended);
      createInterface({ input: proc.stdout }).on('line', (line) => {
        if (child !== proc) return;
        try {
          pending?.(JSON.parse(line));
        } catch {
          ended();
        }
      });
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(stop, 120000);
      pending = (scores) => {
        pending = undefined;
        clearTimeout(timer);
        if (
          !Array.isArray(scores) ||
          scores.length !== texts.length ||
          !scores.every(Number.isFinite)
        )
          reject(Error('Laya could not score this batch. Run the model setup and try again.'));
        else resolve(scores);
      };
      child.stdin.write(JSON.stringify({ topic, texts }) + '\n');
    });
  }
  return { score, stop };
}

export function harborServer({ api, channelId, model, extensionId } = {}) {
  if (extensionId && !/^[a-p]{32}$/.test(extensionId))
    throw Error('Invalid MessageHarbor extension ID.');
  let plan,
    job,
    active = false;
  async function handle(path, body, res) {
    if (path === 'config')
      return { channel: api ? channelId : undefined, laya: Boolean(model), remote: model?.remote };
    if (path === 'topic' && model) return model.score(body);
    if (!api || !channelId) throw Error('No bot channel configured.');
    if (path === 'status' || path === 'stop') {
      if (!job || job.key !== body.key) throw Error('No active operation.');
      if (path === 'stop') job.stop = true;
      return { stage: job.stage, processed: job.processed, stop: job.stop };
    }
    if (path === 'cancel' && plan && body.key === plan.key) {
      plan = undefined;
      return {};
    }
    if (active) throw Error('A channel operation is already running.');
    active = true;
    try {
      const channel = await serverChannel(api, channelId);
      if (path === 'history') {
        if (!Number.isInteger(body.count) || body.count < 1 || body.count > 50000)
          throw Error('Choose 1 to 50,000 messages.');
        return await snapshot(api, channel, body.count);
      }
      if (path === 'review') {
        plan = undefined;
        if (!body.rows?.length || body.rows.length > 50000)
          throw Error('Review 1 to 50,000 selected rows at a time.');
        const rows = await review(api, channel, body);
        plan = {
          key: randomUUID(),
          expires: Date.now() + 1800000,
          rows,
          phrase: 'DELETE ' + rows.length + ' FROM ' + channel.id,
        };
        const key = plan.key;
        setTimeout(() => {
          if (plan?.key === key) plan = undefined;
        }, 1800000).unref();
        return { ...plan, ...deletionPlan(rows) };
      }
      if (
        path !== 'delete' ||
        !plan ||
        body.key !== plan.key ||
        body.phrase !== plan.phrase ||
        Date.now() > plan.expires
      )
        throw Error('Review the selection again and enter the exact confirmation.');
      const { rows } = plan;
      plan = undefined;
      const state = (job = { key: body.key, stop: false, stage: 'Rechecking', processed: 0 });
      res.once('close', () => {
        state.stop = true;
      });
      const interruptible = async (...args) => {
        if (state.stop || res.destroyed)
          throw Object.assign(Error('Stopped before the next request.'), { notSent: true });
        return api(...args);
      };
      const current = await review(
        interruptible,
        channel,
        { format: 'harbor-1', selected: true, rows },
        (n) => {
          state.processed = n;
        },
      );
      const accepted = [];
      try {
        state.stage = 'Deleting';
        state.processed = 0;
        await removeReviewed(interruptible, channel, current, (ids) => {
          accepted.push(...ids);
          state.processed = accepted.length;
        });
        state.stage = 'Verifying';
        const unresolved = await checkRemoved(api, channel, current);
        return { accepted, unresolved };
      } catch (error) {
        const stopped = error.cause?.notSent;
        return {
          accepted,
          error: error.message,
          uncertain: stopped ? [] : (error.uncertain ?? accepted),
          unsent: stopped
            ? current.slice(accepted.length).map((m) => m.id)
            : (error.unattempted?.map((m) => m.id) ?? []),
        };
      }
    } finally {
      active = false;
      job = undefined;
    }
  }
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + server.address().port;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers.host !== host) return res.writeHead(403).end();
    if (req.method === 'GET') {
      const file = req.url === '/' || req.url === '/?demo' ? 'index.html' : req.url.slice(1);
      if (!/^(index\.html|assets\/[a-zA-Z0-9_-]+\.(js|css))$/.test(file))
        return res.writeHead(404).end();
      try {
        const bytes = await readFile(new URL('../dist/harbor/' + file, import.meta.url));
        res.setHeader(
          'Content-Type',
          file.endsWith('.js')
            ? 'text/javascript'
            : file.endsWith('.css')
              ? 'text/css'
              : 'text/html; charset=utf-8',
        );
        return res.end(bytes);
      } catch {
        return res.writeHead(404).end('Run npm run build first.');
      }
    }
    const extension = extensionId && req.headers.origin === 'chrome-extension://' + extensionId;
    if (extension && req.url.startsWith('/local/')) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      if (req.method === 'OPTIONS') return res.writeHead(204).end();
    }
    if (
      req.method !== 'POST' ||
      (!extension && req.headers.origin !== 'http://' + host) ||
      req.headers['content-type'] !== 'application/json' ||
      !req.url.startsWith('/local/')
    )
      return res.writeHead(403).end();
    res.setHeader('Content-Type', 'application/json');
    try {
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 128 * 1024 * 1024)
          throw Error('Selection too large. Split it into smaller groups.');
        parts.push(part);
      }
      const result = await handle(
        req.url.slice(7),
        JSON.parse(Buffer.concat(parts).toString()),
        res,
      );
      res.end(JSON.stringify(result));
    } catch (e) {
      res
        .writeHead(400)
        .end(JSON.stringify({ error: e instanceof SyntaxError ? 'Invalid request.' : e.message }));
    }
  });
  server.once('close', () => model?.stop?.());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const channelId = process.env.HARBOR_CHANNEL_ID;
  const api = channelId ? discord(process.env.DISCORD_BOT_TOKEN) : undefined;
  const model = process.env.LAYA_URL
    ? remoteEncoder(process.env.LAYA_URL, process.env.LAYA_API_KEY)
    : existsSync(python)
      ? encoder()
      : undefined;
  const extensionId =
    process.argv.find((arg) => arg.startsWith('--extension='))?.slice('--extension='.length) ||
    process.env.HARBOR_EXTENSION_ID;
  const server = harborServer({ api, channelId, model, extensionId });
  server.listen(Number(process.env.HARBOR_PORT || 4174), '127.0.0.1', () => {
    console.log('MessageHarbor http://127.0.0.1:' + server.address().port);
  });
}
