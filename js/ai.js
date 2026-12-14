// Trợ lý AI sử dụng Google Gemini API (gọi trực tiếp từ trình duyệt bằng API key của người dùng).
const KEY_STORAGE = 'er.geminiApiKey';
const MODEL_STORAGE = 'er.geminiModel';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEPRECATED_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite']);

export function getGeminiKey() { return localStorage.getItem(KEY_STORAGE) || ''; }
export function setGeminiKey(k) { k?.trim() ? localStorage.setItem(KEY_STORAGE, k.trim()) : localStorage.removeItem(KEY_STORAGE); }

export function getGeminiModel() {
  const m = localStorage.getItem(MODEL_STORAGE);
  if (!m || DEPRECATED_MODELS.has(m)) {
    if (m) localStorage.setItem(MODEL_STORAGE, DEFAULT_MODEL);
    return DEFAULT_MODEL;
  }
  return m;
}
export function setGeminiModel(m) { m ? localStorage.setItem(MODEL_STORAGE, m) : localStorage.removeItem(MODEL_STORAGE); }

async function callGemini(prompt, { temperature = 0.4, maxTokens = 1200 } = {}) {
  const key = getGeminiKey();
  if (!key) {
    throw new Error('Chưa nhập Gemini API key. Hãy mở ⚙ Cài đặt để nhập key miễn phí từ Google AI Studio.');
  }
  if (!navigator.onLine) {
    throw new Error('Không có kết nối mạng để gọi trợ lý AI.');
  }
  const model = getGeminiModel();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      throw new Error('Lỗi Gemini API: ' + msg);
    }
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    if (!text) throw new Error('Gemini không trả về nội dung.');
    return text;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Quá thời gian chờ phản hồi từ Gemini (45 giây).');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** 1. Giải thích đoạn khó hiểu theo ngữ cảnh */
export async function explainPassage({ text, context = '', bookTitle = '' }) {
  const prompt = `Bạn là trợ lý đọc sách tiếng Anh cho người Việt. Hãy giải thích ngắn gọn, dễ hiểu đoạn trích sau bằng tiếng Việt.

Sách: ${bookTitle || '(không rõ)'}
Đoạn người đọc chọn:
"""
${text.slice(0, 2000)}
"""
${context && context !== text ? `\nNgữ cảnh xung quanh:\n"""\n${context.slice(0, 1500)}\n"""` : ''}

Hãy trình bày gọn gàng theo 3 mục ngắn:
1. Ý nghĩa tự nhiên theo ngữ cảnh (không dịch từng chữ máy móc)
2. Ẩn ý / lập luận hoặc sắc thái tác giả muốn truyền đạt
3. Cấu trúc ngữ pháp, thành ngữ hoặc từ đắt đáng chú ý (nếu có)

Viết súc tích, dễ nắm bắt trong 15–20 giây đọc.`;
  return callGemini(prompt, { maxTokens: 900 });
}

/** 2. Gợi ý 3–5 ý chính của một chương */
export async function suggestChapterIdeas({ bookTitle, chapterTitle, chapterText }) {
  const clipped = chapterText.slice(0, 45000);
  const prompt = `Bạn là trợ lý đọc sâu sách tiếng Anh cho người Việt.
Hãy rút ra 3–5 ý cốt lõi quan trọng nhất của chương sau bằng tiếng Việt, kèm 1 câu hỏi gợi suy ngẫm cuối cùng để người đọc tự liên hệ.

Sách: ${bookTitle || '(không rõ)'}
Chương: ${chapterTitle || '(không rõ)'}

Nội dung chương:
"""
${clipped}
"""

Trình bày ngắn gọn, rõ ý bằng gạch đầu dòng tiếng Việt. Không bịa thêm thông tin ngoài văn bản.`;
  return callGemini(prompt, { maxTokens: 1000 });
}

/**
 * 3. Nhắc lại mạch nội dung từ đầu sách tính đến đúng vị trí đang đọc — TUYỆT ĐỐI KHÔNG SPOILER.
 * Chỉ nhận văn bản của các chương trước (0 .. chapterIndex - 1) và phần đã đọc của chương hiện tại.
 */
export async function catchUpNoSpoiler({
  bookTitle,
  chapterIndex,
  chapterTitle,
  priorChapters, // [{ index, title, text, cachedSummary }]
  currentReadText,
  onProgress = () => {},
  onCacheChapterSummary = async () => {},
}) {
  const MAX_DIRECT_CHARS = 42000;
  const totalPriorChars = priorChapters.reduce((sum, c) => sum + (c.text?.length || 0), 0);

  let priorContext = '';
  if (priorChapters.length === 0) {
    priorContext = '(Người đọc đang ở chương đầu tiên.)';
  } else if (totalPriorChars <= MAX_DIRECT_CHARS) {
    priorContext = priorChapters
      .map((c) => `--- ${c.title} ---\n${c.text}`)
      .join('\n\n');
  } else {
    // Sách dài: dùng tóm tắt đệm của từng chương trước (tự tạo cho chương chưa có)
    const parts = [];
    for (let i = 0; i < priorChapters.length; i++) {
      const c = priorChapters[i];
      let sum = c.cachedSummary;
      if (!sum && c.text?.trim()) {
        onProgress(`Đang tóm tắt đệm chương ${i + 1}/${priorChapters.length}…`);
        sum = await callGemini(
          `Tóm tắt thật ngắn gọn (3–4 câu tiếng Việt) những sự kiện/lập luận chính trong chương sau của sách "${bookTitle}". Chỉ dựa vào văn bản được cung cấp:\n\n${c.title}\n"""\n${c.text.slice(0, 35000)}\n"""`,
          { maxTokens: 350 }
        );
        await onCacheChapterSummary(c.index, c.title, sum);
      }
      if (sum) parts.push(`• ${c.title}: ${sum}`);
    }
    priorContext = parts.join('\n');
  }

  onProgress('Đang tổng hợp mạch nội dung tính đến chỗ bạn đang đọc…');

  const prompt = `Người đọc đã tạm dừng cuốn sách tiếng Anh "${bookTitle}" một thời gian và giờ quay lại đọc tiếp tại "${chapterTitle}".
Hãy tóm tắt ngắn gọn bằng tiếng Việt những gì đã diễn ra / các luận điểm chính tính ĐẾN ĐÚNG ĐOẠN HỌ ĐANG DỪNG để họ dễ bắt nhịp lại.

QUY TẮC BẮT BUỘC:
- CHỈ sử dụng thông tin trong văn bản dưới đây.
- TUYỆT ĐỐI KHÔNG nhắc, đoán hay hé lộ (spoiler) bất kỳ chi tiết nào xảy ra sau đoạn đang dừng, kể cả nếu bạn biết cuốn sách này từ trước.

=== PHẦN CÁC CHƯƠNG TRƯỚC ===
${priorContext.slice(0, 48000)}

=== PHẦN ĐÃ ĐỌC TRONG CHƯƠNG HIỆN TẠI (${chapterTitle}) ===
${(currentReadText || '(Mới bắt đầu chương này)').slice(0, 18000)}

Hãy trình bày gọn gàng theo 3 phần:
1. Bối cảnh / Chủ đề cốt lõi đến hiện tại
2. Diễn biến / Luận điểm chính đã qua (gạch đầu dòng ngắn)
3. Đang dừng ở đâu (1–2 câu nhắc đúng mạch hiện tại để đọc tiếp liền mạch)`;

  return callGemini(prompt, { maxTokens: 1100 });
}
