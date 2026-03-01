/**
 * signals.js — Global reactive state for the FS-Lite UI.
 * Uses @preact/signals for fine-grained reactivity.
 */
import { signal } from '@preact/signals';

/** Current active view (hash-route name). */
export const activeView = signal('dashboard');

/** Whether to use the mock API backend. */
export const useMock = signal(false);

/** Cluster status data from /cluster endpoint. */
export const clusterData = signal(null);

/** List of uploaded files. */
export const fileList = signal([]);

/** System events for the terminal view. */
export const events = signal([]);

/** Theme: 'dark' | 'light'. */
export const theme = signal(localStorage.getItem('fs-theme') || 'dark');

/** Loading indicator. */
export const isLoading = signal(false);

/** Global notification message. */
export const notification = signal(null);
