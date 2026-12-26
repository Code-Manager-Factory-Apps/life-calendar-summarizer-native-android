import { PeerSync, type PeerOptions, type SignalQrCodec } from '../../src/peers';

/** Platform-neutral entry. WebRTC and WebCrypto are browser APIs inside both web and Tauri webviews. */
export function createPeerPlugin(options: PeerOptions): PeerSync {
  if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error('Secure peer pairing needs WebRTC and Web Crypto in this browser.');
  }
  return new PeerSync(options);
}

/** QR support is injected by the host so the app can bundle its chosen local QR codec. */
export async function showSignalQr(codec: SignalQrCodec, payload: string, target: HTMLElement): Promise<void> {
  await codec.render(payload, target);
}

export async function readSignalQr(codec: SignalQrCodec, source: Blob | MediaStream): Promise<string> {
  return codec.scan(source);
}

/** Tauri-only calls stay behind the mandatory runtime check and load lazily. */
export async function nativeSecureKeyAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return false;
  // The composition slice can inject a scoped command bridge without making browser
  // builds import Tauri packages. Until then Web Crypto provides the webview key path.
  const bridge = (window as Window & { __LCS_PEER_NATIVE__?: { secureKeyAvailable?: () => Promise<boolean> } }).__LCS_PEER_NATIVE__;
  return bridge?.secureKeyAvailable ? bridge.secureKeyAvailable() : false;
}
