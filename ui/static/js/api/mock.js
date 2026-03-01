/**
 * mock.js — Full mock API backend for offline development and demos.
 * Provides 4 nodes, seed files, and event generation.
 */
import { randomHex, randomBetween } from '../lib/utils.js';

// ── Mock State ──────────────────────────────────────────────────

let nodes = [
  { node_id: 'node_1', url: 'http://localhost:8001', status: 'online', storage_used_mb: 12.5, max_storage_mb: 500, fragments: 24, plane: 'alpha' },
  { node_id: 'node_2', url: 'http://localhost:8002', status: 'online', storage_used_mb: 8.3,  max_storage_mb: 500, fragments: 18, plane: 'alpha' },
  { node_id: 'node_3', url: 'http://localhost:8003', status: 'online', storage_used_mb: 15.1, max_storage_mb: 500, fragments: 30, plane: 'beta' },
  { node_id: 'node_4', url: 'http://localhost:8004', status: 'online', storage_used_mb: 6.7,  max_storage_mb: 500, fragments: 12, plane: 'beta' },
];

let files = [
  {
    id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    name: 'mission-telemetry.bin',
    size_bytes: 2_500_000,
    compressed: 1_800_000,
    hash: 'sha256:' + randomHex(16),
    merkle_root: randomHex(16),
    chunk_count: 10,
    group_count: 5,
    upload_time: '2025-06-01T10:30:00',
    k: 2, n: 4,
  },
  {
    id: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
    name: 'orbital-params.json',
    size_bytes: 850_000,
    compressed: 420_000,
    hash: 'sha256:' + randomHex(16),
    merkle_root: randomHex(16),
    chunk_count: 4,
    group_count: 2,
    upload_time: '2025-06-02T14:15:00',
    k: 2, n: 4,
  },
  {
    id: 'c3d4e5f6-a7b8-9012-cdef-123456789012',
    name: 'sensor-dump-003.csv',
    size_bytes: 5_200_000,
    compressed: 2_100_000,
    hash: 'sha256:' + randomHex(16),
    merkle_root: randomHex(16),
    chunk_count: 20,
    group_count: 10,
    upload_time: '2025-06-03T08:45:00',
    k: 2, n: 4,
  },
];

let eventLog = [];
let eventCounter = 0;

function addEvent(type, source, message, level = 'INFO') {
  eventLog.push({
    id: ++eventCounter,
    timestamp: new Date().toISOString(),
    type,
    source,
    message,
    level,
  });
  // Keep last 200 events
  if (eventLog.length > 200) eventLog = eventLog.slice(-200);
}

// Seed some initial events
addEvent('INFO', 'controller', 'Ground Controller initialised');
addEvent('HEAL', 'controller', 'Cluster health check: 4/4 nodes online');
addEvent('INFO', 'node_1', 'Node registered — plane alpha');
addEvent('INFO', 'node_2', 'Node registered — plane alpha');
addEvent('INFO', 'node_3', 'Node registered — plane beta');
addEvent('INFO', 'node_4', 'Node registered — plane beta');

// ── Mock API Functions ──────────────────────────────────────────

export async function getCluster() {
  await _latency();
  const onlineNodes = nodes.filter(n => n.status === 'online');
  return {
    total_nodes: nodes.length,
    online_nodes: onlineNodes.length,
    nodes: nodes.map(n => ({
      node_id: n.node_id,
      url: n.url,
      status: n.status,
      storage_used_mb: n.status === 'online' ? n.storage_used_mb : null,
      max_storage_mb: n.max_storage_mb,
      fragments: n.status === 'online' ? n.fragments : null,
      plane: n.plane,
    })),
  };
}

export async function listFiles() {
  await _latency();
  return [...files];
}

export async function uploadFile(file) {
  await _latency(800);
  const newFile = {
    id: crypto.randomUUID(),
    name: file.name,
    size_bytes: file.size,
    compressed: Math.round(file.size * 0.6),
    hash: 'sha256:' + randomHex(16),
    merkle_root: randomHex(16),
    chunk_count: Math.max(2, Math.ceil(file.size / 256_000)),
    group_count: Math.max(1, Math.ceil(file.size / 512_000)),
    upload_time: new Date().toISOString(),
    k: 2,
    n: nodes.filter(n => n.status === 'online').length,
  };
  files.push(newFile);

  // Simulate storage increase on nodes
  const online = nodes.filter(n => n.status === 'online');
  const perNode = (file.size / 1_048_576) / online.length;
  online.forEach(n => {
    n.storage_used_mb = +(n.storage_used_mb + perNode).toFixed(2);
    n.fragments += newFile.chunk_count;
  });

  addEvent('UPLOAD', 'controller', `Uploaded "${file.name}" → ${newFile.chunk_count} chunks, RS(${newFile.k},${newFile.n})`);
  return { file_id: newFile.id };
}

export async function downloadFile(fileId) {
  await _latency(400);
  const f = files.find(x => x.id === fileId);
  if (!f) throw new Error('File not found');
  const blob = new Blob([`[mock data for ${f.name}]`], { type: 'application/octet-stream' });
  addEvent('DOWN', 'controller', `Downloaded "${f.name}"`);
  return { blob, filename: f.name };
}

export async function getFileInfo(fileId) {
  await _latency();
  const f = files.find(x => x.id === fileId);
  if (!f) throw new Error('File not found');
  return { ...f };
}

export async function deleteFile(fileId) {
  await _latency(300);
  const idx = files.findIndex(x => x.id === fileId);
  if (idx === -1) throw new Error('File not found');
  const f = files[idx];
  files.splice(idx, 1);
  addEvent('WARN', 'controller', `Deleted "${f.name}"`);
  return { deleted: fileId };
}

export async function getEvents() {
  await _latency(50);
  return [...eventLog];
}

// ── Simulation Controls ─────────────────────────────────────────

export function failNode(nodeId) {
  const node = nodes.find(n => n.node_id === nodeId);
  if (!node || node.status === 'offline') return;
  node.status = 'offline';
  addEvent('CRIT', nodeId, `Node OFFLINE — connection lost`);
  addEvent('HEAL', 'controller', `Initiating fragment redistribution for ${nodeId}`);
}

export function recoverNode(nodeId) {
  const node = nodes.find(n => n.node_id === nodeId);
  if (!node || node.status === 'online') return;
  node.status = 'online';
  addEvent('HEAL', nodeId, `Node RECOVERED — rejoining cluster`);
  addEvent('INFO', 'controller', `Re-syncing fragments to ${nodeId}`);
}

export function getNodes() {
  return [...nodes];
}

// ── Heartbeat Generator ─────────────────────────────────────────

let heartbeatInterval = null;

export function startHeartbeat(intervalMs = 5000) {
  if (heartbeatInterval) return;
  heartbeatInterval = setInterval(() => {
    const online = nodes.filter(n => n.status === 'online');
    addEvent('HEAL', 'controller', `Heartbeat: ${online.length}/${nodes.length} nodes responsive`);

    // Random micro-events
    if (Math.random() < 0.3 && online.length > 0) {
      const node = online[randomBetween(0, online.length - 1)];
      const latency = randomBetween(10, 120);
      addEvent('INFO', node.node_id, `Ping ${latency}ms — ${node.fragments} fragments stored`);
    }
  }, intervalMs);
}

export function stopHeartbeat() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
}

// ── Helpers ─────────────────────────────────────────────────────

function _latency(base = 100) {
  return new Promise(r => setTimeout(r, randomBetween(base * 0.5, base * 1.5)));
}
