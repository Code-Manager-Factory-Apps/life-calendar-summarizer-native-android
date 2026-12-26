export interface DeliveryReport {
  fileName: string;
  html: string;
  text: string;
}

export interface NativeDeliveryGateway {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

export function isNativeDeliveryAvailable(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function previewThroughGateway(gateway: NativeDeliveryGateway, report: DeliveryReport): Promise<string> {
  return gateway.invoke<string>('delivery_preview_report', { html: report.html, fileName: report.fileName });
}

export async function shareThroughGateway(gateway: NativeDeliveryGateway, report: DeliveryReport): Promise<string> {
  return gateway.invoke<string>('delivery_share_report', { html: report.html, fileName: report.fileName, text: report.text });
}

/** Save a standalone printable report when browser file sharing is unavailable. */
export function downloadPrintableReport(report: Pick<DeliveryReport, 'fileName' | 'html'>): void {
  const blob = new Blob([report.html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = report.fileName;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
