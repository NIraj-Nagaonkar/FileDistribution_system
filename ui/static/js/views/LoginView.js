/**
 * LoginView.js — Glassmorphism login with orbital ring atmosphere.
 */
import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { login } from '../lib/auth.js';
import { navigate } from '../lib/router.js';

export function LoginView() {
  const [id, setId] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    if (!id.trim()) return;
    login(id);
    navigate('dashboard');
  }

  return html`
    <div class="login-view">
      <!-- Orbital atmosphere -->
      <div class="login-orbits">
        <div class="orbital-ring">
          <div class="orbital-dot"></div>
        </div>
        <div class="orbital-ring">
          <div class="orbital-dot"></div>
        </div>
        <div class="orbital-ring"></div>
      </div>

      <!-- Login card -->
      <form class="login-card" onsubmit=${handleSubmit}>
        <div class="login-logo">
          <h1>geeksFile</h1>
          <p>FS-Lite Ground Control</p>
        </div>

        <div class="login-field">
          <label class="login-label" for="station-id">Station Identifier</label>
          <input
            class="login-input"
            id="station-id"
            type="text"
            placeholder="e.g. GC-ALPHA-07"
            value=${id}
            onInput=${(e) => setId(e.target.value)}
            autocomplete="off"
            autofocus
          />
        </div>

        <button class="login-btn" type="submit" disabled=${!id.trim()}>
          Connect
        </button>

        <p class="login-footer">
          Enter any identifier to access the console
        </p>
      </form>
    </div>
  `;
}
