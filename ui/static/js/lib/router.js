/**
 * router.js — Hash-based SPA router for FS-Lite.
 * Routes: login | dashboard (landing) | terminal, drive, mission, simulation.
 */
import { activeView } from './signals.js';
import { isAuthenticated } from './auth.js';

const PUBLIC_ROUTES    = new Set(['login', 'dashboard', 'playground']);
const PROTECTED_ROUTES = new Set(['terminal', 'drive', 'mission', 'simulation']);
const ALL_ROUTES       = new Set([...PUBLIC_ROUTES, ...PROTECTED_ROUTES]);

/**
 * Navigate to a view by updating the hash.
 * @param {string} view - Route name.
 */
export function navigate(view) {
  window.location.hash = `#/${view}`;
}

/**
 * Parse the current hash and update the activeView signal.
 * Redirects to login if a protected route is accessed without auth.
 */
function handleHash() {
  const raw = window.location.hash.replace(/^#\/?/, '') || 'dashboard';
  const view = raw.toLowerCase();

  if (!ALL_ROUTES.has(view)) {
    activeView.value = 'dashboard';
    return;
  }

  // Guard protected routes
  if (PROTECTED_ROUTES.has(view) && !isAuthenticated.value) {
    navigate('login');
    return;
  }

  activeView.value = view;
}

/**
 * Initialise the router. Call once on app startup.
 */
export function initRouter() {
  window.addEventListener('hashchange', handleHash);
  handleHash();
}
