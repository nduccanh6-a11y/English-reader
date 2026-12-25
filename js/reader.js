// Phần đọc sách: hiển thị chương, tách từ, popup tra từ, dịch câu, tô màu từ đã lưu,
// highlight 4 màu + ghi chú/#tag và nút AI giải thích đoạn khó.
import { explainPassage } from './ai.js';
import { findPhrasesAt, getEntry, has, lookupKeys, lookupPhrase, shortMeaning } from './dict.js';
import {
  HL_COLORS, highlights, getHighlightsForChapter,
  createHighlight, updateHighlight, deleteHighlight, formatTags, onNotesChange,
} from './highlights.js';
import { normalize } from './lemma.js';
import { translate } from './translate.js';
import { saved, statusOf, learningRecord, saveWord, setStatus, removeWord, onWordsChange } from './words.js';

const WORD_RE = /[A-Za-z\u00C0-\u024F]+(?:['’][A-Za-z\u00C0-\u024F]+)*(?:-[A-Za-z\u00C0-\u024F]+(?:['’][A-Za-z\u00C0-\u024F]+)*)*/g;
const BLOCK_SEL = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,td,th,figcaption,pre,div,article';
const ALLOWED = new Set(['p', 'div', 'section', 'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li',
  'em', 'i', 'strong', 'b', 'u', 's', 'sup', 'sub', 'small', 'cite', 'q', 'pre', 'code', 'table', 'thead', 'tbody', 'tfoot',
  'tr', 'td', 'th', 'caption', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'center', 'aside']);
const DROP = new Set(['script', 'style', 'head', 'title', 'link', 'meta', 'iframe', 'object', 'embed', 'noscript', 'svg',
  'math', 'video', 'audio', 'form', 'input', 'button', 'select', 'textarea', 'template']);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Format nhẹ kết quả AI (đậm **text**, xuống dòng) an toàn XSS. */
export function formatAiText(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br>');
}

// ---------- Làm sạch HTML của chương EPUB ----------
function clean(src) {
  const out = document.createDocumentFragment();
  for (const n of src.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) { out.append(n.nodeValue); continue; }
    if (n.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = n.localName.toLowerCase();
    if (DROP.has(tag)) continue;
    if (tag === 'img') {
      const img = document.createElement('img');
      img.src = n.getAttribute('src') || '';
      img.alt = n.getAttribute('alt') || '';
      img.loading = 'lazy';
      out.append(img);
      continue;
    }
    if (tag === 'br' || tag === 'hr') { out.append(document.createElement(tag)); continue; }
    const kids = clean(n);
    if (ALLOWED.has(tag)) {
      const el = document.createElement(tag === 'center' ? 'div' : tag);
      if (tag === 'td' || tag === 'th') {
        for (const a of ['colspan', 'rowspan']) if (n.getAttribute(a)) el.setAttribute(a, n.getAttribute(a));
      }
      el.append(kids);
      out.append(el);
    } else {
      out.append(kids);
    }
  }
  return out;
}

// ---------- Văn bản dán: chia đoạn, chia chương ----------
export function splitText(text, fallbackTitle) {
  text = text.replace(/\r\n?/g, '\n').trim();
  const hasBlank = /\n\s*\n/.test(text);
  const paras = (hasBlank ? text.split(/\n\s*\n/) : text.split('\n'))
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const isHeading = (p) => p.length < 80 && /^(chapter|part|book|prologue|epilogue)\b/i.test(p);
  const chapters = [];
  let cur = null, words = 0;
  const start = (title) => { cur = { title, paras: [] }; chapters.push(cur); words = 0; };
  for (const p of paras) {
    if (isHeading(p)) { start(p); cur.paras.push({ h: true, t: p }); continue; }
    if (!cur || words > 4000) start(cur ? `${fallbackTitle} (${chapters.length + 1})` : fallbackTitle);
    cur.paras.push({ t: p });
    words += p.split(/\s+/).length;
  }
  if (!chapters.length) start(fallbackTitle);
  return chapters;
}

function textChapterDom(ch) {
  const frag = document.createDocumentFragment();
  for (const p of ch.paras) {
    const el = document.createElement(p.h ? 'h2' : 'p');
    el.textContent = p.t;
    frag.append(el);
  }
  return frag;
}

// ---------- Tách từ ----------
function makeWordSpan(word, keys) {
  const span = document.createElement('span');
  span.className = 'w';
  span.textContent = word;
  span.dataset.k = keys.length ? keys.join('|') : normalize(word);
  return span;
}

function tokenize(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    if (!/[A-Za-z]/.test(text)) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(WORD_RE)) {
      if (m.index > last) frag.append(text.slice(last, m.index));
      const raw = m[0];
      const keys = lookupKeys(raw);
      if (raw.includes('-') && !keys.length) {
        // Từ ghép gạch nối không có trong từ điển → tách từng mảnh để vẫn bấm tra từng phần được
        const parts = raw.split('-');
        parts.forEach((p, idx) => {
          if (idx > 0) frag.append('-');
          frag.append(makeWordSpan(p, lookupKeys(p)));
        });
      } else {
        frag.append(makeWordSpan(raw, keys));
      }
      last = m.index + raw.length;
    }
    if (last < text.length) frag.append(text.slice(last));
    node.replaceWith(frag);
  }
}

const tokenKeys = (el) => (el.dataset.k || '').split('|').filter(Boolean);
function tokenText(el) {
  const r = el.querySelector('ruby');
  return r ? r.firstChild.nodeValue : el.textContent;
}

function refreshToken(el) {
  const rec = learningRecord(tokenKeys(el));
  const ruby = el.querySelector('ruby');
  if (!rec) {
    if (ruby) el.textContent = tokenText(el);
    el.classList.remove('saved');
    return;
  }
  el.classList.add('saved');
  const gloss = rec.meaning || '';
  if (ruby) { ruby.querySelector('rt').textContent = gloss; return; }
  const text = tokenText(el);
  el.textContent = '';
  const r = document.createElement('ruby');
  const rt = document.createElement('rt');
  r.append(text);
  rt.textContent = gloss;
  r.append(rt);
  el.append(r);
}

function textWithoutGloss(node) {
  const div = document.createElement('div');
  div.append(node);
  div.querySelectorAll('rt').forEach((rt) => rt.remove());
  return div.textContent;
}

function plainTextOfElement(el) {
  let out = '';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest('rt') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  while (walker.nextNode()) out += walker.currentNode.nodeValue;
  return out.replace(/\s+/g, ' ').trim();
}

// ---------- Tách câu ----------
function sentenceAround(span, root) {
  const block = span.closest(BLOCK_SEL) || root;
  let text = '', offset = -1;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest('rt') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (offset < 0 && span.contains(n)) offset = text.length;
    text += n.nodeValue;
  }
  if (offset < 0) offset = 0;
  const bounds = [0];
  const re = /[.!?…]+["'”’)\]]*\s+/g;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 6), m.index + 1);
    if (/\b(Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|Mt|vs)\.$/.test(before) || /(^|\s)[A-Z]\.$/.test(before)) continue;
    bounds.push(m.index + m[0].length);
  }
  bounds.push(text.length);
  let start = 0, end = text.length;
  for (const b of bounds) {
    if (b <= offset) start = b;
    else { end = b; break; }
  }
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

const CLAUSE_BREAK_RE = /[.,;:!?()\[\]"“”«»—–\n]/;

/** Gom các từ lân cận trong cùng mệnh đề quanh `span` (tối đa 5 từ mỗi phía) để tự nhận diện cụm từ. */
function clauseAround(span, root) {
  const block = span.closest(BLOCK_SEL) || root;
  const all = Array.from(block.querySelectorAll('.w'));
  const pos = all.indexOf(span);
  if (pos < 0) return { spans: [span], index: 0 };
  const range = document.createRange();
  const sameClause = (a, b) => {
    range.setStartAfter(a);
    range.setEndBefore(b);
    return !CLAUSE_BREAK_RE.test(range.toString());
  };
  let start = pos;
  while (start > Math.max(0, pos - 5) && sameClause(all[start - 1], all[start])) start--;
  let end = pos;
  while (end < Math.min(all.length - 1, pos + 5) && sameClause(all[end], all[end + 1])) end++;
  return { spans: all.slice(start, end + 1), index: pos - start };
}

// ---------- Phát âm ----------
let enVoice = null;
function pickVoice() {
  const voices = speechSynthesis.getVoices();
  enVoice = voices.find((v) => v.lang === 'en-US' && /natural|online|google/i.test(v.name))
    || voices.find((v) => v.lang === 'en-US') || voices.find((v) => v.lang.startsWith('en')) || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
}
export function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  if (enVoice) u.voice = enVoice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

// =====================================================================
export class Reader {
  constructor({ article, popup, onToast, onOpenSettings }) {
    this.el = article;
    this.popup = popup;
    this.toast = onToast || (() => {});
    this.onOpenSettings = onOpenSettings || (() => {});
    this.blobUrls = [];
    this.ctx = null;
    this.book = null;
    this.ch = 0;
    this.chTitle = '';

    this.el.addEventListener('click', (e) => this._onClick(e));
    popup.addEventListener('click', (e) => this._onPopupClick(e));
    document.addEventListener('click', (e) => {
      if (this.popup.hidden) return;
      if (this.popup.contains(e.target) || e.target.closest?.('.w')) return;
      this.closePopup();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closePopup(); });
    window.addEventListener('resize', () => this._place());

    // Bôi đen cụm từ / đoạn văn
    let selTimer = null, mouseDown = false;
    document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') mouseDown = true; });
    document.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'mouse') return;
      mouseDown = false;
      clearTimeout(selTimer);
      selTimer = setTimeout(() => this._checkSelection(), 30);
    });
    document.addEventListener('selectionchange', () => {
      clearTimeout(selTimer);
      if (!mouseDown) selTimer = setTimeout(() => this._checkSelection(), 500);
    });

    onWordsChange((key) => this._refreshKey(key));
    onNotesChange((kind) => {
      if (kind === 'highlight' || kind === 'all') this.applyHighlights();
    });
  }

  // ---------- Hiển thị chương ----------
  async renderChapter({ epub, textChapter, index, title }) {
    this.closePopup();
    this.ch = index;
    this.chTitle = title || `Phần ${index + 1}`;
    for (const u of this.blobUrls) URL.revokeObjectURL(u);
    this.blobUrls = [];
    let frag;
    if (epub) frag = clean(await epub.chapterBody(index, this.blobUrls));
    else frag = textChapterDom(textChapter);
    const holder = document.createElement('div');
    holder.append(frag);
    tokenize(holder);
    for (const el of holder.querySelectorAll('.w')) {
      if (learningRecord(tokenKeys(el))) refreshToken(el);
    }
    this.el.replaceChildren(...holder.childNodes);
    this.applyHighlights();
  }

  setGloss(on) { this.el.classList.toggle('show-gloss', on); }

  // ---------- Tô màu Highlight trên văn bản (không phá vỡ .w hay <ruby>) ----------
  _clearHighlightDom() {
    for (const gap of this.el.querySelectorAll('.hl-gap')) {
      gap.replaceWith(...gap.childNodes);
    }
    this.el.normalize();
    for (const w of this.el.querySelectorAll('.w.hl')) {
      w.classList.remove('hl', 'hl-yellow', 'hl-blue', 'hl-green', 'hl-pink');
      delete w.dataset.hl;
    }
  }

  applyHighlights() {
    if (!this.book) return;
    this._clearHighlightDom();
    const list = getHighlightsForChapter(this.book.id, this.ch);
    if (!list.length) return;

    for (const hl of list) {
      this._paintSingleHighlight(hl);
    }
  }

  _paintSingleHighlight(hl) {
    // Xây bản đồ văn bản chuẩn hoá khoảng trắng (bỏ qua <rt>)
    const nodes = [];
    let flat = '';
    let prevSpace = false;
    const walker = document.createTreeWalker(this.el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest('rt') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const raw = node.nodeValue;
      const start = flat.length;
      let chunk = '';
      for (let i = 0; i < raw.length; i++) {
        const isWs = /\s/.test(raw[i]);
        if (isWs) {
          if (!prevSpace && flat.length + chunk.length > 0) { chunk += ' '; prevSpace = true; }
        } else {
          chunk += raw[i];
          prevSpace = false;
        }
      }
      flat += chunk;
      const end = flat.length;
      if (end > start) nodes.push({ node, start, end });
    }

    const needle = hl.text.replace(/\s+/g, ' ').trim();
    if (!needle) return;
    let idx = flat.indexOf(needle);
    if (idx < 0) idx = flat.toLowerCase().indexOf(needle.toLowerCase());
    if (idx < 0) return;
    const endIdx = idx + needle.length;

    const matched = nodes.filter((n) => n.end > idx && n.start < endIdx);
    const cls = `hl-${hl.color || 'yellow'}`;
    for (let i = 0; i < matched.length; i++) {
      const { node } = matched[i];
      const w = node.parentElement.closest('.w');
      if (w) {
        w.classList.remove('hl-yellow', 'hl-blue', 'hl-green', 'hl-pink');
        w.classList.add('hl', cls);
        w.dataset.hl = hl.id;
      } else if (i > 0 && i < matched.length - 1 && node.parentElement) {
        // Khoảng trắng / dấu câu nằm giữa các từ được highlight
        const span = document.createElement('span');
        span.className = `hl-gap ${cls}`;
        span.dataset.hl = hl.id;
        node.replaceWith(span);
        span.append(node);
      }
    }
  }

  scrollToHighlight(id) {
    const el = this.el.querySelector(`[data-hl="${CSS.escape(id)}"]`);
    if (!el) return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const all = this.el.querySelectorAll(`[data-hl="${CSS.escape(id)}"]`);
    all.forEach((n) => n.classList.add('hl-flash'));
    setTimeout(() => all.forEach((n) => n.classList.remove('hl-flash')), 1600);
    return true;
  }

  /** Lấy văn bản chương hiện tại tính ĐẾN ĐÚNG VỊ TRÍ CUỘN (không spoiler phần sau). */
  getTextUpToScroll() {
    const cutoff = window.innerHeight * 0.85;
    const blocks = this.el.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote');
    const parts = [];
    for (const b of blocks) {
      const r = b.getBoundingClientRect();
      if (r.top <= cutoff) {
        const t = plainTextOfElement(b);
        if (t) parts.push(t);
      } else {
        break;
      }
    }
    if (!parts.length) {
      return plainTextOfElement(this.el).slice(0, 1500);
    }
    return parts.join('\n');
  }

  /** Lấy toàn bộ văn bản thuần của chương hiện tại (bỏ <rt>). */
  getFullChapterText() {
    return plainTextOfElement(this.el);
  }

  _refreshKey(key) {
    if (key === '*') {
      for (const el of this.el.querySelectorAll('.w')) refreshToken(el);
    } else {
      for (const el of this.el.querySelectorAll('.w')) {
        if (tokenKeys(el).includes(key)) refreshToken(el);
      }
    }
    if (this.ctx) this._renderPopup();
  }

  // ---------- Sự kiện ----------
  _onClick(e) {
    const span = e.target.closest('.w');
    if (!span) return;
    const sel = getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim() !== tokenText(span)) return;
    e.stopPropagation();
    this.openWord(span);
  }

  _checkSelection() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!this.el.contains(range.commonAncestorContainer)) return;
    const text = textWithoutGloss(range.cloneContents()).replace(/\s+/g, ' ').trim();
    if (text.length < 2) return;
    if (this.ctx && this.ctx.type === 'phrase' && this.ctx.text === text) return;
    if (!/\s/.test(text)) {
      const node = range.startContainer;
      const span = (node.nodeType === 1 ? node : node.parentElement).closest('.w');
      if (span && (!text.includes('-') || tokenText(span) === text)) {
        if (this.ctx?.span !== span) this.openWord(span);
        return;
      }
    }
    const anchorEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const block = anchorEl?.closest(BLOCK_SEL);
    const context = block ? plainTextOfElement(block) : text;
    this.openPhrase(text, range.cloneRange(), context);
  }

  // ---------- Popup ----------
  openWord(span) {
    this._clearActive();
    span.classList.add('active');
    const word = tokenText(span);
    const keys = tokenKeys(span).filter((k) => has(k));
    const hlId = span.dataset.hl || null;
    // Tự động phát hiện cụm động từ / cụm từ chứa từ vừa bấm trong cùng mệnh đề
    const clause = clauseAround(span, this.el);
    const detected = findPhrasesAt(clause.spans.map(tokenText), clause.index);
    if (detected.length) {
      for (const idx of detected[0].indices) {
        const s = clause.spans[idx];
        if (s && s !== span) s.classList.add('active-phrase');
      }
    }
    this.ctx = {
      type: 'word', span, word, keys, hlId,
      phrases: detected.map((d) => d.key),
      fallbackKey: normalize(word),
      sentence: sentenceAround(span, this.el),
      expanded: false, wordTrans: null, sentTrans: null,
    };
    this._renderPopup();
    if (!keys.length && !detected.length) this._translateWord();
  }

  openPhrase(text, range, context = '') {
    this._clearActive();
    const key = lookupPhrase(text);
    // Nếu đoạn này khớp sẵn 1 highlight trong chương thì mở sẵn nó
    const existing = this.book
      ? getHighlightsForChapter(this.book.id, this.ch).find((h) => h.text === text)
      : null;
    this.ctx = {
      type: 'phrase', text, range, context,
      keys: key ? [key] : [], fallbackKey: normalize(text),
      hlId: existing?.id || null,
      hlEditing: Boolean(existing),
      expanded: false, wordTrans: null, sentTrans: null, aiExplain: null,
    };
    this._renderPopup();
    this._translate('wordTrans', text);
  }

  openHighlightEditor(hlId, anchorEl) {
    const hl = highlights.get(hlId);
    if (!hl) return;
    this._clearActive();
    const span = anchorEl || this.el.querySelector(`[data-hl="${CSS.escape(hlId)}"]`);
    this.ctx = {
      type: 'hl', hlId, span, text: hl.text,
      aiExplain: null,
    };
    this._renderPopup();
  }

  closePopup() {
    this.popup.hidden = true;
    this.ctx = null;
    this._clearActive();
  }

  _clearActive() {
    this.el.querySelectorAll('.w.active, .w.active-phrase').forEach((el) => el.classList.remove('active', 'active-phrase'));
  }

  async _translateWord() {
    await this._translate('wordTrans', this.ctx.word);
  }

  async _translate(field, text) {
    const ctx = this.ctx;
    ctx[field] = { loading: true, src: text };
    this._renderPopup();
    try {
      const r = await translate(text);
      if (this.ctx !== ctx) return;
      ctx[field] = { src: text, text: r.text, via: r.via };
    } catch (err) {
      if (this.ctx !== ctx) return;
      ctx[field] = { src: text, error: err.message };
    }
    this._renderPopup();
  }

  async _runAiExplain() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.aiExplain = { loading: true };
    this._renderPopup();
    try {
      const text = await explainPassage({
        text: ctx.text,
        context: ctx.context || '',
        bookTitle: this.book?.title || '',
      });
      if (this.ctx !== ctx) return;
      ctx.aiExplain = { text };
    } catch (err) {
      if (this.ctx !== ctx) return;
      ctx.aiExplain = { error: err.message };
    }
    this._renderPopup();
  }

  _saveControls(key) {
    const st = statusOf(key);
    const k = esc(key);
    if (st === 'learning') {
      return `<span class="pp-status">★ Đang học</span>
        <button class="btn small" data-act="known" data-key="${k}" title="Đánh dấu đã thuộc">✓ Thuộc</button>
        <button class="btn small" data-act="remove" data-key="${k}" title="Bỏ lưu">✕</button>`;
    }
    if (st === 'known') {
      return `<span class="pp-status">✓ Đã thuộc</span>
        <button class="btn small" data-act="relearn" data-key="${k}">↺ Học lại</button>`;
    }
    return `<button class="btn small primary" data-act="save" data-key="${k}">☆ Lưu</button>`;
  }

  _entryHtml(key, label, extraClass = '') {
    const e = getEntry(key);
    const maxG = this.ctx.expanded ? 9 : 3;
    const maxM = this.ctx.expanded ? 9 : 3;
    let more = false;
    let body = '';
    e.groups.forEach((g, gi) => {
      if (gi >= maxG) { more = true; return; }
      if (g.means.length > maxM) more = true;
      body += `<div class="pp-pos">${esc(g.pos)}</div>`;
      if (g.means.length) body += `<ol class="pp-means">${g.means.slice(0, maxM).map((m) => `<li>${esc(m)}</li>`).join('')}</ol>`;
    });
    return `<div class="pp-sec${extraClass ? ' ' + extraClass : ''}">
      ${label ? `<div class="pp-label">${esc(label)}</div>` : ''}
      <div class="pp-head">
        <span class="pp-word">${esc(e.word)}</span>
        ${e.ipa ? `<span class="pp-ipa">/${esc(e.ipa)}/</span>` : ''}
        <button class="pp-speak" data-act="speak" data-text="${esc(e.word)}" title="Nghe phát âm">🔊</button>
        <span class="pp-save">${this._saveControls(key)}</span>
      </div>
      ${body}
      ${more ? '<button class="pp-more" data-act="more">Xem thêm nghĩa ▾</button>' : ''}
    </div>`;
  }

  _transHtml(t, showSrc) {
    if (!t) return '';
    if (t.loading) return `<div class="pp-trans"><div class="pp-loading">Đang dịch…</div></div>`;
    if (t.error) return `<div class="pp-trans"><div class="pp-none">${esc(t.error)}</div></div>`;
    return `<div class="pp-trans">
      ${showSrc ? `<div class="src">${esc(t.src)}</div>` : ''}
      <div class="dst">${esc(t.text)}</div>
      <div class="via">Dịch bởi ${esc(t.via)}</div>
    </div>`;
  }

  _hlControlsHtml(hl, showEditor) {
    const curColor = hl?.color || '';
    const dots = Object.values(HL_COLORS).map((c) => `
      <button type="button" class="hl-btn hl-swatch-${c.id} ${curColor === c.id ? 'active' : ''}"
        data-act="hl-color" data-color="${c.id}" title="${esc(c.label)}">
        <span>${c.dot}</span><small>${esc(c.label.split(' ')[0])}</small>
      </button>`).join('');

    let editor = '';
    if (showEditor && hl) {
      editor = `<div class="hl-editor">
        <textarea id="pp-hl-note" rows="2" placeholder="Ghi chú suy nghĩ riêng của bạn…">${esc(hl.note || '')}</textarea>
        <input id="pp-hl-tags" type="text" placeholder="Gắn thẻ: #tâm_lý #áp_dụng" value="${esc(formatTags(hl.tags))}">
        <div class="pp-actions" style="margin-top:6px">
          <button class="btn small primary" data-act="hl-save-note">💾 Lưu ghi chú</button>
          <button class="btn small" data-act="hl-del">🗑 Xoá highlight</button>
        </div>
      </div>`;
    }
    return `<div class="pp-sec">
      <div class="pp-label">Highlight & Ghi chú</div>
      <div class="hl-bar">${dots}</div>
      ${editor}
    </div>`;
  }

  _aiHtml(ai) {
    if (!ai) return '';
    if (ai.loading) return `<div class="pp-ai"><div class="pp-loading">✨ Gemini đang phân tích đoạn văn…</div></div>`;
    if (ai.error) {
      const needKey = ai.error.includes('API key');
      return `<div class="pp-ai"><div class="pp-none">${esc(ai.error)}</div>
        ${needKey ? '<button class="btn small" data-act="open-settings" style="margin-top:6px">⚙ Mở Cài đặt nhập key</button>' : ''}
      </div>`;
    }
    return `<div class="pp-ai">
      <div class="pp-label">✨ Giải thích sâu (Gemini)</div>
      <div class="pp-ai-body">${formatAiText(ai.text)}</div>
    </div>`;
  }

  _renderPopup() {
    const c = this.ctx;
    if (!c) return;
    let html = '';

    if (c.type === 'word') {
      if (c.hlId && highlights.has(c.hlId)) {
        const hl = highlights.get(c.hlId);
        const col = HL_COLORS[hl.color] || HL_COLORS.yellow;
        html += `<div class="pp-hl-banner">
          <span>${col.dot} <strong>${esc(col.label)}</strong>${hl.note ? ': ' + esc(hl.note.slice(0, 40)) : ''}</span>
          <button class="btn small" data-act="open-hl" data-hl="${esc(hl.id)}">✎ Ghi chú</button>
        </div>`;
      }
      if (c.phrases?.length) {
        c.phrases.forEach((pk, i) => {
          html += this._entryHtml(pk, i === 0 ? '📌 Cụm từ trong câu' : 'Cụm từ liên quan', 'pp-phrase');
        });
      }
      if (c.keys.length) {
        c.keys.slice(0, 2).forEach((k, i) => {
          const isOther = k !== normalize(c.word);
          html += this._entryHtml(k, i === 0 ? (isOther ? `${c.word} → dạng gốc` : '') : 'Dạng gốc / liên quan');
        });
      } else {
        html += `<div class="pp-sec"><div class="pp-head">
          <span class="pp-word">${esc(c.word)}</span>
          <button class="pp-speak" data-act="speak" data-text="${esc(c.word)}">🔊</button>
          <span class="pp-save">${this._saveControls(c.fallbackKey)}</span></div>
          <div class="pp-none">Không có trong từ điển offline.</div>
          ${this._transHtml(c.wordTrans, false)}</div>`;
      }
      html += `<div class="pp-actions">
        <button class="btn small" data-act="sentence">🌐 Dịch cả câu</button>
        <button class="btn small" data-act="speak-sentence">🔊 Nghe câu</button></div>`;
      html += this._transHtml(c.sentTrans, true);
    } else if (c.type === 'phrase') {
      const hl = c.hlId ? highlights.get(c.hlId) : null;
      html += `<div class="pp-sec"><div class="pp-label">Đoạn đã chọn</div><div class="pp-head">
        <span class="pp-word" style="font-size:1.02rem">${esc(c.text.length > 130 ? c.text.slice(0, 127) + '…' : c.text)}</span>
        <button class="pp-speak" data-act="speak" data-text="${esc(c.text)}">🔊</button>
        ${c.text.split(' ').length <= 6 && !c.keys.length ? `<span class="pp-save">${this._saveControls(c.fallbackKey)}</span>` : ''}
      </div>${this._transHtml(c.wordTrans, false)}
      <div class="pp-actions">
        <button class="btn small" data-act="ai-explain">✨ AI giải thích đoạn này</button>
      </div>
      ${this._aiHtml(c.aiExplain)}
      </div>`;
      html += this._hlControlsHtml(hl, c.hlEditing || Boolean(hl));
      if (c.keys.length) html += this._entryHtml(c.keys[0], 'Trong từ điển');
    } else if (c.type === 'hl') {
      const hl = highlights.get(c.hlId);
      if (!hl) { this.closePopup(); return; }
      html += `<div class="pp-sec">
        <div class="pp-label">Đoạn đã đánh dấu</div>
        <div class="pp-quote">“${esc(hl.text.length > 180 ? hl.text.slice(0, 177) + '…' : hl.text)}”</div>
        <div class="pp-actions">
          <button class="btn small" data-act="speak" data-text="${esc(hl.text)}">🔊 Nghe</button>
          <button class="btn small" data-act="ai-explain">✨ AI giải thích</button>
        </div>
        ${this._aiHtml(c.aiExplain)}
      </div>`;
      html += this._hlControlsHtml(hl, true);
    }

    this.popup.innerHTML = html;
    this.popup.hidden = false;
    this._place();
  }

  _place() {
    const c = this.ctx;
    if (!c || this.popup.hidden) return;
    let rect;
    if (c.type === 'word' || c.type === 'hl') {
      rect = c.span ? c.span.getBoundingClientRect() : { left: window.innerWidth / 2, top: 80, bottom: 100, width: 0 };
    } else {
      const rects = c.range.getClientRects();
      rect = rects.length ? rects[rects.length - 1] : c.range.getBoundingClientRect();
    }
    const p = this.popup;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const pw = p.offsetWidth, ph = p.offsetHeight;
    let left = rect.left + rect.width / 2 - pw / 2;
    left = Math.max(8, Math.min(left, vw - pw - 8));
    let top = rect.bottom + 8;
    if (top + ph > vh - 8) {
      if (rect.top - ph - 8 >= 8) top = rect.top - ph - 8;
      else top = Math.max(8, vh - ph - 8);
    }
    p.style.left = left + window.scrollX + 'px';
    p.style.top = top + window.scrollY + 'px';
  }

  async _onPopupClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    e.stopPropagation();
    const c = this.ctx;
    const key = btn.dataset.key;
    switch (btn.dataset.act) {
      case 'speak': speak(btn.dataset.text); break;
      case 'speak-sentence': speak(c.sentence); break;
      case 'more': c.expanded = true; this._renderPopup(); break;
      case 'sentence': this._translate('sentTrans', c.sentence); break;
      case 'save': await this._save(key); break;
      case 'known': await setStatus(key, 'known'); this.toast('Đã đánh dấu thuộc: ' + key); break;
      case 'relearn': await setStatus(key, 'learning'); break;
      case 'remove': await removeWord(key); this.toast('Đã bỏ lưu: ' + key); break;
      case 'open-hl': this.openHighlightEditor(btn.dataset.hl, c.span); break;
      case 'ai-explain': this._runAiExplain(); break;
      case 'open-settings': this.closePopup(); this.onOpenSettings(); break;
      case 'hl-color': {
        const color = btn.dataset.color;
        if (c.hlId && highlights.has(c.hlId)) {
          await updateHighlight(c.hlId, { color });
        } else {
          const rec = await createHighlight({
            bookId: this.book?.id || '',
            bookTitle: this.book?.title || '',
            ch: this.ch,
            chTitle: this.chTitle,
            text: c.text,
            color,
          });
          c.hlId = rec.id;
          getSelection()?.removeAllRanges();
        }
        c.hlEditing = true;
        this._renderPopup();
        this.popup.querySelector('#pp-hl-note')?.focus();
        this.toast(`Đã đánh dấu (${HL_COLORS[color].label})`);
        break;
      }
      case 'hl-save-note': {
        if (!c.hlId) return;
        const note = this.popup.querySelector('#pp-hl-note')?.value || '';
        const tags = this.popup.querySelector('#pp-hl-tags')?.value || '';
        await updateHighlight(c.hlId, { note: note.trim(), tags });
        this.toast('Đã lưu ghi chú & thẻ');
        this.closePopup();
        break;
      }
      case 'hl-del': {
        if (!c.hlId) return;
        await deleteHighlight(c.hlId);
        this.toast('Đã xoá highlight');
        this.closePopup();
        break;
      }
    }
  }

  async _save(key) {
    const c = this.ctx;
    const entry = has(key) ? getEntry(key) : null;
    let meaning = shortMeaning(entry);
    if (!meaning && c.wordTrans?.text) meaning = c.wordTrans.text.slice(0, 22);
    const rec = {
      key,
      word: entry?.word || (c.type === 'word' ? c.word : c.text),
      ipa: entry?.ipa || '',
      meaning,
      context: c.type === 'word' ? c.sentence : c.text,
      bookId: this.book?.id || '',
      bookTitle: this.book?.title || '',
    };
    await saveWord(rec);
    this.toast(`Đã lưu “${rec.word}”${meaning ? ' – ' + meaning : ''}`);
  }
}

export { saved };
