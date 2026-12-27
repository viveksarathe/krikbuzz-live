import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = new URL('./dist/', import.meta.url);
const paths = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'krikbuzz-mark.svg', 'teams/csk.svg', 'teams/rcb.svg'];
const assets = await readdir(new URL('assets/', dist), { recursive: true, withFileTypes: true });
for (const file of assets) {
  if (file.isFile()) paths.push(relative(fileURLToPath(dist), join(file.parentPath, file.name)).split(sep).join('/'));
}
paths.sort();
const workerSource = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8');
const hash = createHash('sha256').update(workerSource);
for (const path of paths) hash.update(path).update(await readFile(new URL(path, dist)));
const version = hash.digest('hex').slice(0, 16);
const assetsToCache = paths.map(path => '/' + path);
await writeFile(new URL('sw.js', dist),
  workerSource + '\ninstallOfflineSupport(' + JSON.stringify(version) + ', ' + JSON.stringify(assetsToCache) + ');\n');
