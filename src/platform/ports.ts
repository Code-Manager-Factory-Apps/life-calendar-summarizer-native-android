export interface FilePort { pick(accept: string): Promise<File | null> }
export interface PdfPort { deliver(blob: Blob, fileName: string): Promise<void> }
export interface CameraPort { capture(): Promise<Blob | null> }
export interface PeerPort { readonly enabled: false; connect(): Promise<never> }

export const browserFilePort: FilePort = { pick: (accept) => new Promise((resolve) => {
  if (typeof document === 'undefined') return resolve(null);
  const input = document.createElement('input'); input.type = 'file'; input.accept = accept; input.onchange = () => resolve(input.files?.[0] ?? null); input.oncancel = () => resolve(null); input.click();
}) };
export const browserPdfPort: PdfPort = { deliver: async (blob, fileName) => {
  if (typeof document === 'undefined' || typeof URL === 'undefined') throw new Error('File download is unavailable.');
  const url = URL.createObjectURL(blob); try { const link = document.createElement('a'); link.href = url; link.download = fileName; link.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
} };
export const browserCameraPort: CameraPort = { capture: async () => { if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable.'); const stream = await navigator.mediaDevices.getUserMedia({ video: true }); stream.getTracks().forEach((track) => track.stop()); throw new Error('Camera capture is not configured. Import a QR image instead.'); } };
export const tierOnePeerPort: PeerPort = { enabled: false, connect: async () => { throw new Error('Device sharing is disabled in this storage tier.'); } };
