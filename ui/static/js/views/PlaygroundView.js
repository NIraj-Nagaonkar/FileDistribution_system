/**
 * PlaygroundView.js — Interactive operations playground.
 * Mirrors CLI commands in a web-based TUI: cluster status, upload,
 * download, delete, inspect, node stats/health/purge/add/remove,
 * individual fragment management, and pipeline lifecycle telemetry.
 * All node calls proxy through the controller (no CORS issues).
 */
import { html } from 'htm/preact';
import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import { clusterData, fileList, notification } from '../lib/signals.js';
import { getCluster, listFiles, downloadFile, deleteFile, getFileInfo } from '../api/index.js';
import { formatBytes, formatTimestamp, shortId } from '../lib/utils.js';

// ── Helpers ─────────────────────────────────────────────────────

const TS = () => new Date().toLocaleTimeString('en-US', { hour12: false });
const MAX_LINES = 800;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ── Terminal Log Component ──────────────────────────────────────

function TermLog({ lines }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines.length]);

  return html`
    <div class="pg-term" ref=${ref}>
      ${lines.map((l, i) => html`
        <div key=${i} class="pg-line ${l.type || ''}">
          <span class="pg-ts">${l.ts}</span>
          <span class="pg-msg">${l.msg}</span>
        </div>
      `)}
      ${lines.length === 0 && html`
        <div class="pg-line dim">
          <span class="pg-ts">${TS()}</span>
          <span class="pg-msg">Ready — run a command to begin.</span>
        </div>
      `}
    </div>
  `;
}

// ── Main View ───────────────────────────────────────────────────

export function PlaygroundView() {
  const [lines, setLines] = useState([]);
  const [running, setRunning] = useState(false);
  const fileInputRef = useRef(null);

  const cluster = clusterData.value;
  const files = fileList.value;
  const nodes = cluster ? cluster.nodes : [];

  // ── Logging helpers ───────────────────────────────────────────

  const log = useCallback((msg, type = '') => {
    setLines(prev => [...prev.slice(-(MAX_LINES - 1)), { ts: TS(), msg, type }]);
  }, []);

  const logOk    = useCallback((msg) => log(msg, 'ok'),    [log]);
  const logErr   = useCallback((msg) => log(msg, 'err'),   [log]);
  const logInfo  = useCallback((msg) => log(msg, 'info'),  [log]);
  const logWarn  = useCallback((msg) => log(msg, 'warn'),  [log]);
  const logDim   = useCallback((msg) => log(msg, 'dim'),   [log]);

  function clearLog() { setLines([]); }

  /** Helper to log a pipeline stage with timing. */
  function logStage(stage, idx) {
    const dur = stage.duration_ms != null ? ` (${stage.duration_ms}ms)` : '';
    logOk(`  [${idx + 1}] ${stage.name}${dur}`);
    logDim(`      ${stage.detail}`);
    if (stage.placements) {
      stage.placements.forEach(p => logDim(`        ${p}`));
    }
    if (stage.fetches) {
      stage.fetches.forEach(f => logDim(`        ${f}`));
    }
    if (stage.errors && stage.errors.length > 0) {
      stage.errors.forEach(e => logWarn(`        ⚠ ${e}`));
    }
  }

  // ── Commands ──────────────────────────────────────────────────

  async function cmdStatus() {
    setRunning(true);
    logInfo('$ fslite status');
    logDim('Querying cluster health...');
    try {
      const c = await getCluster();
      clusterData.value = c;
      const n = c.nodes || [];
      logOk(`Cluster: ${c.online_nodes}/${c.total_nodes} nodes online`);
      logDim('─'.repeat(56));
      for (const nd of n) {
        const dot = nd.status === 'online' ? '●' : '○';
        const color = nd.status === 'online' ? 'ok' : 'err';
        log(`  ${dot} ${nd.node_id.padEnd(10)} ${nd.url.padEnd(28)} ${nd.status}`, color);
        if (nd.status === 'online') {
          logDim(`    Storage: ${(nd.storage_used_mb || 0).toFixed(2)}/${nd.max_storage_mb || 500} MB  ` +
                 `Fragments: ${nd.fragment_count || 0}  Latency: ${nd.base_latency_ms || '?'}ms`);
        }
      }
      logDim('─'.repeat(56));
    } catch (e) {
      logErr(`Error: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdListFiles() {
    setRunning(true);
    logInfo('$ fslite ls');
    logDim('Fetching file list...');
    try {
      const fl = await listFiles();
      fileList.value = fl;
      if (fl.length === 0) {
        logWarn('No files uploaded yet.');
      } else {
        logDim(`  ${'#'.padEnd(4)} ${'ID'.padEnd(10)} ${'Name'.padEnd(24)} ${'Size'.padEnd(12)} ${'EC'.padEnd(10)} Chunks`);
        logDim('─'.repeat(72));
        fl.forEach((f, i) => {
          const row = `  ${String(i + 1).padEnd(4)} ${shortId(f.id).padEnd(10)} ` +
                      `${(f.name || '').slice(0, 22).padEnd(24)} ` +
                      `${formatBytes(f.size_bytes).padEnd(12)} ` +
                      `RS(${f.k},${f.n})`.padEnd(10) + ` ${f.chunk_count}`;
          logOk(row);
        });
        logDim('─'.repeat(72));
        logOk(`${fl.length} file(s) total`);
      }
    } catch (e) {
      logErr(`Error: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdUpload() {
    fileInputRef.current?.click();
  }

  async function handleFileSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setRunning(true);
    logInfo(`$ fslite upload "${file.name}"`);
    logDim(`Input: ${formatBytes(file.size)}`);
    logDim('Pipeline: SHA-256 → LZ4 → Chunk → RS Encode → AES-256-GCM → CRUSH → Merkle → Persist');
    logDim('─'.repeat(64));

    try {
      const form = new FormData();
      form.append('file', file);
      const r = await fetch('/upload-verbose', { method: 'POST', body: form });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Upload failed: ${r.status}`);
      }
      const result = await r.json();

      // Log each pipeline stage with a small delay for visual effect
      for (let i = 0; i < result.stages.length; i++) {
        await sleep(120);
        logStage(result.stages[i], i);
      }

      logDim('─'.repeat(64));
      logOk(`✓ Upload complete — ${result.file_id}`);
      logOk(`  Original:   ${formatBytes(result.original_size)}`);
      logOk(`  Compressed: ${formatBytes(result.compressed_size)}`);

      // Refresh file list
      const updated = await listFiles();
      fileList.value = updated;
      notification.value = { type: 'ok', text: `Uploaded "${file.name}"` };
    } catch (e) {
      logErr(`✗ Upload failed: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdInspect(fileId) {
    setRunning(true);
    logInfo(`$ fslite info ${shortId(fileId)}`);
    logDim('Loading file metadata...');
    try {
      const f = await getFileInfo(fileId);
      logOk(`  File ID     : ${f.file_id}`);
      logOk(`  Filename    : ${f.filename || '—'}`);
      logOk(`  Size        : ${formatBytes(f.original_size)}`);
      logOk(`  Compressed  : ${formatBytes(f.compressed_size)}`);
      logOk(`  SHA-256     : ${f.file_hash || '—'}`);
      logOk(`  Merkle Root : ${f.merkle_root || '—'}`);
      logOk(`  Erasure     : K=${f.K}  N=${f.N}`);
      logOk(`  Groups      : ${f.group_count}`);
      logOk(`  Chunks      : ${f.total_chunks}`);
      logOk(`  Created     : ${(f.created_at || '').replace('T', ' ').slice(0, 19)}`);
    } catch (e) {
      logErr(`Error: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdDownload(fileId, fileName) {
    setRunning(true);
    logInfo(`$ fslite download ${shortId(fileId)}`);
    logDim('Pipeline: Load Manifest → Parallel Fetch → AES Decrypt → RS Decode → Merkle Verify → Decompress → Hash Verify');
    logDim('─'.repeat(64));

    try {
      // Step 1: verbose download (returns stages, not the file data)
      const r = await fetch(`/download-verbose/${fileId}`);
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.detail || `Download failed: ${r.status}`);
      }
      const result = await r.json();

      // Log each pipeline stage with delay
      for (let i = 0; i < result.stages.length; i++) {
        await sleep(120);
        logStage(result.stages[i], i);
      }

      logDim('─'.repeat(64));
      logOk(`✓ Reconstruction complete — ${result.filename} (${formatBytes(result.size)})`);
      logDim('Downloading actual file...');

      // Step 2: Real download (binary)
      const { blob, filename } = await downloadFile(fileId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      logOk(`✓ Saved "${filename}" to disk`);
      notification.value = { type: 'ok', text: `Downloaded "${filename}"` };
    } catch (e) {
      logErr(`✗ Download failed: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdDelete(fileId, fileName) {
    setRunning(true);
    logInfo(`$ fslite delete ${shortId(fileId)}`);
    logWarn(`Deleting "${fileName || fileId}"...`);
    try {
      await deleteFile(fileId);
      const updated = await listFiles();
      fileList.value = updated;
      logOk(`✓ Deleted "${fileName || fileId}"`);
      logDim('Note: fragments remain on nodes (orphaned) until purged.');
      notification.value = { type: 'ok', text: `Deleted "${fileName}"` };
    } catch (e) {
      logErr(`✗ Delete failed: ${e.message}`);
    }
    setRunning(false);
  }

  // ── Node commands (proxied through controller) ────────────────

  async function cmdNodeHealth(node) {
    setRunning(true);
    logInfo(`$ curl /nodes/${node.node_id}/health`);
    logDim(`Health check for ${node.node_id}...`);
    try {
      const r = await fetch(`/nodes/${node.node_id}/health`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      const data = await r.json();
      logOk(`  Node        : ${data.node_id}`);
      logOk(`  Status      : ${data.status}`);
      logOk(`  Storage     : ${(data.storage_used_mb || 0).toFixed(3)}/${data.max_storage_mb} MB`);
      logOk(`  Fragments   : ${data.fragment_count}`);
      logOk(`  Latency     : ${data.base_latency_ms} ms`);
    } catch (e) {
      logErr(`Error: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdNodeStats(node) {
    setRunning(true);
    logInfo(`$ curl /nodes/${node.node_id}/stats`);
    logDim(`Querying node ${node.node_id} stats...`);
    try {
      const r = await fetch(`/nodes/${node.node_id}/stats`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      const data = await r.json();
      logOk(`  Node        : ${data.node_id}`);
      logOk(`  Fragments   : ${data.total_chunks}`);
      logOk(`  Storage     : ${data.storage_used_mb?.toFixed(3) || 0} MB`);
    } catch (e) {
      logErr(`Error: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdListChunks(node) {
    setRunning(true);
    logInfo(`$ curl /nodes/${node.node_id}/chunks`);
    logDim(`Listing fragments on ${node.node_id}...`);
    try {
      const r = await fetch(`/nodes/${node.node_id}/chunks`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      const data = await r.json();
      const chunks = data.chunks || [];
      if (chunks.length === 0) {
        logWarn(`No fragments stored on ${node.node_id}.`);
      } else {
        logDim(`  ${'#'.padEnd(4)} ${'Chunk ID'.padEnd(44)} Size`);
        logDim('─'.repeat(60));
        chunks.forEach((ch, i) => {
          logOk(`  ${String(i + 1).padEnd(4)} ${ch.chunk_id.padEnd(44)} ${formatBytes(ch.size_bytes)}`);
        });
        logDim('─'.repeat(60));
        logOk(`${chunks.length} fragment(s) on ${node.node_id}`);
      }
    } catch (e) {
      logErr(`✗ Error: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdPurgeNode(node) {
    setRunning(true);
    logWarn(`$ purge ${node.node_id}`);
    logWarn(`Wiping all fragments from ${node.node_id}...`);
    try {
      const r = await fetch(`/nodes/${node.node_id}/purge`, { method: 'DELETE' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      const data = await r.json();
      logOk(`✓ Purged ${data.deleted_chunks} fragments from ${node.node_id}`);
      logDim('Files using fragments from this node will need RS reconstruction from other nodes.');
      const c = await getCluster();
      clusterData.value = c;
    } catch (e) {
      logErr(`✗ Purge failed: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdDeleteChunk(node, chunkId) {
    setRunning(true);
    logWarn(`$ delete chunk ${chunkId.slice(0, 20)}… from ${node.node_id}`);
    try {
      const r = await fetch(`/nodes/${node.node_id}/chunks/${chunkId}`, { method: 'DELETE' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      logOk(`✓ Deleted fragment from ${node.node_id}`);
      const c = await getCluster();
      clusterData.value = c;
      // Refresh chunk list
      await selectNode(node);
    } catch (e) {
      logErr(`✗ Delete failed: ${e.message}`);
    }
    setRunning(false);
  }

  // ── Node Add / Remove ─────────────────────────────────────────

  async function cmdRemoveNode(node) {
    setRunning(true);
    logWarn(`$ remove-node ${node.node_id}`);
    logWarn(`Permanently removing ${node.node_id} from cluster topology...`);
    logWarn(`⚠ Fragments on this node will become UNREACHABLE`);
    try {
      const r = await fetch(`/nodes/${node.node_id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      logErr(`✗ Node ${node.node_id} REMOVED from cluster`);
      logDim('Any files with fragments solely on this node may fail reconstruction');
      logDim('unless RS redundancy (K < N) allows recovery from remaining fragments.');
      setSelNode(null);
      setNodeChunks([]);
      const c = await getCluster();
      clusterData.value = c;
    } catch (e) {
      logErr(`✗ Remove failed: ${e.message}`);
    }
    setRunning(false);
  }

  async function cmdAddNode(nodeId, url) {
    setRunning(true);
    logInfo(`$ add-node ${nodeId} ${url}`);
    logDim(`Adding node ${nodeId} at ${url}...`);
    try {
      const r = await fetch('/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ node_id: nodeId, url }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
      logOk(`✓ Added node ${nodeId} (${url})`);
      const c = await getCluster();
      clusterData.value = c;
    } catch (e) {
      logErr(`✗ Add failed: ${e.message}`);
    }
    setRunning(false);
  }

  // ── Selected node for context panel ───────────────────────────

  const [selNode, setSelNode] = useState(null);
  const [nodeChunks, setNodeChunks] = useState([]);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [showAddNode, setShowAddNode] = useState(false);
  const addNodeIdRef = useRef(null);
  const addNodeUrlRef = useRef(null);

  async function selectNode(node) {
    setSelNode(node);
    setNodeChunks([]);
    if (node && node.status === 'online') {
      setLoadingChunks(true);
      try {
        const r = await fetch(`/nodes/${node.node_id}/chunks`);
        if (r.ok) {
          const data = await r.json();
          setNodeChunks(data.chunks || []);
        }
      } catch (_) {}
      setLoadingChunks(false);
    }
  }

  function handleAddNode() {
    const id = addNodeIdRef.current?.value?.trim();
    const url = addNodeUrlRef.current?.value?.trim();
    if (!id || !url) return;
    cmdAddNode(id, url);
    setShowAddNode(false);
    if (addNodeIdRef.current) addNodeIdRef.current.value = '';
    if (addNodeUrlRef.current) addNodeUrlRef.current.value = '';
  }

  // ── Render ────────────────────────────────────────────────────

  return html`
    <div class="pg-view">
      <input type="file" ref=${fileInputRef} style="display:none" onchange=${handleFileSelected} />

      <!-- Top: Command Bar -->
      <div class="pg-toolbar">
        <div class="pg-toolbar-title">
          <svg class="pg-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="4" y="4" width="16" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="4" y1="12" x2="20" y2="12"/></svg>
          <span>Playground</span>
        </div>
        <div class="pg-toolbar-actions">
          <button class="btn btn-ghost btn-sm" onclick=${clearLog} title="Clear terminal">Clear</button>
        </div>
      </div>

      <!-- Main split: controls left, terminal right -->
      <div class="pg-split">
        <!-- LEFT: Command panels -->
        <div class="pg-controls">

          <!-- Cluster Commands -->
          <div class="pg-panel">
            <div class="pg-panel-header">Cluster</div>
            <div class="pg-btn-grid">
              <button class="pg-cmd" disabled=${running} onclick=${cmdStatus}>
                <svg class="pg-cmd-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>
                <span class="pg-cmd-label">Status</span>
              </button>
              <button class="pg-cmd" disabled=${running} onclick=${cmdListFiles}>
                <svg class="pg-cmd-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></svg>
                <span class="pg-cmd-label">List Files</span>
              </button>
              <button class="pg-cmd" disabled=${running} onclick=${cmdUpload}>
                <svg class="pg-cmd-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
                <span class="pg-cmd-label">Upload</span>
              </button>
            </div>
          </div>

          <!-- File Operations -->
          ${files.length > 0 && html`
            <div class="pg-panel">
              <div class="pg-panel-header">Files <span class="pg-badge">${files.length}</span></div>
              <div class="pg-file-list">
                ${files.map(f => html`
                  <div class="pg-file-row" key=${f.id}>
                    <div class="pg-file-name" title=${f.name}>${f.name || shortId(f.id)}</div>
                    <div class="pg-file-actions">
                      <button class="pg-mini" title="Inspect" disabled=${running}
                        onclick=${() => cmdInspect(f.id)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></button>
                      <button class="pg-mini" title="Download (with lifecycle)" disabled=${running}
                        onclick=${() => cmdDownload(f.id, f.name)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="8 8 12 12 16 8"/><line x1="12" y1="12" x2="12" y2="3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg></button>
                      <button class="pg-mini pg-danger" title="Delete" disabled=${running}
                        onclick=${() => cmdDelete(f.id, f.name)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                    </div>
                  </div>
                `)}
              </div>
            </div>
          `}

          <!-- Node Controls -->
          <div class="pg-panel">
            <div class="pg-panel-header">
              Nodes <span class="pg-badge">${nodes.length}</span>
              <button class="pg-mini" style="margin-left:auto" title="Add node"
                onclick=${() => setShowAddNode(!showAddNode)}>+</button>
            </div>

            ${showAddNode && html`
              <div class="pg-add-node">
                <input ref=${addNodeIdRef} class="pg-input" placeholder="node_5" />
                <input ref=${addNodeUrlRef} class="pg-input" placeholder="http://localhost:8005" />
                <button class="pg-cmd-sm" onclick=${handleAddNode} disabled=${running}>Add</button>
              </div>
            `}

            <div class="pg-node-list">
              ${nodes.map(n => html`
                <div class="pg-node-row ${selNode?.node_id === n.node_id ? 'active' : ''}" key=${n.node_id}
                  onclick=${() => selectNode(n)}>
                  <span class="pg-node-dot ${n.status}"></span>
                  <span class="pg-node-name">${n.node_id}</span>
                </div>
              `)}
            </div>
            ${selNode && html`
              <div class="pg-node-actions">
                <button class="pg-cmd-sm" disabled=${running || selNode.status !== 'online'}
                  onclick=${() => cmdNodeHealth(selNode)}>
                  Health
                </button>
                <button class="pg-cmd-sm" disabled=${running || selNode.status !== 'online'}
                  onclick=${() => cmdNodeStats(selNode)}>
                  Stats
                </button>
                <button class="pg-cmd-sm" disabled=${running || selNode.status !== 'online'}
                  onclick=${() => cmdListChunks(selNode)}>
                  Fragments
                </button>
                <button class="pg-cmd-sm pg-danger" disabled=${running || selNode.status !== 'online'}
                  onclick=${() => cmdPurgeNode(selNode)}>
                  Purge
                </button>
                <button class="pg-cmd-sm pg-danger" disabled=${running}
                  onclick=${() => cmdRemoveNode(selNode)}>
                  Remove
                </button>
              </div>
              ${nodeChunks.length > 0 && html`
                <div class="pg-chunk-list">
                  <div class="pg-chunk-header">
                    <span>Fragments on ${selNode.node_id}</span>
                    <span class="pg-badge">${nodeChunks.length}</span>
                  </div>
                  ${nodeChunks.slice(0, 20).map(ch => html`
                    <div class="pg-chunk-row" key=${ch.chunk_id}>
                      <span class="pg-chunk-id" title=${ch.chunk_id}>${ch.chunk_id.slice(0, 20)}…</span>
                      <span class="pg-chunk-size">${formatBytes(ch.size_bytes)}</span>
                      <button class="pg-mini pg-danger" title="Delete fragment"
                        disabled=${running}
                        onclick=${(e) => { e.stopPropagation(); cmdDeleteChunk(selNode, ch.chunk_id); }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                    </div>
                  `)}
                  ${nodeChunks.length > 20 && html`
                    <div class="pg-chunk-row dim">… and ${nodeChunks.length - 20} more</div>
                  `}
                </div>
              `}
            `}
          </div>
        </div>

        <!-- RIGHT: Terminal output -->
        <div class="pg-terminal-wrap">
          <div class="pg-terminal-header">
            <span class="pg-terminal-dots">
              <span class="pg-dot red"></span>
              <span class="pg-dot yellow"></span>
              <span class="pg-dot green"></span>
            </span>
            <span class="pg-terminal-title">fslite — output</span>
            <span class="pg-terminal-badge">${lines.length} lines</span>
          </div>
          <${TermLog} lines=${lines} />
        </div>
      </div>
    </div>
  `;
}
