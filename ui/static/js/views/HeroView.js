/**
 * HeroView.js — Landing page with orbital visuals, value props,
 * capability cards, live metrics, terminal preview, and quick actions.
 */
import { html } from 'htm/preact';
import { clusterData, fileList } from '../lib/signals.js';
import { isAuthenticated } from '../lib/auth.js';
import { navigate } from '../lib/router.js';

export function HeroView() {
  const cluster = clusterData.value;
  const files = fileList.value;
  const authed = isAuthenticated.value;

  const onlineCount = cluster
    ? cluster.nodes.filter(n => n.status === 'online').length
    : 0;
  const totalNodes = cluster ? cluster.nodes.length : 0;
  const totalStorage = cluster
    ? cluster.nodes.reduce((s, n) => s + (n.storage_used_mb || 0), 0).toFixed(1)
    : '0.0';

  return html`
    <div class="hero-view animate-in">
      <!-- Headline -->
      <section class="hero-headline">
        <div class="hero-tag">Distributed File System</div>
        <h1 class="hero-title">
          <span class="accent">FS</span>-LITE
        </h1>
        <p class="hero-subtitle">
          Resilient, encrypted, self-healing storage built with erasure coding,
          AES-256-GCM encryption, CRUSH-Lite placement, and Merkle verification.
        </p>

        <!-- Orbital visual -->
        <div class="hero-orbital">
          <div class="ring"></div>
          <div class="ring"></div>
          <div class="core">🛰</div>
          <div class="node-dot"></div>
          <div class="node-dot"></div>
          <div class="node-dot"></div>
          <div class="node-dot"></div>
        </div>
      </section>

      <!-- Value propositions -->
      <section class="hero-values">
        <div class="value-card">
          <div class="value-icon">🛡</div>
          <div class="value-label">Redundancy</div>
          <div class="value-desc">Reed-Solomon erasure coding survives node failures with minimal overhead</div>
        </div>
        <div class="value-card">
          <div class="value-icon">🔐</div>
          <div class="value-label">Security</div>
          <div class="value-desc">AES-256-GCM encryption at rest with per-file unique keys and nonces</div>
        </div>
        <div class="value-card">
          <div class="value-icon">⚡</div>
          <div class="value-label">Speed</div>
          <div class="value-desc">Parallel async uploads and downloads with LZ4 compression</div>
        </div>
        <div class="value-card">
          <div class="value-icon">🧠</div>
          <div class="value-label">Intelligence</div>
          <div class="value-desc">CRUSH-Lite placement and Merkle tree integrity verification</div>
        </div>
      </section>

      <!-- Capability cards -->
      <section class="hero-capabilities">
        <div class="cap-card">
          <div class="cap-tag">Core</div>
          <div class="cap-title">Erasure Coding</div>
          <div class="cap-desc">Adaptive RS(K=2, N=dynamic) encodes data into redundant fragments across nodes</div>
        </div>
        <div class="cap-card">
          <div class="cap-tag">Security</div>
          <div class="cap-title">AES-256-GCM</div>
          <div class="cap-desc">Authenticated encryption protecting data confidentiality and integrity</div>
        </div>
        <div class="cap-card">
          <div class="cap-tag">Placement</div>
          <div class="cap-title">CRUSH-Lite</div>
          <div class="cap-desc">Deterministic fragment placement with failure-domain awareness</div>
        </div>
        <div class="cap-card">
          <div class="cap-tag">Integrity</div>
          <div class="cap-title">Merkle Trees</div>
          <div class="cap-desc">Cryptographic hash trees verify data integrity at chunk level</div>
        </div>
      </section>

      <!-- Metrics strip -->
      <section class="hero-metrics">
        <div class="metric-item">
          <div class="metric-value">${onlineCount}/${totalNodes}</div>
          <div class="metric-label">Nodes Online</div>
        </div>
        <div class="metric-item">
          <div class="metric-value">${files.length}</div>
          <div class="metric-label">Files Stored</div>
        </div>
        <div class="metric-item">
          <div class="metric-value">${totalStorage}</div>
          <div class="metric-label">MB Used</div>
        </div>
        <div class="metric-item">
          <div class="metric-value">RS(2,${totalNodes || '?'})</div>
          <div class="metric-label">Erasure Config</div>
        </div>
      </section>

      <!-- Terminal preview -->
      <section class="hero-terminal">
        <div class="terminal-preview">
          <div class="terminal-bar">
            <span class="terminal-dot red"></span>
            <span class="terminal-dot yellow"></span>
            <span class="terminal-dot green"></span>
          </div>
          <div class="terminal-body">
            <div><span class="prompt">$ </span><span class="cmd">fslite status</span></div>
            <div class="out">Cluster: ${onlineCount}/${totalNodes} nodes online</div>
            <div><span class="prompt">$ </span><span class="cmd">fslite upload mission-data.bin</span></div>
            <div class="ok">Uploaded → 10 chunks, RS(2,${totalNodes || 4}), AES-256-GCM</div>
            <div><span class="prompt">$ </span><span class="cmd">fslite ls</span></div>
            <div class="out">${files.length} file(s) across ${totalNodes} nodes</div>
            <div><span class="prompt">$ </span><span class="ok">_</span></div>
          </div>
        </div>
      </section>

      <!-- Quick actions -->
      <section class="hero-actions">
        ${authed ? html`
          <button class="btn btn-primary" onclick=${() => navigate('dashboard')}>
            Open Dashboard
          </button>
        ` : html`
          <button class="btn btn-primary" onclick=${() => navigate('login')}>
            Access Console
          </button>
        `}
      </section>
    </div>
  `;
}
