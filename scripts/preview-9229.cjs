/**
 * Aperçu de développement : expose le serveur Vite (port 5173) sur le port 9229.
 *
 * Le port 9229 est normalement occupé par le débogueur du Worker local
 * (miniflare, inspectorPort). Il a été désactivé dans vite.config.ts afin que
 * l'aperçu en direct puisse utiliser le port 9229. Ce petit proxy sans
 * dépendance relaie le HTTP et les WebSocket (rechargement à chaud) vers 5173.
 *
 * Usage : node scripts/preview-9229.cjs   (variable PREVIEW_PORT pour changer de port)
 */
const http = require('node:http');
const net = require('node:net');

const UPSTREAM_HOST = '127.0.0.1';
const UPSTREAM_PORT = Number(process.env.UPSTREAM_PORT || 5173);
const PORT = Number(process.env.PREVIEW_PORT || 9229);

const hostHeader = `${UPSTREAM_HOST}:${UPSTREAM_PORT}`;

const server = http.createServer((req, res) => {
  const proxyReq = http.request(
    {
      host: UPSTREAM_HOST,
      port: UPSTREAM_PORT,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: hostHeader },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    }

    res.end('Boitier Code : le serveur de développement (port 5173) est indisponible.');
  });

  req.pipe(proxyReq);
});

// Relais WebSocket (rechargement à chaud Vite)
server.on('upgrade', (req, socket, head) => {
  const upstream = net.connect(UPSTREAM_PORT, UPSTREAM_HOST, () => {
    const headers = { ...req.headers, host: hostHeader };
    const lines = Object.entries(headers).map(([name, value]) => `${name}: ${value}`);

    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);

    if (head && head.length) {
      upstream.write(head);
    }

    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  const destroyBoth = () => {
    upstream.destroy();
    socket.destroy();
  };

  upstream.on('error', destroyBoth);
  socket.on('error', destroyBoth);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Aperçu Boitier Code : http://0.0.0.0:${PORT} → http://${hostHeader}`);
});
