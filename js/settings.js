// Cài đặt giao diện đọc và thống kê thời gian đọc.
const SETTINGS_KEY = 'er.settings';
const STATS_KEY = 'er.stats';

export const FONTS = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  book: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
  mono: 'Consolas, "Courier New", monospace',
};

const DEFAULTS = {
  theme: 'light', // light | sepia | dark
  font: 'serif',
  size: 20,       // px (15..28)
  width: 720,     // px (560..920)
};

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch, updated: patch.updated || Date.now() };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  applySettings(next);
  return next;
}

export function applySettings(s = loadSettings()) {
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.style.setProperty('--reader-font', FONTS[s.font] || FONTS.serif);
  root.style.setProperty('--reader-size', s.size + 'px');
  root.style.setProperty('--reader-width', s.width + 'px');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = s.theme === 'dark' ? '#181a1b' : s.theme === 'sepia' ? '#f4ecd8' : '#2f5d50';
}

// ---------- Thời gian đọc ----------
export function loadStats() {
  try {
    return { readingSeconds: 0, ...JSON.parse(localStorage.getItem(STATS_KEY) || '{}') };
  } catch {
    return { readingSeconds: 0 };
  }
}

export function saveStats(stats) {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

export function addReadingSeconds(sec) {
  if (sec <= 0) return;
  const st = loadStats();
  st.readingSeconds = (st.readingSeconds || 0) + sec;
  saveStats(st);
}

export function formatDuration(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h} giờ ${m % 60} phút`;
  if (m > 0) return `${m} phút`;
  return `${sec} giây`;
}
