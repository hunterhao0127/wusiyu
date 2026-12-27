// ─── 状态 ───────────────────────────────────────────
export const state = {
  books: [],
  currentBook: null,     // {name, filename, ext, path}
  blocks: [],            // 当前书籍的文本/图片块
  paraBlockIndexes: [],  // 文本段落序号 -> block 序号
  paragraphs: [],        // 当前书籍的段落数组
  chapters: [],          // 章节信息
  currentChapter: 0,
  currentParaIndex: 0,   // 当前页起始段落索引
  _currentPageEnd: 0,    // 当前页结束段落索引
  pageSize: 999,         // 动态填充，不再固定估算
  pageStarts: [0],
  pageEnds: [],
  theme: 'light',
  fontSize: 18,
  lineHeight: 1.9,
  readerSettings: null,
  lookup: null,
  currentWord: '',
  pendingTranslate: null, // 当前正在翻译的 promise
};

// ─── DOM 引用 ──────────────────────────────────────
export const $ = id => document.getElementById(id);
export const el = {
  bookTitle: $('bookTitle'),
  bookList: $('bookList'),
  chapterList: $('chapterList'),
  paragraphs: $('paragraphs'),
  emptyState: $('emptyState'),
  readingArea: $('readingArea'),
  pageInfo: $('pageInfo'),
  pageNum: $('pageNum'),
  prevBtn: $('prevBtn'),
  nextBtn: $('nextBtn'),
  sidebar: $('sidebar'),
  sidebarOverlay: $('sidebarOverlay'),
  settingsPanel: $('settingsPanel'),
  wordPopup: $('wordPopup'),
  popupWord: $('popupWord'),
  popupBody: $('popupBody'),
  popupDetailBtn: $('popupDetailBtn'),
  popupFooter: $('popupFooter'),
  sentenceBtn: $('sentenceBtn'),
  toast: $('toast'),
  apiKeyInput: $('apiKey'),
  apiStatus: $('apiStatus'),
};

// ─── Toast ────────────────────────────────────────
export function showToast(msg, type='') {
  el.toast.textContent = msg;
  el.toast.className = 'toast ' + type;
  el.toast.classList.add('show');
  clearTimeout(el.toast._timer);
  el.toast._timer = setTimeout(() => el.toast.classList.remove('show'), 6000);
}

export function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  // 同时用于文本和双引号包围的 data-* 属性。
  return div.innerHTML.replaceAll('"', '&quot;');
}

// ─── 多端共享数据核心 ───────────────────────
const DEVICE_ID_KEY = 'wusiyu_device_id';
const CORE_MIGRATION_KEY = 'wusiyu_core_migration';
const sharedModulesPromise = Promise.all([
  import('./assets/shared/core/model.js'),
  import('./assets/shared/core/learning/vocabulary.js'),
  import('./assets/shared/core/learning/review.js'),
  import('./assets/shared/core/reader/reading-position.js'),
  import('./assets/shared/core/reader/settings.js'),
  import('./assets/shared/core/reader/annotation.js'),
  import('./assets/shared/core/sync/records.js'),
  import('./assets/shared/core/sync/backup.js'),
  import('./assets/shared/core/sync/book-archive.js'),
  import('./assets/shared/adapters/web-storage.js'),
  import('./assets/shared/ui/review-panel.js'),
  import('./assets/shared/ui/reader-controls.js'),
  import('./assets/shared/ui/annotation-panel.js'),
  import('./assets/shared/ui/word-popup.js'),
]).then(([model, vocabulary, review, reading, readerSettings, annotation, records, backup, bookArchive, storage, reviewPanel, readerControls, annotationPanel, wordPopup]) => ({
  ...model, ...vocabulary, ...review, ...reading, ...readerSettings, ...annotation, ...records, ...backup, ...bookArchive, ...storage, ...reviewPanel, ...readerControls, ...annotationPanel, ...wordPopup
}));

export let sharedCore = null;
let syncStorage = null;
export let syncRecords = [];
export let syncWriteChain = Promise.resolve();

export function getDeviceId() {
  let value = localStorage.getItem(DEVICE_ID_KEY);
  if (!value) {
    value = globalThis.crypto?.randomUUID?.() || `web-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(DEVICE_ID_KEY, value);
  }
  return value;
}

export function readStoredObject(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch(e) { return {}; }
}

export function runSyncMutation(buildNext) {
  const operation = syncWriteChain.then(async () => {
    const next = sharedCore.mergeRecords(buildNext(syncRecords));
    await syncStorage.writeRecords(next);
    syncRecords = next;
    return next;
  });
  syncWriteChain = operation.catch(() => {});
  return operation;
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function legacyBackupSnapshot(ai) {
  return {
    format: 'wusiyu-learning-backup',
    version: 1,
    data: {
      wordbook: readStoredObject('wusiyu_wordbook'),
      history: readStoredObject('wusiyu_history'),
      settings: sharedCore.hasLegacyReaderSettings(localStorage) ? {
        theme: localStorage.getItem('wusiyu_theme') || 'light',
        fontSize: Number(localStorage.getItem('wusiyu_fontSize') || 18),
        lineHeight: Number(localStorage.getItem('wusiyu_lineHeight') || 1.9),
        wordbookTheme: localStorage.getItem('wusiyu_wbTheme') || 'classic',
        readingMode: localStorage.getItem('wusiyu_readingMode') || 'paged',
        twoColumn: localStorage.getItem('wusiyu_twoColumn') === 'true',
        pageMargin: Number(localStorage.getItem('wusiyu_pageMargin') || 20),
        paragraphSpacing: Number(localStorage.getItem('wusiyu_paragraphSpacing') || 6)
      } : null,
      ai,
    }
  };
}

export async function initSharedData(dbGetAllBooks, ai) {
  sharedCore = await sharedModulesPromise;
  syncStorage = sharedCore.createWebStorageAdapter();
  syncRecords = await syncStorage.readRecords();
  if (localStorage.getItem(CORE_MIGRATION_KEY) !== '2') {
    const books = await dbGetAllBooks();
    const migrated = sharedCore.parseBackup(legacyBackupSnapshot(ai), {
      deviceId: getDeviceId(),
      now: Date.now(),
      legacyBooks: sharedCore.legacyBookMap(books),
    });
    const next = sharedCore.mergeRecords(syncRecords, migrated);
    await syncStorage.writeRecords(next);
    syncRecords = await syncStorage.readRecords();
    localStorage.setItem(CORE_MIGRATION_KEY, '2');
  }
}
