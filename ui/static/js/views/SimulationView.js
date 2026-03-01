/**
 * SimulationView.js — Node failure simulation with self-healing visualisation.
 */
import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { useMock, events } from '../lib/signals.js';
import { failNode, recoverNode, getNodes, startHeartbeat, stopHeartbeat, getEvents } from '../api/index.js';
import { formatTime } from '../lib/utils.js';

export function SimulationView() {
  const [nodes, setNodes] = useState([]);
  const isMock = useMock.value;
  const allEvents = events.value;

  // Refresh node state
  function refreshNodes() {
    if (isMock) {
      setNodes(getNodes());
    }
  }

  useEffect(() => {
    refreshNodes();
    if (isMock) {
      startHeartbeat(4000);
      const poll = setInterval(() => {
        refreshNodes();
        // Also refresh events
        getEvents().then(evts => { events.value = evts; });
      }, 2000);
      return () => {
        clearInterval(poll);
        stopHeartbeat();
      };
    }
  }, [isMock]);

  function handleFail(nodeId) {
    failNode(nodeId);
    refreshNodes();
    getEvents().then(evts => { events.value = evts; });
  }

  function handleRecover(nodeId) {
    recoverNode(nodeId);
    refreshNodes();
    getEvents().then(evts => { events.value = evts; });
  }

  if (!isMock) {
    return html`
      <div class="simulation-view animate-in">
        <div class="page-header">
          <h2 class="page-title">Simulation</h2>
          <p class="page-subtitle">Node failure and self-healing simulation</p>
        </div>
        <div class="card" style="text-align: center; padding: var(--space-3xl);">
          <p style="font-size: 2rem; margin-bottom: var(--space-md);"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/><line x1="11" y1="8" x2="11" y2="14"/></svg></p>
          <p style="font-size: 1.1rem; margin-bottom: var(--space-sm);">
            Simulation requires Mock mode
          </p>
          <p style="color: var(--text-2); font-size: 0.85rem;">
            Toggle the MOCK switch in the status bar to enable node failure simulation
          </p>
        </div>
      </div>
    `;
  }

  return html`
    <div class="simulation-view animate-in">
      <div class="page-header">
        <h2 class="page-title">Simulation</h2>
        <p class="page-subtitle">Simulate node failures and observe self-healing behaviour</p>
      </div>

      <!-- Simulation controls -->
      <div class="sim-controls">
        <button class="btn btn-danger btn-sm" onclick=${() => {
          const online = nodes.filter(n => n.status === 'online');
          if (online.length > 0) handleFail(online[0].node_id);
        }}>
          Fail Random Node
        </button>
        <button class="btn btn-primary btn-sm" onclick=${() => {
          const offline = nodes.filter(n => n.status === 'offline');
          if (offline.length > 0) handleRecover(offline[0].node_id);
        }}>
          Recover Random Node
        </button>
      </div>

      <!-- Node sim cards -->
      <div class="sim-node-grid">
        ${nodes.map(node => html`
          <div class="sim-node-card ${node.status === 'offline' ? 'failed' : ''}" key=${node.node_id}>
            <div class="sim-node-header">
              <span class="sim-node-name">
                <span class="health-dot ${node.status}"></span>
                ${node.node_id}
              </span>
              <span class="sim-node-status ${node.status}">
                ${node.status.toUpperCase()}
              </span>
            </div>
            <div class="sim-node-info">
              URL: ${node.url}
              Plane: ${node.plane}
              Fragments: ${node.fragments || 0}
              Storage: ${(node.storage_used_mb || 0).toFixed(1)} MB
            </div>
            <div class="sim-node-actions">
              ${node.status === 'online'
                ? html`<button class="btn btn-danger btn-sm" onclick=${() => handleFail(node.node_id)}>Fail</button>`
                : html`<button class="btn btn-primary btn-sm" onclick=${() => handleRecover(node.node_id)}>Recover</button>`
              }
            </div>
          </div>
        `)}
      </div>

      <!-- Simulation event log -->
      <div class="sim-log">
        <div class="sim-log-header">
          <span>Simulation Log</span>
          <span>${allEvents.length} events</span>
        </div>
        <div class="sim-log-body">
          ${allEvents.slice(-40).reverse().map(e => html`
            <div class="log-entry" key=${e.id || e.timestamp}>
              <span class="log-time">${formatTime(e.timestamp)}</span>
              <span class="log-type ${e.type || e.level}">${e.type || e.level}</span>
              <span class="log-source">${e.source}</span>
              <span class="log-message">${e.message}</span>
            </div>
          `)}
        </div>
      </div>
    </div>
  `;
}
