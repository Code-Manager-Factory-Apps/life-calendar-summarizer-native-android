import type { PortableBundle, StoredRecord } from './types';

export const STORAGE_SCHEMA_VERSION = 1;
export const MAX_BUNDLE_BYTES = 16 * 1024 * 1024;
export function validId(id: string): boolean { return typeof id === 'string' && id.length > 0 && id.length <= 160 && !/[\u0000-\u001f]/.test(id); }
export function validateRecord<T>(record: unknown): asserts record is StoredRecord<T> {
  if (!record || typeof record !== 'object') throw new Error('Stored data is corrupt.');
  const r = record as Record<string, unknown>;
  if (!validId(String(r.id ?? '')) || typeof r.updatedAt !== 'string' || !Number.isFinite(Date.parse(r.updatedAt)) || !('data' in r)) throw new Error('Stored data is corrupt.');
}
export function validateBundle<T>(bundle: unknown, appId: string): asserts bundle is PortableBundle<T> {
  if (!bundle || typeof bundle !== 'object') throw new Error('The backup file is invalid.');
  const b = bundle as Record<string, unknown>;
  if (b.schemaVersion !== STORAGE_SCHEMA_VERSION) throw new Error('This backup version is not supported.');
  if (b.appId !== appId || !Array.isArray(b.records) || b.records.length > 100_000) throw new Error('The backup does not belong to this collection.');
  const ids = new Set<string>();
  for (const r of b.records) { validateRecord<T>(r); if (ids.has(r.id)) throw new Error('The backup contains duplicate record ids.'); ids.add(r.id); }
  if (new TextEncoder().encode(JSON.stringify(bundle)).length > MAX_BUNDLE_BYTES) throw new Error('The backup is too large.');
}
