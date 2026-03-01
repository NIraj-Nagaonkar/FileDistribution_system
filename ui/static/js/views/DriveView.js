/**
 * DriveView.js — File manager with upload, download, and delete.
 */
import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { fileList, notification, isLoading } from '../lib/signals.js';
import { uploadFile, downloadFile, deleteFile, listFiles } from '../api/index.js';
import { formatBytes, formatTimestamp, shortId } from '../lib/utils.js';

export function DriveView() {
  const files = fileList.value;
  const [dragover, setDragover] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function handleUpload(fileObj) {
    if (!fileObj) return;
    setUploading(true);
    try {
      await uploadFile(fileObj);
      const updated = await listFiles();
      fileList.value = updated;
      notification.value = { type: 'ok', text: `Uploaded "${fileObj.name}"` };
    } catch (err) {
      notification.value = { type: 'error', text: err.message };
    } finally {
      setUploading(false);
    }
  }

  function onFileSelect(e) {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    e.target.value = '';
  }

  function onDrop(e) {
    e.preventDefault();
    setDragover(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleUpload(file);
  }

  async function handleDownload(fileId) {
    try {
      isLoading.value = true;
      const { blob, filename } = await downloadFile(fileId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      notification.value = { type: 'ok', text: `Downloaded "${filename}"` };
    } catch (err) {
      notification.value = { type: 'error', text: err.message };
    } finally {
      isLoading.value = false;
    }
  }

  async function handleDelete(fileId, fileName) {
    if (!confirm(`Delete "${fileName}"?`)) return;
    try {
      await deleteFile(fileId);
      const updated = await listFiles();
      fileList.value = updated;
      notification.value = { type: 'ok', text: `Deleted "${fileName}"` };
    } catch (err) {
      notification.value = { type: 'error', text: err.message };
    }
  }

  return html`
    <div class="drive-view animate-in">
      <div class="page-header">
        <h2 class="page-title">Drive</h2>
        <p class="page-subtitle">Upload, download, and manage distributed files</p>
      </div>

      <!-- Upload zone -->
      <div
        class="upload-zone ${dragover ? 'dragover' : ''}"
        ondragover=${(e) => { e.preventDefault(); setDragover(true); }}
        ondragleave=${() => setDragover(false)}
        ondrop=${onDrop}
        onclick=${() => document.getElementById('file-input').click()}>
        <div class="upload-zone-icon">${uploading
          ? html`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`
          : html`<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`
        }</div>
        <div class="upload-zone-text">
          ${uploading ? 'Uploading...' : 'Drop a file here or click to browse'}
        </div>
        <div class="upload-zone-hint">
          Files are chunked, compressed (LZ4), encrypted (AES-256-GCM), and erasure-coded
        </div>
        <input type="file" id="file-input" style="display:none" onchange=${onFileSelect} />
      </div>

      <!-- File count -->
      <div class="file-count-bar">
        <span>${files.length} file${files.length !== 1 ? 's' : ''} stored</span>
      </div>

      <!-- File table or empty state -->
      ${files.length === 0 ? html`
        <div class="drive-empty">
          <div class="drive-empty-icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="6" width="20" height="12" rx="2"/><line x1="6" y1="10" x2="6" y2="10"/><line x1="6" y1="14" x2="6" y2="14"/></svg></div>
          <div class="drive-empty-text">No files in the cluster</div>
          <div class="drive-empty-hint">Upload a file to get started</div>
        </div>
      ` : html`
        <div class="file-table-wrap">
          <table class="file-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Size</th>
                <th>Chunks</th>
                <th>EC</th>
                <th>Uploaded</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${files.map(f => html`
                <tr key=${f.id}>
                  <td>
                    <div class="file-name">${f.name}</div>
                    <div class="file-id">${shortId(f.id)}</div>
                  </td>
                  <td class="file-size">${formatBytes(f.size_bytes)}</td>
                  <td class="file-size">${f.chunk_count}</td>
                  <td class="file-ec">
                    <span class="badge badge-green">RS(${f.k},${f.n})</span>
                  </td>
                  <td class="file-date">${formatTimestamp(f.upload_time)}</td>
                  <td class="file-actions">
                    <button class="btn btn-ghost btn-sm" onclick=${() => handleDownload(f.id)}>
                      Download
                    </button>
                    <button class="btn btn-danger btn-sm" onclick=${() => handleDelete(f.id, f.name)}>
                      Delete
                    </button>
                  </td>
                </tr>
              `)}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;
}
