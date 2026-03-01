/**
 * Navbar.js — Top navigation bar with logo, view toggle, auth, and theme toggle.
 */
import { html } from 'htm/preact';
import { isAuthenticated, logout } from '../lib/auth.js';
import { activeView } from '../lib/signals.js';
import { navigate } from '../lib/router.js';
import { ThemeToggle } from './ThemeToggle.js';

export function Navbar() {
  const authed = isAuthenticated.value;
  const current = activeView.value;

  function handleLogout() {
    logout();
    navigate('login');
  }

  return html`
    <nav class="navbar">
      <a class="navbar-brand" href="#/dashboard" onclick=${(e) => { e.preventDefault(); navigate('dashboard'); }}>
        geeksFile
      </a>

      <div class="navbar-actions">
        <div class="nav-toggle">
          <button class="nav-toggle-btn ${current === 'dashboard' ? 'active' : ''}"
            onclick=${() => navigate('dashboard')}>
            <svg class="nav-toggle-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="4 12 9 17 20 6"/></svg>
            Dashboard
          </button>
          <button class="nav-toggle-btn ${current === 'playground' ? 'active' : ''}"
            onclick=${() => navigate('playground')}>
            <svg class="nav-toggle-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="4" y="4" width="16" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="4" y1="12" x2="20" y2="12"/></svg>
            Playground
          </button>
        </div>
        <${ThemeToggle} />
        ${authed
          ? html`<button class="btn btn-ghost btn-sm" onclick=${handleLogout}>Logout</button>`
          : html`<button class="btn btn-primary btn-sm" onclick=${() => navigate('login')}>Access Console</button>`
        }
      </div>
    </nav>
  `;
}
