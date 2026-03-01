/**
 * MissionControl.js — Cluster monitoring dashboard.
 * Shows overview cards, per-node health with storage bars, and events feed.
 */
import { html } from 'htm/preact';
import { clusterData, fileList, events } from '../lib/signals.js';
import { formatBytes, formatTime } from '../lib/utils.js';

export function MissionControl() {
  const cluster = clusterData.value;
  const files = fileList.value;
  const allEvents = events.value;
  const nodes = cluster ? cluster.nodes : [];

  const onlineCount = nodes.filter(n => n.status === 'online').length;
  const totalStorage = nodes.reduce((s, n) => s + (n.storage_used_mb || 0), 0);
  const totalCapacity = nodes.reduce((s, n) => s + (n.max_storage_mb || 500), 0);
  const totalFragments = nodes.reduce((s, n) => s + (n.fragment_count || 0), 0);

  return html`
    <div class="mission-view animate-in">
      <div class="page-header">
        <h2 class="page-title">Mission Control</h2>
        <p class="page-subtitle">Cluster health monitoring and performance overview</p>
      </div>

      <!-- Overview cards -->
      <div class="cluster-overview">
        <div class="overview-card">
          <div class="overview-value">${onlineCount}/${nodes.length}</div>
          <div class="overview-label">Nodes Online</div>
        </div>
        <div class="overview-card">
          <div class="overview-value">${files.length}</div>
          <div class="overview-label">Files Stored</div>
        </div>
        <div class="overview-card">
          <div class="overview-value">${totalFragments}</div>
          <div class="overview-label">Fragments</div>
        </div>
        <div class="overview-card">
          <div class="overview-value">${totalStorage.toFixed(1)} MB</div>
          <div class="overview-label">Storage Used</div>
        </div>
      </div>

      <!-- Node health grid -->
      <div class="node-health-grid">
        ${nodes.map(node => {
          const used = node.storage_used_mb || 0;
          const max = node.max_storage_mb || 500;
          const pct = max > 0 ? (used / max) * 100 : 0;
          const barClass = pct > 80 ? 'danger' : pct > 60 ? 'warning' : '';

          return html`
            <div class="health-card ${node.status === 'offline' ? 'offline' : ''}" key=${node.node_id}>
              <div class="health-header">
                <span class="health-name">
                  <span class="health-dot ${node.status}"></span>
                  ${node.node_id}
                </span>
                <span class="health-url">${node.url || ''}</span>
              </div>

              <div class="storage-bar">
                <div class="storage-bar-label">
                  <span>Storage</span>
                  <span>${used.toFixed(1)} / ${max} MB</span>
                </div>
                <div class="storage-bar-track">
                  <div class="storage-bar-fill ${barClass}" style="width: ${pct.toFixed(1)}%"></div>
                </div>
              </div>

              <div class="health-stats">
                <span>Status: <span class="health-stat-value">${node.status}</span></span>
                <span>Fragments: <span class="health-stat-value">${node.fragment_count || 0}</span></span>
                ${node.plane ? html`<span>Plane: <span class="health-stat-value">${node.plane}</span></span>` : ''}
              </div>
            </div>
          `;
        })}
      </div>

      <!-- Recent events feed -->
      <div class="events-feed">
        <div class="events-feed-header">
          <span>Recent Events</span>
          <span>${allEvents.length} total</span>
        </div>
        <div class="events-feed-body">
          ${allEvents.length === 0
            ? html`<div class="panel-empty">No events recorded</div>`
            : allEvents.slice(-30).reverse().map(e => html`
              <div class="log-entry" key=${e.id || e.timestamp}>
                <span class="log-time">${formatTime(e.timestamp)}</span>
                <span class="log-type ${e.type || e.level}">${e.type || e.level}</span>
                <span class="log-source">${e.source}</span>
                <span class="log-message">${e.message}</span>
              </div>
            `)
          }
        </div>
      </div>
    </div>
  `;
}
