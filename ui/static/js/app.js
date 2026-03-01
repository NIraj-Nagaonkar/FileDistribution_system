/**
 * app.js — FS-Lite UI entry point.
 * Mounts the Preact app, initialises the router, and starts the polling loop.
 */
import { html } from 'htm/preact';
import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { activeView, clusterData, fileList, events, theme, notification, useMock, isLoading } from './lib/signals.js';
import { stationId } from './lib/auth.js';
import { initRouter } from './lib/router.js';
import { getCluster, listFiles, getEvents } from './api/index.js';
import { Navbar } from './components/Navbar.js';
import { StatusBar } from './components/StatusBar.js';
import { LoginView } from './views/LoginView.js';
import { TerminalView } from './views/TerminalView.js';
import { DriveView } from './views/DriveView.js';
import { MissionControl } from './views/MissionControl.js';
import { SimulationView } from './views/SimulationView.js';
import { DashboardView } from './views/DashboardView.js';
import { PlaygroundView } from './views/PlaygroundView.js';

// ── Reactive Hook ───────────────────────────────────────────────
// Manual subscription fallback — guarantees re-renders when signals
// change, even if @preact/signals auto-tracking fails.

function useReactive(...signals) {
  const [, rerender] = useState(0);
  useEffect(() => {
    const unsubs = signals.map(s => s.subscribe(() => rerender(n => n + 1)));
    return () => unsubs.forEach(fn => fn());
  }, []);
}

// ── View Router ─────────────────────────────────────────────────

const VIEWS = {
  login:      LoginView,
  dashboard:  DashboardView,
  playground: PlaygroundView,
  terminal:   TerminalView,
  drive:      DriveView,
  mission:    MissionControl,
  simulation: SimulationView,
};

// Views where navbar + statusbar are hidden
const CHROMELESS = new Set(['login']);

function ViewRouter() {
  const current = activeView.value;
  const View = VIEWS[current] || DashboardView;
  return html`<${View} />`;
}

// ── Notification Toast ──────────────────────────────────────────

function Toast() {
  const note = notification.value;
  if (!note) return null;

  // Auto-dismiss after 3s
  useEffect(() => {
    const t = setTimeout(() => { notification.value = null; }, 3000);
    return () => clearTimeout(t);
  }, [note]);

  const bgColor = note.type === 'error'
    ? 'rgba(255,68,85,0.15)'
    : 'rgba(0,255,136,0.15)';
  const borderColor = note.type === 'error' ? 'var(--red)' : 'var(--accent)';
  const textColor = note.type === 'error' ? 'var(--red)' : 'var(--accent)';

  return html`
    <div style="
      position: fixed; bottom: 60px; right: 24px; z-index: 1000;
      padding: 12px 20px; border-radius: var(--radius-md);
      background: ${bgColor}; border: 1px solid ${borderColor};
      color: ${textColor}; font-family: var(--font-mono); font-size: 0.82rem;
      animation: fadeIn 0.3s var(--ease-out) both;
      backdrop-filter: blur(12px);
    ">
      ${note.text}
    </div>
  `;
}

// ── App ─────────────────────────────────────────────────────────

function App() {
  // Subscribe to all signals that affect rendering anywhere in the tree.
  // When any signal changes, App re-renders and cascades to children.
  useReactive(activeView, clusterData, fileList, events, notification, theme, useMock, isLoading, stationId);

  const current = activeView.value;
  const showChrome = !CHROMELESS.has(current);

  // Polling loop for cluster status, file list, and events
  useEffect(() => {
    let alive = true;

    async function poll() {
      while (alive) {
        try {
          const [cluster, files, evts] = await Promise.all([
            getCluster().catch(() => null),
            listFiles().catch(() => []),
            getEvents().catch(() => []),
          ]);
          if (cluster) clusterData.value = cluster;
          fileList.value = files;
          events.value = evts;
        } catch (_) {
          // Silently retry
        }
        await new Promise(r => setTimeout(r, 3000));
      }
    }

    poll();
    return () => { alive = false; };
  }, []);

  return html`
    ${showChrome ? html`
      <div class="app-chrome">
        <${Navbar} />
        <main class="app-content">
          <${ViewRouter} />
        </main>
        <${StatusBar} />
      </div>
    ` : html`
      <${ViewRouter} />
    `}
    <${Toast} />
  `;
}

// ── Init ────────────────────────────────────────────────────────

// Apply saved theme
document.documentElement.setAttribute('data-theme', theme.value);

// Start router
initRouter();

// Mount app
render(html`<${App} />`, document.getElementById('app'));
