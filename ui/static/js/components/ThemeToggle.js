/**
 * ThemeToggle.js — Dark/light theme toggle button.
 */
import { html } from 'htm/preact';
import { theme } from '../lib/signals.js';

export function ThemeToggle() {
  const isDark = theme.value === 'dark';

  function toggle() {
    const next = isDark ? 'light' : 'dark';
    theme.value = next;
    localStorage.setItem('fs-theme', next);
    document.documentElement.setAttribute('data-theme', next);
  }

  return html`
    <button class="btn-ghost btn-sm" onclick=${toggle}
            title=${isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            style="font-size: 1.1rem; padding: 6px 10px;">
      ${isDark ? '☀' : '☽'}
    </button>
  `;
}
