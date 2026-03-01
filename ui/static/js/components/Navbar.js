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
        <span class="dot"></span>
        COSMEON
      </a>

      <div class="navbar-actions">
        <div class="nav-toggle">
          <button class="nav-toggle-btn ${current === 'dashboard' ? 'active' : ''}"
            onclick=${() => navigate('dashboard')}>
            <span class="nav-toggle-icon">✓</span>
            Dashboard
          </button>
          <button class="nav-toggle-btn ${current === 'playground' ? 'active' : ''}"
            onclick=${() => navigate('playground')}>
            <span class="nav-toggle-icon">⌘</span>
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
