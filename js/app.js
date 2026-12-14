// Điều khiển chung: từ điển, thư viện, đọc sách, từ vựng, sổ tay, ôn tập, cài đặt, sao lưu & AI Gemini.
import {
  getGeminiKey, setGeminiKey, getGeminiModel, setGeminiModel,
  suggestChapterIdeas, catchUpNoSpoiler,
} from './ai.js';
import { exportBackup, importBackup } from './backup.js';
import { db } from './db.js';
import { loadDict, dictReady } from './dict.js';
import { EpubBook } from './epub.js';
import {
  HL_COLORS, highlights, loadHighlightsAndNotes, onNotesChange,
  getHighlightsForChapter, getBookNote, saveBookNote, saveChapterNote,
} from './highlights.js';
import { NotebookView, DailyIdeasView, exportBookNotebook } from './notebook.js';
import { Reader, splitText, formatAiText } from './reader.js';
import { loadSettings, saveSettings, applySettings, loadStats, addReadingSeconds, formatDuration } from './settings.js';
import { isDue } from './srs.js';
import { getApiKey, setApiKey } from './translate.js';
import { VocabView, exportCsv } from './vocab.js';
import { saved, loadWords, onWordsChange } from './words.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const els = {
  mainShell: $('main-shell'),
  home: $('home'), vocabScreen: $('vocab-screen'), notebookScreen: $('notebook-screen'), reviewScreen: $('review-screen'),
  readerScreen: $('reader-screen'), library: $('library'), libraryEmpty: $('library-empty'),
  dictStatus: $('dict-status'), dictText: $('dict-text'), dictBar: $('dict-bar'),
  fileEpub: $('file-epub'), btnPaste: $('btn-paste'), pasteDialog: $('paste-dialog'),
  pasteTitle: $('paste-title'), pasteText: $('paste-text'),
  btnBackup: $('btn-backup'), fileRestore: $('file-restore'),
  btnInstall: $('btn-install'), offlineBanner: $('offline-banner'),
  chapterSelect: $('chapter-select'), btnBack: $('btn-back'), btnGloss: $('btn-gloss'), btnDrawer: $('btn-drawer'),
  btnPrev: $('btn-prev'), btnNext: $('btn-next'), chapterPos: $('chapter-pos'),
  tabVocabCount: $('tab-vocab-count'), tabHlCount: $('tab-hl-count'), tabDueCount: $('tab-due-count'),
  statLearning: $('stat-learning'), statKnown: $('stat-known'), statDue: $('stat-due'),
  statDueCard: $('stat-due-card'), statHl: $('stat-hl'), statHlCard: $('stat-hl-card'), statTime: $('stat-time'),
  reviewBox: $('review-box'), ideasBox: $('ideas-box'),
  // Cuối chương & Ngăn kéo Sổ tay
  reflectInput: $('reflect-input'), reflectSaved: $('reflect-saved'),
  btnReflectAi: $('btn-reflect-ai'), btnReflectDrawer: $('btn-reflect-drawer'), reflectAiOut: $('reflect-ai-out'),
  drawerBackdrop: $('drawer-backdrop'), noteDrawer: $('note-drawer'),
  btnDrawerClose: $('btn-drawer-close'), btnDrawerExport: $('btn-drawer-export'),
  btnAiCatchup: $('btn-ai-catchup'), catchupOut: $('catchup-out'),
  drawerCoreIdeas: $('drawer-core-ideas'), drawerCoreSaved: $('drawer-core-saved'),
  drawerChSummary: $('drawer-ch-summary'), btnDrawerAiCh: $('btn-drawer-ai-ch'), drawerAiChOut: $('drawer-ai-ch-out'),
  drawerHlList: $('drawer-hl-list'), drawerHlCount: $('drawer-hl-count'),
  // Cài đặt
  settingsDialog: $('settings-dialog'), setTheme: $('set-theme'), setFont: $('set-font'),
  setSize: $('set-size'), setSizeVal: $('set-size-val'),
  setWidth: $('set-width'), setWidthVal: $('set-width-val'),
  setGeminiKey: $('set-gemini-key'), setGeminiModel: $('set-gemini-model'), setApikey: $('set-apikey'),
  toast: $('toast'),
};

let toastTimer;
function toast(msg, ms = 2500) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
}

const reader = new Reader({
  article: $('reader'), popup: $('popup'), onToast: toast,
  onOpenSettings: () => openSettings(),
});

const vocab = new VocabView({
  listEl: $('vocab-list'), emptyEl: $('vocab-empty'),
  searchEl: $('vocab-search'), filterEl: $('vocab-filter'),
  countEl: $('vocab-count'), reviewBox: els.reviewBox, onToast: toast,
});

const notebook = new NotebookView({
  searchEl: $('nb-search'), bookEl: $('nb-book'), colorEl: $('nb-color'),
  tagsEl: $('nb-tags'), countEl: $('nb-count'), summaryEl: $('nb-summary'),
  listEl: $('nb-list'), emptyEl: $('nb-empty'), onToast: toast,
  onOpenBookAt: (bookId, ch, hlId) => openBook(bookId, null, { ch, hlId }),
});

const dailyIdeas = new DailyIdeasView({ boxEl: els.ideasBox, onToast: toast });

// ---------- Điều hướng tab chính ----------
let currentTab = 'home';
let reviewSub = 'vocab';

async function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  els.home.hidden = tab !== 'home';
  els.vocabScreen.hidden = tab !== 'vocab';
  els.notebookScreen.hidden = tab !== 'notebook';
  els.reviewScreen.hidden = tab !== 'review';
  if (tab === 'home') { renderStats(); renderLibrary(); }
  else if (tab === 'vocab') vocab.renderList();
  else if (tab === 'notebook') {
    notebook.populateBooks(await db.all('books'));
    notebook.render();
  } else if (tab === 'review') {
    switchReviewSub(reviewSub);
  }
}

function switchReviewSub(sub) {
  reviewSub = sub;
  document.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.sub === sub));
  els.reviewBox.hidden = sub !== 'vocab';
  els.ideasBox.hidden = sub !== 'ideas';
  if (sub === 'vocab') vocab.startReview(false);
  else dailyIdeas.render(false);
}

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
document.querySelectorAll('.subtab').forEach((b) => b.addEventListener('click', () => switchReviewSub(b.dataset.sub)));
els.statDueCard.addEventListener('click', () => { reviewSub = 'vocab'; switchTab('review'); });
els.statHlCard.addEventListener('click', () => switchTab('notebook'));
$('btn-go-review').addEventListener('click', () => { reviewSub = 'vocab'; switchTab('review'); });

$('btn-export-csv').addEventListener('click', () => {
  const list = vocab.filteredWords();
  if (!list.length) { toast('Không có từ nào để xuất'); return; }
  exportCsv(list);
  toast(`Đã xuất ${list.length} từ sang file CSV`);
});

$('btn-export-md').addEventListener('click', () => {
  const bid = $('nb-book').value || 'all';
  const title = bid === 'all' ? '' : $('nb-book').selectedOptions[0]?.textContent || '';
  exportBookNotebook({ bookId: bid, bookTitle: title, format: 'md', list: notebook.filteredHighlights() });
  toast('Đã xuất Sổ tay sang Markdown (.md)');
});

$('btn-export-txt').addEventListener('click', () => {
  const bid = $('nb-book').value || 'all';
  const title = bid === 'all' ? '' : $('nb-book').selectedOptions[0]?.textContent || '';
  exportBookNotebook({ bookId: bid, bookTitle: title, format: 'txt', list: notebook.filteredHighlights() });
  toast('Đã xuất Sổ tay sang TXT');
});

// ---------- Thống kê ----------
function renderStats() {
  let learning = 0, known = 0, due = 0;
  const now = Date.now();
  for (const w of saved.values()) {
    if (w.status === 'known') known++;
    else {
      learning++;
      if (isDue(w, now)) due++;
    }
  }
  els.statLearning.textContent = learning.toLocaleString('vi-VN');
  els.statKnown.textContent = known.toLocaleString('vi-VN');
  els.statDue.textContent = due.toLocaleString('vi-VN');
  els.statHl.textContent = highlights.size.toLocaleString('vi-VN');
  els.statTime.textContent = formatDuration(loadStats().readingSeconds);
  els.tabVocabCount.textContent = String(saved.size);
  els.tabHlCount.textContent = String(highlights.size);
  els.tabDueCount.textContent = String(due);
  els.tabDueCount.hidden = due === 0;
}

onWordsChange(() => renderStats());
onNotesChange(() => {
  renderStats();
  if (!els.readerScreen.hidden) renderDrawerHighlights();
});

// Đếm thời gian đọc
let readTick = 0;
setInterval(() => {
  if (!els.readerScreen.hidden && document.visibilityState === 'visible') {
    readTick += 5;
    if (readTick >= 15) {
      addReadingSeconds(readTick);
      readTick = 0;
    }
  }
}, 5000);
function flushReadTime() {
  if (readTick > 0) { addReadingSeconds(readTick); readTick = 0; }
}
window.addEventListener('beforeunload', flushReadTime);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushReadTime(); });

// ---------- Cài đặt ----------
function openSettings() {
  const s = loadSettings();
  els.setTheme.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.theme === s.theme));
  els.setFont.value = s.font;
  els.setSize.value = String(s.size);
  els.setSizeVal.textContent = s.size + 'px';
  els.setWidth.value = String(s.width);
  els.setWidthVal.textContent = s.width + 'px';
  els.setGeminiKey.value = getGeminiKey();
  els.setGeminiModel.value = getGeminiModel();
  els.setApikey.value = getApiKey();
  els.settingsDialog.showModal();
}

$('btn-settings-main').addEventListener('click', openSettings);
$('btn-settings-reader').addEventListener('click', openSettings);

els.setTheme.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-theme]');
  if (!btn) return;
  saveSettings({ theme: btn.dataset.theme });
  els.setTheme.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
});
els.setFont.addEventListener('change', () => saveSettings({ font: els.setFont.value }));
els.setSize.addEventListener('input', () => {
  const size = Number(els.setSize.value);
  els.setSizeVal.textContent = size + 'px';
  saveSettings({ size });
});
els.setWidth.addEventListener('input', () => {
  const width = Number(els.setWidth.value);
  els.setWidthVal.textContent = width + 'px';
  saveSettings({ width });
});
els.setGeminiKey.addEventListener('change', () => {
  setGeminiKey(els.setGeminiKey.value);
  toast(els.setGeminiKey.value.trim() ? 'Đã lưu Gemini API key' : 'Đã xoá Gemini API key');
});
els.setGeminiModel.addEventListener('change', () => {
  setGeminiModel(els.setGeminiModel.value);
  toast('Đã đổi model Gemini: ' + els.setGeminiModel.value);
});
els.setApikey.addEventListener('change', () => {
  setApiKey(els.setApikey.value);
  toast(els.setApikey.value.trim() ? 'Đã lưu Google Translation API key' : 'Đã xoá API key dịch');
});

// ---------- Sao lưu & Khôi phục ----------
els.btnBackup.addEventListener('click', async () => {
  try {
    const r = await exportBackup();
    toast(`Đã sao lưu (${r.words} từ, ${r.highlights} highlight, ${r.textBooks} văn bản)`);
  } catch (e) {
    toast('⚠ Lỗi sao lưu: ' + e.message, 4000);
  }
});

els.fileRestore.addEventListener('change', async () => {
  const file = els.fileRestore.files[0];
  els.fileRestore.value = '';
  if (!file) return;
  try {
    const r = await importBackup(file);
    renderStats();
    renderLibrary();
    if (currentTab === 'vocab') vocab.renderList();
    if (currentTab === 'notebook') { notebook.populateBooks(await db.all('books')); notebook.render(); }
    toast(`Đã khôi phục ${r.words} từ, ${r.highlights} highlight và ${r.textBooks} văn bản`);
  } catch (e) {
    toast('⚠ Không khôi phục được: ' + e.message, 5000);
  }
});

// ---------- Vị trí đọc ----------
const progressKey = (id) => 'er.progress.' + id;
function getProgress(id) {
  try { return JSON.parse(localStorage.getItem(progressKey(id))) || { ch: 0, pos: 0 }; } catch { return { ch: 0, pos: 0 }; }
}
function setProgress(id, p) { localStorage.setItem(progressKey(id), JSON.stringify(p)); }

// ---------- Từ điển ----------
async function initDict() {
  try {
    const n = await loadDict((r) => {
      els.dictBar.style.width = Math.round(r * 100) + '%';
      els.dictText.textContent = `Đang tải từ điển… ${Math.round(r * 100)}%`;
    });
    els.dictText.textContent = `✓ Từ điển sẵn sàng (${n.toLocaleString('vi-VN')} mục từ)`;
    els.dictStatus.classList.add('ready');
  } catch (e) {
    console.error(e);
    els.dictText.textContent = '⚠ ' + e.message + ' — hãy chạy app qua máy chủ (chay-thu.bat), không mở trực tiếp file HTML.';
  }
}

// ---------- Thư viện ----------
async function renderLibrary() {
  const books = (await db.all('books')).sort((a, b) => (b.lastOpened || b.added) - (a.lastOpened || a.added));
  els.library.replaceChildren();
  els.libraryEmpty.hidden = books.length > 0;
  for (const b of books) {
    const p = getProgress(b.id);
    const pct = b.chapterCount ? Math.min(100, Math.round(((p.ch + (p.pos || 0)) / b.chapterCount) * 100)) : 0;
    const card = document.createElement('div');
    card.className = 'book';
    const cover = document.createElement('div');
    cover.className = 'cover';
    if (b.cover) {
      cover.classList.add('has-img');
      const img = document.createElement('img');
      img.src = URL.createObjectURL(b.cover);
      img.alt = '';
      cover.append(img);
    } else {
      cover.textContent = b.title;
    }
    const info = document.createElement('div');
    info.className = 'info';
    info.innerHTML = `<div class="title"></div><div class="author"></div><div class="progress"><div style="width:${pct}%"></div></div>`;
    info.querySelector('.title').textContent = b.title;
    info.querySelector('.author').textContent = (b.author ? b.author + ' · ' : '') + pct + '%';
    const del = document.createElement('button');
    del.className = 'del';
    del.title = 'Xoá sách';
    del.textContent = '✕';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm(`Xoá “${b.title}” khỏi thư viện? (Từ vựng và sổ tay ghi chú vẫn được giữ lại)`)) return;
      await db.del('books', b.id);
      await db.del('files', b.id);
      localStorage.removeItem(progressKey(b.id));
      renderLibrary();
    });
    card.append(cover, info, del);
    card.addEventListener('click', () => openBook(b.id));
    els.library.append(card);
  }
}

// ---------- Thêm sách ----------
els.fileEpub.addEventListener('change', async () => {
  const file = els.fileEpub.files[0];
  els.fileEpub.value = '';
  if (!file) return;
  toast('Đang mở sách…', 10000);
  try {
    const epub = await EpubBook.open(file);
    const id = 'b' + Date.now();
    const meta = {
      id, type: 'epub', title: epub.title, author: epub.author,
      cover: await epub.coverBlob(), chapterCount: epub.chapters.length, added: Date.now(),
    };
    await db.put('files', { id, blob: file });
    await db.put('books', meta);
    await openBook(id, epub);
  } catch (e) {
    console.error(e);
    toast('⚠ Không mở được file EPUB: ' + e.message, 5000);
  }
});

els.btnPaste.addEventListener('click', () => {
  els.pasteTitle.value = '';
  els.pasteText.value = '';
  els.pasteDialog.showModal();
  els.pasteText.focus();
});

els.pasteDialog.addEventListener('close', async () => {
  if (els.pasteDialog.returnValue !== 'ok') return;
  const text = els.pasteText.value.trim();
  if (!text) return;
  const firstLine = text.split('\n')[0].trim();
  const title = els.pasteTitle.value.trim() || (firstLine.length > 50 ? firstLine.slice(0, 47) + '…' : firstLine);
  const id = 'b' + Date.now();
  await db.put('files', { id, text });
  await db.put('books', { id, type: 'text', title, author: '', cover: null, chapterCount: splitText(text, title).length, added: Date.now() });
  openBook(id);
});

// ---------- Ngăn kéo Sổ tay & Ô tóm tắt cuối chương ----------
const state = { book: null, epub: null, chapters: [], ch: 0 };

function openDrawer() {
  syncNoteInputs();
  renderDrawerHighlights();
  els.drawerBackdrop.hidden = false;
  els.noteDrawer.hidden = false;
}
function closeDrawer() {
  els.drawerBackdrop.hidden = true;
  els.noteDrawer.hidden = true;
}

els.btnDrawer.addEventListener('click', openDrawer);
els.btnReflectDrawer.addEventListener('click', openDrawer);
els.btnDrawerClose.addEventListener('click', closeDrawer);
els.drawerBackdrop.addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !els.noteDrawer.hidden) closeDrawer(); });

els.btnDrawerExport.addEventListener('click', () => {
  if (!state.book) return;
  exportBookNotebook({ bookId: state.book.id, bookTitle: state.book.title, format: 'md' });
  toast(`Đã xuất sổ tay “${state.book.title}” (.md)`);
});

function syncNoteInputs() {
  if (!state.book) return;
  const note = getBookNote(state.book.id, state.book.title);
  const chNote = note.chapters?.[String(state.ch)] || {};
  els.drawerCoreIdeas.value = note.coreIdeas || '';
  els.reflectInput.value = chNote.summary || '';
  els.drawerChSummary.value = chNote.summary || '';
  els.reflectSaved.textContent = '';
  els.drawerCoreSaved.textContent = '';

  if (chNote.aiSummary) {
    const html = `<div class="pp-label">✨ Gợi ý ý chính (Gemini)</div><div>${formatAiText(chNote.aiSummary)}</div>`;
    els.reflectAiOut.innerHTML = html;
    els.reflectAiOut.hidden = false;
    els.drawerAiChOut.innerHTML = html;
    els.drawerAiChOut.hidden = false;
  } else {
    els.reflectAiOut.hidden = true;
    els.drawerAiChOut.hidden = true;
  }

  if (note.aiCatchup?.text) {
    const when = new Date(note.aiCatchup.updated).toLocaleString('vi-VN');
    els.catchupOut.innerHTML = `<div class="pp-label">🔄 Lần nhắc lại gần nhất (${esc(when)})</div><div>${formatAiText(note.aiCatchup.text)}</div>`;
    els.catchupOut.hidden = false;
  } else {
    els.catchupOut.hidden = true;
  }
}

function renderDrawerHighlights() {
  if (!state.book) return;
  const list = getHighlightsForChapter(state.book.id, state.ch);
  els.drawerHlCount.textContent = String(list.length);
  if (!list.length) {
    els.drawerHlList.innerHTML = '<div class="muted-text">Chưa có đoạn đánh dấu nào trong chương này. Hãy bôi đen câu hay để highlight.</div>';
    return;
  }
  els.drawerHlList.innerHTML = list.map((h) => {
    const col = HL_COLORS[h.color] || HL_COLORS.yellow;
    return `<div class="drawer-hl hl-border-${esc(h.color)}" data-hl="${esc(h.id)}">
      <div class="drawer-hl-q">${col.dot} “${esc(h.text.length > 130 ? h.text.slice(0, 127) + '…' : h.text)}”</div>
      ${h.note ? `<div class="drawer-hl-n">✎ ${esc(h.note)}</div>` : ''}
    </div>`;
  }).join('');
}

els.drawerHlList.addEventListener('click', (e) => {
  const item = e.target.closest('.drawer-hl[data-hl]');
  if (!item) return;
  const id = item.dataset.hl;
  closeDrawer();
  reader.scrollToHighlight(id);
  reader.openHighlightEditor(id);
});

// Tự lưu Ý cốt lõi của sách & Tóm tắt chương (debounce)
let coreTimer, chTimer;
els.drawerCoreIdeas.addEventListener('input', () => {
  if (!state.book) return;
  els.drawerCoreSaved.textContent = 'Đang lưu…';
  clearTimeout(coreTimer);
  const val = els.drawerCoreIdeas.value;
  coreTimer = setTimeout(async () => {
    await saveBookNote(state.book.id, state.book.title, { coreIdeas: val });
    els.drawerCoreSaved.textContent = '✓ Đã lưu';
  }, 450);
});

function handleChapterSummaryInput(source) {
  if (!state.book) return;
  const val = source.value;
  if (source !== els.reflectInput) els.reflectInput.value = val;
  if (source !== els.drawerChSummary) els.drawerChSummary.value = val;
  els.reflectSaved.textContent = 'Đang lưu…';
  clearTimeout(chTimer);
  chTimer = setTimeout(async () => {
    const chTitle = state.chapters[state.ch]?.title || `Phần ${state.ch + 1}`;
    await saveChapterNote(state.book.id, state.book.title, state.ch, chTitle, { summary: val });
    els.reflectSaved.textContent = '✓ Đã lưu';
  }, 450);
}
els.reflectInput.addEventListener('input', () => handleChapterSummaryInput(els.reflectInput));
els.drawerChSummary.addEventListener('input', () => handleChapterSummaryInput(els.drawerChSummary));

// AI gợi ý ý chính chương hiện tại
async function runAiChapterIdeas() {
  if (!state.book) return;
  const chTitle = state.chapters[state.ch]?.title || `Phần ${state.ch + 1}`;
  const loadingHtml = '<div class="pp-loading">✨ Gemini đang đọc chương này để gợi ý ý chính…</div>';
  els.reflectAiOut.innerHTML = loadingHtml; els.reflectAiOut.hidden = false;
  els.drawerAiChOut.innerHTML = loadingHtml; els.drawerAiChOut.hidden = false;
  els.btnReflectAi.disabled = true;
  els.btnDrawerAiCh.disabled = true;
  try {
    const aiText = await suggestChapterIdeas({
      bookTitle: state.book.title,
      chapterTitle: chTitle,
      chapterText: reader.getFullChapterText(),
    });
    await saveChapterNote(state.book.id, state.book.title, state.ch, chTitle, { aiSummary: aiText });
    const html = `<div class="pp-label">✨ Gợi ý ý chính (Gemini)</div><div>${formatAiText(aiText)}</div>`;
    els.reflectAiOut.innerHTML = html;
    els.drawerAiChOut.innerHTML = html;
  } catch (e) {
    const errHtml = `<div class="pp-none">${esc(e.message)}</div>`;
    els.reflectAiOut.innerHTML = errHtml;
    els.drawerAiChOut.innerHTML = errHtml;
  } finally {
    els.btnReflectAi.disabled = false;
    els.btnDrawerAiCh.disabled = false;
  }
}
els.btnReflectAi.addEventListener('click', runAiChapterIdeas);
els.btnDrawerAiCh.addEventListener('click', runAiChapterIdeas);

// AI nhắc lại đến đúng đoạn đang đọc (KHÔNG SPOILER)
els.btnAiCatchup.addEventListener('click', async () => {
  if (!state.book) return;
  els.btnAiCatchup.disabled = true;
  els.catchupOut.hidden = false;
  els.catchupOut.innerHTML = '<div class="pp-loading">🔄 Đang gom nội dung các phần bạn đã đọc (không đụng tới phần sau)…</div>';
  try {
    const note = getBookNote(state.book.id, state.book.title);
    const priorChapters = [];
    for (let i = 0; i < state.ch; i++) {
      const title = state.chapters[i]?.title || `Phần ${i + 1}`;
      const cached = note.chapters?.[String(i)]?.aiSummary || '';
      let text = '';
      if (state.epub) text = await state.epub.chapterPlainText(i);
      else text = (state.chapters[i]?.paras || []).map((p) => p.t).join('\n');
      priorChapters.push({ index: i, title, text, cachedSummary: cached });
    }
    const currentReadText = reader.getTextUpToScroll();
    const chTitle = state.chapters[state.ch]?.title || `Phần ${state.ch + 1}`;
    const recap = await catchUpNoSpoiler({
      bookTitle: state.book.title,
      chapterIndex: state.ch,
      chapterTitle: chTitle,
      priorChapters,
      currentReadText,
      onProgress: (msg) => { els.catchupOut.innerHTML = `<div class="pp-loading">🔄 ${esc(msg)}</div>`; },
      onCacheChapterSummary: async (idx, title, sum) => {
        await saveChapterNote(state.book.id, state.book.title, idx, title, { aiSummary: sum });
      },
    });
    await saveBookNote(state.book.id, state.book.title, {
      aiCatchup: { ch: state.ch, text: recap, updated: Date.now() },
    });
    els.catchupOut.innerHTML = `<div class="pp-label">🔄 Nhắc lại tính đến đúng chỗ bạn đang đọc</div><div>${formatAiText(recap)}</div>`;
  } catch (e) {
    els.catchupOut.innerHTML = `<div class="pp-none">${esc(e.message)}</div>`;
  } finally {
    els.btnAiCatchup.disabled = false;
  }
});

// ---------- Đọc sách ----------
async function openBook(id, preloadedEpub, jump = null) {
  await dictReady;
  const meta = await db.get('books', id);
  if (!meta) { toast('Sách này không còn trong thư viện'); return; }
  const file = await db.get('files', id);
  if (!file) { toast('Không tìm thấy nội dung sách'); return; }
  state.book = meta;
  state.epub = null;
  if (meta.type === 'epub') {
    state.epub = preloadedEpub || await EpubBook.open(file.blob);
    state.chapters = state.epub.chapters;
  } else {
    state.chapters = splitText(file.text, meta.title);
  }
  reader.book = meta;
  meta.lastOpened = Date.now();
  db.put('books', meta);

  els.chapterSelect.replaceChildren(...state.chapters.map((c, i) => {
    const o = document.createElement('option');
    o.value = i;
    o.textContent = c.title;
    return o;
  }));
  document.title = meta.title + ' – English Reader';
  els.mainShell.hidden = true;
  els.readerScreen.hidden = false;
  history.pushState({ reading: id }, '');
  const p = getProgress(id);
  const targetCh = jump ? Math.min(jump.ch || 0, state.chapters.length - 1) : Math.min(p.ch, state.chapters.length - 1);
  await showChapter(targetCh, jump ? 0 : (p.pos || 0), jump?.hlId || null);
  els.toast.hidden = true;
}

async function showChapter(i, pos = 0, jumpHlId = null) {
  state.ch = i;
  const chTitle = state.chapters[i]?.title || `Phần ${i + 1}`;
  els.chapterSelect.value = String(i);
  els.btnPrev.disabled = i <= 0;
  els.btnNext.disabled = i >= state.chapters.length - 1;
  els.chapterPos.textContent = `${i + 1} / ${state.chapters.length}`;
  await reader.renderChapter({ epub: state.epub, textChapter: state.chapters[i], index: i, title: chTitle });
  syncNoteInputs();
  renderDrawerHighlights();
  requestAnimationFrame(() => {
    if (jumpHlId && reader.scrollToHighlight(jumpHlId)) {
      saveProgress();
      return;
    }
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo(0, pos > 0 ? pos * max : 0);
    saveProgress();
  });
}

function saveProgress() {
  if (!state.book || els.readerScreen.hidden) return;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  setProgress(state.book.id, { ch: state.ch, pos: max > 0 ? Math.min(1, window.scrollY / max) : 0 });
}

let scrollTimer;
window.addEventListener('scroll', () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(saveProgress, 400);
}, { passive: true });

function closeBook() {
  flushReadTime();
  saveProgress();
  closeDrawer();
  reader.closePopup();
  state.book = null;
  els.readerScreen.hidden = true;
  els.mainShell.hidden = false;
  document.title = 'English Reader – Đọc sách tiếng Anh';
  switchTab(currentTab);
}

els.btnBack.addEventListener('click', () => history.back());
window.addEventListener('popstate', () => { if (!els.readerScreen.hidden) closeBook(); });
els.chapterSelect.addEventListener('change', () => showChapter(Number(els.chapterSelect.value)));
els.btnPrev.addEventListener('click', () => showChapter(state.ch - 1));
els.btnNext.addEventListener('click', () => showChapter(state.ch + 1));

// Nghĩa nhỏ trên từ đã lưu
let glossOn = localStorage.getItem('er.gloss') !== '0';
function applyGloss() {
  reader.setGloss(glossOn);
  els.btnGloss.classList.toggle('on', glossOn);
}
els.btnGloss.addEventListener('click', () => {
  glossOn = !glossOn;
  localStorage.setItem('er.gloss', glossOn ? '1' : '0');
  applyGloss();
  toast(glossOn ? 'Hiện nghĩa nhỏ trên từ đã lưu' : 'Ẩn nghĩa nhỏ');
});

// ---------- PWA: Service Worker, cài đặt App & trạng thái offline ----------
function updateOnlineStatus() {
  els.offlineBanner.hidden = navigator.onLine;
}
window.addEventListener('online', () => { updateOnlineStatus(); toast('Đã kết nối lại mạng'); });
window.addEventListener('offline', () => { updateOnlineStatus(); toast('Đang ngoại tuyến – sách & từ điển vẫn dùng bình thường', 3500); });
updateOnlineStatus();

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  els.btnInstall.hidden = false;
});
els.btnInstall.addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  if (outcome === 'accepted') {
    els.btnInstall.hidden = true;
    toast('Đã cài đặt English Reader như ứng dụng!');
  }
  installPrompt = null;
});
window.addEventListener('appinstalled', () => { els.btnInstall.hidden = true; });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(() => dictReady)
      .then(() => {
        if (!els.dictText.textContent.includes('offline')) {
          els.dictText.textContent += ' · ✓ Sẵn sàng dùng offline';
        }
      })
      .catch((e) => console.warn('SW register error:', e));
  });
}

// ---------- Khởi động ----------
window.addEventListener('er:db-blocked', () => {
  toast('⚠ Đang có tab English Reader cũ mở sẵn — hãy đóng hoặc tải lại tab cũ để cập nhật dữ liệu.', 8000);
});
applySettings();
applyGloss();
Promise.all([loadWords(), loadHighlightsAndNotes()]).then(() => {
  renderStats();
  renderLibrary();
});
initDict();
