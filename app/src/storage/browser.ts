import type { ChangeListener, PortableBundle, StorageAdapter, StoredRecord } from './types';
import { STORAGE_SCHEMA_VERSION, validateBundle, validateRecord, validId } from './validation';

const DB_NAME = 'life-calendar-summarizer';
const STORE = 'records';
type Row = StoredRecord & { collection: string };
function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Local browser storage is unavailable.'));
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, STORAGE_SCHEMA_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: ['collection', 'id'] });
        store.createIndex('collection', 'collection', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(new Error('Could not open local browser storage.'));
    req.onblocked = () => reject(new Error('Close other app tabs to finish the storage update.'));
  });
}
function request<T>(req: IDBRequest<T>): Promise<T> { return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error ?? new Error('Local storage operation failed.')); }); }

export class IndexedDbAdapter<T = Record<string, unknown>> implements StorageAdapter<T> {
  readonly tier = 1 as const;
  private listeners = new Set<ChangeListener<T>>();
  private dbPromise = openDb();
  constructor(readonly appId: string) { if (!validId(appId)) throw new Error('Invalid storage collection.'); }
  private async rows(): Promise<StoredRecord<T>[]> {
    const db = await this.dbPromise; const tx = db.transaction(STORE, 'readonly'); const index = tx.objectStore(STORE).index('collection');
    const rows = await request(index.getAll(this.appId)) as Row[];
    const result: StoredRecord<T>[] = rows.map(({ collection: _collection, ...r }) => r as StoredRecord<T>);
    result.forEach(validateRecord<T>); return result.sort((a, b) => a.id.localeCompare(b.id));
  }
  private async changed(): Promise<void> { const snapshot = await this.list(); for (const listener of this.listeners) listener(snapshot); }
  async list() { return this.rows(); }
  async get(id: string) { if (!validId(id)) throw new Error('Invalid record id.'); return (await this.rows()).find((r) => r.id === id) ?? null; }
  async upsert(id: string, data: T) {
    if (!validId(id)) throw new Error('Invalid record id.');
    const record = { id, updatedAt: new Date().toISOString(), data }; validateRecord<T>(record);
    const db = await this.dbPromise; await request(db.transaction(STORE, 'readwrite').objectStore(STORE).put({ ...record, collection: this.appId })); await this.changed(); return record;
  }
  async remove(id: string) { if (!validId(id)) throw new Error('Invalid record id.'); const db = await this.dbPromise; const tx = db.transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE); const existed = await request(store.get([this.appId, id])); await request(store.delete([this.appId, id])); await this.changed(); return existed !== undefined; }
  subscribe(listener: ChangeListener<T>) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  async exportBundle(): Promise<PortableBundle<T>> { return { schemaVersion: STORAGE_SCHEMA_VERSION, appId: this.appId, exportedAt: new Date().toISOString(), records: await this.list() }; }
  async importBundle(bundle: PortableBundle<T>, mode: 'merge' | 'replace' = 'merge') {
    validateBundle<T>(bundle, this.appId); const db = await this.dbPromise; const tx = db.transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
    const committed = new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(new Error('Backup import was interrupted; existing data was kept.')); });
    if (mode === 'replace') { const keys = await request(store.index('collection').getAllKeys(this.appId)); for (const key of keys) await request(store.delete(key)); }
    for (const record of bundle.records) await request(store.put({ ...record, collection: this.appId }));
    await committed;
    await this.changed(); return bundle.records.length;
  }
}
