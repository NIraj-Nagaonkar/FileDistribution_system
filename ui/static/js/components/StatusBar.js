/**
 * StatusBar.js — Bottom status bar showing cluster health + mock toggle.
 */
import { html } from 'htm/preact';
import { clusterData, fileList, useMock } from '../lib/signals.js';

export function StatusBar() {
  const cluster = clusterData.value;
  const files = fileList.value;

  const onlineCount = cluster
    ? cluster.nodes.filter(n => n.status === 'online').length
    : 0;
  const totalNodes = cluster ? cluster.nodes.length : 0;
  const dotClass = onlineCount === totalNodes ? 'online'
    : onlineCount > 0 ? 'warning' : 'error';

  function toggleMock() {
    useMock.value = !useMock.value;
  }

  return html`
    <footer class="status-bar">
      <div class="status-items">
        <div class="status-item">
          <span class="status-dot ${dotClass}"></span>
          <span>${onlineCount}/${totalNodes} nodes</span>
        </div>
        <div class="status-item">
          <span>${files.length} files</span>
        </div>
        <div class="status-item">
          <span>RS(2,${totalNodes || '?'})</span>
        </div>
      </div>
      <div class="status-controls">
        <div class="toggle-switch" onclick=${toggleMock}>
          <span>${useMock.value ? 'MOCK' : 'LIVE'}</span>
          <div class="toggle-track ${useMock.value ? 'active' : ''}">
            <div class="toggle-thumb"></div>
          </div>
        </div>
      </div>
    </footer>
  `;
}
