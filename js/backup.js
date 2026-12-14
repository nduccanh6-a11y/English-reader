// Sao lưu và khôi phục toàn bộ dữ liệu bằng 1 file JSON (từ vựng, highlight, sổ tay, tiến độ, cài đặt, văn bản dán).
import { db } from './db.js';
import { importHighlightsAndNotes } from './highlights.js';
import { loadSettings, saveSettings, loadStats, saveStats } from './settings.js';
import { importWords } from './words.js';

const BACKUP_VERSION = 2;

export async function exportBackup() {
  const words = await db.all('words');
  const books = await db.all('books');
  const highlights = await db.all('highlights');
  const notes = await db.all('notes');
  const textBooks = [];
  const progress = {};

  for (const b of books) {
    const raw = localStorage.getItem('er.progress.' + b.id);
    if (raw) {
      try { progress[b.id] = { ...JSON.parse(raw), title: b.title }; } catch {}
    }
    if (b.type === 'text') {
      const f = await db.get('files', b.id);
      if (f?.text) textBooks.push({ meta: b, text: f.text });
    }
  }

  const payload = {
    app: 'EnglishReader',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    stats: loadStats(),
    words,
    highlights,
    notes,
    progress,
    textBooks,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `english-reader-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { words: words.length, highlights: highlights.length, textBooks: textBooks.length };
}

export async function importBackup(file) {
  const text = await file.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('File không phải định dạng JSON hợp lệ');
  }
  if (data.app !== 'EnglishReader') {
    throw new Error('File này không phải bản sao lưu của English Reader');
  }

  let wordCount = 0;
  if (Array.isArray(data.words)) {
    wordCount = await importWords(data.words);
  }
  const hlRes = await importHighlightsAndNotes(
    Array.isArray(data.highlights) ? data.highlights : [],
    Array.isArray(data.notes) ? data.notes : []
  );

  if (data.settings && typeof data.settings === 'object') {
    saveSettings(data.settings);
  }
  if (data.stats && typeof data.stats === 'object') {
    const cur = loadStats();
    saveStats({
      ...cur,
      readingSeconds: Math.max(cur.readingSeconds || 0, data.stats.readingSeconds || 0),
    });
  }

  let bookCount = 0;
  if (Array.isArray(data.textBooks)) {
    for (const item of data.textBooks) {
      if (!item?.meta?.id || !item.text) continue;
      await db.put('books', item.meta);
      await db.put('files', { id: item.meta.id, text: item.text });
      bookCount++;
    }
  }

  if (data.progress && typeof data.progress === 'object') {
    const localBooks = await db.all('books');
    for (const [id, p] of Object.entries(data.progress)) {
      localStorage.setItem('er.progress.' + id, JSON.stringify({ ch: p.ch || 0, pos: p.pos || 0 }));
      if (p.title) {
        const match = localBooks.find((b) => b.id !== id && b.title === p.title);
        if (match && !localStorage.getItem('er.progress.' + match.id)) {
          localStorage.setItem('er.progress.' + match.id, JSON.stringify({ ch: p.ch || 0, pos: p.pos || 0 }));
        }
      }
    }
  }

  return { words: wordCount, highlights: hlRes.highlights, textBooks: bookCount };
}
