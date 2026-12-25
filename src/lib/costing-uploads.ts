import { authFetch } from './firebase.ts';

export const MAX_TECHPACK_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_CAD_BYTES = 8 * 1024 * 1024; // 8 MB per CAD slot

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export interface UploadedAttachmentMeta {
  attachmentId: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

export async function uploadTechpackInChunks(
  file: File,
  onProgress?: (pct: number, uploadedBytes: number, totalBytes: number) => void,
): Promise<UploadedAttachmentMeta> {
  const rawMime = file.type.toLowerCase();
  const isPdf = rawMime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : isPdf ? 'application/pdf' : rawMime;
  if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
    throw new Error('Techpack must be a PDF, PNG, JPG, or WEBP file.');
  }
  if (file.size <= 0) {
    throw new Error('Selected techpack file is empty.');
  }
  if (file.size > MAX_TECHPACK_BYTES) {
    throw new Error(`Techpack must be 50 MB or smaller (selected file is ${formatBytes(file.size)}).`);
  }

  const initRes = await authFetch('/api/costing/attachments/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType,
      fileSize: file.size,
      slot: 'techpack',
    }),
  });
  const initJson = await initRes.json().catch(() => ({}));
  if (!initRes.ok) {
    throw new Error(initJson.error || 'Failed to start techpack upload.');
  }

  const attachmentId = Number(initJson.attachmentId);
  const chunkSize = Number(initJson.chunkSize) || 4 * 1024 * 1024;
  const totalChunks = Math.ceil(file.size / chunkSize);

  try {
    let uploaded = 0;
    onProgress?.(0, 0, file.size);
    for (let idx = 0; idx < totalChunks; idx += 1) {
      const start = idx * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const slice = await file.slice(start, end).arrayBuffer();

      const chunkRes = await authFetch(`/api/costing/attachments/${attachmentId}/chunk/${idx}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: slice,
      });
      if (!chunkRes.ok) {
        const errJson = await chunkRes.json().catch(() => ({}));
        throw new Error(errJson.error || `Failed uploading part ${idx + 1} of ${totalChunks}.`);
      }
      uploaded = end;
      onProgress?.(Math.min(99, Math.round((uploaded / file.size) * 100)), uploaded, file.size);
    }

    const doneRes = await authFetch(`/api/costing/attachments/${attachmentId}/complete`, {
      method: 'POST',
    });
    const doneJson = await doneRes.json().catch(() => ({}));
    if (!doneRes.ok) {
      throw new Error(doneJson.error || 'Failed to finalize techpack upload.');
    }
    onProgress?.(100, file.size, file.size);
    return {
      attachmentId: Number(doneJson.attachmentId),
      fileName: String(doneJson.fileName || file.name),
      mimeType: String(doneJson.mimeType || mimeType),
      fileSize: Number(doneJson.fileSize || file.size),
    };
  } catch (err) {
    // Clean up abandoned upload session
    await authFetch(`/api/costing/attachments/${attachmentId}`, { method: 'DELETE' }).catch(() => undefined);
    throw err;
  }
}

export async function fetchAttachmentAsBlob(attachmentId: number): Promise<Blob> {
  const res = await authFetch(`/api/costing/attachments/${attachmentId}`);
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.error || 'Failed to load techpack file.');
  }
  return res.blob();
}

export async function deleteDraftAttachment(attachmentId: number): Promise<void> {
  await authFetch(`/api/costing/attachments/${attachmentId}`, { method: 'DELETE' }).catch(() => undefined);
}
