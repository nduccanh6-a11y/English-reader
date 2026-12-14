// Thuật toán lặp lại ngắt quãng SM-2 cho thẻ ghi nhớ.
const DAY = 86400_000;

export function isDue(word, now = Date.now()) {
  if (word.status !== 'learning') return false;
  return !word.due || word.due <= now;
}

/**
 * Tính lịch ôn tiếp theo theo SM-2.
 * quality: 1 = Quên (Again), 2 = Khó (Hard), 3 = Nhớ (Good), 4 = Dễ (Easy)
 */
export function reviewWord(word, quality, now = Date.now()) {
  let reps = word.reps || 0;
  let interval = word.interval || 0; // tính theo ngày
  let ease = word.ease || 2.5;

  if (quality === 1) {
    // Quên: đặt lại nhịp ôn, ôn lại sau 10 phút
    reps = 0;
    interval = 0;
    ease = Math.max(1.3, ease - 0.2);
    return { reps, interval, ease, due: now + 10 * 60_000, lastReviewed: now };
  }

  if (reps === 0) {
    interval = quality === 2 ? 1 : quality === 3 ? 1 : 4;
    reps = 1;
  } else if (reps === 1) {
    interval = quality === 2 ? 3 : quality === 3 ? 6 : 10;
    reps = 2;
  } else {
    const factor = quality === 2 ? 1.2 : quality === 3 ? ease : ease * 1.3;
    interval = Math.max(interval + 1, Math.round(interval * factor));
    reps += 1;
  }

  // Điều chỉnh hệ số ease
  if (quality === 2) ease = Math.max(1.3, ease - 0.15);
  else if (quality === 4) ease = Math.min(3.0, ease + 0.15);

  return { reps, interval, ease: Number(ease.toFixed(2)), due: now + interval * DAY, lastReviewed: now };
}

/** Hiển thị nhãn khoảng thời gian dự kiến trên nút đánh giá. */
export function previewInterval(word, quality) {
  const next = reviewWord(word, quality, 0);
  if (next.interval === 0) return '10 phút';
  return formatInterval(next.interval);
}

export function formatInterval(days) {
  if (!days || days <= 0) return 'Hôm nay';
  if (days < 30) return `${days} ngày`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} tháng`;
  return `${(days / 365).toFixed(1)} năm`;
}
