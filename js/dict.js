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
  // Nạp thêm kho cụm động từ, cụm từ phổ biến & từ gạch nối hiện đại
  try {
    const pRes = await fetch('data/phrases.tsv');
    if (pRes.ok) {
      const pText = await pRes.text();
      for (const line of pText.split('\n')) addLine(line);
    }
  } catch { /* bỏ qua nếu chưa có cache offline cho phrases.tsv */ }
  onProgress(1);
  readyResolve();
  return entries.size;
}

function addLine(line) {
  line = line.replace(/\r$/, '');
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

/** Các từ trong từ điển ứng với một từ trong văn bản (chính nó + từ gốc, hỗ trợ từ gạch nối). */
const candCache = new Map();
export function lookupKeys(token) {
  const lower = token.toLowerCase();
  let keys = candCache.get(lower);
  if (keys) return keys;
  keys = candidates(token, has);
  // Hỗ trợ từ gạch nối: thử dạng dấu cách ("step-by-step" → "step by step") hoặc viết liền ("co-worker" → "coworker")
  if (!keys.length && lower.includes('-')) {
    const spaced = lower.replace(/-/g, ' ');
    const joined = lower.replace(/-/g, '');
    if (has(spaced)) keys = [spaced];
    else keys = candidates(joined, has);
  }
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

const PARTICLES = new Set([
  'up', 'down', 'out', 'in', 'off', 'on', 'away', 'back', 'over', 'through',
  'around', 'along', 'apart', 'aside', 'by', 'forth', 'together', 'into',
  'after', 'for', 'about', 'across', 'forward', 'to', 'with',
]);
const DETERMINERS = new Set([
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'his',
  'her', 'its', 'our', 'their', 'some', 'any', 'all', 'every', 'each', 'no',
]);
const NON_OBJ = new Set([
  'and', 'or', 'but', 'nor', 'so', 'yet', 'because', 'when', 'while', 'if',
  'although', 'though', 'unless', 'until', 'since', 'where', 'which', 'who',
]);

function normWord(w) {
  return w.toLowerCase().replace(/[’‘`]/g, "'");
}

function firstForms(word) {
  const w = normWord(word);
  const forms = [w];
  for (const c of candidates(word, has)) {
    if (!forms.includes(c)) forms.push(c);
  }
  return forms;
}

/** Tra cụm từ (thành ngữ, cụm động từ, từ gạch nối): thử nguyên văn, dạng gốc, và dạng tách tân ngữ ("gave it up" → "give up"). */
export function lookupPhrase(text) {
  const t = text.toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z' -]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (has(t)) return t;
  if (t.includes('-')) {
    const spaced = t.replace(/-/g, ' ');
    if (has(spaced)) return spaced;
    const joined = t.replace(/-/g, '');
    if (has(joined)) return joined;
    const cands = candidates(t, has);
    if (cands.length) return cands[0];
  } else if (t.includes(' ')) {
    const hyphened = t.replace(/ /g, '-');
    if (has(hyphened)) return hyphened;
  }
  const parts = t.split(' ');
  if (parts.length > 1) {
    for (const base of firstForms(parts[0])) {
      const p = [base, ...parts.slice(1)].join(' ');
      if (has(p)) return p;
    }
    const noArt = t.replace(/^(to|a|an|the) /, '');
    if (noArt !== t && has(noArt)) return noArt;
    // Cụm động từ tách tân ngữ: "gave it up" → "give up", "turn the light off" → "turn off"
    if (parts.length >= 3 && parts.length <= 5) {
      const last = parts[parts.length - 1];
      if (PARTICLES.has(last)) {
        for (const base of firstForms(parts[0])) {
          const p = `${base} ${last}`;
          if (has(p)) return p;
        }
      }
      if (parts.length >= 4 && PARTICLES.has(parts[parts.length - 2])) {
        const tail2 = parts.slice(-2).join(' ');
        for (const base of firstForms(parts[0])) {
          const p = `${base} ${tail2}`;
          if (has(p)) return p;
        }
      }
    }
  }
  return null;
}

/**
 * Tự động phát hiện cụm động từ / cụm từ chứa từ đang bấm trong cùng mệnh đề.
 * @param {string[]} words   danh sách các từ trong mệnh đề
 * @param {number}   index   vị trí từ vừa bấm
 * @returns {{ key: string, indices: number[] }[]}  tối đa 2 cụm khớp tốt nhất
 */
export function findPhrasesAt(words, index) {
  if (!words.length || index < 0 || index >= words.length) return [];
  const normed = words.map(normWord);
  const found = [];
  const seen = new Set();

  const add = (key, indices) => {
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ key, indices });
  };

  // 1. Cụm từ liền nhau (ưu tiên cụm dài 5 → 2 từ) bao quanh vị trí đang bấm
  for (let len = Math.min(5, words.length); len >= 2; len--) {
    const sMin = Math.max(0, index - len + 1);
    const sMax = Math.min(index, words.length - len);
    for (let start = sMin; start <= sMax; start++) {
      const tail = normed.slice(start + 1, start + len).join(' ');
      for (const f0 of firstForms(words[start])) {
        const cand = `${f0} ${tail}`;
        if (has(cand)) {
          const indices = [];
          for (let i = start; i < start + len; i++) indices.push(i);
          add(cand, indices);
          break;
        }
      }
    }
  }

  // 2. Cụm động từ tách tân ngữ (1-2 từ xen giữa: "gave it up", "turn the light off")
  const validGap = (from, to) => {
    const gap = to - from - 1;
    if (gap === 1) return !NON_OBJ.has(normed[from + 1]);
    if (gap === 2) return DETERMINERS.has(normed[from + 1]) && !NON_OBJ.has(normed[from + 2]);
    return false;
  };

  // 2a. Từ đang bấm là động từ đứng trước
  for (const gap of [1, 2]) {
    const pIdx = index + gap + 1;
    if (pIdx < words.length && PARTICLES.has(normed[pIdx]) && validGap(index, pIdx)) {
      for (const f0 of firstForms(words[index])) {
        const cand = `${f0} ${normed[pIdx]}`;
        if (has(cand)) {
          add(cand, [index, pIdx]);
          break;
        }
      }
    }
  }

  // 2b. Từ đang bấm là giới từ/tiểu từ đứng sau
  if (PARTICLES.has(normed[index])) {
    for (const gap of [1, 2]) {
      const vIdx = index - gap - 1;
      if (vIdx >= 0 && validGap(vIdx, index)) {
        for (const f0 of firstForms(words[vIdx])) {
          const cand = `${f0} ${normed[index]}`;
          if (has(cand)) {
            add(cand, [vIdx, index]);
            break;
          }
        }
      }
    }
  }

  return found.slice(0, 2);
}
