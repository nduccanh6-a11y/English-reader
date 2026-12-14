// Lưu trữ dữ liệu trong trình duyệt (IndexedDB): sách, tệp sách, từ vựng, highlight và sổ tay.
const DB_NAME = 'english-reader';
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('words')) db.createObjectStore('words', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('highlights')) db.createObjectStore('highlights', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('notes')) db.createObjectStore('notes', { keyPath: 'bookId' });
    };
    req.onblocked = () => {
      console.warn('IndexedDB bị chặn nâng cấp do có tab cũ đang mở.');
      window.dispatchEvent(new CustomEvent('er:db-blocked'));
    };
    req.onsuccess = () => {
      const conn = req.result;
      // Tự đóng kết nối nếu tab mới hơn yêu cầu nâng cấp phiên bản DB
      conn.onversionchange = () => {
        conn.close();
        dbPromise = null;
      };
      resolve(conn);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export const db = {
  async get(name, key) { return wrap((await store(name)).get(key)); },
  async all(name) { return wrap((await store(name)).getAll()); },
  async put(name, value) { return wrap((await store(name, 'readwrite')).put(value)); },
  async del(name, key) { return wrap((await store(name, 'readwrite')).delete(key)); },
};
