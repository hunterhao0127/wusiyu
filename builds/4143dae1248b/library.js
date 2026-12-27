import {
  $, el, state, sharedCore, syncRecords, syncWriteChain, runSyncMutation,
  getDeviceId, showToast, escapeHtml, downloadBlob,
} from './state.js';
import { CURRENT_VERSION, hasApiKey, applyApiSettings } from './api-settings.js';
import { resetPageIndex, renderChapters, calcPageSize, renderPage, loadReadingHistory, syncLegacyHistory } from './reader.js';
import { syncLegacyWordbook } from './wordbook.js';

// ─── 诊断日志（诊断加强版） ───────────────────────
const DIAG_LOG = [];
function diag(msg) {
  DIAG_LOG.push(msg);
  try { console.log('[诊断] ' + msg); } catch(e) {}
}
function diagSummary() {
  return DIAG_LOG.slice(-12).join(' ⏎ ');
}
function getDiagReport() {
  const report = {
    '版本': `v${CURRENT_VERSION}`,
    'Capacitor': typeof window.Capacitor !== 'undefined' ? '可用' : '不可用',
    'Filesystem插件': (typeof window.Capacitor !== 'undefined' && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem) ? '已注册' : '未注册',
    'JSZip': typeof JSZip !== 'undefined' ? '已加载' : '未加载',
    'pdf.js': typeof pdfjsLib !== 'undefined' ? '已加载' : '未加载',
    'Mammoth': typeof mammoth !== 'undefined' ? '已加载' : '未加载',
    'localStorage': (function(){ try { localStorage.setItem('_diag','1'); localStorage.removeItem('_diag'); return '可用'; } catch(e) { return '不可用'; } })()
  };
  return report;
}

// ─── 侧栏 ──────────────────────────────────────────
export function toggleSidebar() {
  const open = el.sidebar.classList.toggle('open');
  el.sidebarOverlay.classList.toggle('active', open);
  if (open) loadBooks();
}

// ─── 书籍存储（IndexedDB） ───────────────────────
const DB_NAME = 'wusiyu_books';
const DB_VERSION = 2;
let bookDB = null;

function openBookDB() {
  return new Promise((resolve, reject) => {
    if (bookDB) return resolve(bookDB);
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('books')) {
        const store = db.createObjectStore('books', { keyPath: 'filename' });
        store.createIndex('name', 'name', { unique: false });
      }
      if (!db.objectStoreNames.contains('records')) {
        const records = db.createObjectStore('records', { keyPath: 'id' });
        records.createIndex('type', 'type', { unique: false });
        records.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = (e) => { bookDB = e.target.result; resolve(bookDB); };
    req.onerror = (e) => reject(e.target.error);
  });
}

export async function dbGetAllBooks() {
  const db = await openBookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readonly');
    const req = tx.objectStore('books').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbPutBook(book) {
  const db = await openBookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    tx.objectStore('books').put(book);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbAddImportedBook(book) {
  const db = await openBookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    const store = tx.objectStore('books');
    let saved = book;
    tx.oncomplete = () => resolve(saved);
    tx.onabort = () => reject(tx.error);

    const dot = book.filename.lastIndexOf('.');
    const base = dot > 0 ? book.filename.slice(0, dot) : book.filename;
    const prefix = base + ' (';
    const suffix = ')' + (dot > 0 ? book.filename.slice(dot) : '');
    const keys = store.getAllKeys(IDBKeyRange.bound(base, base + '\uFFFF'));
    keys.onsuccess = () => {
      const usedNames = new Set(keys.result);
      const candidates = keys.result.filter(filename => filename === book.filename
        || (filename.startsWith(prefix) && filename.endsWith(suffix)
          && /^(?:[2-9]|[1-9]\d+)$/.test(filename.slice(prefix.length, -suffix.length))));

      function checkNext() {
        const filename = candidates.pop();
        if (filename !== undefined) {
          const existing = store.get(filename);
          existing.onsuccess = () => {
            if (existing.result.bookId === book.bookId) saved = existing.result;
            else checkNext();
          };
          return;
        }
        book.filename = sharedCore.uniqueBookFilename(book.filename, usedNames);
        book.name = book.filename.replace(/\.[^.]+$/, '');
        book.bookAliases = [
          sharedCore.legacyBookAlias(book.filename, book.size),
          sharedCore.legacyBookAlias(book.filename),
        ];
        store.add(book);
      }
      checkNext();
    };
  });
}

async function dbGetBook(filename) {
  const db = await openBookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readonly');
    const req = tx.objectStore('books').get(filename);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbDeleteBook(filename) {
  const db = await openBookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    tx.objectStore('books').delete(filename);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function decodeBestText(buffer) {
  const encodings = ['utf-8', 'gb18030', 'gbk', 'windows-1252', 'iso-8859-1'];
  let best = '';
  let bestScore = Infinity;
  for (const enc of encodings) {
    try {
      const text = new TextDecoder(enc).decode(buffer);
      const bad = (text.match(/\uFFFD/g) || []).length;
      const controls = (text.match(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g) || []).length;
      const mojibake = (text.match(/[ÃÂâ�]/g) || []).length;
      const score = bad * 100 + controls * 20 + mojibake;
      if (score < bestScore) {
        bestScore = score;
        best = text;
      }
    } catch(e) {}
  }
  return best.replace(/^\uFEFF/, '').replace(/^ï»¿/, '');
}

async function readTextFile(file) {
  return decodeBestText(await file.arrayBuffer());
}

function splitLongParagraph(text, limit = 1200) {
  if (text.length <= limit) return [text];
  const parts = text.match(/[^.!?。！？]+[.!?。！？"”']*|\S+/g) || [text];
  const out = [];
  let buf = '';
  for (const part of parts) {
    if ((buf + part).length > limit && buf.trim()) {
      out.push(buf.trim());
      buf = part;
    } else {
      buf += (buf ? ' ' : '') + part;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function blocksFromParagraphs(paragraphs) {
  return paragraphs.map(text => ({
    type: /^(chapter|CHAPTER|第[一二三四五六七八九十百千0-9]+[章节回])[\s.、]?/i.test(text.trim()) ? 'heading' : 'paragraph',
    text
  }));
}

// ─── TXT 解析（纯 JS） ───────────────────────────
function parseTxt(text, filename) {
  // 归一化换行
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // 按空行分段落
  const rawParas = text.split(/\n\s*\n/).map(p => p.trim()).filter(p => p.length > 0);
  // 如果段落太少（可能没有空行），按单行分
  let paragraphs = rawParas;
  if (rawParas.length < 3) {
    paragraphs = text.split('\n').map(p => p.trim()).filter(p => p.length > 0);
  }
  paragraphs = paragraphs.flatMap(p => splitLongParagraph(p));
  // 检测章节标题（常见模式）
  const chapters = [];
  paragraphs.forEach((p, i) => {
    const t = p.trim();
    if (/^(chapter|CHAPTER|第[一二三四五六七八九十百千0-9]+[章节回])[\s.、]?/i.test(t) ||
        /^Chapter\s+\d+[:\-\.]?\s*/i.test(t)) {
      chapters.push({ title: t.slice(0, 40), start: i });
    }
  });
  return { paragraphs, chapters, blocks: blocksFromParagraphs(paragraphs) };
}

function parseHtmlBlocks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = doc.body || doc;
  const blocks = [];
  const chapters = [];

  root.querySelectorAll('script,style,noscript').forEach(n => n.remove());
  const nodes = root.querySelectorAll('h1,h2,h3,h4,h5,h6,p,blockquote,li,pre,img');
  nodes.forEach(node => {
    if (node.tagName === 'IMG') {
      const src = node.getAttribute('src');
      if (src) blocks.push({ type: 'image', src, alt: node.getAttribute('alt') || '' });
      return;
    }
    const text = (node.innerText || node.textContent || '').trim();
    if (!text) return;
    const type = /^H[1-6]$/.test(node.tagName) ? 'heading' : 'paragraph';
    if (type === 'heading') chapters.push({ title: text.slice(0, 40), start: blocks.filter(b => b.type !== 'image').length });
    splitLongParagraph(text).forEach(part => blocks.push({ type, text: part }));
  });

  if (blocks.length === 0) return parseTxt(root.innerText || root.textContent || html, '');
  const paragraphs = blocks.filter(b => b.type !== 'image' && b.text).map(b => b.text);
  return { blocks, paragraphs, chapters };
}

function mimeFromPath(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  return {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml'
  }[ext] || 'application/octet-stream';
}

function pathDir(path) {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
}

function normalizePath(path) {
  const stack = [];
  path.split('/').forEach(part => {
    if (!part || part === '.') return;
    if (part === '..') stack.pop();
    else stack.push(part);
  });
  return stack.join('/');
}

async function validateBookFileSignature(file, ext) {
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const startsWith = (...codes) => codes.every((code, i) => bytes[i] === code);
  if ((ext === '.epub' || ext === '.docx') && !startsWith(0x50, 0x4b)) {
    const label = ext === '.epub' ? 'EPUB' : 'DOCX';
    throw new Error(`${label} 文件格式不正确，可能是文件损坏或扩展名不匹配`);
  }
  if (ext === '.pdf' && !startsWith(0x25, 0x50, 0x44, 0x46)) {
    throw new Error('PDF 文件格式不正确，可能是文件损坏或扩展名不匹配');
  }
}

// ─── EPUB 解析（JSZip 直接解析，更可靠） ────────
async function parseEpub(file) {
  if (typeof JSZip === 'undefined') throw new Error('EPUB 解析库未加载 (检查 lib/jszip.min.js)');
  diag('parseEpub: 开始解析 ' + file.name);
  let zip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
    diag('parseEpub: ZIP 加载成功, 条目数=' + Object.keys(zip.files).length);
  } catch(e) {
    diag('parseEpub: ZIP 加载失败 - ' + e.message);
    throw new Error('EPUB 文件无法解析，可能是文件损坏、下载不完整，或扩展名改错了');
  }

  // 1. 找 OPF 路径（container.xml）
  const contFile = zip.file('META-INF/container.xml');
  if (!contFile) { diag('parseEpub: 无 META-INF/container.xml'); throw new Error('EPUB 缺少 META-INF/container.xml'); }
  const containerXml = await contFile.async('text');
  const opfMatch = containerXml.match(/full-path="([^"]+)"/);
  if (!opfMatch) { diag('parseEpub: container.xml 无 full-path'); throw new Error('EPUB 缺少 container.xml 的 full-path'); }
  const opfPath = opfMatch[1].replace(/\\/g, '/');
  diag('parseEpub: OPF 路径 = ' + opfPath);

  // 2. 读 OPF 找 spine 顺序 + manifest
  const opfFile = zip.file(opfPath);
  if (!opfFile) { diag('parseEpub: OPF 文件不存在 ' + opfPath); throw new Error('EPUB 中找不到 OPF 文件: ' + opfPath); }
  const opfXml = await opfFile.async('text');
  const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : '';
  diag('parseEpub: OPF 读取成功, 长度=' + opfXml.length + ', opfDir=' + (opfDir || '(根目录)'));

  const manifest = {};
  // 兼容两种属性顺序: <item id="x" href="y"> 和 <item href="y" id="x">
  const manRegex = /<item\s+[^>]*(?:id="([^"]+)"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*id="([^"]+)")[^>]*>/g;
  let m;
  while ((m = manRegex.exec(opfXml)) !== null) {
    if (m[1] !== undefined) manifest[m[1]] = m[2];
    else manifest[m[4]] = m[3];
  }
  diag('parseEpub: manifest 条目数 = ' + Object.keys(manifest).length);

  const spineIds = [];
  const spineRegex = /<itemref\s+[^>]*idref="([^"]+)"/g;
  while ((m = spineRegex.exec(opfXml)) !== null) spineIds.push(m[1]);
  diag('parseEpub: spine 章节数 = ' + spineIds.length);

  // 3. 按 spine 顺序读取每章文字和图片
  const blocks = [];
  const chapters = [];
  let missing = 0, empty = 0;
  for (const id of spineIds) {
    const href = manifest[id];
    if (!href) { missing++; continue; }
    const relPath = (opfDir + href).replace(/\/+/g, '/');
    const file = zip.file(relPath);
    if (!file) { missing++; continue; }
    const html = await file.async('text');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const sectionDir = pathDir(relPath);
    doc.querySelectorAll('script,style,noscript').forEach(n => n.remove());
    const nodes = doc.body ? doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,blockquote,li,pre,img') : [];
    const before = blocks.length;

    for (const node of nodes) {
      if (node.tagName === 'IMG') {
        const src = node.getAttribute('src');
        if (!src || /^https?:|^data:/i.test(src)) {
          if (src) blocks.push({ type: 'image', src, alt: node.getAttribute('alt') || '' });
          continue;
        }
        const imgPath = normalizePath(sectionDir + src);
        const imgFile = zip.file(imgPath);
        if (!imgFile) continue;
        const base64 = await imgFile.async('base64');
        blocks.push({ type: 'image', src: `data:${mimeFromPath(imgPath)};base64,${base64}`, alt: node.getAttribute('alt') || '' });
        continue;
      }

      const text = (node.innerText || node.textContent || '').trim();
      if (!text) continue;
      const type = /^H[1-6]$/.test(node.tagName) ? 'heading' : 'paragraph';
      if (type === 'heading') chapters.push({ title: text.slice(0, 40), start: blocks.filter(b => b.type !== 'image').length });
      splitLongParagraph(text).forEach(part => blocks.push({ type, text: part }));
    }
    if (blocks.length === before) empty++;
  }
  diag('parseEpub: 解析完成 blocks=' + blocks.length + ', 缺文件=' + missing + ', 空章节=' + empty);

  if (blocks.length === 0) {
    const detail = 'manifest=' + Object.keys(manifest).length + ' spine=' + spineIds.length + ' 缺文件=' + missing;
    throw new Error('EPUB 无法解析出文字内容 [' + detail + ']');
  }
  const paragraphs = blocks.filter(b => b.type !== 'image' && b.text).map(b => b.text);
  return { blocks, paragraphs, chapters };
}

// ─── PDF 解析（pdf.js） ──────────────────────────
async function parsePdf(file) {
  if (typeof pdfjsLib === 'undefined') throw new Error('PDF 解析库未加载');
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'builds/4143dae1248b/lib/pdf.worker.min.js';
  } catch(e) {}
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false }).promise;
  let fullText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    try {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const lineText = content.items.map(item => item.str).join(' ');
      fullText += lineText + '\n\n';
    } catch(e) { /* 跳过损坏页 */ }
  }
  if (!fullText.trim()) throw new Error('PDF 无法提取文字（可能是扫描版）');
  return fullText;
}

// ─── DOCX 解析（mammoth） ────────────────────────
async function parseDocx(file) {
  if (typeof mammoth === 'undefined') throw new Error('DOCX 解析库未加载');
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  if (!result.value || !result.value.trim()) throw new Error('DOCX 无法解析出文字');
  return result.value;
}

// ─── 微信传书入口（Android 原生调用） ───────────
export async function importBookFromPath(path) {
  if (typeof window.Capacitor === 'undefined') {
    showToast('请在微信中选择「用其他应用打开」→ 务思语', 'error');
    return;
  }
  try {
    diag('importBookFromPath: ' + path);
    const { Filesystem } = window.Capacitor.Plugins;
    // 不传 encoding → 插件自动返回 base64 编码（Android 原生：charset=null 时走 readFileAsBase64EncodedData）
    const result = await Filesystem.readFile({ path });
    diag('Filesystem.readFile 成功, data长度=' + (result.data ? result.data.length : 0));
    const bin = atob(result.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes]);
    const filename = path.split(/[\\/]/).pop();
    // 保证扩展名存在：没有扩展名的文件一律按 .txt 处理（正文纯文本优先）
    const finalName = filename.includes('.') ? filename : filename + '.txt';
    const file = new File([blob], finalName);

    showToast('正在导入: ' + filename + '...');
    const book = await importBookFile(file);
    await loadBooks();
    openBook(book.filename);
    showToast('✅ 已导入: ' + book.name, 'success');
  } catch(e) {
    diag('importBookFromPath 失败: ' + e.message);
    let extra = '';
    try {
      const rep = getDiagReport();
      const bad = Object.entries(rep).filter(([k,v]) => String(v).includes('未') || String(v).includes('不可'));
      if (bad.length) extra = ' | 自检异常: ' + bad.map(([k,v]) => k + '=' + v).join(', ');
    } catch(e2) {}
    showToast('导入失败: ' + e.message + extra, 'error');
    console.log('【诊断日志】' + diagSummary());
  }
}

// ─── 导入书籍（FileReader 解析） ─────────────────
async function fileBookId(file) {
  if (!globalThis.crypto?.subtle) throw new Error('当前浏览器无法计算书籍身份');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return 'sha256:' + [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

async function importBookFile(file) {
  const ext = '.' + file.name.split('.').pop().toLowerCase();
  const supported = ['.txt', '.epub', '.pdf', '.docx', '.html', '.htm'];
  if (!supported.includes(ext)) throw new Error(`不支持 ${ext} 格式`);
  await validateBookFileSignature(file, ext);

  let text = null;
  let paragraphs = [];
  let chapters = [];
  let blocks = [];

  if (ext === '.txt') {
    text = await readTextFile(file);
    const parsed = parseTxt(text, file.name);
    paragraphs = parsed.paragraphs;
    chapters = parsed.chapters;
    blocks = parsed.blocks;
  } else if (ext === '.html' || ext === '.htm') {
    text = await readTextFile(file);
    const parsed = parseHtmlBlocks(text);
    paragraphs = parsed.paragraphs;
    chapters = parsed.chapters;
    blocks = parsed.blocks;
  } else if (ext === '.epub') {
    const parsed = await parseEpub(file);
    paragraphs = parsed.paragraphs;
    chapters = parsed.chapters;
    blocks = parsed.blocks;
  } else if (ext === '.pdf') {
    text = await parsePdf(file);
    const parsed = parseTxt(text, file.name);
    paragraphs = parsed.paragraphs;
    chapters = parsed.chapters;
    blocks = parsed.blocks;
  } else if (ext === '.docx') {
    text = await parseDocx(file);
    const parsed = parseTxt(text, file.name);
    paragraphs = parsed.paragraphs;
    chapters = parsed.chapters;
    blocks = parsed.blocks;
  }

  if (paragraphs.length === 0) throw new Error('无法解析此书内容');

  const bookId = await fileBookId(file);
  const book = {
    bookId,
    filename: file.name,
    ext: ext.slice(1),
    size: file.size,
    sourceBlob: file.slice(0, file.size, file.type || 'application/octet-stream'),
    addedAt: Date.now(),
    blocks,
    paragraphs,
    chapters
  };

  return dbAddImportedBook(book);
}

// ─── 书籍列表 ─────────────────────────────────────
async function loadBooks() {
  try {
    const books = await dbGetAllBooks();
    state.books = books.map(b => ({
      bookId: b.bookId || sharedCore.legacyBookAlias(b.filename, b.size),
      bookAliases: b.bookAliases || [sharedCore.legacyBookAlias(b.filename, b.size), sharedCore.legacyBookAlias(b.filename)],
      filename: b.filename, name: b.name, ext: b.ext, size: b.size,
      size_str: b.size > 1048576 ? (b.size/1048576).toFixed(1)+'MB' : (b.size/1024).toFixed(0)+'KB'
    }));
    if (state.books.length === 0) {
      el.bookList.innerHTML = '<li style="color:var(--text-secondary);padding:12px;font-size:13px;">暂无书籍，点击下方导入</li>';
      return;
    }
    el.bookList.innerHTML = state.books.map(b =>
      `<li class="${state.currentBook && state.currentBook.filename === b.filename ? 'active' : ''}"
           data-filename="${escapeHtml(b.filename)}">
         <span class="ext">${escapeHtml(b.ext)}</span>
         <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(b.name)}</span>
         <span style="font-size:11px;color:var(--text-secondary);flex-shrink:0;">${escapeHtml(b.size_str || '')}</span>
         <button class="del-book" title="删除">✕</button>
       </li>`
    ).join('');
  } catch(e) {
    el.bookList.innerHTML = '<li>加载失败: ' + escapeHtml(e.message) + '</li>';
  }
}

// ─── 删除书籍 ────────────────────────────────────
el.bookList.addEventListener('click', function(e) {
  const item = e.target.closest('li[data-filename]');
  if (!item) return;
  if (e.target.closest('.del-book')) deleteBook(item.dataset.filename);
  else openBook(item.dataset.filename);
});

async function deleteBook(filename) {
  if (!confirm(`确定删除「${filename}」吗？`)) return;
  try {
    await dbDeleteBook(filename);
    localStorage.removeItem('wusiyu_history_' + filename);
    if (state.currentBook && state.currentBook.filename === filename) {
      state.currentBook = null;
      state.blocks = [];
      state.paraBlockIndexes = [];
      state.paragraphs = [];
      el.bookTitle.textContent = '务思语';
      el.paragraphs.innerHTML = '';
      el.emptyState.style.display = 'flex';
    }
    showToast('已删除', 'success');
    loadBooks();
  } catch(e) {
    showToast('删除失败: ' + e.message, 'error');
  }
}

// ─── 打开书籍 ─────────────────────────────────────
async function openBook(filename) {
  toggleSidebar();
  showToast('正在加载...');

  try {
    const book = await dbGetBook(filename);
    if (!book) { showToast('书籍不存在', 'error'); return; }

    state.currentBook = {
      bookId: book.bookId || sharedCore.legacyBookAlias(book.filename, book.size),
      bookAliases: book.bookAliases || [sharedCore.legacyBookAlias(book.filename, book.size), sharedCore.legacyBookAlias(book.filename)],
      filename: book.filename,
      name: book.name,
      ext: book.ext,
      size: book.size,
    };
    state.blocks = (book.blocks && book.blocks.length)
      ? book.blocks
      : (book.paragraphs || []).map(text => ({ type: 'paragraph', text }));
    state.paraBlockIndexes = [];
    state.paragraphs = [];
    state.blocks.forEach((block, idx) => {
      if ((block.type === 'paragraph' || block.type === 'heading') && block.text) {
        state.paraBlockIndexes.push(idx);
        state.paragraphs.push(block.text);
      }
    });
    state.chapters = book.chapters || [];
    state.currentChapter = 0;
    state.currentParaIndex = 0;
    resetPageIndex();

    el.bookTitle.textContent = book.name;
    el.emptyState.style.display = 'none';
    el.readingArea.style.display = '';

    // 恢复阅读历史
    const history = loadReadingHistory(filename);
    if (history && history.paraIndex < state.blocks.length) {
      state.currentParaIndex = history.paraIndex;
      for (let i = state.chapters.length - 1; i >= 0; i--) {
        const blockStart = state.paraBlockIndexes[state.chapters[i].start] || 0;
        if (state.currentParaIndex >= blockStart) {
          state.currentChapter = i;
          break;
        }
      }
    }

    // 渲染章节列表
    renderChapters();
    // 计算页大小
    calcPageSize();
    // 渲染当前页
    renderPage();
  } catch(e) {
    showToast('加载失败: ' + e.message, 'error');
  }
}

// ─── 拖拽导入书籍 ──────────────────────────────────
const dropOverlay = $('dropOverlay');
let dragCounter = 0;

document.addEventListener('dragenter', function(e) {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.add('active');
});

document.addEventListener('dragleave', function(e) {
  e.preventDefault();
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    dropOverlay.classList.remove('active');
  }
});

document.addEventListener('dragover', function(e) {
  e.preventDefault();
});

document.addEventListener('drop', function(e) {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.remove('active');
  const files = Array.from(e.dataTransfer.files);
  uploadFiles(files);
});

// ─── 文件选择上传 ──────────────────────────────────
export async function handleFileSelect(event) {
  const files = Array.from(event.target.files);
  if (files.length === 0) return;
  event.target.value = '';
  uploadFiles(files);
}

async function uploadFiles(files) {
  const supported = ['.txt', '.epub', '.pdf', '.docx', '.html', '.htm'];
  let success = 0;
  let failed = 0;
  let importedBook;

  for (const file of files) {
    const ext = '.' + file.name.split('.').pop().toLowerCase();
    if (!supported.includes(ext)) {
      showToast(`不支持 ${ext} 格式`, 'error');
      failed++;
      continue;
    }
    if (file.size > 100 * 1024 * 1024) {
      showToast(`「${file.name}」超过 100 MB 上限`, 'error');
      failed++;
      continue;
    }

    showToast(`正在导入: ${file.name}...`);

    try {
      importedBook = await importBookFile(file);
      success++;
    } catch(e) {
      showToast(`导入失败: ${e.message}`, 'error');
      failed++;
    }
  }

  // 刷新书籍列表
  await loadBooks();

  // 如果只上传了一本书，自动打开
  if (files.length === 1 && success === 1) {
    openBook(importedBook.filename);
  }

  if (success > 0) {
    showToast(`✅ 成功导入 ${success} 本书`, 'success');
  }
}

function downloadJson(filename, value) {
  downloadBlob(filename, new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
}

export async function toggleBookBackupOptions() {
  const picker = $('backupBookPicker');
  const enabled = $('includeBooksInBackup').checked;
  picker.style.display = enabled ? 'block' : 'none';
  if (enabled) await renderBackupBookPicker();
}

export async function renderBackupBookPicker() {
  const picker = $('backupBookPicker');
  const books = await dbGetAllBooks();
  if (!books.length) {
    picker.innerHTML = '<div style="font-size:12px;color:var(--text-secondary);">书库中还没有书籍。</div>';
    return;
  }
  picker.innerHTML = books.map(book => {
    const available = book.sourceBlob instanceof Blob;
    const note = available ? formatFileSize(book.sourceBlob.size) : '需要重新导入原文件';
    return `<label style="display:flex;align-items:flex-start;gap:8px;padding:5px 2px;${available ? 'cursor:pointer;' : 'opacity:.6;'}">
      <input type="checkbox" class="backup-book-choice" data-filename="${escapeHtml(book.filename)}" ${available ? '' : 'disabled'} />
      <span style="min-width:0;"><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(book.name || book.filename)}</span><span style="font-size:11px;color:var(--text-secondary);">${escapeHtml(note)}</span></span>
    </label>`;
  }).join('');
}

function formatFileSize(size) {
  return size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

function selectedBackupBookNames() {
  return [...document.querySelectorAll('.backup-book-choice:checked')].map(input => input.dataset.filename);
}

export async function exportLearningData() {
  try {
    await syncWriteChain;
    const backup = sharedCore.exportBackup(syncRecords, { deviceId: getDeviceId() });
    const date = new Date().toISOString().slice(0, 10);
    if (!$('includeBooksInBackup').checked) {
      downloadJson(`务思语-学习数据-${date}.json`, backup);
      showToast('✅ 学习数据已导出', 'success');
      return;
    }

    const names = selectedBackupBookNames();
    if (!names.length) throw new Error('请先勾选要导出的书籍');
    if (names.length > 200) throw new Error('一次最多导出 200 本书');
    const books = await Promise.all(names.map(dbGetBook));
    const totalSize = books.reduce((sum, book) => sum + (book?.sourceBlob?.size || 0), 0);
    if (totalSize > 500 * 1024 * 1024) throw new Error('所选书籍总大小超过 500 MB');

    const zip = new JSZip();
    backup.books = [];
    for (let index = 0; index < books.length; index++) {
      const book = books[index];
      if (!(book?.sourceBlob instanceof Blob)) throw new Error(`「${book?.name || names[index]}」需要重新导入原文件`);
      if (book.sourceBlob.size > 100 * 1024 * 1024) throw new Error(`「${book.name}」超过 100 MB 上限`);
      const actualBookId = await fileBookId(book.sourceBlob);
      if (actualBookId !== book.bookId) throw new Error(`「${book.name}」原文件校验失败，请重新导入`);
      const archivePath = sharedCore.archiveBookPath(index, book.filename);
      backup.books.push({
        bookId: book.bookId,
        filename: book.filename,
        archivePath,
        size: book.sourceBlob.size,
        mediaType: book.sourceBlob.type || 'application/octet-stream',
      });
      zip.file(archivePath, book.sourceBlob);
    }
    zip.file('backup.json', JSON.stringify(backup, null, 2));
    const archive = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    downloadBlob(`务思语-完整备份-${date}.zip`, archive);
    showToast(`✅ 已导出学习数据和 ${books.length} 本书`, 'success');
  } catch(e) {
    showToast('导出失败: ' + e.message, 'error');
  }
}

async function applyLearningBackup(backup) {
    const books = await dbGetAllBooks();
    const imported = sharedCore.parseBackup(backup, {
      deviceId: getDeviceId(),
      now: Date.now(),
      legacyBooks: sharedCore.legacyBookMap(books),
    });
    // 备份不能修改正在使用本机密钥的服务地址。
    const keepApi = hasApiKey();
    const records = keepApi ? imported.filter(record => record.type !== 'ai-settings') : imported;
    await runSyncMutation(current => sharedCore.mergeRecords(current, records));
    const settings = sharedCore.activeRecords(syncRecords, 'reading-settings')[0]?.payload || {};
    if (['light', 'sepia', 'dark'].includes(settings.theme)) localStorage.setItem('wusiyu_theme', settings.theme);
    if (Number.isFinite(Number(settings.fontSize))) localStorage.setItem('wusiyu_fontSize', String(settings.fontSize));
    if (Number.isFinite(Number(settings.lineHeight))) localStorage.setItem('wusiyu_lineHeight', String(settings.lineHeight));
    if (['classic', 'gentle', 'minimal'].includes(settings.wordbookTheme)) localStorage.setItem('wusiyu_wbTheme', settings.wordbookTheme);
    if (['paged', 'scroll'].includes(settings.readingMode)) localStorage.setItem('wusiyu_readingMode', settings.readingMode);
    if (typeof settings.twoColumn === 'boolean') localStorage.setItem('wusiyu_twoColumn', String(settings.twoColumn));
    if (Number.isFinite(Number(settings.pageMargin))) localStorage.setItem('wusiyu_pageMargin', String(settings.pageMargin));
    if (Number.isFinite(Number(settings.paragraphSpacing))) localStorage.setItem('wusiyu_paragraphSpacing', String(settings.paragraphSpacing));
    if (!keepApi && !hasApiKey()) applyApiSettings(sharedCore.activeRecords(syncRecords, 'ai-settings')[0]?.payload || {});
    syncLegacyWordbook();
    syncLegacyHistory();
    return records.length !== imported.length ? '，已保留本机 AI 设置' : '';
}

async function importBookArchive(file) {
  const zip = await JSZip.loadAsync(file);
  const entries = Object.entries(zip.files).filter(([, entry]) => !entry.dir);
  if (entries.length > 201) throw new Error('备份内文件数超过上限');
  for (const [path, entry] of entries) {
    const originalPath = entry.unsafeOriginalName || path;
    if (path !== 'backup.json' && !sharedCore.safeBookArchivePath(path)) throw new Error(`备份包含危险路径: ${originalPath}`);
    if (originalPath.includes('..') || originalPath.startsWith('/') || originalPath.includes('\\')) {
      throw new Error(`备份包含危险路径: ${originalPath}`);
    }
  }
  const manifestEntry = zip.file('backup.json');
  if (!manifestEntry) throw new Error('ZIP 中缺少 backup.json');
  const backup = JSON.parse(await manifestEntry.async('text'));
  sharedCore.parseBackup(backup, { deviceId: getDeviceId(), now: Date.now(), legacyBooks: {} });
  const manifest = sharedCore.validateBookManifest(backup.books);

  const currentBooks = await dbGetAllBooks();
  const knownIds = new Set(currentBooks.map(book => book.bookId).filter(Boolean));
  const usedNames = new Set(currentBooks.map(book => book.filename));
  const supported = new Set(['.txt', '.epub', '.pdf', '.docx', '.html', '.htm']);
  let importedCount = 0;
  let skippedCount = 0;
  const failures = [];
  let actualTotal = 0;

  for (const item of manifest) {
    try {
      const filename = item.filename;
      const ext = sharedCore.bookExtension(filename);
      if (!supported.has(ext)) throw new Error('书籍文件名或格式无效');
      const entry = zip.file(item.archivePath);
      if (!entry) throw new Error('原文件缺失');
      const declaredSize = Number(item.size);
      if (!Number.isFinite(declaredSize) || declaredSize < 0 || declaredSize > 100 * 1024 * 1024) throw new Error('书籍大小超过上限');
      const knownUncompressed = Number(entry._data?.uncompressedSize);
      if (Number.isFinite(knownUncompressed) && knownUncompressed > 100 * 1024 * 1024) throw new Error('书籍解压大小超过上限');
      if (knownIds.has(item.bookId)) { skippedCount++; continue; }
      const blob = await entry.async('blob');
      actualTotal += blob.size;
      if (blob.size !== declaredSize || blob.size > 100 * 1024 * 1024 || actualTotal > 500 * 1024 * 1024) throw new Error('书籍大小校验失败');
      if (await fileBookId(blob) !== item.bookId) throw new Error('SHA-256 校验失败');
      const restoredName = sharedCore.uniqueBookFilename(filename, usedNames);
      const restoredFile = new File([blob], restoredName, { type: item.mediaType || blob.type });
      const book = await importBookFile(restoredFile);
      usedNames.add(book.filename);
      knownIds.add(item.bookId);
      importedCount++;
    } catch(e) {
      failures.push(`${item?.filename || '未知书籍'}: ${e.message}`);
    }
  }
  const apiNotice = await applyLearningBackup(backup);
  return { importedCount, skippedCount, failures, apiNotice };
}

export async function importLearningData(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;

  try {
    if (file.name.toLowerCase().endsWith('.zip')) {
      const result = await importBookArchive(file);
      const failedText = result.failures.length ? `，${result.failures.length} 本失败` : '';
      showToast(`✅ 已恢复 ${result.importedCount} 本，跳过 ${result.skippedCount} 本${failedText}${result.apiNotice}，正在刷新`, result.failures.length ? 'error' : 'success');
    } else {
      const apiNotice = await applyLearningBackup(JSON.parse(await file.text()));
      showToast(`✅ 学习数据已导入${apiNotice}，正在刷新`, 'success');
    }

    setTimeout(() => location.reload(), 800);
  } catch(e) {
    showToast('导入失败: ' + e.message, 'error');
  }
}

export async function initLibrary() {
  // 📚 冷启动传书兜底：微信/文件管理器打开时原生先把路径写入
  // window.__pendingImportPath（WebView 未就绪也能写入），页面加载完成后再检查
  // 轮询 10 次（20 秒），覆盖原生 evaluateJavascript 较晚到达的情况
  let pendingChecked = 0;
  const tryPendingImport = async () => {
    if (window.__pendingImportPath) {
      const pendingPath = window.__pendingImportPath;
      window.__pendingImportPath = null;
      try { await importBookFromPath(pendingPath); return true; }
      catch (e) { console.error('导入失败', e); return true; }
    }
    return false;
  };
  if (!(await tryPendingImport())) {
    const timer = setInterval(async () => {
      pendingChecked++;
      if (await tryPendingImport() || pendingChecked >= 10) clearInterval(timer);
    }, 2000);
  }

  // 加载书籍列表
  await loadBooks();

  // 首次使用：导入示例书
  if (state.books.length === 0) {
    const sample = {
      bookId: sharedCore.legacyBookAlias('The Wonderful World of Words.txt', 0),
      bookAliases: [sharedCore.legacyBookAlias('The Wonderful World of Words.txt', 0), sharedCore.legacyBookAlias('The Wonderful World of Words.txt')],
      filename: 'The Wonderful World of Words.txt',
      name: 'The Wonderful World of Words',
      ext: 'txt',
      size: 0,
      addedAt: Date.now(),
      paragraphs: [
        'Chapter 1: The Magic of Words',
        'Language is one of the most magnificent tools that human beings have ever developed. It allows us to share our thoughts, express our emotions, and connect with one another across vast distances of space and time.',
        'Every word in our vocabulary is like a tiny window into the world. When we learn a new word, we are not just memorizing a definition; we are gaining a new way of seeing and understanding the world around us.',
        'The English language contains over one million words, making it one of the richest and most expressive languages on Earth. Yet the average person uses only about twenty thousand words in their daily life.',
        'Chapter 2: The Power of Reading',
        'Reading is a journey of discovery. When you open a book, you open a door to new ideas, new worlds, and new possibilities. Every page you turn is a step forward on your path to knowledge.',
        'Great readers are not born; they are made. The secret is simple: read a little every day. Even fifteen minutes of daily reading can transform your vocabulary, your imagination, and your understanding of the world.',
        'Do not worry about understanding every single word. When you encounter an unfamiliar word, let your curiosity guide you. Look it up, learn its meaning, and add it to your wordbook. Each new word is a small victory.',
        'Chapter 3: Words Are Tools',
        'Think of words as tools in a toolbox. A carpenter would not try to build a house with only a hammer. In the same way, you need a variety of words to express yourself clearly and effectively.',
        'The more words you know, the more precisely you can think. Studies show that vocabulary size is closely linked to academic success, career advancement, and even emotional intelligence.',
        'As you read this book, tap on any word you do not know. The translation popup will appear instantly. Click the button to add it to your wordbook for later reference.',
        'Chapter 4: Your Journey Begins',
        'You are now ready to begin your own journey with words. Remember: consistency beats intensity. Read a little every day, mark the words that matter to you, and review them regularly.',
        'The wonderful world of words is waiting for you. Open your heart to it, and it will open its treasures to you. Happy reading!'
      ],
      chapters: [
        { title: 'Chapter 1: The Magic of Words', start: 0 },
        { title: 'Chapter 2: The Power of Reading', start: 4 },
        { title: 'Chapter 3: Words Are Tools', start: 8 },
        { title: 'Chapter 4: Your Journey Begins', start: 12 }
      ]
    };
    await dbPutBook(sample);
    await loadBooks();
  }

  // 如果有书籍，加载第一本
  if (state.books.length > 0) {
    // 不自动打开，让用户自己选择
  }
}
