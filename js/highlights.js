// Quản lý Highlight (4 màu + ghi chú + #tag) và Sổ tay sách/chương.
import { db } from './db.js';

export const HL_COLORS = {
  yellow: { id: 'yellow', label: 'Ý hay', dot: '🟡' },
  blue:   { id: 'blue',   label: 'Dẫn chứng / Ví dụ', dot: '🔵' },
  green:  { id: 'green',  label: 'Áp dụng', dot: '🟢' },
  pink:   { id: 'pink',   label: 'Cần suy ngẫm', dot: '🩷' },
};

export const highlights = new Map(); // id → highlight record
export const bookNotes = new Map();  // bookId → book note record
const listeners = new Set();

export function onNotesChange(fn) { listeners.add(fn); }
function emit(kind, id) { for (const fn of listeners) fn(kind, id); }

export async function loadHighlightsAndNotes() {
  highlights.clear();
  bookNotes.clear();
  for (const h of await db.all('highlights')) highlights.set(h.id, h);
  for (const n of await db.all('notes')) bookNotes.set(n.bookId, n);
}

/** Tách chuỗi "#tâm_lý, lãnh đạo #thói_quen" → ["tâm_lý", "lãnh_đạo", "thói_quen"] */
export function parseTags(str) {
  if (!str) return [];
  const raw = str.split(/[,;\n]+/).flatMap((part) => part.trim().split(/\s+(?=#)/));
  const out = [];
  for (const item of raw) {
    const clean = item.trim().replace(/^#+/, '').replace(/\s+/g, '_').toLowerCase();
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

export function formatTags(tags) {
  return (tags || []).map((t) => '#' + t).join(' ');
}

export function allTags() {
  const counts = new Map();
  for (const h of highlights.values()) {
    for (const t of (h.tags || [])) counts.set(t, (counts.get(t) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function getHighlightsForChapter(bookId, ch) {
  const list = [];
  for (const h of highlights.values()) {
    if (h.bookId === bookId && h.ch === ch) list.push(h);
  }
  return list.sort((a, b) => (a.created || 0) - (b.created || 0));
}

export async function createHighlight({ bookId, bookTitle, ch, chTitle, text, color = 'yellow', note = '', tags = [] }) {
  const now = Date.now();
  const rec = {
    id: 'h' + now + Math.random().toString(36).slice(2, 6),
    bookId, bookTitle, ch, chTitle,
    text: text.replace(/\s+/g, ' ').trim(),
    color,
    note: note.trim(),
    tags: Array.isArray(tags) ? tags : parseTags(tags),
    weight: 1,
    lastSurfaced: 0,
    created: now,
    updated: now,
  };
  highlights.set(rec.id, rec);
  await db.put('highlights', rec);
  emit('highlight', rec.id);
  return rec;
}

export async function updateHighlight(id, patch) {
  const rec = highlights.get(id);
  if (!rec) return null;
  if (typeof patch.tags === 'string') patch = { ...patch, tags: parseTags(patch.tags) };
  Object.assign(rec, patch, { updated: Date.now() });
  await db.put('highlights', rec);
  emit('highlight', id);
  return rec;
}

export async function deleteHighlight(id) {
  highlights.delete(id);
  await db.del('highlights', id);
  window.dispatchEvent(new CustomEvent('er:deleted', { detail: { kind: 'highlights', id } }));
  emit('highlight', id);
}

// ---------- Sổ tay sách & chương ----------
export function getBookNote(bookId, bookTitle = '') {
  return bookNotes.get(bookId) || { bookId, bookTitle, coreIdeas: '', chapters: {}, aiCatchup: null, updated: 0 };
}

export async function saveBookNote(bookId, bookTitle, patch) {
  const cur = getBookNote(bookId, bookTitle);
  const next = {
    ...cur,
    bookId,
    bookTitle: bookTitle || cur.bookTitle || '',
    ...patch,
    updated: Date.now(),
  };
  bookNotes.set(bookId, next);
  await db.put('notes', next);
  emit('note', bookId);
  return next;
}

export async function saveChapterNote(bookId, bookTitle, ch, chTitle, patch) {
  const cur = getBookNote(bookId, bookTitle);
  const key = String(ch);
  const oldCh = cur.chapters?.[key] || { title: chTitle || `Chương ${ch + 1}`, summary: '', aiSummary: '' };
  const chapters = { ...(cur.chapters || {}), [key]: { ...oldCh, title: chTitle || oldCh.title, ...patch } };
  return saveBookNote(bookId, bookTitle, { chapters });
}

export async function importHighlightsAndNotes(hlList = [], noteList = []) {
  let hlCount = 0;
  for (const h of hlList) {
    if (!h?.id || !h.text) continue;
    const old = highlights.get(h.id);
    if (!old || (h.updated || 0) >= (old.updated || 0)) {
      highlights.set(h.id, h);
      await db.put('highlights', h);
      hlCount++;
    }
  }
  let noteCount = 0;
  for (const n of noteList) {
    if (!n?.bookId) continue;
    const old = bookNotes.get(n.bookId);
    if (!old || (n.updated || 0) >= (old.updated || 0)) {
      bookNotes.set(n.bookId, n);
      await db.put('notes', n);
      noteCount++;
    }
  }
  emit('all', '*');
  return { highlights: hlCount, notes: noteCount };
}
