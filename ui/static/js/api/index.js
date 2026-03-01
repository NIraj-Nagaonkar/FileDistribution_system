/**
 * api/index.js — API proxy that switches between mock and real client
 * based on the useMock signal.
 */
import { useMock } from '../lib/signals.js';
import * as client from './client.js';
import * as mock from './mock.js';

/**
 * Get the active API backend.
 * @returns {typeof client}
 */
function api() {
  return useMock.value ? mock : client;
}

export async function getCluster()            { return api().getCluster(); }
export async function listFiles()             { return api().listFiles(); }
export async function uploadFile(file)        { return api().uploadFile(file); }
export async function downloadFile(fileId)    { return api().downloadFile(fileId); }
export async function getFileInfo(fileId)     { return api().getFileInfo(fileId); }
export async function deleteFile(fileId)      { return api().deleteFile(fileId); }
export async function getEvents()             { return api().getEvents(); }

// Re-export mock-only functions for simulation view
export { failNode, recoverNode, getNodes, startHeartbeat, stopHeartbeat } from './mock.js';
