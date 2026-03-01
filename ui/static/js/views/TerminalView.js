/**
 * TerminalView.js — Multi-panel terminal with event log.
 * Shows Ground Controller (full-width) + 2x2 node grid.
 */
import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { events, clusterData } from '../lib/signals.js';
import { formatTime } from '../lib/utils.js';

const FILTERS = ['ALL', 'INFO', 'HEAL', 'CRIT', 'WARN', 'UPLOAD', 'DOWN'];

export function TerminalView() {
  const [filter, setFilter] = useState('ALL');
  const allEvents = events.value;
  const cluster = clusterData.value;
  const nodes = cluster ? cluster.nodes : [];

  // Filter events
  const filtered = filter === 'ALL'
    ? allEvents
    : allEvents.filter(e => e.type === filter || e.level === filter);

  // Controller events (source contains 'controller')
  const controllerEvents = filtered.filter(e =>
    e.source === 'controller' || e.source === 'ground'
  );

  // Per-node events
  function nodeEvents(nodeId) {
    return filtered.filter(e => e.source === nodeId);
  }

  return html`
    <div class="terminal-view animate-in">
      <div class="page-header">
        <h2 class="page-title">Terminal</h2>
        <p class="page-subtitle">Real-time event stream from the FS-Lite cluster</p>
      </div>

      <!-- Filter bar -->
      <div class="terminal-filters">
        ${FILTERS.map(f => html`
          <button
            key=${f}
            class="filter-btn ${filter === f ? 'active' : ''}"
            onclick=${() => setFilter(f)}>
            ${f}
          </button>
        `)}
      </div>

      <div class="terminal-panels">
        <!-- Ground Controller panel -->
        <${TerminalPanel}
          title="Ground Controller"
          status="online"
          meta=${`${allEvents.length} events`}
          events=${controllerEvents}
          tall
        />

        <!-- Node grid -->
        <div class="node-grid">
          ${nodes.map(node => html`
            <${TerminalPanel}
              key=${node.node_id}
              title=${node.node_id}
              status=${node.status}
              meta=${node.url || ''}
              events=${nodeEvents(node.node_id)}
            />
          `)}
        </div>
      </div>
    </div>
  `;
}

/**
 * Reusable terminal panel component.
 */
function TerminalPanel({ title, status, meta, events: evts = [], tall = false }) {
  return html`
    <div class="terminal-panel">
      <div class="panel-header">
        <span class="panel-title">
          <span class="panel-status ${status}"></span>
          ${title}
        </span>
        <span class="panel-meta">${meta}</span>
      </div>
      <div class="panel-body ${tall ? 'tall' : ''}">
        ${evts.length === 0
          ? html`<div class="panel-empty">No events</div>`
          : evts.slice(-50).reverse().map(e => html`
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
  `;
}
