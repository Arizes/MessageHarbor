import { mkdir, readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { zipSync } from 'fflate';

const root = new URL('../', import.meta.url);
const app = new URL('dist/harbor/', root);
const assets = new URL('harbor-extension/', root);
const manifest = JSON.parse(await readFile(new URL('manifest.json', assets), 'utf8'));
const files = {};
for (const name of ['manifest.json', 'open.js', ...Object.values(manifest.icons)]) {
  files[name] = new Uint8Array(await readFile(new URL(name, assets)));
}
for (const name of [
  'index.html',
  ...(await readdir(new URL('assets/', app))).map((n) => 'assets/' + n),
]) {
  if (!/^(index\.html|assets\/[A-Za-z0-9_-]+\.(js|css))$/.test(name))
    throw Error('Unexpected asset ' + name);
  files[name] = new Uint8Array(await readFile(new URL(name, app)));
}
const folder = new URL('dist/MessageHarbor/', root);
await mkdir(new URL('assets/', folder), { recursive: true });
for (const [name, bytes] of Object.entries(files)) await writeFile(new URL(name, folder), bytes);
for (const asset of await readdir(new URL('assets/', folder))) {
  if (/^(index|worker)-[A-Za-z0-9_-]+\.(js|css)$/.test(asset) && !files['assets/' + asset]) {
    await unlink(new URL('assets/' + asset, folder));
  }
}
const zip = 'MessageHarbor-' + manifest.version + '.zip';
await writeFile(new URL('dist/' + zip, root), zipSync(files, { level: 9 }));
console.log('Load dist/MessageHarbor as an unpacked extension. Share dist/' + zip + '.');
