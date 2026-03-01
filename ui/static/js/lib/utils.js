/**
 * utils.js — Shared utility helpers.
 */

/**
 * Format byte count to human-readable string.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

/**
 * Format ISO timestamp to locale string.
 * @param {string} ts - ISO 8601 timestamp.
 * @returns {string}
 */
export function formatTimestamp(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleString('en-US', {
    month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
}

/**
 * Format time as HH:MM:SS for log entries.
 * @param {string} ts
 * @returns {string}
 */
export function formatTime(ts) {
  if (!ts) return '--:--:--';
  const d = new Date(ts);
  return d.toLocaleTimeString('en-US', { hour12: false });
}

/**
 * Promise-based delay.
 * @param {number} ms
 */
export function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

/**
 * Generate random hex string.
 * @param {number} len
 * @returns {string}
 */
export function randomHex(len = 8) {
  return [...Array(len)].map(() => Math.floor(Math.random() * 16).toString(16)).join('');
}

/**
 * Random integer between min and max (inclusive).
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Truncate a UUID for display.
 * @param {string} id
 * @param {number} len
 * @returns {string}
 */
export function shortId(id, len = 8) {
  return id ? id.substring(0, len) : '—';
}
