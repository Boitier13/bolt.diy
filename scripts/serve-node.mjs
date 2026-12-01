/**
 * Sert Boitier Code en local SANS workerd (pratique pour une machine dont le
 * CPU ne peut pas exécuter workerd ; l'interface et les routes API fonctionnent).
 *
 * Le build de production est du JavaScript standard (aucune dépendance
 * `cloudflare:*`) : on l'exécute dans un simple serveur HTTP Node.js.
 *
 * Prérequis : `npm run build` (génère ./build/server et ./build/client).
 * Usage :      node scripts/serve-node.mjs          (variable PORT, défaut 5173)
 * Puis ouvrir http://localhost:5173
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const clientDir = path.join(root, 'build', 'client');
const serverEntry = path.join(root, 'build', 'server', 'index.js');

if (!existsSync(serverEntry)) {
  console.error('Build introuvable : lancez d’abord `npm run build`.');
  process.exit(1);
}

// Charge .env.local puis .env (sans écraser l'environnement existant)
const loadEnvFile = async (name) => {
  const file = path.join(root, name);

  if (!existsSync(file)) {
    return;
  }

  const content = await readFile(file, 'utf8');

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) {
      continue;
    }

    const match = line.match(/^([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);

    if (!match) {
      continue;
    }

    const [, key, rawValue] = match;

    if (process.env[key] !== undefined) {
      continue;
    }

    let value = rawValue.trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  }
};

await loadEnvFile('.env.local');
await loadEnvFile('.env');

const { default: worker } = await import(pathToFileURL(serverEntry).href);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.pdf': 'application/pdf',
};

const SECURITY_HEADERS = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'credentialless',
};

const staticFile = async (urlPath, res, isHead) => {
  let decoded;

  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return false;
  }

  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const absolute = path.join(clientDir, safePath);

  if (!absolute.startsWith(clientDir)) {
    return false;
  }

  try {
    const info = await stat(absolute);

    if (!info.isFile()) {
      return false;
    }

    const ext = path.extname(absolute).toLowerCase();
    const headers = {
      ...SECURITY_HEADERS,
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'content-length': String(info.size),
      'cache-control': absolute.includes(`${path.sep}assets${path.sep}`)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    };

    res.writeHead(200, headers);

    if (isHead) {
      res.end();

      return true;
    }

    createReadStream(absolute).pipe(res);

    return true;
  } catch {
    return false;
  }
};

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'host']);

const server = createServer(async (req, res) => {
  // L'adresse du navigateur DOIT inclure l'en-tête Host (port compris) : l'application
  // refuse les appels API dont l'origine ne correspond pas à son URL (« Origin not allowed »).
  const proto = req.headers['x-forwarded-proto'] ?? 'http';
  const host = req.headers.host ?? 'localhost:5173';
  const url = new URL(req.url ?? '/', `${proto}://${host}`);
  const isHead = req.method === 'HEAD';

  // Fichiers statiques (assets pré-compilés, icônes…)
  if (req.method === 'GET' || isHead) {
    if (await staticFile(url.pathname, res, isHead)) {
      return;
    }
  }

  // Sinon : rendu serveur (SSR) via le build de production
  try {
    const headers = new Headers();

    for (const [name, value] of Object.entries(req.headers)) {
      if (!HOP_BY_HOP.has(name.toLowerCase()) && value !== undefined) {
        headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
      }
    }

    // Utilisation locale uniquement : l'IP de confiance est celle du socket de la connexion.
    const socketIp = req.socket.remoteAddress;

    if (socketIp && !headers.has('cf-connecting-ip')) {
      headers.set('cf-connecting-ip', socketIp);
    }

    const hasBody = req.method !== 'GET' && !isHead;
    const request = new Request(url, {
      method: req.method,
      headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      duplex: hasBody ? 'half' : undefined,
    });

    const ctx = {
      waitUntil(promise) {
        Promise.resolve(promise).catch(() => {});
      },
      passThroughOnException() {},
    };

    const response = await worker.fetch(request, process.env, ctx);

    const responseHeaders = {};

    response.headers.forEach((value, name) => {
      if (name.toLowerCase() !== 'content-encoding') {
        responseHeaders[name] = value;
      }
    });

    responseHeaders['cross-origin-opener-policy'] ??= 'same-origin';
    responseHeaders['cross-origin-embedder-policy'] ??= 'credentialless';

    res.writeHead(response.status, responseHeaders);

    if (response.body && !isHead) {
      Readable.fromWeb(response.body).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    console.error('Erreur SSR :', error);
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end('Boitier Code : erreur interne du serveur SSR (voir le terminal).');
  }
});

const PORT = Number(process.env.PORT || 5173);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Boitier Code (Node.js, sans workerd) : http://localhost:${PORT}/`);
});
