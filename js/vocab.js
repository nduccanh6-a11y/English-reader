// Màn hình Từ vựng (danh sách, tìm kiếm, sửa nghĩa, xuất CSV) và Thẻ ghi nhớ SM-2.
import { getEntry } from './dict.js';
import { speak } from './reader.js';
import { isDue, reviewWord, previewInterval, formatInterval } from './srs.js';
import { saved, updateWord, setStatus, removeWord } from './words.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function csvCell(v) {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Xuất danh sách từ sang file CSV (UTF-8 BOM để mở đúng tiếng Việt trong Excel / Anki). */
export function exportCsv(words) {
  const header = ['Word', 'IPA', 'Meaning', 'Context', 'Book', 'Status'];
  const rows = [header.join(',')];
  for (const w of words) {
    rows.push([
      w.word,
      w.ipa ? `/${w.ipa}/` : '',
      w.meaning || '',
      w.context || '',
      w.bookTitle || '',
      w.status === 'known' ? 'Đã thuộc' : 'Đang học',
    ].map(csvCell).join(','));
  }
  const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `english-reader-tu-vung-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// =====================================================================
export class VocabView {
  constructor({ listEl, emptyEl, searchEl, filterEl, countEl, reviewBox, onToast }) {
    this.listEl = listEl;
    this.emptyEl = emptyEl;
    this.searchEl = searchEl;
    this.filterEl = filterEl;
    this.countEl = countEl;
    this.reviewBox = reviewBox;
    this.toast = onToast || (() => {});

    this.queue = [];
    this.cur = null;
    this.flipped = false;
    this.reviewedCount = 0;

    this.searchEl.addEventListener('input', () => this.renderList());
    this.filterEl.addEventListener('change', () => this.renderList());
    this.listEl.addEventListener('click', (e) => this._onListClick(e));
    this.reviewBox.addEventListener('click', (e) => this._onReviewClick(e));
  }

  filteredWords() {
    const q = this.searchEl.value.trim().toLowerCase();
    const filter = this.filterEl.value;
    const now = Date.now();
    return [...saved.values()]
      .filter((w) => {
        if (filter === 'learning' && w.status !== 'learning') return false;
        if (filter === 'known' && w.status !== 'known') return false;
        if (filter === 'due' && !isDue(w, now)) return false;
        if (q) {
          const hay = `${w.word} ${w.meaning || ''} ${w.context || ''} ${w.bookTitle || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
  }

  renderList() {
    const list = this.filteredWords();
    this.countEl.textContent = `${list.length} từ`;
    this.emptyEl.hidden = list.length > 0;
    if (!list.length) {
      this.listEl.replaceChildren();
      return;
    }
    const now = Date.now();
    this.listEl.innerHTML = list.map((w) => {
      const due = isDue(w, now);
      const badge = w.status === 'known'
        ? '<span class="badge known">✓ Đã thuộc</span>'
        : due
          ? '<span class="badge due">Cần ôn</span>'
          : `<span class="badge learn">Ôn sau ${esc(formatInterval(w.interval))}</span>`;
      const k = esc(w.key);
      return `<div class="vcard" data-key="${k}">
        <div class="vcard-top">
          <strong class="vcard-word">${esc(w.word)}</strong>
          ${w.ipa ? `<span class="pp-ipa">/${esc(w.ipa)}/</span>` : ''}
          <button class="pp-speak" data-act="speak" data-text="${esc(w.word)}" title="Nghe phát âm">🔊</button>
          ${badge}
          <span class="vcard-actions">
            <button class="btn small" data-act="edit" data-key="${k}" title="Sửa nghĩa ngắn">✎ Sửa</button>
            ${w.status === 'known'
              ? `<button class="btn small" data-act="relearn" data-key="${k}">↺ Học lại</button>`
              : `<button class="btn small" data-act="known" data-key="${k}">✓ Thuộc</button>`}
            <button class="btn small" data-act="del" data-key="${k}" title="Xoá từ">✕</button>
          </span>
        </div>
        <div class="vcard-meaning">${esc(w.meaning || '(chưa có nghĩa)')}</div>
        ${w.context ? `<div class="vcard-ctx">“${esc(w.context)}”</div>` : ''}
        ${w.bookTitle ? `<div class="vcard-book">📖 ${esc(w.bookTitle)}</div>` : ''}
      </div>`;
    }).join('');
  }

  async _onListClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const key = btn.dataset.key;
    switch (btn.dataset.act) {
      case 'speak': speak(btn.dataset.text); break;
      case 'known':
        await setStatus(key, 'known');
        this.renderList();
        this.toast('Đã đánh dấu thuộc: ' + key);
        break;
      case 'relearn':
        await setStatus(key, 'learning');
        this.renderList();
        break;
      case 'del':
        if (!confirm(`Xoá từ “${saved.get(key)?.word || key}”?`)) return;
        await removeWord(key);
        this.renderList();
        this.toast('Đã xoá từ');
        break;
      case 'edit': {
        const w = saved.get(key);
        if (!w) return;
        const next = prompt(`Sửa nghĩa ngắn cho “${w.word}” (hiện phía trên từ trong sách):`, w.meaning || '');
        if (next === null) return;
        await updateWord(key, { meaning: next.trim() });
        this.renderList();
        this.toast('Đã cập nhật nghĩa');
        break;
      }
    }
  }

  // ---------- Thẻ ghi nhớ SM-2 ----------
  startReview(includeAll = false) {
    const now = Date.now();
    this.queue = [...saved.values()]
      .filter((w) => (includeAll ? w.status === 'learning' : isDue(w, now)))
      .sort((a, b) => (a.due || 0) - (b.due || 0));
    this.reviewedCount = 0;
    this._nextCard();
  }

  _nextCard() {
    this.cur = this.queue.shift() || null;
    this.flipped = false;
    this._renderReview();
  }

  _highlightInContext(ctx, word) {
    if (!ctx) return '';
    const safe = esc(ctx);
    if (!word) return safe;
    const re = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z']*)\\b`, 'ig');
    return safe.replace(re, '<mark>$1</mark>');
  }

  _renderReview() {
    const box = this.reviewBox;
    if (!this.cur) {
      const learningTotal = [...saved.values()].filter((w) => w.status === 'learning').length;
      box.innerHTML = `<div class="flash-empty">
        <div class="flash-emoji">${this.reviewedCount ? '🎉' : '✨'}</div>
        <h3>${this.reviewedCount ? `Đã ôn xong ${this.reviewedCount} thẻ!` : 'Không có thẻ nào đến hạn ôn hôm nay'}</h3>
        <p class="sub">${learningTotal
          ? `Bạn còn ${learningTotal} từ đang học đã được xếp lịch ôn cho những ngày tới.`
          : 'Hãy chạm vào từ lạ khi đọc sách và bấm “Lưu” để thêm vào thẻ ghi nhớ.'}</p>
        ${learningTotal ? '<button class="btn primary" data-ract="practice-all">Ôn tập tự do tất cả từ đang học</button>' : ''}
      </div>`;
      return;
    }

    const w = this.cur;
    const remain = this.queue.length + 1;
    let dictHtml = '';
    if (this.flipped) {
      const entry = getEntry(w.key);
      if (entry) {
        dictHtml = entry.groups.slice(0, 3).map((g) => `
          <div class="pp-pos">${esc(g.pos)}</div>
          <ol class="pp-means">${g.means.slice(0, 3).map((m) => `<li>${esc(m)}</li>`).join('')}</ol>
        `).join('');
      }
    }

    box.innerHTML = `
      <div class="flash-meta">
        <span>Còn lại: <strong>${remain}</strong> thẻ</span>
        <span>Đã ôn: <strong>${this.reviewedCount}</strong></span>
      </div>
      <div class="flashcard ${this.flipped ? 'flipped' : ''}">
        <div class="flash-front">
          <div class="flash-word">${esc(w.word)}</div>
          <button class="btn small" data-ract="speak">🔊 Nghe phát âm</button>
          ${w.context ? `<p class="flash-ctx">“${this._highlightInContext(w.context, w.word)}”</p>` : ''}
          ${w.bookTitle ? `<div class="vcard-book">📖 ${esc(w.bookTitle)}</div>` : ''}
        </div>
        ${this.flipped ? `
          <div class="flash-back">
            ${w.ipa ? `<div class="pp-ipa">/${esc(w.ipa)}/</div>` : ''}
            <div class="flash-meaning">${esc(w.meaning || '(chưa có nghĩa ngắn)')}</div>
            ${dictHtml ? `<div class="flash-dict">${dictHtml}</div>` : ''}
          </div>
          <div class="flash-grades">
            <button class="btn grade g1" data-ract="grade" data-q="1"><strong>Quên</strong><span>${esc(previewInterval(w, 1))}</span></button>
            <button class="btn grade g2" data-ract="grade" data-q="2"><strong>Khó</strong><span>${esc(previewInterval(w, 2))}</span></button>
            <button class="btn grade g3" data-ract="grade" data-q="3"><strong>Nhớ</strong><span>${esc(previewInterval(w, 3))}</span></button>
            <button class="btn grade g4" data-ract="grade" data-q="4"><strong>Dễ</strong><span>${esc(previewInterval(w, 4))}</span></button>
          </div>
          <div class="flash-extra">
            <button class="btn small" data-ract="known">✓ Đánh dấu đã thuộc (không ôn nữa)</button>
          </div>
        ` : `
          <div class="flash-flip-wrap">
            <button class="btn primary big" data-ract="flip">Hiện nghĩa</button>
          </div>
        `}
      </div>`;
  }

  async _onReviewClick(e) {
    const btn = e.target.closest('[data-ract]');
    if (!btn) return;
    switch (btn.dataset.ract) {
      case 'practice-all': this.startReview(true); break;
      case 'speak': if (this.cur) speak(this.cur.word); break;
      case 'flip':
        this.flipped = true;
        this._renderReview();
        break;
      case 'grade': {
        if (!this.cur) return;
        const q = Number(btn.dataset.q);
        const next = reviewWord(this.cur, q);
        await updateWord(this.cur.key, next);
        if (q === 1) {
          // Nếu quên, đưa lại vào cuối phiên để ôn thêm lần nữa
          this.queue.push(saved.get(this.cur.key));
        } else {
          this.reviewedCount++;
        }
        this._nextCard();
        break;
      }
      case 'known':
        if (!this.cur) return;
        await setStatus(this.cur.key, 'known');
        this.reviewedCount++;
        this.toast('Đã đánh dấu thuộc: ' + this.cur.word);
        this._nextCard();
        break;
    }
  }
}
