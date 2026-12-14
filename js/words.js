// Danh sách từ đã lưu (giữ trong bộ nhớ + IndexedDB).
import { db } from './db.js';

export const saved = new Map(); // key → { key, word, ipa, meaning, context, bookId, bookTitle, status, created, updated }
const listeners = new Set();

export async function loadWords() {
  saved.clear();
  for (const w of await db.all('words')) saved.set(w.key, w);
}

export function onWordsChange(fn) { listeners.add(fn); }
function emit(key) { for (const fn of listeners) fn(key); }

export function statusOf(key) { return saved.get(key)?.status || null; }

/** Trả về bản ghi đang học đầu tiên trong danh sách khoá (để tô màu). */
export function learningRecord(keys) {
  for (const k of keys) {
    const r = saved.get(k);
    if (r && r.status === 'learning') return r;
  }
  return null;
}

export async function saveWord(rec) {
  const now = Date.now();
  const old = saved.get(rec.key);
  const r = { ...old, ...rec, status: 'learning', created: old?.created || now, updated: now };
  saved.set(r.key, r);
  await db.put('words', r);
  emit(r.key);
  return r;
}

export async function updateWord(key, patch) {
  const r = saved.get(key);
  if (!r) return null;
  Object.assign(r, patch, { updated: Date.now() });
  await db.put('words', r);
  emit(key);
  return r;
}

export async function setStatus(key, status) {
  return updateWord(key, { status });
}

export async function removeWord(key) {
  saved.delete(key);
  await db.del('words', key);
  window.dispatchEvent(new CustomEvent('er:deleted', { detail: { kind: 'words', id: key } }));
  emit(key);
}

export async function importWords(list) {
  let added = 0;
  for (const item of list) {
    if (!item || !item.key) continue;
    const old = saved.get(item.key);
    if (!old || (item.updated || 0) >= (old.updated || 0)) {
      saved.set(item.key, item);
      await db.put('words', item);
      added++;
    }
  }
  emit('*');
  return added;
}
