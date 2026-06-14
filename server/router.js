/**
 * LANBridge — router.js
 * Maps an uploaded filename's extension to the correct local destination folder.
 */

'use strict';

const path = require('path');
const fs   = require('fs');

let config;

function loadConfig() {
  const cfgPath = path.join(__dirname, '..', 'config.json');
  config = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

/**
 * Given a filename, return the full absolute destination path for the saved file.
 * Creates the destination directory if it doesn't exist.
 * @param {string} filename
 * @returns {string} Full path including filename
 */
function resolveDestination(filename) {
  if (!config) loadConfig();

  const ext = path.extname(filename).toLowerCase();
  const routes = config.routes;

  let destination = null;

  for (const route of routes) {
    if (route.extensions.includes('*')) {
      // Catch-all — will be used if nothing else matched
      if (!destination) destination = route.destination;
      continue;
    }
    if (route.extensions.includes(ext)) {
      destination = route.destination;
      break;
    }
  }

  // Fallback safety net
  if (!destination) {
    destination = path.join(require('os').homedir(), 'Downloads', 'LANBridge');
  }

  // Ensure the directory exists
  fs.mkdirSync(destination, { recursive: true });

  // Handle filename collisions — append (1), (2) … etc.
  let finalPath = path.join(destination, filename);
  if (fs.existsSync(finalPath)) {
    const base = path.basename(filename, ext);
    let counter = 1;
    while (fs.existsSync(finalPath)) {
      finalPath = path.join(destination, `${base} (${counter})${ext}`);
      counter++;
    }
  }

  return finalPath;
}

/**
 * Get the human-readable label for a given extension.
 * @param {string} filename
 * @returns {string}
 */
function getRouteLabel(filename) {
  if (!config) loadConfig();
  const ext = path.extname(filename).toLowerCase();
  for (const route of config.routes) {
    if (route.extensions.includes(ext)) return route.label;
  }
  return 'Downloads';
}

module.exports = { resolveDestination, getRouteLabel, loadConfig };
