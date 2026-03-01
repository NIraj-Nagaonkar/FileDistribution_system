/**
 * client.js — Real API client that talks to the FS-Lite controller.
 * Endpoints match the FastAPI routes (no /api prefix).
 */

/**
 * Fetch cluster status.
 * @returns {Promise<Object>}
 */
export async function getCluster() {
  const r = await fetch('/cluster');
  if (!r.ok) throw new Error(`Cluster fetch failed: ${r.status}`);
  return r.json();
}

/**
 * List all uploaded files.
 * Maps controller field names to UI-friendly names.
 * @returns {Promise<Array>}
 */
export async function listFiles() {
  const r = await fetch('/files');
  if (!r.ok) throw new Error(`File list failed: ${r.status}`);
  const data = await r.json();
  return (data.files || []).map(f => ({
    id:          f.file_id,
    name:        f.filename,
    size_bytes:  f.original_size,
    compressed:  f.compressed_size,
    hash:        f.file_hash,
    merkle_root: f.merkle_root,
    chunk_count: f.total_chunks,
    group_count: f.group_count,
    upload_time: f.created_at,
    k:           f.K,
    n:           f.N,
  }));
}

/**
 * Upload a file.
 * @param {File} file - Browser File object.
 * @returns {Promise<Object>}
 */
export async function uploadFile(file) {
  const form = new FormData();
  form.append('file', file);
  const r = await fetch('/upload', { method: 'POST', body: form });
  if (!r.ok) {
    const err = await r.json().catch(() => ({}));
    throw new Error(err.detail || `Upload failed: ${r.status}`);
  }
  return r.json();
}

/**
 * Download a file by ID. Returns a Blob.
 * @param {string} fileId
 * @returns {Promise<{blob: Blob, filename: string}>}
 */
export async function downloadFile(fileId) {
  const r = await fetch(`/download/${fileId}`);
  if (!r.ok) throw new Error(`Download failed: ${r.status}`);
  const disp = r.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/);
  const filename = match ? match[1] : fileId;
  const blob = await r.blob();
  return { blob, filename };
}

/**
 * Get info for a single file.
 * @param {string} fileId
 * @returns {Promise<Object>}
 */
export async function getFileInfo(fileId) {
  const r = await fetch(`/files/${fileId}`);
  if (!r.ok) throw new Error(`File info failed: ${r.status}`);
  return r.json();
}

/**
 * Delete a file.
 * @param {string} fileId
 * @returns {Promise<Object>}
 */
export async function deleteFile(fileId) {
  const r = await fetch(`/files/${fileId}`, { method: 'DELETE' });
  if (!r.ok) throw new Error(`Delete failed: ${r.status}`);
  return r.json();
}

/**
 * Fetch recent system events.
 * @returns {Promise<Array>}
 */
export async function getEvents() {
  const r = await fetch('/events');
  if (!r.ok) return [];
  const data = await r.json();
  return data.events || [];
}
