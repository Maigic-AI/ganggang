import { del, entries, get, set } from 'idb-keyval';
import type { Note, RecordEntry, Settings, SongEntry } from '../core/types';
import { DEFAULT_SETTINGS } from '../core/types';

const K_SONG = 'song:';
const K_RECORD = 'record:';
const K_DRAFT = 'draft:';
const K_SETTINGS = 'settings';

export async function listSongs(): Promise<SongEntry[]> {
  const all = await entries<string, SongEntry>();
  return all
    .filter(([k]) => k.startsWith(K_SONG))
    .map(([, v]) => v)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export const getSong = (id: string) => get<SongEntry>(K_SONG + id);
export const saveSong = (entry: SongEntry) => set(K_SONG + entry.id, entry);

export async function deleteSong(id: string): Promise<void> {
  await del(K_SONG + id);
  await del(K_RECORD + id);
  await del(K_DRAFT + id);
}

export const getRecord = (songId: string) => get<RecordEntry>(K_RECORD + songId);
export const saveRecord = (songId: string, rec: RecordEntry) => set(K_RECORD + songId, rec);

export const getDraft = (songId: string) => get<Note[]>(K_DRAFT + songId);
export const saveDraft = (songId: string, notes: Note[]) => set(K_DRAFT + songId, notes);
export const clearDraft = (songId: string) => del(K_DRAFT + songId);

export async function getSettings(): Promise<Settings> {
  const saved = await get<Partial<Settings>>(K_SETTINGS);
  if (!saved) return structuredClone(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    civet: { ...DEFAULT_SETTINGS.civet, ...(saved.civet ?? {}), windowsMs: { ...DEFAULT_SETTINGS.civet.windowsMs, ...(saved.civet?.windowsMs ?? {}) } },
  };
}

export async function saveSettings(next: Settings): Promise<void> {
  await set(K_SETTINGS, next);
}

export function newSongId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
