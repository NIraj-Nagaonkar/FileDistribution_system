/**
 * auth.js — Simple session-based authentication for FS-Lite.
 * Station ID is stored in sessionStorage.
 */
import { signal, computed } from '@preact/signals';

/** The operator's station identifier. */
export const stationId = signal(sessionStorage.getItem('stationId') || '');

/** Computed: true when a station ID is set. */
export const isAuthenticated = computed(() => stationId.value.length > 0);

/**
 * Log in with a station identifier.
 * @param {string} id - Station ID string.
 */
export function login(id) {
  const trimmed = (id || '').trim();
  if (!trimmed) return;
  stationId.value = trimmed;
  sessionStorage.setItem('stationId', trimmed);
}

/**
 * Log out and clear the session.
 */
export function logout() {
  stationId.value = '';
  sessionStorage.removeItem('stationId');
}
