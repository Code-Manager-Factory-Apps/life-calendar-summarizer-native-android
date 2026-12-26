/** Serverless, consent-first report replication over an authenticated WebRTC channel. */
import type { ImportPreview, ReportRevision, ShareService } from '../contracts';

export const MAX_PEERS = 30;
export const MAX_SIGNAL_BYTES = 48_000;
export const MAX_MESSAGE_BYTES = 256_000;
const PROTOCOL = 1;

export interface SharedReport {
  datasetId: string;
  revision: number;
  year: number;
  totalHours: number;
  eventCount: number;
  categoryTotals: readonly { categoryId: string; label: string; hours: number; color: string }[];
  monthTotals: readonly { month: string; hours: number }[];
  busiestMonth?: string;
  recurringTitle?: string;
  recurringCount?: number;
  highlights: readonly { id: string; text: string; pinned: boolean; evidenceIds: readonly string[] }[];
  reflection: string;
  personalNote: string;
}
export interface PeerIdentity { id: string; label: string; fingerprint: string; publicKey: string }
export interface PairedDevice extends PeerIdentity { pairedAt: number; lastSeen: number; revisions: Record<string, number>; revoked: boolean }
export interface SignalEnvelope { protocol: number; kind: 'offer' | 'answer'; session: string; createdAt: number; sdp: string; identity: PeerIdentity; signature: string }
export interface PeerStore {
  loadIdentity(): Promise<{ identity: PeerIdentity; privateKey: CryptoKey } | undefined>;
  saveIdentity(value: { identity: PeerIdentity; privateKey: CryptoKey }): Promise<void>;
  list(): Promise<PairedDevice[]>;
  put(peer: PairedDevice): Promise<void>;
  remove(id: string): Promise<void>;
}
export interface ConsentRequest { peer: PeerIdentity; report: SharedReport; direction: 'send' | 'receive' }
export interface PeerOptions {
  store: PeerStore;
  label: string;
  confirmIdentity(peer: PeerIdentity): Promise<boolean>;
  confirmConsent(request: ConsentRequest): Promise<boolean>;
  onReport(report: SharedReport, peer: PeerIdentity): Promise<void> | void;
  onStatus?(message: string): void;
  rtcConfig?: RTCConfiguration;
}

export function projectReport(report: ReportRevision, preview: ImportPreview): SharedReport {
  // Deliberately omit occurrence titles, descriptions, journal text, source filenames and IDs.
  const allowedIds = new Set(preview.occurrences.map((event) => event.id));
  return {
    datasetId: report.datasetId, revision: report.revision, year: report.year,
    totalHours: finite(report.totalHours), eventCount: Math.max(0, Math.trunc(report.eventCount)),
    categoryTotals: report.categoryTotals.map((item) => ({ categoryId: bounded(item.categoryId, 80), label: bounded(item.label, 120), hours: finite(item.hours), color: /^#[\da-f]{6}$/i.test(item.color) ? item.color : '#77786f' })),
    monthTotals: report.monthTotals.map((item) => ({ month: bounded(item.month, 24), hours: finite(item.hours) })),
    ...(report.busiestMonth ? { busiestMonth: bounded(report.busiestMonth, 24) } : {}),
    ...(report.recurringTitle ? { recurringTitle: bounded(report.recurringTitle, 120) } : {}),
    ...(report.recurringCount === undefined ? {} : { recurringCount: Math.max(0, Math.trunc(report.recurringCount)) }),
    highlights: report.highlights.map((item) => ({ id: bounded(item.id, 80), text: bounded(item.text, 500), pinned: Boolean(item.pinned), evidenceIds: item.evidenceIds.filter((id) => allowedIds.has(id)).slice(0, 100) })),
    reflection: bounded(report.reflection, 500), personalNote: bounded(report.personalNote, 500),
  };
}

function finite(value: number): number { return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : 0; }
function bounded(value: string, limit: number): string { return [...String(value)].slice(0, limit).join(''); }
function bytes(value: string): number { return new TextEncoder().encode(value).length; }
function canonical(value: unknown): string { return JSON.stringify(value); }
function b64(data: ArrayBuffer): string { return btoa(String.fromCharCode(...new Uint8Array(data))); }
function unb64(value: string): Uint8Array<ArrayBuffer> { const raw = atob(value); const out = new Uint8Array(new ArrayBuffer(raw.length)); for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i); return out; }
async function digest(text: string): Promise<string> { return b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))); }

export class BrowserPeerStore implements PeerStore {
  private db?: Promise<IDBDatabase>;
  private open(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Secure browser storage is unavailable.'));
    this.db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('life-calendar-peers-v1', 1);
      request.onupgradeneeded = () => { const db = request.result; db.createObjectStore('identity'); db.createObjectStore('devices', { keyPath: 'id' }); };
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(new Error('Could not open private peer storage.'));
    });
    return this.db;
  }
  async loadIdentity() { const db = await this.open(); return new Promise<{ identity: PeerIdentity; privateKey: CryptoKey } | undefined>((resolve, reject) => { const r = db.transaction('identity').objectStore('identity').get('self'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
  async saveIdentity(value: { identity: PeerIdentity; privateKey: CryptoKey }) { const db = await this.open(); await requestDone(db.transaction('identity', 'readwrite').objectStore('identity').put(value, 'self')); }
  async list() { const db = await this.open(); return new Promise<PairedDevice[]>((resolve, reject) => { const r = db.transaction('devices').objectStore('devices').getAll(); r.onsuccess = () => resolve(r.result as PairedDevice[]); r.onerror = () => reject(r.error); }); }
  async put(peer: PairedDevice) { const db = await this.open(); await requestDone(db.transaction('devices', 'readwrite').objectStore('devices').put(peer)); }
  async remove(id: string) { const db = await this.open(); await requestDone(db.transaction('devices', 'readwrite').objectStore('devices').delete(id)); }
}
function requestDone(request: IDBRequest): Promise<void> { return new Promise((resolve, reject) => { request.onsuccess = () => resolve(); request.onerror = () => reject(request.error); }); }

type Wire = { type: 'hello'; identity: PeerIdentity; session: string; signature: string } | { type: 'report'; identityId: string; session: string; report: SharedReport; signature: string };
type Pending = { pc: RTCPeerConnection; channel?: RTCDataChannel; session: string; remote?: PeerIdentity; timer: ReturnType<typeof setTimeout> };

export class PeerSync {
  private identityPromise?: Promise<{ identity: PeerIdentity; privateKey: CryptoKey }>;
  private pending = new Map<string, Pending>();
  private listeners = new Set<(items: PairedDevice[]) => void>();
  constructor(private options: PeerOptions) {}
  private identity() {
    this.identityPromise ??= this.options.store.loadIdentity().then(async (saved) => {
      if (saved) return saved;
      const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      const publicKey = b64(await crypto.subtle.exportKey('raw', keys.publicKey));
      const fingerprint = (await digest(publicKey)).replace(/[^A-Za-z0-9]/g, '').slice(0, 20).toUpperCase();
      const identity = { id: crypto.randomUUID(), label: bounded(this.options.label, 60), fingerprint, publicKey };
      await this.options.store.saveIdentity({ identity, privateKey: keys.privateKey }); return { identity, privateKey: keys.privateKey };
    });
    return this.identityPromise;
  }
  async list(): Promise<PairedDevice[]> { return this.options.store.list(); }
  subscribe(listener: (items: PairedDevice[]) => void): () => void { this.listeners.add(listener); void this.list().then(listener); return () => this.listeners.delete(listener); }
  private async changed() { const items = await this.list(); this.listeners.forEach((listener) => listener(items)); }
  private async sign(data: unknown): Promise<string> { const self = await this.identity(); return b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, self.privateKey, new TextEncoder().encode(canonical(data)))); }
  private async verify(identity: PeerIdentity, data: unknown, signature: string): Promise<boolean> {
    try { const key = await crypto.subtle.importKey('raw', unb64(identity.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(signature), new TextEncoder().encode(canonical(data))); } catch { return false; }
  }
  private newPending(session: string): Pending {
    if (this.pending.size >= MAX_PEERS) throw new Error('You can have at most 30 pending device connections.');
    const pc = new RTCPeerConnection(this.options.rtcConfig ?? { iceServers: [] });
    const item: Pending = { pc, session, timer: setTimeout(() => { this.pending.delete(session); pc.close(); this.options.onStatus?.('Pairing invite expired. Create a fresh invite to retry.'); }, 5 * 60_000) };
    this.pending.set(session, item); pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.options.onStatus?.('Device connection ended. Retry from the paired device list.'); };
    return item;
  }
  async createInvite(): Promise<string> {
    const self = await this.identity(); const session = crypto.randomUUID(); const p = this.newPending(session);
    p.channel = p.pc.createDataChannel('life-report-v1', { ordered: true }); this.bind(p);
    const offer = await p.pc.createOffer(); await p.pc.setLocalDescription(offer); await waitIce(p.pc);
    const content = { protocol: PROTOCOL, kind: 'offer' as const, session, createdAt: Date.now(), sdp: p.pc.localDescription?.sdp ?? '', identity: self.identity };
    const signal: SignalEnvelope = { ...content, signature: await this.sign(content) };
    return encodeSignal(signal);
  }
  async acceptInvite(encoded: string): Promise<string> {
    const signal = decodeSignal(encoded, 'offer');
    if (!validIdentity(signal.identity) || !(await this.verify(signal.identity, { protocol: signal.protocol, kind: signal.kind, session: signal.session, createdAt: signal.createdAt, sdp: signal.sdp, identity: signal.identity }, signal.signature))) throw new Error('Invite identity signature is invalid.');
    if (!(await this.options.confirmIdentity(signal.identity))) throw new Error('Device identity was not approved.');
    const devices = await this.list(); if (!devices.some((item) => item.id === signal.identity.id) && devices.filter((x) => !x.revoked).length >= MAX_PEERS) throw new Error('This group already has 30 devices.');
    const p = this.newPending(signal.session); p.remote = signal.identity; p.pc.ondatachannel = (event) => { p.channel = event.channel; this.bind(p); };
    await p.pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp }); const answer = await p.pc.createAnswer(); await p.pc.setLocalDescription(answer); await waitIce(p.pc);
    const self = await this.identity(); const content = { protocol: PROTOCOL, kind: 'answer' as const, session: signal.session, createdAt: Date.now(), sdp: p.pc.localDescription?.sdp ?? '', identity: self.identity };
    return encodeSignal({ ...content, signature: await this.sign(content) });
  }
  async completeInvite(encoded: string): Promise<void> {
    const signal = decodeSignal(encoded, 'answer'); const p = this.pending.get(signal.session);
    if (!p) throw new Error('This answer is expired or belongs to another invite.');
    if (!validIdentity(signal.identity) || !(await this.verify(signal.identity, { protocol: signal.protocol, kind: signal.kind, session: signal.session, createdAt: signal.createdAt, sdp: signal.sdp, identity: signal.identity }, signal.signature)) || !(await this.options.confirmIdentity(signal.identity))) throw new Error('Answer identity could not be confirmed.');
    p.remote = signal.identity; await p.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
    const peer = await this.options.store.list(); if (!peer.some((item) => item.id === signal.identity.id) && peer.filter((x) => !x.revoked).length >= MAX_PEERS) throw new Error('This group already has 30 devices.');
  }
  private bind(p: Pending) {
    const channel = p.channel; if (!channel) return;
    channel.onopen = () => { void this.sendHello(p); };
    channel.onmessage = (event) => { void this.receive(p, event.data).catch((error: unknown) => this.options.onStatus?.(error instanceof Error ? error.message : 'Rejected peer message.')); };
    channel.onclose = () => { this.options.onStatus?.('Device disconnected. You can retry from the paired device list.'); };
  }
  private async sendHello(p: Pending) { const identity = (await this.identity()).identity; const content = { type: 'hello' as const, identity, session: p.session }; this.send(p, { ...content, signature: await this.sign(content) }); }
  private send(p: Pending, value: Wire) { const data = canonical(value); if (bytes(data) > MAX_MESSAGE_BYTES) throw new Error('Peer message is too large.'); if (p.channel?.readyState !== 'open') throw new Error('Device is disconnected. Retry the share.'); p.channel.send(data); }
  private async receive(p: Pending, raw: unknown) {
    if (typeof raw !== 'string' || bytes(raw) > MAX_MESSAGE_BYTES) throw new Error('Rejected oversized peer message.');
    const wire = JSON.parse(raw) as Wire;
    if (wire.type === 'hello') {
      if (wire.session !== p.session || !validIdentity(wire.identity) || !(await this.verify(wire.identity, { type: wire.type, identity: wire.identity, session: wire.session }, wire.signature))) throw new Error('Device identity verification failed.');
      const stored = await this.options.store.list(); const known = stored.find((item) => item.id === wire.identity.id);
      if (known?.revoked || (!known && stored.filter((x) => !x.revoked).length >= MAX_PEERS)) throw new Error(known?.revoked ? 'This device was revoked.' : 'This group already has 30 devices.');
      if (!(await this.options.confirmIdentity(wire.identity))) { p.channel?.close(); throw new Error('Device identity was not approved.'); }
      p.remote = wire.identity;
      await this.options.store.put({ ...wire.identity, pairedAt: known?.pairedAt ?? Date.now(), lastSeen: Date.now(), revisions: known?.revisions ?? {}, revoked: false }); await this.changed(); return;
    }
    const peer = await this.options.store.list(); const known = peer.find((item) => item.id === wire.identityId && item.id === p.remote?.id);
    if (!known || known.revoked || wire.session !== p.session || !wire.report || !isReport(wire.report)) throw new Error('Rejected update from an unpaired device.');
    if (!(await verifyReport(p.remote as PeerIdentity, wire))) throw new Error('Update signature is invalid.');
    const previous = known.revisions[wire.report.datasetId] ?? 0; if (wire.report.revision <= previous) throw new Error('Rejected stale report revision.');
    if (!(await this.options.confirmConsent({ peer: p.remote as PeerIdentity, report: wire.report, direction: 'receive' }))) { this.options.onStatus?.('Incoming report update denied.'); return; }
    await this.options.onReport(wire.report, p.remote as PeerIdentity); known.revisions[wire.report.datasetId] = wire.report.revision; known.lastSeen = Date.now(); await this.options.store.put(known); await this.changed();
  }
  async share(session: string, report: ReportRevision, preview: ImportPreview): Promise<void> {
    const p = this.pending.get(session); if (!p || !p.remote) throw new Error('The paired connection is not ready. Retry pairing.');
    const projected = projectReport(report, preview);
    if (!(await this.options.confirmConsent({ peer: p.remote, report: projected, direction: 'send' }))) throw new Error('Report sharing was denied.');
    const self = (await this.identity()).identity; const content = { type: 'report' as const, identityId: self.id, session, report: projected };
    this.send(p, { ...content, signature: await this.sign(content) });
    const devices = await this.list(); const stored = devices.find((x) => x.id === p.remote?.id); if (stored) { stored.revisions[projected.datasetId] = projected.revision; stored.lastSeen = Date.now(); await this.options.store.put(stored); await this.changed(); }
  }
  async disconnect(session: string): Promise<void> { const p = this.pending.get(session); if (!p) return; clearTimeout(p.timer); p.pc.close(); this.pending.delete(session); }
  async unpair(id: string): Promise<void> { const devices = await this.list(); const peer = devices.find((item) => item.id === id); if (!peer) return; await this.options.store.put({ ...peer, revoked: true, revisions: {} }); for (const [session, p] of this.pending) if (p.remote?.id === id) await this.disconnect(session); await this.changed(); }
  async retry(id: string): Promise<string> { const devices = await this.list(); const peer = devices.find((item) => item.id === id); if (!peer || peer.revoked) throw new Error('Pair again to reconnect this device.'); return this.createInvite(); }
}

/** Adapter for the shared app service contract; the caller owns the chosen paired session. */
export function peerShareService(sync: PeerSync, selectedSession: () => string | undefined): ShareService {
  return { share: async (report, preview) => {
    const session = selectedSession();
    if (!session) throw new Error('Choose a paired device before sharing this report.');
    await sync.share(session, report, preview);
  } };
}

async function verifyReport(identity: PeerIdentity, wire: Extract<Wire, { type: 'report' }>): Promise<boolean> {
  try { const key = await crypto.subtle.importKey('raw', unb64(identity.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); const content = { type: wire.type, identityId: wire.identityId, session: wire.session, report: wire.report }; return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(wire.signature), new TextEncoder().encode(canonical(content))); } catch { return false; }
}
function validIdentity(value: PeerIdentity): boolean { return Boolean(value && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 100 && typeof value.label === 'string' && value.label.length <= 60 && typeof value.fingerprint === 'string' && value.fingerprint.length <= 32 && typeof value.publicKey === 'string' && value.publicKey.length <= 256); }
function isReport(value: SharedReport): boolean {
  if (!value || typeof value.datasetId !== 'string' || value.datasetId.length > 100 || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Number.isInteger(value.year) || value.year < 1900 || value.year > 2200 || !Number.isFinite(value.totalHours) || value.totalHours < 0 || !Number.isSafeInteger(value.eventCount) || value.eventCount < 0) return false;
  if (!Array.isArray(value.categoryTotals) || value.categoryTotals.length > 100 || !Array.isArray(value.monthTotals) || value.monthTotals.length > 12 || !Array.isArray(value.highlights) || value.highlights.length > 100) return false;
  return value.categoryTotals.every((item) => item && typeof item.categoryId === 'string' && item.categoryId.length <= 80 && typeof item.label === 'string' && item.label.length <= 120 && Number.isFinite(item.hours) && item.hours >= 0 && typeof item.color === 'string' && /^#[\da-f]{6}$/i.test(item.color))
    && value.monthTotals.every((item) => item && typeof item.month === 'string' && item.month.length <= 24 && Number.isFinite(item.hours) && item.hours >= 0)
    && value.highlights.every((item) => item && typeof item.id === 'string' && item.id.length <= 80 && typeof item.text === 'string' && item.text.length <= 500 && Array.isArray(item.evidenceIds) && item.evidenceIds.length <= 100 && item.evidenceIds.every((id: unknown) => typeof id === 'string' && id.length <= 120))
    && typeof value.reflection === 'string' && value.reflection.length <= 500 && typeof value.personalNote === 'string' && value.personalNote.length <= 500;
}
function encodeSignal(signal: SignalEnvelope): string { const encoded = `LCS1.${btoa(unescape(encodeURIComponent(JSON.stringify(signal))))}`; if (bytes(encoded) > MAX_SIGNAL_BYTES) throw new Error('Signaling payload is too large for QR transfer.'); return encoded; }
function decodeSignal(value: string, kind: SignalEnvelope['kind']): SignalEnvelope {
  if (bytes(value) > MAX_SIGNAL_BYTES) throw new Error('Invite has expired or is too large.');
  try { const decoded = JSON.parse(decodeURIComponent(escape(atob(value.trim().replace(/^LCS1\./, ''))))) as SignalEnvelope; if (decoded.protocol !== PROTOCOL || decoded.kind !== kind || typeof decoded.session !== 'string' || typeof decoded.sdp !== 'string' || decoded.sdp.length > 40_000 || !Number.isFinite(decoded.createdAt) || Date.now() - decoded.createdAt > 5 * 60_000 || decoded.createdAt > Date.now() + 30_000) throw new Error(); return decoded; } catch { throw new Error('Invalid or expired pairing payload. Scan a fresh invite or answer.'); }
}
function waitIce(pc: RTCPeerConnection): Promise<void> { if (pc.iceGatheringState === 'complete') return Promise.resolve(); return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Local network discovery timed out. Retry pairing on the same LAN.')), 12_000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } }; }); }

/** Host QR layer: payloads remain plain text and may be rendered/scanned by a bundled codec. */
export interface SignalQrCodec { render(payload: string, target: HTMLElement): Promise<void>; scan(source: Blob | MediaStream): Promise<string> }

