import { isNative } from '../platform/native';
import { SqliteAdapter } from '../platform/native';
import { IndexedDbAdapter } from './browser';
import type { StorageAdapter, StorageNamespace } from './types';

export * from './types';
export { IndexedDbAdapter } from './browser';
export { SqliteAdapter } from '../platform/native';
export type { FilePort, PdfPort, CameraPort, PeerPort } from '../platform/ports';
export { browserFilePort, browserPdfPort, browserCameraPort, tierOnePeerPort } from '../platform/ports';
const namespaces: StorageNamespace[] = ['sample', 'personal', 'received'];
export function createStorageAdapter<T = Record<string, unknown>>(options: { tier: 1; namespace: StorageNamespace; appId?: string }): StorageAdapter<T> {
  if (options.tier !== 1 || !namespaces.includes(options.namespace)) throw new Error('Only validated Tier 1 local storage is enabled.');
  const collection = `life-calendar:${options.namespace}:${options.appId ?? 'default'}`;
  return (isNative() ? new SqliteAdapter<T>(collection) : new IndexedDbAdapter<T>(collection)) as StorageAdapter<T>;
}
