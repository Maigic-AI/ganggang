import { del, entries, get, set } from 'idb-keyval';
import type { StorageBackend } from './backend';

/** 网页版后端：IndexedDB（结构化克隆，可直接存 Blob） */
export const backend: StorageBackend = {
  get: (key) => get(key),
  async set(key, value) {
    await set(key, value);
    return true;
  },
  del: (key) => del(key),
  async keys(prefix) {
    const all = await entries<string, unknown>();
    return all.map(([k]) => k).filter((k) => k.startsWith(prefix));
  },
};
