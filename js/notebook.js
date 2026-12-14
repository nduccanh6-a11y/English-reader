// Tab Sổ tay (lọc theo sách / màu / #tag, xuất Markdown/TXT) và Nhắc lại ý hay hôm nay (Readwise-style).
import {
  HL_COLORS, highlights, bookNotes, allTags, formatTags,
  updateHighlight, deleteHighlight, getBookNote,
} from './highlights.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function slugify(s) {
  return (s || 'so-tay')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40) || 'so-tay';
}

function downloadText(filename, content, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Tạo nội dung Markdown hoặc TXT cho 1 cuốn sách (hoặc tất cả sách). */
export function buildNotebookExport({ bookId = 'all', bookTitle = '', format = 'md', list = null }) {
  const md = format === 'md';
  const items = list || [...highlights.values()].filter((h) => bookId === 'all' || h.bookId === bookId);

  // Gom danh sách bookIds có highlight hoặc có sổ tay
  const bookIds = new Set();
  if (bookId !== 'all') {
    bookIds.add(bookId);
  } else {
    for (const h of items) bookIds.add(h.bookId);
    for (const n of bookNotes.values()) {
      const hasContent = n.coreIdeas?.trim() || Object.values(n.chapters || {}).some((c) => c.summary?.trim());
      if (hasContent) bookIds.add(n.bookId);
    }
  }

  const lines = [];
  if (md) {
    lines.push(`# ${bookId === 'all' ? 'Sổ tay đọc sách – English Reader' : (bookTitle || getBookNote(bookId).bookTitle || 'Sổ tay sách')}`);
    lines.push(`*Xuất ngày ${new Date().toLocaleDateString('vi-VN')}*`, '');
  } else {
    lines.push((bookId === 'all' ? 'SỔ TAY ĐỌC SÁCH – ENGLISH READER' : (bookTitle || getBookNote(bookId).bookTitle || 'SỔ TAY SÁCH')).toUpperCase());
    lines.push(`Xuất ngày ${new Date().toLocaleDateString('vi-VN')}`, '========================================', '');
  }

  for (const bid of bookIds) {
    const note = getBookNote(bid, bookTitle);
    const bHighlights = items.filter((h) => h.bookId === bid).sort((a, b) => (a.ch - b.ch) || (a.created - b.created));
    const title = note.bookTitle || bHighlights[0]?.bookTitle || bookTitle || 'Sách chưa đặt tên';

    if (bookId === 'all') {
      lines.push(md ? `## 📖 ${title}` : `\n=== ${title} ===`, '');
    }

    if (note.coreIdeas?.trim()) {
      lines.push(md ? '### ⭐ Ý cốt lõi của sách' : '★ Ý CỐT LÕI CỦA SÁCH:');
      lines.push(note.coreIdeas.trim(), '');
    }

    // Gom theo chương
    const chKeys = new Set();
    for (const k of Object.keys(note.chapters || {})) {
      if (note.chapters[k]?.summary?.trim()) chKeys.add(Number(k));
    }
    for (const h of bHighlights) chKeys.add(h.ch || 0);
    const sortedCh = [...chKeys].sort((a, b) => a - b);

    for (const ch of sortedCh) {
      const chNote = note.chapters?.[String(ch)];
      const chHls = bHighlights.filter((h) => (h.ch || 0) === ch);
      const chTitle = chNote?.title || chHls[0]?.chTitle || `Phần ${ch + 1}`;

      lines.push(md ? `### ${chTitle}` : `--- ${chTitle} ---`);
      if (chNote?.summary?.trim()) {
        lines.push(md ? `**Tóm tắt của tôi:** ${chNote.summary.trim()}` : `Tóm tắt của tôi: ${chNote.summary.trim()}`, '');
      }
      for (const h of chHls) {
        const col = HL_COLORS[h.color] || HL_COLORS.yellow;
        if (md) {
          lines.push(`> ${h.text}`);
          const meta = [`${col.dot} *${col.label}*`];
          if (h.tags?.length) meta.push(formatTags(h.tags));
          lines.push(`- ${meta.join(' · ')}`);
          if (h.note) lines.push(`- **Ghi chú:** ${h.note}`);
          lines.push('');
        } else {
          lines.push(`"${h.text}"`);
          lines.push(`  [${col.label}]${h.tags?.length ? ' ' + formatTags(h.tags) : ''}`);
          if (h.note) lines.push(`  Ghi chú: ${h.note}`);
          lines.push('');
        }
      }
    }
  }

  return lines.join('\n').trim() + '\n';
}

export function exportBookNotebook({ bookId = 'all', bookTitle = '', format = 'md', list = null }) {
  const content = buildNotebookExport({ bookId, bookTitle, format, list });
  const date = new Date().toISOString().slice(0, 10);
  const base = bookId === 'all' ? 'english-reader-so-tay' : slugify(bookTitle || getBookNote(bookId).bookTitle);
  const ext = format === 'txt' ? 'txt' : 'md';
  const mime = format === 'txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8';
  downloadText(`${base}-${date}.${ext}`, content, mime);
}

// =====================================================================
// Tab Sổ tay
// =====================================================================
export class NotebookView {
  constructor({ searchEl, bookEl, colorEl, tagsEl, countEl, summaryEl, listEl, emptyEl, onToast, onOpenBookAt }) {
    this.searchEl = searchEl;
    this.bookEl = bookEl;
    this.colorEl = colorEl;
    this.tagsEl = tagsEl;
    this.countEl = countEl;
    this.summaryEl = summaryEl;
    this.listEl = listEl;
    this.emptyEl = emptyEl;
    this.toast = onToast || (() => {});
    this.onOpenBookAt = onOpenBookAt || (() => {});
    this.activeTag = '';

    this.searchEl.addEventListener('input', () => this.render());
    this.bookEl.addEventListener('change', () => this.render());
    this.colorEl.addEventListener('change', () => this.render());
    this.tagsEl.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-tag]');
      if (!chip) return;
      const t = chip.dataset.tag;
      this.activeTag = this.activeTag === t ? '' : t;
      this.render();
    });
    this.listEl.addEventListener('click', (e) => this._onListClick(e));
  }

  populateBooks(books) {
    const prev = this.bookEl.value;
    const map = new Map();
    for (const b of books) map.set(b.id, b.title);
    for (const h of highlights.values()) if (h.bookId && !map.has(h.bookId)) map.set(h.bookId, h.bookTitle || 'Sách đã xoá');
    for (const n of bookNotes.values()) if (n.bookId && !map.has(n.bookId)) map.set(n.bookId, n.bookTitle || 'Sách đã xoá');

    const opts = ['<option value="all">Tất cả sách</option>'];
    for (const [id, title] of map) {
      opts.push(`<option value="${esc(id)}">${esc(title)}</option>`);
    }
    this.bookEl.innerHTML = opts.join('');
    if ([...map.keys()].includes(prev)) this.bookEl.value = prev;
  }

  filteredHighlights() {
    const q = this.searchEl.value.trim().toLowerCase();
    const bid = this.bookEl.value || 'all';
    const col = this.colorEl.value || 'all';
    return [...highlights.values()]
      .filter((h) => {
        if (bid !== 'all' && h.bookId !== bid) return false;
        if (col !== 'all' && h.color !== col) return false;
        if (this.activeTag && !(h.tags || []).includes(this.activeTag)) return false;
        if (q) {
          const hay = `${h.text} ${h.note || ''} ${(h.tags || []).join(' ')} ${h.bookTitle || ''} ${h.chTitle || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
  }

  render() {
    // Render thanh #tag
    const tags = allTags();
    if (this.activeTag && !tags.some(([t]) => t === this.activeTag)) this.activeTag = '';
    this.tagsEl.hidden = tags.length === 0;
    this.tagsEl.innerHTML = tags.map(([t, c]) =>
      `<button type="button" class="tag-chip ${this.activeTag === t ? 'active' : ''}" data-tag="${esc(t)}">#${esc(t)} <span>${c}</span></button>`
    ).join('');

    // Hiện tóm tắt ý cốt lõi nếu đang lọc 1 sách (hoặc khi có sách có ý cốt lõi)
    const bid = this.bookEl.value || 'all';
    const summaries = [];
    if (bid !== 'all') {
      const n = getBookNote(bid);
      if (n.coreIdeas?.trim() || Object.values(n.chapters || {}).some((c) => c.summary?.trim())) {
        summaries.push(n);
      }
    } else if (!this.activeTag && !this.searchEl.value.trim() && (this.colorEl.value || 'all') === 'all') {
      for (const n of bookNotes.values()) {
        if (n.coreIdeas?.trim()) summaries.push(n);
      }
    }

    if (summaries.length) {
      this.summaryEl.hidden = false;
      this.summaryEl.innerHTML = summaries.map((n) => {
        const chSums = Object.entries(n.chapters || {})
          .filter(([, c]) => c.summary?.trim())
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .map(([, c]) => `<li><strong>${esc(c.title)}:</strong> ${esc(c.summary)}</li>`).join('');
        return `<div class="note-summary-card">
          <div class="nsc-title">⭐ Ý cốt lõi — ${esc(n.bookTitle || 'Sách')}</div>
          ${n.coreIdeas?.trim() ? `<div class="nsc-body">${esc(n.coreIdeas).replace(/\n/g, '<br>')}</div>` : ''}
          ${chSums ? `<details class="nsc-ch"><summary>Tóm tắt các chương</summary><ul>${chSums}</ul></details>` : ''}
        </div>`;
      }).join('');
    } else {
      this.summaryEl.hidden = true;
      this.summaryEl.innerHTML = '';
    }

    // Render danh sách highlight
    const list = this.filteredHighlights();
    this.countEl.textContent = `${list.length} đoạn đánh dấu`;
    this.emptyEl.hidden = list.length > 0 || summaries.length > 0;
    this.listEl.innerHTML = list.map((h) => {
      const col = HL_COLORS[h.color] || HL_COLORS.yellow;
      const tagsHtml = (h.tags || []).map((t) => `<span class="tag-mini">#${esc(t)}</span>`).join(' ');
      const weightBadge = h.weight >= 1.8 ? '<span class="badge known">📌 Ghim</span>' : h.weight < 0.6 ? '<span class="badge learn">🔕 Ít nhắc</span>' : '';
      return `<div class="hl-card hl-border-${esc(h.color)}" data-id="${esc(h.id)}">
        <div class="hl-card-top">
          <span class="hl-card-col">${col.dot} ${esc(col.label)}</span>
          ${weightBadge}
          <span class="vcard-actions">
            <button class="btn small" data-nact="jump" data-id="${esc(h.id)}" title="Mở đúng chỗ trong sách">📖 Mở</button>
            <button class="btn small" data-nact="edit" data-id="${esc(h.id)}">✎ Sửa</button>
            <button class="btn small" data-nact="del" data-id="${esc(h.id)}" title="Xoá">✕</button>
          </span>
        </div>
        <blockquote class="hl-card-quote">“${esc(h.text)}”</blockquote>
        ${h.note ? `<div class="hl-card-note">${esc(h.note).replace(/\n/g, '<br>')}</div>` : ''}
        <div class="hl-card-foot">
          <span>📖 ${esc(h.bookTitle || '')}${h.chTitle ? ' · ' + esc(h.chTitle) : ''}</span>
          <span class="hl-card-tags">${tagsHtml}</span>
        </div>
      </div>`;
    }).join('');
  }

  async _onListClick(e) {
    const btn = e.target.closest('[data-nact]');
    if (!btn) return;
    const id = btn.dataset.id;
    const h = highlights.get(id);
    if (!h) return;
    switch (btn.dataset.nact) {
      case 'jump':
        this.onOpenBookAt(h.bookId, h.ch || 0, h.id);
        break;
      case 'edit': {
        const note = prompt('Ghi chú suy nghĩ của bạn:', h.note || '');
        if (note === null) return;
        const tags = prompt('Thẻ #tag (cách nhau bằng dấu phẩy hoặc khoảng trắng):', formatTags(h.tags));
        if (tags === null) return;
        await updateHighlight(id, { note: note.trim(), tags });
        this.render();
        this.toast('Đã cập nhật ghi chú');
        break;
      }
      case 'del':
        if (!confirm('Xoá đoạn highlight này?')) return;
        await deleteHighlight(id);
        this.render();
        this.toast('Đã xoá highlight');
        break;
    }
  }
}

// =====================================================================
// Nhắc lại ý hay hôm nay (Readwise-style) trong tab Ôn tập
// =====================================================================
const DAILY_PREFIX = 'er.dailyIdeas.';
const todayKey = () => DAILY_PREFIX + new Date().toISOString().slice(0, 10);

export class DailyIdeasView {
  constructor({ boxEl, onToast }) {
    this.boxEl = boxEl;
    this.toast = onToast || (() => {});
    this.items = []; // [{ kind: 'hl'|'core', id, bookId }]
    this.seen = new Set();

    this.boxEl.addEventListener('click', (e) => this._onClick(e));
  }

  /** Tạo danh sách ứng viên (highlight + ý cốt lõi sách) và chọn 5 ý theo trọng số + ít xuất hiện gần đây. */
  _pickPool(forceNew = false) {
    const key = todayKey();
    if (!forceNew) {
      try {
        const savedIds = JSON.parse(localStorage.getItem(key) || 'null');
        if (Array.isArray(savedIds) && savedIds.length) {
          const valid = savedIds.filter((it) => (it.kind === 'hl' ? highlights.has(it.id) : bookNotes.get(it.bookId)?.coreIdeas?.trim()));
          if (valid.length) return valid;
        }
      } catch {}
    }

    const candidates = [];
    const now = Date.now();
    for (const h of highlights.values()) {
      const daysAgo = Math.min(30, (now - (h.lastSurfaced || 0)) / 86400_000);
      const score = (h.weight || 1) * (1 + daysAgo * 0.15) * (0.6 + Math.random() * 0.8);
      candidates.push({ kind: 'hl', id: h.id, bookId: h.bookId, score });
    }
    for (const n of bookNotes.values()) {
      if (n.coreIdeas?.trim()) {
        const score = 1.5 * (0.6 + Math.random() * 0.8);
        candidates.push({ kind: 'core', id: 'core:' + n.bookId, bookId: n.bookId, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const chosen = candidates.slice(0, 5).map(({ kind, id, bookId }) => ({ kind, id, bookId }));
    localStorage.setItem(key, JSON.stringify(chosen));

    // Đánh dấu thời điểm vừa hiện để các hôm sau xoay vòng đều
    for (const it of chosen) {
      if (it.kind === 'hl') updateHighlight(it.id, { lastSurfaced: now });
    }
    return chosen;
  }

  render(forceNew = false) {
    this.items = this._pickPool(forceNew);
    if (!this.items.length) {
      this.boxEl.innerHTML = `<div class="flash-empty">
        <div class="flash-emoji">💡</div>
        <h3>Chưa có ý hay nào để nhắc lại</h3>
        <p class="sub">Khi đọc sách, hãy bôi đen đoạn tâm đắc để Highlight hoặc viết Ý cốt lõi trong Sổ tay — mỗi ngày app sẽ chọn ra 5 ý để bạn chiêm nghiệm lại.</p>
      </div>`;
      return;
    }

    const cards = this.items.map((it) => {
      const isSeen = this.seen.has(it.id);
      if (it.kind === 'core') {
        const n = bookNotes.get(it.bookId);
        if (!n) return '';
        return `<div class="idea-card ${isSeen ? 'seen' : ''}">
          <div class="idea-top">
            <span class="hl-card-col">⭐ Ý cốt lõi của sách</span>
            <span class="muted-text">📖 ${esc(n.bookTitle || '')}</span>
          </div>
          <div class="idea-body">${esc(n.coreIdeas).replace(/\n/g, '<br>')}</div>
          <div class="idea-actions">
            <button class="btn small ${isSeen ? 'primary' : ''}" data-iact="seen" data-id="${esc(it.id)}">${isSeen ? '✓ Đã chiêm nghiệm' : '✓ Đã xem'}</button>
          </div>
        </div>`;
      }

      const h = highlights.get(it.id);
      if (!h) return '';
      const col = HL_COLORS[h.color] || HL_COLORS.yellow;
      const pinned = h.weight >= 1.8;
      const muted = h.weight < 0.6;
      return `<div class="idea-card hl-border-${esc(h.color)} ${isSeen ? 'seen' : ''}">
        <div class="idea-top">
          <span class="hl-card-col">${col.dot} ${esc(col.label)}</span>
          <span class="muted-text">📖 ${esc(h.bookTitle || '')}${h.chTitle ? ' · ' + esc(h.chTitle) : ''}</span>
        </div>
        <blockquote class="hl-card-quote">“${esc(h.text)}”</blockquote>
        ${h.note ? `<div class="hl-card-note"><strong>Suy ngẫm của bạn:</strong> ${esc(h.note).replace(/\n/g, '<br>')}</div>` : ''}
        ${h.tags?.length ? `<div class="hl-card-tags" style="margin-top:6px">${h.tags.map((t) => `<span class="tag-mini">#${esc(t)}</span>`).join(' ')}</div>` : ''}
        <div class="idea-actions">
          <button class="btn small" data-iact="reflect" data-id="${esc(h.id)}">✎ Thêm suy ngẫm</button>
          <button class="btn small ${pinned ? 'primary' : ''}" data-iact="pin" data-id="${esc(h.id)}">📌 ${pinned ? 'Đã ghim' : 'Ghim quan trọng'}</button>
          <button class="btn small ${muted ? 'primary' : ''}" data-iact="less" data-id="${esc(h.id)}">🔕 ${muted ? 'Đang ít nhắc' : 'Ít nhắc lại'}</button>
          <button class="btn small ${isSeen ? 'primary' : ''}" data-iact="seen" data-id="${esc(h.id)}">${isSeen ? '✓ Đã xem' : '✓ Xong'}</button>
        </div>
      </div>`;
    }).join('');

    this.boxEl.innerHTML = `
      <div class="flash-meta">
        <span>💡 <strong>Nhắc lại ý hay hôm nay</strong> (${this.items.length} ý chọn lọc)</span>
        <button class="btn small" data-iact="shuffle">↻ Đổi 5 ý khác</button>
      </div>
      <div class="idea-list">${cards}</div>`;
  }

  async _onClick(e) {
    const btn = e.target.closest('[data-iact]');
    if (!btn) return;
    const id = btn.dataset.id;
    switch (btn.dataset.iact) {
      case 'shuffle':
        this.seen.clear();
        this.render(true);
        break;
      case 'seen':
        if (this.seen.has(id)) this.seen.delete(id); else this.seen.add(id);
        this.render(false);
        break;
      case 'reflect': {
        const h = highlights.get(id);
        if (!h) return;
        const add = prompt('Ghi chú / suy ngẫm mới cho đoạn này:', h.note || '');
        if (add === null) return;
        await updateHighlight(id, { note: add.trim() });
        this.render(false);
        this.toast('Đã lưu suy ngẫm');
        break;
      }
      case 'pin': {
        const h = highlights.get(id);
        if (!h) return;
        const next = h.weight >= 1.8 ? 1 : 2;
        await updateHighlight(id, { weight: next });
        this.render(false);
        this.toast(next === 2 ? 'Đã ghim quan trọng (ưu tiên nhắc lại)' : 'Đã bỏ ghim');
        break;
      }
      case 'less': {
        const h = highlights.get(id);
        if (!h) return;
        const next = h.weight < 0.6 ? 1 : 0.3;
        await updateHighlight(id, { weight: next });
        this.render(false);
        this.toast(next < 0.6 ? 'Sẽ ít nhắc lại ý này hơn' : 'Đã đặt lại tần suất bình thường');
        break;
      }
    }
  }
}
