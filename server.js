// Local-only static server for the measurement page. Photos are read from disk and never leave this machine.
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 5199;

// Photo sets live in <set>/<person>/<lighting>/<file>.
const PHOTO_SETS = ['foto', 'sentetik', 'sentetik-kontrol'];
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const MOUNTS = [
  ['/lib/', join(ROOT, 'lib')],
  ['/vendor/tasks-vision/', join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision')],
  ...PHOTO_SETS.map((set) => [`/photos/${set}/`, join(ROOT, set)]),
  ['/', join(ROOT, 'web')],
];

function subdirs(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

function listPhotos(set) {
  const base = join(ROOT, set);
  const photos = [];
  const skipped = [];
  if (!existsSync(base)) return { photos, skipped };
  for (const person of subdirs(base)) {
    for (const condition of subdirs(join(base, person))) {
      for (const file of readdirSync(join(base, person, condition)).sort()) {
        const rel = [person, condition, file];
        if (PHOTO_EXT.has(extname(file).toLowerCase())) {
          photos.push({ person, condition, file, url: `/photos/${set}/${rel.map(encodeURIComponent).join('/')}` });
        } else {
          skipped.push(rel.join('/'));
        }
      }
    }
  }
  return { photos, skipped };
}

function sendFile(res, base, relative) {
  const file = resolve(base, relative || 'index.html');
  if (file !== base && !file.startsWith(base + sep)) return false;
  if (!existsSync(file) || !statSync(file).isFile()) return false;
  res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream' });
  createReadStream(file).pipe(res);
  return true;
}

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/list') {
    const set = url.searchParams.get('set') || 'foto';
    if (!PHOTO_SETS.includes(set)) {
      res.writeHead(400).end('unknown photo set');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    res.end(JSON.stringify(listPhotos(set)));
    return;
  }
  const path = decodeURIComponent(url.pathname);
  for (const [prefix, base] of MOUNTS) {
    if (path.startsWith(prefix)) {
      if (sendFile(res, base, path.slice(prefix.length))) return;
      break;
    }
  }
  res.writeHead(404).end('not found');
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Renk analizi deneyi: http://localhost:${PORT}`);
});
