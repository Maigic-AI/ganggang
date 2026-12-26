import { DEFAULT_SETTINGS } from '../core/types';
import type { Note, RecordEntry, Settings, SongEntry } from '../core/types';
import { backend } from './backend.idb';

/**
 * 应用数据的键值存取。底层后端在构建期切换：
 * 网页版为 IndexedDB，小红书小工具为容器 Storage（JSON 字符串）。
 * 写入函数都返回 boolean —— 只有后端确认写入才算成功，调用方需处理 false。
 */

const K_SONG = 'song:';
const K_RECORD = 'record:';
const K_DRAFT = 'draft:';
const K_SETTINGS = 'settings';
const K_PREF = 'pref:';

export async function listSongs(): Promise<SongEntry[]> {
  const keys = await backend.keys(K_SONG);
  const values = await Promise.all(keys.map((k) => backend.get<SongEntry>(k)));
  return values
    .filter((v): v is SongEntry => !!v)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export const getSong = (id: string) => backend.get<SongEntry>(K_SONG + id);
export const saveSong = (entry: SongEntry) => backend.set(K_SONG + entry.id, entry);

export async function deleteSong(id: string): Promise<void> {
  await Promise.all([backend.del(K_SONG + id), backend.del(K_RECORD + id), backend.del(K_DRAFT + id)]);
}

export const getRecord = (songId: string) => backend.get<RecordEntry>(K_RECORD + songId);
export const saveRecord = (songId: string, rec: RecordEntry) => backend.set(K_RECORD + songId, rec);

export const getDraft = (songId: string) => backend.get<Note[]>(K_DRAFT + songId);
export const saveDraft = (songId: string, notes: Note[]) => backend.set(K_DRAFT + songId, notes);
export const clearDraft = (songId: string) => backend.del(K_DRAFT + songId);

export async function getSettings(): Promise<Settings> {
  const saved = await backend.get<Partial<Settings>>(K_SETTINGS);
  const base: Settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings;
  if (!saved) return base;
  return { ...base, ...saved };
}

export async function saveSettings(next: Settings): Promise<boolean> {
  return backend.set(K_SETTINGS, next);
}

/** 轻量偏好（JSON 可序列化的值），例如编辑器的吸附档位 */
export const getPref = <T>(name: string) => backend.get<T>(K_PREF + name);
export const setPref = (name: string, value: unknown) => backend.set(K_PREF + name, value);

export function newSongId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
