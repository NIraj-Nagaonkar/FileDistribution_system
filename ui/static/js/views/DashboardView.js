/**
 * DashboardView.js — Unified landing + dashboard page.
 * Left panel: file upload zone + file table.
 * Right panel: Obsidian-style force-directed cluster graph with drag + hover tooltips.
 */
import { html } from 'htm/preact';
import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import { clusterData, fileList, events, notification, isLoading } from '../lib/signals.js';
import { uploadFile, downloadFile, deleteFile, listFiles } from '../api/index.js';
import { formatBytes, formatTimestamp, shortId } from '../lib/utils.js';

// ── Force-Directed Graph (Obsidian-style) ───────────────────────

function ForceGraph({ nodes }) {
  const canvasRef = useRef(null);
  const simRef = useRef(null);
  const hoveredRef = useRef(null);
  const animRef = useRef(null);
  const dragRef = useRef(null);

  // Build / update simulation bodies when node list changes
  useEffect(() => {
    const prev = simRef.current;
    const prevMap = {};
    if (prev) prev.bodies.forEach(b => { prevMap[b.id] = b; });

    const W = 520, H = 480;
    const cx = W / 2, cy = H / 2;

    const ctlPrev = prevMap['controller'];
    const bodies = [{
      id: 'controller', label: 'Controller', short: 'CTL',
      x: ctlPrev ? ctlPrev.x : cx,
      y: ctlPrev ? ctlPrev.y : cy,
      vx: 0, vy: 0, r: 26, isCtl: true, data: null, pinned: true,
    }];

    nodes.forEach((n, i) => {
      const p = prevMap[n.node_id];
      const angle = (2 * Math.PI * i) / Math.max(nodes.length, 1) - Math.PI / 2;
      const dist = 120 + Math.random() * 50;
      bodies.push({
        id: n.node_id, label: n.node_id,
        short: n.node_id.replace('node_', 'N'),
        x: p ? p.x : cx + dist * Math.cos(angle),
        y: p ? p.y : cy + dist * Math.sin(angle),
        vx: p ? p.vx : (Math.random() - 0.5) * 2,
        vy: p ? p.vy : (Math.random() - 0.5) * 2,
        r: 20, isCtl: false, data: n, pinned: false,
      });
    });

    // Edges: each node ↔ controller + ring neighbours
    const edges = [];
    for (let i = 1; i < bodies.length; i++) edges.push([0, i]);
    for (let i = 1; i < bodies.length; i++) {
      const next = i + 1 < bodies.length ? i + 1 : 1;
      if (next !== i) edges.push([i, next]);
    }

    simRef.current = { bodies, edges, W, H, cx, cy };
  }, [nodes.length, nodes.map(n => n.node_id + n.status).join(',')]);

  // Animation / physics loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let running = true;

    function tick() {
      if (!running || !simRef.current) return;
      const sim = simRef.current;
      const { bodies, edges, W, H, cx, cy } = sim;

      // ── Physics step ──────────────────────────────────────────
      const repulsion = 7000, springK = 0.005, springLen = 145;
      const damping = 0.86, centerPull = 0.003, dt = 0.4;

      for (const b of bodies) { b.fx = 0; b.fy = 0; }

      // Repulsion
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          let dx = bodies[j].x - bodies[i].x;
          let dy = bodies[j].y - bodies[i].y;
          let d2 = dx * dx + dy * dy || 1;
          let dist = Math.sqrt(d2);
          let f = repulsion / d2;
          let fx = (dx / dist) * f, fy = (dy / dist) * f;
          bodies[i].fx -= fx; bodies[i].fy -= fy;
          bodies[j].fx += fx; bodies[j].fy += fy;
        }
      }

      // Spring
      for (const [a, b] of edges) {
        let dx = bodies[b].x - bodies[a].x;
        let dy = bodies[b].y - bodies[a].y;
        let dist = Math.sqrt(dx * dx + dy * dy) || 1;
        let f = springK * (dist - springLen);
        let fx = (dx / dist) * f, fy = (dy / dist) * f;
        bodies[a].fx += fx; bodies[a].fy += fy;
        bodies[b].fx -= fx; bodies[b].fy -= fy;
      }

      // Center gravity
      for (const b of bodies) {
        b.fx += (cx - b.x) * centerPull;
        b.fy += (cy - b.y) * centerPull;
      }

      // Integrate
      for (const b of bodies) {
        if (b.pinned || b.dragging) { b.vx = 0; b.vy = 0; continue; }
        b.vx = (b.vx + b.fx * dt) * damping;
        b.vy = (b.vy + b.fy * dt) * damping;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.x = Math.max(b.r + 8, Math.min(W - b.r - 8, b.x));
        b.y = Math.max(b.r + 8, Math.min(H - b.r - 8, b.y));
      }

      // ── Draw ──────────────────────────────────────────────────
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
        canvas.width = W * dpr; canvas.height = H * dpr;
        canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      const cs = getComputedStyle(document.documentElement);
      const accent = cs.getPropertyValue('--accent').trim() || '#00ff88';
      const accentDim = cs.getPropertyValue('--accent-dim').trim() || '#00cc6b';
      const bgCard = cs.getPropertyValue('--bg-card').trim() || '#181828';
      const bgElev = cs.getPropertyValue('--bg-elevated').trim() || '#1e1e32';
      const border = cs.getPropertyValue('--border').trim() || '#2a2a40';
      const text1 = cs.getPropertyValue('--text-1').trim() || '#e8e8f0';
      const text2 = cs.getPropertyValue('--text-2').trim() || '#9898b0';
      const text3 = cs.getPropertyValue('--text-3').trim() || '#606078';
      const red = cs.getPropertyValue('--red').trim() || '#ff4455';

      ctx.clearRect(0, 0, W, H);
      const hov = hoveredRef.current;

      // Edges (slightly green tint)
      for (const [a, b] of edges) {
        const ba = bodies[a], bb = bodies[b];
        const eHov = hov !== null && (a === hov || b === hov);
        const nodeA = ba.data, nodeB = bb.data;
        const offline = (nodeA && nodeA.status === 'offline') || (nodeB && nodeB.status === 'offline');
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ba.x, ba.y);
        ctx.lineTo(bb.x, bb.y);
        ctx.strokeStyle = eHov ? accent : accentDim;
        ctx.lineWidth = eHov ? 1.6 : 0.8;
        ctx.globalAlpha = eHov ? 0.6 : 0.3;
        if (offline) ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.restore();
      }

      // Nodes
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const isHov = i === hov;
        const isOnline = b.isCtl || (b.data && b.data.status === 'online');

        // Body
        ctx.save();
        ctx.beginPath();
        if (b.isCtl) {
          rr(ctx, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2, 8);
        } else {
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        }
        ctx.fillStyle = bgCard;
        ctx.fill();
        ctx.strokeStyle = isOnline ? (isHov ? accent : accentDim) : red;
        ctx.lineWidth = isHov ? 2.5 : 1.5;
        ctx.stroke();
        ctx.restore();

        // Status dot
        if (!b.isCtl) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(b.x + b.r * 0.62, b.y - b.r * 0.62, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = isOnline ? accent : red;
          ctx.fill();
          ctx.strokeStyle = bgCard; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.restore();
        }

        // Inner label
        ctx.save();
        ctx.fillStyle = b.isCtl ? accent : (isOnline ? text1 : text3);
        ctx.font = `${b.isCtl ? 600 : 500} ${b.isCtl ? 10 : 9}px 'IBM Plex Mono', monospace`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(b.short, b.x, b.y + 1);
        ctx.restore();

        // Label below
        ctx.save();
        ctx.fillStyle = text3;
        ctx.font = "400 8px 'IBM Plex Mono', monospace";
        ctx.textAlign = 'center';
        ctx.fillText(b.label, b.x, b.y + b.r + 14);
        ctx.restore();
      }

      // Tooltip
      if (hov !== null && hov >= 0 && hov < bodies.length && bodies[hov].data) {
        const b = bodies[hov], nd = b.data;
        const used = nd.storage_used_mb || 0, max = nd.max_storage_mb || 500;
        const pct = max > 0 ? ((used / max) * 100).toFixed(0) : 0;
        const tw = 170, th = 94;
        let tx = b.x + b.r + 16, ty = b.y - th / 2;
        if (tx + tw > W - 10) tx = b.x - b.r - tw - 16;
        ty = Math.max(8, Math.min(H - th - 8, ty));

        ctx.save(); ctx.globalAlpha = 0.95;
        rr(ctx, tx, ty, tw, th, 6);
        ctx.fillStyle = bgElev; ctx.fill();
        ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke();
        ctx.restore();

        const lines = [
          { t: nd.node_id, c: accent, w: '600' },
          { t: `Status: ${nd.status}`, c: text2 },
          { t: `Storage: ${used.toFixed(1)}/${max} MB (${pct}%)`, c: text2 },
          { t: `Fragments: ${nd.fragment_count || 0}`, c: text2 },
          { t: `Latency: ${nd.base_latency_ms || '?'}ms`, c: text2 },
        ];
        let ly = ty + 16;
        for (const l of lines) {
          ctx.save();
          ctx.fillStyle = l.c;
          ctx.font = `${l.w || 400} 9px 'IBM Plex Mono', monospace`;
          ctx.textAlign = 'left';
          ctx.fillText(l.t, tx + 10, ly);
          ctx.restore();
          ly += 15;
        }
      }

      animRef.current = requestAnimationFrame(tick);
    }

    tick();
    return () => { running = false; cancelAnimationFrame(animRef.current); };
  }, []);

  // Rounded rect helper
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // ── Mouse interaction ─────────────────────────────────────────

  function bodyAt(mx, my) {
    if (!simRef.current) return -1;
    for (let i = simRef.current.bodies.length - 1; i >= 0; i--) {
      const b = simRef.current.bodies[i];
      const dx = mx - b.x, dy = my - b.y;
      if (dx * dx + dy * dy < (b.r + 8) * (b.r + 8)) return i;
    }
    return -1;
  }

  function xy(e) {
    const r = canvasRef.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  const onMouseMove = useCallback((e) => {
    const [mx, my] = xy(e);
    if (dragRef.current !== null && simRef.current) {
      const b = simRef.current.bodies[dragRef.current];
      if (b) { b.x = mx; b.y = my; b.vx = 0; b.vy = 0; }
      return;
    }
    const idx = bodyAt(mx, my);
    hoveredRef.current = idx >= 0 ? idx : null;
    canvasRef.current.style.cursor = idx >= 0 ? 'grab' : 'default';
  }, []);

  const onMouseDown = useCallback((e) => {
    const [mx, my] = xy(e);
    const idx = bodyAt(mx, my);
    if (idx >= 0 && simRef.current) {
      dragRef.current = idx;
      simRef.current.bodies[idx].dragging = true;
      canvasRef.current.style.cursor = 'grabbing';
    }
  }, []);

  const onMouseUp = useCallback(() => {
    if (dragRef.current !== null && simRef.current)
      simRef.current.bodies[dragRef.current].dragging = false;
    dragRef.current = null;
  }, []);

  const onMouseLeave = useCallback(() => {
    hoveredRef.current = null;
    if (dragRef.current !== null && simRef.current)
      simRef.current.bodies[dragRef.current].dragging = false;
    dragRef.current = null;
  }, []);

  return html`
    <div class="topology-container">
      <div class="topology-header">
        <span class="topology-title">Cluster Topology</span>
        <span class="topology-count badge badge-green">
          ${nodes.filter(n => n.status === 'online').length}/${nodes.length} online
        </span>
      </div>
      <canvas ref=${canvasRef} class="topology-canvas"
        onmousemove=${onMouseMove} onmousedown=${onMouseDown}
        onmouseup=${onMouseUp} onmouseleave=${onMouseLeave}
      />
    </div>
  `;
}

// ── Dashboard View ──────────────────────────────────────────────

export function DashboardView() {
  const cluster = clusterData.value;
  const files = fileList.value;
  const allEvents = events.value;
  const nodes = cluster ? cluster.nodes : [];
  const [dragover, setDragover] = useState(false);
  const [uploading, setUploading] = useState(false);

  const onlineCount = nodes.filter(n => n.status === 'online').length;
  const totalStorage = nodes.reduce((s, n) => s + (n.storage_used_mb || 0), 0);
  const totalFragments = nodes.reduce((s, n) => s + (n.fragment_count || 0), 0);

  async function handleUpload(fileObj) {
    if (!fileObj) return;
    setUploading(true);
    try {
      await uploadFile(fileObj);
      const updated = await listFiles();
      fileList.value = updated;
      notification.value = { type: 'ok', text: `Uploaded "${fileObj.name}"` };
    } catch (err) {
      notification.value = { type: 'error', text: err.message };
    } finally {
      setUploading(false);
    }
  }

  function onFileSelect(e) {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    e.target.value = '';
  }

  function onDrop(e) {
    e.preventDefault();
    setDragover(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleUpload(file);
  }

  async function handleDownload(fileId) {
    try {
      isLoading.value = true;
      const { blob, filename } = await downloadFile(fileId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      notification.value = { type: 'ok', text: `Downloaded "${filename}"` };
    } catch (err) {
      notification.value = { type: 'error', text: err.message };
    } finally {
      isLoading.value = false;
    }
  }

  async function handleDelete(fileId, fileName) {
    if (!confirm(`Delete "${fileName}"?`)) return;
    try {
      await deleteFile(fileId);
      const updated = await listFiles();
      fileList.value = updated;
      notification.value = { type: 'ok', text: `Deleted "${fileName}"` };
    } catch (err) {
      notification.value = { type: 'error', text: err.message };
    }
  }

  const recentEvents = allEvents.slice(-8).reverse();

  return html`
    <div class="dashboard-view animate-in">
      <!-- Metrics strip -->
      <div class="dash-metrics">
        <div class="dash-metric">
          <span class="dash-metric-value">${onlineCount}<span class="dash-metric-dim">/${nodes.length}</span></span>
          <span class="dash-metric-label">Nodes Online</span>
        </div>
        <div class="dash-metric">
          <span class="dash-metric-value">${files.length}</span>
          <span class="dash-metric-label">Files</span>
        </div>
        <div class="dash-metric">
          <span class="dash-metric-value">${totalFragments}</span>
          <span class="dash-metric-label">Fragments</span>
        </div>
        <div class="dash-metric">
          <span class="dash-metric-value">${totalStorage.toFixed(1)}<span class="dash-metric-dim"> MB</span></span>
          <span class="dash-metric-label">Storage Used</span>
        </div>
        <div class="dash-metric">
          <span class="dash-metric-value">RS(2,${nodes.length || '?'})</span>
          <span class="dash-metric-label">Erasure Config</span>
        </div>
      </div>

      <!-- Main split layout -->
      <div class="dash-split">
        <!-- LEFT: Upload + File List -->
        <div class="dash-left">
          <div
            class="dash-upload-zone ${dragover ? 'dragover' : ''}"
            ondragover=${(e) => { e.preventDefault(); setDragover(true); }}
            ondragleave=${() => setDragover(false)}
            ondrop=${onDrop}
            onclick=${() => document.getElementById('file-input').click()}>
            <div class="dash-upload-icon">${uploading
              ? html`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`
              : html`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>`
            }</div>
            <div class="dash-upload-text">
              ${uploading ? 'Encoding & distributing...' : 'Drop a file or click to upload'}
            </div>
            <div class="dash-upload-hint">
              LZ4 → AES-256-GCM → RS(2,N) → CRUSH placement
            </div>
            <input type="file" id="file-input" style="display:none" onchange=${onFileSelect} />
          </div>

          ${files.length > 0 && html`
            <div class="dash-file-list">
              <div class="dash-section-header">
                <span>Stored Files</span>
                <span class="dash-section-count">${files.length}</span>
              </div>
              <div class="dash-file-table-wrap">
                <table class="dash-file-table">
                  <thead>
                    <tr><th>Name</th><th>Size</th><th>EC</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    ${files.map(f => html`
                      <tr key=${f.id}>
                        <td>
                          <div class="dash-fname">${f.name}</div>
                          <div class="dash-fid">${shortId(f.id)}</div>
                        </td>
                        <td class="dash-fsize">${formatBytes(f.size_bytes)}</td>
                        <td><span class="badge badge-green">RS(${f.k},${f.n})</span></td>
                        <td class="dash-factions">
                          <button class="btn btn-ghost btn-sm" onclick=${(e) => { e.stopPropagation(); handleDownload(f.id); }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="8 8 12 12 16 8"/><line x1="12" y1="12" x2="12" y2="3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg></button>
                          <button class="btn btn-danger btn-sm" onclick=${(e) => { e.stopPropagation(); handleDelete(f.id, f.name); }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                        </td>
                      </tr>
                    `)}
                  </tbody>
                </table>
              </div>
            </div>
          `}
        </div>

        <!-- RIGHT: Cluster Topology -->
        <div class="dash-right">
          <${ForceGraph} nodes=${nodes} />
        </div>
      </div>

      <!-- Bottom: Recent Activity -->
      ${recentEvents.length > 0 && html`
        <div class="dash-activity">
          <div class="dash-section-header">
            <span>Recent Activity</span>
            <span class="dash-section-count">${allEvents.length} total</span>
          </div>
          <div class="dash-events">
            ${recentEvents.map(e => html`
              <div class="dash-event" key=${e.id || e.timestamp}>
                <span class="dash-event-dot ${e.type || e.level}"></span>
                <span class="dash-event-msg">${e.message}</span>
                <span class="dash-event-time">${formatTimestamp(e.timestamp)}</span>
              </div>
            `)}
          </div>
        </div>
      `}
    </div>
  `;
}
