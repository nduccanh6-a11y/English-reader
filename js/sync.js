// Đồng bộ dữ liệu & file sách EPUB qua kho GitHub riêng tư (Private Repo + Fine-grained PAT).
import { db } from './db.js';
import { highlights, bookNotes, importHighlightsAndNotes } from './highlights.js';
import { loadSettings, saveSettings, loadStats, saveStats } from './settings.js';
import { saved, importWords } from './words.js';

const CONFIG_KEY = 'er.sync.config';
const TOMB_KEY = 'er.sync.tombstones';
const LAST_SYNC_KEY = 'er.sync.lastAt';
const STATE_PATH = 'state.json';
const SYNC_VERSION = 1;
const MAX_EPUB_BYTES = 45 * 1024 * 1024; // ~45 MB an toàn qua GitHub API trên trình duyệt
const TOMB_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 ngày

const statusListeners = new Set();
let syncing = false;
let dirty = false;
let syncTimer = null;
let currentStatus = { state: 'idle', message: '', lastAt: getLastSyncTime() };

// ---------- Cấu hình & trạng thái ----------
export function getSyncConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
    return {
      repo: (raw.repo || '').trim(),
      token: (raw.token || '').trim(),
      autoSync: raw.autoSync !== false,
    };
  } catch {
    return { repo: '', token: '', autoSync: true };
  }
}

export function setSyncConfig(patch) {
  const next = { ...getSyncConfig(), ...patch };
  next.repo = normalizeRepo(next.repo);
  next.token = (next.token || '').trim();
  localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  return next;
}

export function normalizeRepo(input) {
  let s = (input || '').trim();
  s = s.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  const parts = s.split('/').filter(Boolean);
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : s;
}

export function isSyncConfigured() {
  const { repo, token } = getSyncConfig();
  return Boolean(repo && repo.includes('/') && token);
}

export function getLastSyncTime() {
  return Number(localStorage.getItem(LAST_SYNC_KEY) || 0);
}

function setLastSyncTime(ts) {
  localStorage.setItem(LAST_SYNC_KEY, String(ts));
}

export function getSyncStatus() {
  return { ...currentStatus };
}

export function onSyncStatus(fn) {
  statusListeners.add(fn);
  fn(getSyncStatus());
}

function emitStatus(patch) {
  currentStatus = { ...currentStatus, ...patch };
  for (const fn of statusListeners) fn(getSyncStatus());
}

// ---------- Ghi nhận mục đã xoá (Tombstones) ----------
function loadTombstones() {
  try {
    const raw = JSON.parse(localStorage.getItem(TOMB_KEY) || '{}');
    return {
      books: raw.books && typeof raw.books === 'object' ? raw.books : {},
      words: raw.words && typeof raw.words === 'object' ? raw.words : {},
      highlights: raw.highlights && typeof raw.highlights === 'object' ? raw.highlights : {},
    };
  } catch {
    return { books: {}, words: {}, highlights: {} };
  }
}

function saveTombstones(tomb) {
  const cutoff = Date.now() - TOMB_TTL_MS;
  for (const kind of ['books', 'words', 'highlights']) {
    for (const [k, ts] of Object.entries(tomb[kind] || {})) {
      if (!ts || ts < cutoff) delete tomb[kind][k];
    }
  }
  localStorage.setItem(TOMB_KEY, JSON.stringify(tomb));
}

export function recordDeletion(kind, id) {
  if (!id || !['books', 'words', 'highlights'].includes(kind)) return;
  const tomb = loadTombstones();
  tomb[kind][id] = Date.now();
  saveTombstones(tomb);
}

window.addEventListener('er:deleted', (e) => {
  const { kind, id } = e.detail || {};
  recordDeletion(kind, id);
});

function mergeTombstones(localT, remoteT) {
  const out = { books: {}, words: {}, highlights: {} };
  for (const kind of ['books', 'words', 'highlights']) {
    const a = localT?.[kind] || {};
    const b = remoteT?.[kind] || {};
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      out[kind][k] = Math.max(Number(a[k] || 0), Number(b[k] || 0));
    }
  }
  return out;
}

// ---------- Mã hoá Base64 an toàn UTF-8 & file nhị phân lớn ----------
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  return bytesToBase64(bytes);
}

function base64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function bytesToBase64(bytes) {
  const CHUNK = 0x8000;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

// ---------- Giao tiếp GitHub REST API ----------
async function ghRequest(path, { method = 'GET', body = null, accept = 'application/vnd.github+json', cfg = getSyncConfig() } = {}) {
  const { repo, token } = cfg;
  if (!repo || !repo.includes('/')) throw new Error('Tên kho GitHub phải có dạng ten-tai-khoan/ten-kho');
  if (!token) throw new Error('Chưa nhập GitHub Personal Access Token');
  const url = `https://api.github.com/repos/${repo}${path}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const opts = { method, headers, cache: 'no-store' };
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  return res;
}

function friendlyGhError(status, detail = '') {
  if (status === 401) return 'Token GitHub không hợp lệ hoặc đã hết hạn.';
  if (status === 403) return 'Token thiếu quyền đọc/ghi Contents cho kho này (hoặc vượt giới hạn).';
  if (status === 404) return 'Không tìm thấy kho GitHub (kiểm tra lại tên kho hoặc quyền của Token).';
  if (status === 409) return 'Dữ liệu trên GitHub vừa thay đổi từ máy khác, đang thử gộp lại…';
  return `Lỗi GitHub (${status})${detail ? ': ' + detail : ''}`;
}

export async function testGitHubConnection(overrideCfg = null) {
  const cfg = overrideCfg ? { ...getSyncConfig(), ...overrideCfg, repo: normalizeRepo(overrideCfg.repo) } : getSyncConfig();
  if (!navigator.onLine) throw new Error('Đang ngoại tuyến, không thể kiểm tra kết nối.');
  const res = await ghRequest('', { cfg });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyGhError(res.status, data?.message));
  return {
    fullName: data.full_name,
    isPrivate: Boolean(data.private),
    canPush: data.permissions ? Boolean(data.permissions.push) : true,
  };
}

async function fetchRemoteState(cfg) {
  const res = await ghRequest(`/contents/${STATE_PATH}`, { cfg });
  if (res.status === 404) return { exists: false, data: null, sha: null };
  const meta = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyGhError(res.status, meta?.message));
  let text = '';
  if (meta.content) {
    text = base64ToUtf8(meta.content);
  } else if (meta.sha) {
    // Dự phòng khi state.json > 1 MB
    const blobRes = await ghRequest(`/git/blobs/${meta.sha}`, { cfg });
    const blobData = await blobRes.json().catch(() => ({}));
    if (!blobRes.ok) throw new Error(friendlyGhError(blobRes.status, blobData?.message));
    text = base64ToUtf8(blobData.content || '');
  }
  try {
    return { exists: true, data: JSON.parse(text), sha: meta.sha };
  } catch {
    throw new Error('File state.json trên GitHub không đúng định dạng JSON.');
  }
}

async function pushRemoteState(payload, sha, cfg) {
  const body = {
    message: `Sync English Reader (${new Date().toISOString().slice(0, 19).replace('T', ' ')})`,
    content: utf8ToBase64(JSON.stringify(payload)),
  };
  if (sha) body.sha = sha;
  const res = await ghRequest(`/contents/${STATE_PATH}`, { method: 'PUT', body, cfg });
  if (res.status === 409) return { conflict: true };
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyGhError(res.status, data?.message));
  return { conflict: false, sha: data?.content?.sha || null };
}

async function uploadEpubToGitHub(bookId, blob, title, cfg) {
  if (!blob) return null;
  if (blob.size > MAX_EPUB_BYTES) {
    throw new Error(`File "${title}" lớn hơn 45 MB, vượt giới hạn đồng bộ trực tiếp qua GitHub.`);
  }
  const path = `/contents/books/${encodeURIComponent(bookId)}.epub`;
  // Kiểm tra xem file đã có trên kho chưa (EPUB không đổi nội dung nên nếu có sẵn thì dùng luôn sha)
  const check = await ghRequest(path, { cfg });
  if (check.ok) {
    const existing = await check.json().catch(() => ({}));
    return existing.sha || null;
  }
  if (check.status !== 404) {
    // Nếu file > 1 MB, /contents có thể trả 403 too_large nhưng file đã tồn tại -> kiểm tra thư mục books
    const shaFromDir = await findBookShaInDir(bookId, cfg);
    if (shaFromDir) return shaFromDir;
  }

  const buf = await blob.arrayBuffer();
  const content = bytesToBase64(new Uint8Array(buf));
  const res = await ghRequest(path, {
    method: 'PUT',
    body: { message: `Add book: ${title || bookId}`, content },
    cfg,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendlyGhError(res.status, data?.message));
  return data?.content?.sha || null;
}

async function findBookShaInDir(bookId, cfg) {
  const res = await ghRequest('/contents/books', { cfg });
  if (!res.ok) return null;
  const list = await res.json().catch(() => []);
  if (!Array.isArray(list)) return null;
  const target = `${bookId}.epub`;
  const found = list.find((item) => item.name === target);
  return found?.sha || null;
}

async function deleteEpubFromGitHub(bookId, knownSha, cfg) {
  try {
    let sha = knownSha;
    const path = `/contents/books/${encodeURIComponent(bookId)}.epub`;
    if (!sha) {
      const check = await ghRequest(path, { cfg });
      if (check.ok) {
        const info = await check.json().catch(() => ({}));
        sha = info.sha;
      } else {
        sha = await findBookShaInDir(bookId, cfg);
      }
    }
    if (!sha) return;
    await ghRequest(path, {
      method: 'DELETE',
      body: { message: `Delete book: ${bookId}`, sha },
      cfg,
    });
  } catch (e) {
    console.warn('Không xoá được file EPUB cũ trên GitHub:', e);
  }
}

/** Tải file .epub từ kho GitHub riêng tư về IndexedDB (tải 1 lần, dùng offline vĩnh viễn). */
export async function downloadBookFromCloud(meta) {
  if (!isSyncConfigured()) throw new Error('Chưa cấu hình đồng bộ GitHub.');
  if (!navigator.onLine) throw new Error('Đang ngoại tuyến — cần kết nối mạng để tải cuốn sách này về máy.');
  const cfg = getSyncConfig();

  let sha = meta.epubSha || null;
  let blob = null;

  // Ưu tiên tải qua Git Blobs API (hỗ trợ cả file > 1 MB và trả về dữ liệu nhị phân trực tiếp)
  if (!sha) {
    sha = await findBookShaInDir(meta.id, cfg);
  }
  if (sha) {
    const res = await ghRequest(`/git/blobs/${sha}`, {
      accept: 'application/vnd.github.raw+json',
      cfg,
    });
    if (res.ok) {
      blob = await res.blob();
    }
  }

  // Dự phòng qua Contents API raw
  if (!blob) {
    const res = await ghRequest(`/contents/books/${encodeURIComponent(meta.id)}.epub`, {
      accept: 'application/vnd.github.raw+json',
      cfg,
    });
    if (!res.ok) throw new Error(friendlyGhError(res.status));
    blob = await res.blob();
  }

  const epubBlob = new Blob([blob], { type: 'application/epub+zip' });
  await db.put('files', { id: meta.id, blob: epubBlob });
  if (sha && meta.epubSha !== sha) {
    meta.epubSha = sha;
    await db.put('books', meta);
  }
  return epubBlob;
}

// ---------- Gom & Gộp dữ liệu (Offline-first Last-Write-Wins) ----------
function readLocalProgress(bookId) {
  try {
    const raw = localStorage.getItem('er.progress.' + bookId);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalProgress(bookId, p) {
  localStorage.setItem('er.progress.' + bookId, JSON.stringify({
    ch: p.ch || 0,
    pos: p.pos || 0,
    updated: p.updated || Date.now(),
  }));
}

async function gatherLocalState() {
  const words = await db.all('words');
  const books = await db.all('books');
  const highlightsList = await db.all('highlights');
  const notes = await db.all('notes');
  const textBooks = {};
  const progress = {};
  const bookMetas = [];

  for (const b of books) {
    const p = readLocalProgress(b.id);
    if (p) progress[b.id] = { ch: p.ch || 0, pos: p.pos || 0, updated: p.updated || b.lastOpened || 0, title: b.title };
    // Không đưa cover Blob vào JSON; chỉ giữ thông tin metadata nhẹ
    const { cover, ...rest } = b;
    bookMetas.push(rest);
    if (b.type === 'text') {
      const f = await db.get('files', b.id);
      if (f?.text) textBooks[b.id] = f.text;
    }
  }

  return {
    app: 'EnglishReader',
    version: SYNC_VERSION,
    updatedAt: Date.now(),
    settings: loadSettings(),
    stats: loadStats(),
    words,
    highlights: highlightsList,
    notes,
    books: bookMetas,
    textBooks,
    progress,
    tombstones: loadTombstones(),
  };
}

async function mergeAndApply(local, remote, cfg) {
  const tomb = mergeTombstones(local.tombstones, remote?.tombstones);

  // 1. Gộp từ vựng (words)
  const wordMap = new Map();
  for (const w of local.words || []) if (w?.key) wordMap.set(w.key, w);
  for (const w of remote?.words || []) {
    if (!w?.key) continue;
    const old = wordMap.get(w.key);
    if (!old || (w.updated || 0) >= (old.updated || 0)) wordMap.set(w.key, w);
  }
  const mergedWords = [];
  for (const [k, w] of wordMap) {
    const delAt = tomb.words[k] || 0;
    if (delAt > (w.updated || w.created || 0)) {
      if (saved.has(k)) {
        saved.delete(k);
        await db.del('words', k);
      }
      continue;
    }
    if (delAt) delete tomb.words[k];
    mergedWords.push(w);
  }
  await importWords(mergedWords);

  // 2. Gộp highlight & sổ tay (notes)
  const hlMap = new Map();
  for (const h of local.highlights || []) if (h?.id) hlMap.set(h.id, h);
  for (const h of remote?.highlights || []) {
    if (!h?.id) continue;
    const old = hlMap.get(h.id);
    if (!old || (h.updated || 0) >= (old.updated || 0)) hlMap.set(h.id, h);
  }
  const mergedHl = [];
  for (const [id, h] of hlMap) {
    const delAt = tomb.highlights[id] || 0;
    if (delAt > (h.updated || h.created || 0)) {
      if (highlights.has(id)) {
        highlights.delete(id);
        await db.del('highlights', id);
      }
      continue;
    }
    if (delAt) delete tomb.highlights[id];
    mergedHl.push(h);
  }

  const noteMap = new Map();
  for (const n of local.notes || []) if (n?.bookId) noteMap.set(n.bookId, n);
  for (const n of remote?.notes || []) {
    if (!n?.bookId) continue;
    const old = noteMap.get(n.bookId);
    if (!old || (n.updated || 0) >= (old.updated || 0)) noteMap.set(n.bookId, n);
  }
  const mergedNotes = [...noteMap.values()];
  await importHighlightsAndNotes(mergedHl, mergedNotes);

  // 3. Gộp cài đặt & thống kê thời gian đọc
  const localSet = local.settings || {};
  const remoteSet = remote?.settings || {};
  const mergedSettings = (remoteSet.updated || 0) > (localSet.updated || 0) ? remoteSet : localSet;
  if ((remoteSet.updated || 0) > (localSet.updated || 0)) {
    saveSettings(mergedSettings);
  }
  const mergedStats = {
    ...(local.stats || {}),
    readingSeconds: Math.max(local.stats?.readingSeconds || 0, remote?.stats?.readingSeconds || 0),
  };
  saveStats(mergedStats);

  // 4. Gộp danh sách sách & văn bản dán + tải EPUB mới lên GitHub
  const localBookMap = new Map();
  for (const b of await db.all('books')) localBookMap.set(b.id, b);

  const bookMap = new Map();
  for (const b of local.books || []) if (b?.id) bookMap.set(b.id, { ...b });
  for (const b of remote?.books || []) {
    if (!b?.id) continue;
    const old = bookMap.get(b.id);
    if (!old) {
      bookMap.set(b.id, { ...b });
    } else {
      bookMap.set(b.id, {
        ...old,
        ...b,
        lastOpened: Math.max(old.lastOpened || 0, b.lastOpened || 0),
        epubSha: old.epubSha || b.epubSha || null,
        epubSynced: Boolean(old.epubSynced || b.epubSynced),
      });
    }
  }

  const mergedTextBooks = { ...(remote?.textBooks || {}), ...(local.textBooks || {}) };
  const mergedBooks = [];
  const warnings = [];

  for (const [id, b] of bookMap) {
    const delAt = tomb.books[id] || 0;
    const bookTs = Math.max(b.added || 0, b.lastOpened || 0);
    if (delAt > bookTs) {
      // Sách đã bị xoá ở máy này hoặc máy kia
      if (localBookMap.has(id)) {
        await db.del('books', id);
        await db.del('files', id);
        localStorage.removeItem('er.progress.' + id);
      }
      if (b.type === 'epub' && (b.epubSynced || b.epubSha)) {
        await deleteEpubFromGitHub(id, b.epubSha, cfg);
      }
      delete mergedTextBooks[id];
      continue;
    }

    // Nếu là sách văn bản (text): đảm bảo lưu vào IndexedDB máy này
    if (b.type === 'text' && mergedTextBooks[id]) {
      const hasFile = await db.get('files', id);
      if (!hasFile) await db.put('files', { id, text: mergedTextBooks[id] });
    }

    // Nếu là sách EPUB có file trên máy này nhưng chưa lên GitHub -> tải lên
    if (b.type === 'epub' && !b.epubSynced) {
      const f = await db.get('files', id);
      if (f?.blob) {
        try {
          emitStatus({ state: 'syncing', message: `Đang tải lên sách “${b.title}”…` });
          const sha = await uploadEpubToGitHub(id, f.blob, b.title, cfg);
          b.epubSynced = true;
          if (sha) b.epubSha = sha;
        } catch (e) {
          warnings.push(e.message);
        }
      }
    }

    // Lưu metadata sách vào IndexedDB (giữ nguyên cover Blob cục bộ nếu có)
    const existingLocal = localBookMap.get(id);
    await db.put('books', { ...b, cover: existingLocal?.cover || null });
    mergedBooks.push(b);
  }

  // 5. Gộp tiến độ đọc theo dấu thời gian mới nhất
  const mergedProgress = {};
  const allProgIds = new Set([
    ...Object.keys(local.progress || {}),
    ...Object.keys(remote?.progress || {}),
  ]);
  for (const id of allProgIds) {
    if (tomb.books[id] && !bookMap.has(id)) continue;
    const lp = local.progress?.[id];
    const rp = remote?.progress?.[id];
    let pick = lp;
    if (!lp) pick = rp;
    else if (rp && (rp.updated || 0) > (lp.updated || 0)) pick = rp;
    if (pick) {
      mergedProgress[id] = pick;
      writeLocalProgress(id, pick);
    }
  }

  saveTombstones(tomb);

  return {
    payload: {
      app: 'EnglishReader',
      version: SYNC_VERSION,
      updatedAt: Date.now(),
      settings: mergedSettings,
      stats: mergedStats,
      words: mergedWords,
      highlights: mergedHl,
      notes: mergedNotes,
      books: mergedBooks,
      textBooks: mergedTextBooks,
      progress: mergedProgress,
      tombstones: tomb,
    },
    warnings,
  };
}

// ---------- Chạy đồng bộ & lên lịch tự động ----------
export async function syncNow({ silent = false, onDataUpdated = null } = {}) {
  if (!isSyncConfigured()) {
    if (!silent) throw new Error('Chưa cấu hình đồng bộ GitHub trong ⚙ Cài đặt.');
    return null;
  }
  if (!navigator.onLine) {
    emitStatus({ state: 'offline', message: 'Ngoại tuyến' });
    if (!silent) throw new Error('Đang ngoại tuyến — app sẽ tự đồng bộ khi có mạng lại.');
    return null;
  }
  if (syncing) return null;

  syncing = true;
  dirty = false;
  clearTimeout(syncTimer);
  const cfg = getSyncConfig();
  emitStatus({ state: 'syncing', message: 'Đang đồng bộ…' });

  try {
    let attempts = 0;
    let warnings = [];
    while (attempts < 2) {
      attempts++;
      const remote = await fetchRemoteState(cfg);
      const local = await gatherLocalState();
      const merged = await mergeAndApply(local, remote.data, cfg);
      warnings = merged.warnings;
      const res = await pushRemoteState(merged.payload, remote.sha, cfg);
      if (!res.conflict) break;
      if (attempts >= 2) throw new Error('Xung đột đồng bộ liên tiếp, vui lòng thử lại.');
    }

    const now = Date.now();
    setLastSyncTime(now);
    emitStatus({
      state: warnings.length ? 'warn' : 'ok',
      message: warnings.length ? warnings[0] : 'Đã đồng bộ',
      lastAt: now,
    });
    if (onDataUpdated) await onDataUpdated();
    return { ok: true, warnings, syncedAt: now };
  } catch (e) {
    console.error('Sync error:', e);
    emitStatus({ state: 'error', message: e.message || 'Lỗi đồng bộ' });
    if (!silent) throw e;
    return null;
  } finally {
    syncing = false;
    if (dirty && getSyncConfig().autoSync && navigator.onLine) {
      scheduleSync(3000, onDataUpdated);
    }
  }
}

export function scheduleSync(delayMs = 3500, onDataUpdated = null) {
  dirty = true;
  if (!isSyncConfigured() || !getSyncConfig().autoSync) return;
  if (!navigator.onLine) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncNow({ silent: true, onDataUpdated });
  }, delayMs);
}

export function hasPendingSync() {
  return dirty;
}
