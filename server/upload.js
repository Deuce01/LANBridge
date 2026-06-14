/**
 * LANBridge — upload.js
 * Handles multipart file uploads using busboy.
 * Streams directly to disk — never buffers the whole file in RAM.
 */

'use strict';

const Busboy = require('busboy');
const fs     = require('fs');
const path   = require('path');
const { resolveDestination, getRouteLabel } = require('./router');

/**
 * Process a multipart upload request.
 * Calls onFile for each successfully saved file.
 *
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse}  res
 * @param {(info: object) => void}          onFile  — called with transfer metadata
 */
function handleUpload(req, res, onFile) {
  let bb;
  try {
    bb = Busboy({
      headers: req.headers,
      limits: { fileSize: (2048 * 1024 * 1024) }, // 2 GB hard cap
    });
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid multipart request' }));
    return;
  }

  const saved = [];
  let fileCount = 0;

  bb.on('file', (fieldname, stream, info) => {
    fileCount++;
    const originalName = info.filename || `file_${Date.now()}`;
    const safeName     = sanitizeFilename(originalName);
    const destPath     = resolveDestination(safeName);
    const label        = getRouteLabel(safeName);
    const startTime    = Date.now();

    console.log(`[UPLOAD] Receiving "${safeName}" → ${destPath}`);

    const writeStream = fs.createWriteStream(destPath);

    stream.pipe(writeStream);

    writeStream.on('finish', () => {
      let size = 0;
      try { size = fs.statSync(destPath).size; } catch {}

      const info = {
        name:        safeName,
        path:        destPath,
        size,
        label,
        duration:    Date.now() - startTime,
        timestamp:   Date.now(),
      };

      console.log(`[UPLOAD] Saved "${safeName}" (${formatBytes(size)}) to [${label}] in ${info.duration}ms`);
      saved.push(info);
      onFile(info);
    });

    writeStream.on('error', (err) => {
      console.error(`[UPLOAD] Write error for "${safeName}":`, err.message);
      stream.resume(); // drain the stream
    });

    stream.on('limit', () => {
      console.warn(`[UPLOAD] File size limit hit for "${safeName}" — truncated`);
      writeStream.end();
    });
  });

  bb.on('finish', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, files: saved.length }));
  });

  bb.on('error', (err) => {
    console.error('[UPLOAD] Busboy error:', err.message);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Upload processing failed' }));
  });

  req.pipe(bb);
}

/** Strip dangerous characters from a filename. */
function sanitizeFilename(name) {
  return path
    .basename(name)
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/^\.+/, '_')  // prevent hidden-file tricks
    .trim() || `file_${Date.now()}`;
}

/** Human-readable byte size. */
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

module.exports = { handleUpload };
