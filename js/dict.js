// Từ điển Anh–Việt offline (dữ liệu FVDP, đã rút gọn bằng tools/build-dict.ps1).
import { candidates } from './lemma.js';

const entries = new Map(); // khoá chữ thường → dòng dữ liệu thô
let readyResolve;
export const dictReady = new Promise((r) => { readyResolve = r; });

export async function loadDict(onProgress = () => {}) {
  const res = await fetch('data/dict.tsv');
  if (!res.ok) throw new Error('Không tải được từ điển (' + res.status + ')');
  const total = Number(res.headers.get('content-length')) || 10.6e6;
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let received = 0;
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    onProgress(Math.min(0.99, received / total));
    const text = rest + decoder.decode(value, { stream: true });
    const lines = text.split('\n');
    rest = lines.pop();
    for (const line of lines) addLine(line);
  }
  rest += decoder.decode();
  if (rest) addLine(rest);
  onProgress(1);
  readyResolve();
  return entries.size;
}

function addLine(line) {
  const t = line.indexOf('\t');
  if (t <= 0) return;
  const key = line.slice(0, t).toLowerCase();
  if (!entries.has(key)) entries.set(key, line);
}

export function has(word) {
  return entries.has(word);
}

/** Phân tích một mục từ: { word, ipa, groups: [{pos, means: []}] } */
export function getEntry(word) {
  const line = entries.get(word.toLowerCase());
  if (!line) return null;
  const [w, ipa, body = ''] = line.split('\t');
  const groups = body.split('|').filter(Boolean).map((g) => {
    const [pos, ...means] = g.split('~');
    return { pos, means };
  });
  return { word: w, ipa, groups };
}

const REF_RE = /(?:^xem\s+(.+)$)|(?:(?:quá khứ|phân từ|số nhiều|hiện tại|ngôi thứ ba|so sánh|cấp so sánh)[^]*?của\s+([a-z][a-z' -]*)\s*$)/i;

/** Nếu mục từ chỉ là dạng biến đổi ("xem go", "thời quá khứ của leave") thì trả về các từ gốc. */
export function entryRefs(entry) {
  const refs = [];
  for (const g of entry.groups) {
    for (const s of [g.pos, ...g.means]) {
      const m = REF_RE.exec(s);
      if (m) {
        const ref = (m[1] || m[2] || '').trim().toLowerCase().replace(/[.;,]$/, '');
        if (ref && has(ref) && !refs.includes(ref)) refs.push(ref);
      }
    }
  }
  return refs;
}

/** Mục từ chỉ chứa tham chiếu, không có nghĩa riêng. */
export function isPureRef(entry) {
  return entry.groups.every((g) => g.means.length === 0 || g.means.every((m) => REF_RE.test(m)));
}

/** Các từ trong từ điển ứng với một từ trong văn bản (chính nó + từ gốc). */
const candCache = new Map();
export function lookupKeys(token) {
  const lower = token.toLowerCase();
  let keys = candCache.get(lower);
  if (keys) return keys;
  keys = candidates(token, has);
  // Bổ sung từ gốc ghi trong chính mục từ (vd "went: xem go")
  if (keys.length) {
    const e = getEntry(keys[0]);
    if (e) for (const r of entryRefs(e)) if (!keys.includes(r)) keys.push(r);
    // Bỏ mục chỉ là tham chiếu ở đầu nếu đã có từ gốc
    if (keys.length > 1 && e && isPureRef(e)) keys = keys.slice(1);
  }
  keys = keys.slice(0, 3);
  candCache.set(lower, keys);
  return keys;
}

/** Nghĩa ngắn gọn để hiện phía trên từ đã lưu. */
export function shortMeaning(entry) {
  if (!entry) return '';
  for (const g of entry.groups) {
    for (const m of g.means) {
      if (REF_RE.test(m)) continue;
      let s = m.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
      s = s.split(/[;,]/)[0].trim();
      if (s) return s.length > 22 ? s.slice(0, 21) + '…' : s;
    }
  }
  return '';
}

/** Tra cụm từ (thành ngữ): thử nguyên văn, rồi đưa từ đầu tiên về dạng gốc ("gave up" → "give up"). */
export function lookupPhrase(text) {
  const t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z' -]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (has(t)) return t;
  const parts = t.split(' ');
  if (parts.length > 1) {
    for (const base of candidates(parts[0], has)) {
      const p = [base, ...parts.slice(1)].join(' ');
      if (has(p)) return p;
    }
    const noArt = t.replace(/^(to|a|an|the) /, '');
    if (has(noArt)) return noArt;
  }
  return null;
}
