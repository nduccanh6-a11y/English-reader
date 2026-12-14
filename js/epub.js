// Đọc file EPUB: lấy thông tin sách, mục lục, các chương và hình ảnh.
/* global JSZip */

const parser = new DOMParser();

function parseXml(text) {
  return parser.parseFromString(text, 'application/xml');
}

function dirOf(path) {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i + 1);
}

function resolvePath(base, href) {
  href = decodeURIComponent(href.split('#')[0]);
  const parts = (dirOf(base) + href).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

function byLocal(doc, name) {
  return Array.from(doc.getElementsByTagNameNS('*', name));
}

export class EpubBook {
  static async open(blob) {
    const book = new EpubBook();
    await book._load(blob);
    return book;
  }

  async _load(blob) {
    this.zip = await JSZip.loadAsync(blob);
    const container = parseXml(await this._text('META-INF/container.xml'));
    const rootfile = byLocal(container, 'rootfile')[0];
    if (!rootfile) throw new Error('File EPUB không hợp lệ (thiếu container.xml)');
    this.opfPath = rootfile.getAttribute('full-path');
    const opf = parseXml(await this._text(this.opfPath));

    const meta = (n) => byLocal(opf, n)[0]?.textContent.trim() || '';
    this.title = meta('title') || 'Không có tiêu đề';
    this.author = meta('creator');

    this.manifest = new Map();
    for (const item of byLocal(opf, 'item')) {
      this.manifest.set(item.getAttribute('id'), {
        href: resolvePath(this.opfPath, item.getAttribute('href')),
        type: item.getAttribute('media-type') || '',
        props: item.getAttribute('properties') || '',
      });
    }

    this.spine = [];
    for (const ref of byLocal(opf, 'itemref')) {
      const it = this.manifest.get(ref.getAttribute('idref'));
      if (it && /x?html/.test(it.type)) this.spine.push({ href: it.href, title: '' });
    }
    if (!this.spine.length) throw new Error('Không tìm thấy nội dung trong file EPUB');

    // Ảnh bìa
    let coverItem = [...this.manifest.values()].find((m) => m.props.includes('cover-image'));
    if (!coverItem) {
      const metaCover = byLocal(opf, 'meta').find((m) => m.getAttribute('name') === 'cover');
      if (metaCover) coverItem = this.manifest.get(metaCover.getAttribute('content'));
    }
    this.coverPath = coverItem && coverItem.type.startsWith('image') ? coverItem.href : null;

    await this._loadToc(opf);
    this.chapters = this.spine.map((s, i) => ({ href: s.href, title: s.title || `Phần ${i + 1}` }));
  }

  async _text(path) {
    const f = this.zip.file(path);
    if (!f) throw new Error('Thiếu tệp trong EPUB: ' + path);
    return f.async('string');
  }

  async _loadToc(opf) {
    const titles = new Map();
    try {
      const nav = [...this.manifest.values()].find((m) => m.props.split(/\s+/).includes('nav'));
      if (nav) {
        const doc = parser.parseFromString(await this._text(nav.href), 'application/xhtml+xml');
        const navEl = byLocal(doc, 'nav').find((n) => (n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || 'toc').includes('toc')) || byLocal(doc, 'nav')[0];
        for (const a of navEl ? byLocal(navEl, 'a') : []) {
          const href = a.getAttribute('href');
          if (!href) continue;
          const p = resolvePath(nav.href, href);
          if (!titles.has(p)) titles.set(p, a.textContent.replace(/\s+/g, ' ').trim());
        }
      }
      if (!titles.size) {
        const spineEl = byLocal(opf, 'spine')[0];
        const ncx = this.manifest.get(spineEl?.getAttribute('toc')) || [...this.manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
        if (ncx) {
          const doc = parseXml(await this._text(ncx.href));
          for (const np of byLocal(doc, 'navPoint')) {
            const label = byLocal(np, 'text')[0]?.textContent.trim();
            const src = byLocal(np, 'content')[0]?.getAttribute('src');
            if (!src) continue;
            const p = resolvePath(ncx.href, src);
            if (label && !titles.has(p)) titles.set(p, label);
          }
        }
      }
    } catch (e) {
      console.warn('Không đọc được mục lục', e);
    }
    for (const s of this.spine) s.title = titles.get(s.href) || '';
  }

  async coverBlob() {
    if (!this.coverPath) return null;
    const f = this.zip.file(this.coverPath);
    return f ? f.async('blob') : null;
  }

  /** Lấy văn bản thuần của một chương (không giải nén ảnh) để dùng cho tóm tắt AI. */
  async chapterPlainText(index) {
    const path = this.chapters[index]?.href;
    if (!path) return '';
    const text = await this._text(path);
    let doc = parser.parseFromString(text, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) doc = parser.parseFromString(text, 'text/html');
    const body = doc.body || byLocal(doc, 'body')[0] || doc.documentElement;
    return (body?.textContent || '').replace(/\s+/g, ' ').trim();
  }

  /** Trả về thân chương dạng DOM đã được làm sạch. Ảnh được chuyển thành blob URL. */
  async chapterBody(index, urlsOut) {
    const path = this.chapters[index].href;
    const text = await this._text(path);
    let doc = parser.parseFromString(text, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) doc = parser.parseFromString(text, 'text/html');
    const body = doc.body || byLocal(doc, 'body')[0] || doc.documentElement;

    // Chuyển ảnh trong SVG (thường là trang bìa) thành <img>
    for (const img of byLocal(body, 'image')) {
      const href = img.getAttribute('href') || img.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      const svg = img.closest('svg') || img;
      const el = doc.createElementNS('http://www.w3.org/1999/xhtml', 'img');
      if (href) el.setAttribute('src', href);
      svg.replaceWith(el);
    }
    const imgs = byLocal(body, 'img');
    await Promise.all(imgs.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src || /^(data|https?):/.test(src)) return;
      const f = this.zip.file(resolvePath(path, src));
      if (!f) { img.remove(); return; }
      const url = URL.createObjectURL(await f.async('blob'));
      urlsOut.push(url);
      img.setAttribute('src', url);
    }));
    return body;
  }
}
