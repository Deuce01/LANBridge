/**
 * LANBridge — ws-hub.js
 * Manages the WebSocket broadcast hub.
 * All connected clients receive every event in real-time.
 */

'use strict';

const { WebSocketServer } = require('ws');

let wss = null;

/** @type {Map<string, import('ws').WebSocket>} clientId → socket */
const clients = new Map();
let nextId = 1;

/**
 * Attach a WebSocketServer to the existing HTTP server.
 * @param {import('http').Server} httpServer
 */
function attach(httpServer) {
  wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', (socket, req) => {
    const id  = String(nextId++);
    const ip  = req.socket.remoteAddress || 'unknown';
    clients.set(id, socket);

    console.log(`[WS] Client ${id} connected from ${ip}  (${clients.size} total)`);

    // Send welcome — lets the client know their ID and current peer count
    safeSend(socket, { type: 'welcome', clientId: id, peers: clients.size });

    // Broadcast updated peer count to everyone
    broadcast({ type: 'peers', count: clients.size });

    socket.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      handleMessage(id, socket, msg);
    });

    socket.on('close', () => {
      clients.delete(id);
      console.log(`[WS] Client ${id} disconnected  (${clients.size} remaining)`);
      broadcast({ type: 'peers', count: clients.size });
    });

    socket.on('error', (err) => {
      console.error(`[WS] Error on client ${id}:`, err.message);
    });
  });
}

/**
 * Handle an inbound WebSocket message from a specific client.
 */
function handleMessage(senderId, senderSocket, msg) {
  switch (msg.type) {
    case 'clipboard':
      // Relay clipboard text to all OTHER clients
      broadcastExcept(senderId, {
        type:      'clipboard',
        text:      msg.text,
        from:      senderId,
        timestamp: Date.now(),
      });
      break;

    case 'ping':
      safeSend(senderSocket, { type: 'pong', ts: Date.now() });
      break;

    default:
      // Unknown message types are silently dropped
      break;
  }
}

/**
 * Broadcast a JSON payload to ALL connected clients.
 * @param {object} payload
 */
function broadcast(payload) {
  const data = JSON.stringify(payload);
  for (const socket of clients.values()) {
    safeSend(socket, data, true);
  }
}

/**
 * Broadcast to all clients EXCEPT the one with the given senderId.
 * @param {string} excludeId
 * @param {object} payload
 */
function broadcastExcept(excludeId, payload) {
  const data = JSON.stringify(payload);
  for (const [id, socket] of clients.entries()) {
    if (id !== excludeId) safeSend(socket, data, true);
  }
}

/**
 * Safely send to a socket — swallows errors if the socket is closed.
 * @param {import('ws').WebSocket} socket
 * @param {object|string} payload  — object is JSON-stringified, string sent as-is
 * @param {boolean} [alreadySerialized]
 */
function safeSend(socket, payload, alreadySerialized = false) {
  if (socket.readyState !== 1 /* OPEN */) return;
  try {
    socket.send(alreadySerialized ? payload : JSON.stringify(payload));
  } catch { /* ignore */ }
}

/** Return the number of currently connected clients. */
function peerCount() {
  return clients.size;
}

module.exports = { attach, broadcast, broadcastExcept, peerCount };
