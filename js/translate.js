// Dịch câu / cụm từ online: Google (miễn phí) → MyMemory (dự phòng); có thể dùng API key chính thức.
const cache = new Map();
const KEY_STORAGE = 'er.googleApiKey';

export function getApiKey() { return localStorage.getItem(KEY_STORAGE) || ''; }
export function setApiKey(k) { k ? localStorage.setItem(KEY_STORAGE, k.trim()) : localStorage.removeItem(KEY_STORAGE); }

async function fetchJson(url, opts = {}, timeout = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function googleOfficial(text, key) {
  const data = await fetchJson('https://translation.googleapis.com/language/translate/v2?key=' + encodeURIComponent(key), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: text, source: 'en', target: 'vi', format: 'text' }),
  });
  return data.data.translations[0].translatedText;
}

async function googleFree(text) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=' + encodeURIComponent(text);
  const data = await fetchJson(url);
  const out = (data[0] || []).map((x) => x[0]).join('');
  if (!out) throw new Error('Kết quả rỗng');
  return out;
}

async function myMemory(text) {
  const url = 'https://api.mymemory.translated.net/get?langpair=en|vi&q=' + encodeURIComponent(text.slice(0, 500));
  const data = await fetchJson(url);
  if (data.responseStatus && Number(data.responseStatus) !== 200) throw new Error(data.responseDetails || 'Lỗi MyMemory');
  return data.responseData.translatedText;
}

/** Dịch Anh → Việt. Trả về { text, via } hoặc ném lỗi nếu tất cả nguồn đều hỏng. */
export async function translate(text) {
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return { text: '', via: '' };
  if (cache.has(text)) return cache.get(text);
  if (!navigator.onLine) throw new Error('Không có kết nối mạng');

  const sources = [];
  const key = getApiKey();
  if (key) sources.push(['Google Cloud', (t) => googleOfficial(t, key)]);
  sources.push(['Google Dịch', googleFree], ['MyMemory', myMemory]);

  let lastErr;
  for (const [via, fn] of sources) {
    try {
      const result = { text: await fn(text), via };
      cache.set(text, result);
      return result;
    } catch (e) {
      lastErr = e;
      console.warn('Dịch lỗi qua ' + via, e);
    }
  }
  throw new Error('Không dịch được: ' + (lastErr?.message || 'lỗi không rõ'));
}
