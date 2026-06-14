/**
 * LANBridge — server.js
 * Entry point. Starts the HTTP + WebSocket server and routes all requests.
 */

'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');
const os   = require('os');

const hub    = require('./server/ws-hub');
const upload = require('./server/upload');

// ─── Config ──────────────────────────────────────────────────────────────────

const config = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')
);
const PORT      = process.env.PORT || config.port || 8080;
const PUBLIC    = path.join(__dirname, 'public');

// ─── MIME Types ───────────────────────────────────────────────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.png':  'image/png',
  '.webp': 'image/webp',
};

// ─── HTTP Request Handler ─────────────────────────────────────────────────────

const server = http.createServer((req, res) => {
  const method = req.method.toUpperCase();
  const url    = new URL(req.url, `http://${req.headers.host}`);
  const pname  = url.pathname;

  // ── CORS for local development ──
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  // ── POST /upload ──────────────────────────────────────────────────────────
  if (method === 'POST' && pname === '/upload') {
    upload.handleUpload(req, res, (fileInfo) => {
      // Notify all WebSocket clients about the new file
      hub.broadcast({
        type:      'file',
        name:      fileInfo.name,
        size:      fileInfo.size,
        label:     fileInfo.label,
        path:      fileInfo.path,
        duration:  fileInfo.duration,
        timestamp: fileInfo.timestamp,
        direction: 'incoming',       // from any device → laptop storage
      });
    });
    return;
  }

  // ── GET /download?path=… ──────────────────────────────────────────────────
  if (method === 'GET' && pname === '/download') {
    const filePath = url.searchParams.get('path');
    if (!filePath || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'File not found' }));
      return;
    }
    const basename = path.basename(filePath);
    const stat     = fs.statSync(filePath);
    res.writeHead(200, {
      'Content-Type':        'application/octet-stream',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(basename)}"`,
      'Content-Length':      stat.size,
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  // ── GET /status ───────────────────────────────────────────────────────────
  if (method === 'GET' && pname === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, peers: hub.peerCount(), uptime: process.uptime() }));
    return;
  }

  // ── Static Files ──────────────────────────────────────────────────────────
  let filePath = path.join(PUBLIC, pname === '/' ? 'index.html' : pname);
  // Security: prevent path traversal
  if (!filePath.startsWith(PUBLIC)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  if (!fs.existsSync(filePath)) {
    // SPA fallback
    filePath = path.join(PUBLIC, 'index.html');
  }

  const ext      = path.extname(filePath);
  const mimeType = MIME[ext] || 'application/octet-stream';

  res.writeHead(200, { 'Content-Type': mimeType });
  fs.createReadStream(filePath).pipe(res);
});

// ─── Attach WebSocket Hub ─────────────────────────────────────────────────────

hub.attach(server);

// ─── Start ────────────────────────────────────────────────────────────────────

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLanIp();
  const url   = `http://${lanIp}:${PORT}`;

  console.log('\n');
  console.log('╔══════════════════════════════════════════════╗');
  console.log('║            🌉  LANBridge is live             ║');
  console.log('╠══════════════════════════════════════════════╣');
  console.log(`║  Local    →  http://localhost:${PORT}         ║`);
  console.log(`║  Network  →  ${url.padEnd(31)} ║`);
  console.log('╚══════════════════════════════════════════════╝');
  console.log('\n  Scan this QR code on your phone:\n');

  try {
    const qrcode = require('qrcode-terminal');
    qrcode.generate(url, { small: true }, (qr) => console.log(qr));
  } catch {
    console.log('  (install qrcode-terminal for QR code support)');
  }

  console.log(`\n  Ready. Waiting for connections…\n`);
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

process.on('uncaughtException', (err) => {
  console.error('[ERROR] Uncaught exception:', err.message);
});
