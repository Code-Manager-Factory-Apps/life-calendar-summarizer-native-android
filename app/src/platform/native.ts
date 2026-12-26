import type { PortableBundle, StoredRecord } from '../storage/types';
import { validateBundle, validateRecord, validId } from '../storage/validation';

export const isNative = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isNative()) throw new Error('Native access is unavailable in this browser.');
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}
export class SqliteAdapter<T = Record<string, unknown>> {
  readonly tier = 1 as const;
  private listeners = new Set<(records: StoredRecord<T>[]) => void>();
  constructor(readonly appId: string) { if (!validId(appId)) throw new Error('Invalid storage collection.'); }
  async list() { const records = await call<StoredRecord<T>[]>('storage_list', { collection: this.appId }); records.forEach(validateRecord<T>); return records; }
  async get(id: string) { if (!validId(id)) throw new Error('Invalid record id.'); const record = await call<StoredRecord<T> | null>('storage_get', { collection: this.appId, id }); if (record) validateRecord<T>(record); return record; }
  async upsert(id: string, data: T) { if (!validId(id)) throw new Error('Invalid record id.'); const record = { id, updatedAt: new Date().toISOString(), data }; validateRecord<T>(record); await call('storage_upsert', { collection: this.appId, record }); await this.changed(); return record; }
  async remove(id: string) { if (!validId(id)) throw new Error('Invalid record id.'); const removed = await call<boolean>('storage_remove', { collection: this.appId, id }); await this.changed(); return removed; }
  subscribe(listener: (records: StoredRecord<T>[]) => void) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  async exportBundle(): Promise<PortableBundle<T>> { return { schemaVersion: 1, appId: this.appId, exportedAt: new Date().toISOString(), records: await this.list() }; }
  async importBundle(bundle: PortableBundle<T>, mode: 'merge' | 'replace' = 'merge') { validateBundle<T>(bundle, this.appId); const count = await call<number>('storage_import', { collection: this.appId, records: bundle.records, replace: mode === 'replace' }); await this.changed(); return count; }
  private async changed() { const rows = await this.list(); this.listeners.forEach((listener) => listener(rows)); }
}
