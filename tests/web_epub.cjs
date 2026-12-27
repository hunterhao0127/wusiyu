// node tests/web_epub.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Chromium 退出时还会写回缓存，所以由父进程清理测试目录。
if (!process.versions.electron) {
  const desktop = process.platform === 'win32' ? '01-Windows版' : '02-Mac版';
  const electron = require(`../${desktop}/node_modules/electron`);
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'wusiyu-epub-'));
  try {
    const { spawnSync } = require('node:child_process');
    const result = spawnSync(electron, [__filename, profile], { stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
  return;
}

const { app, BrowserWindow } = require('electron');
app.setPath('userData', process.argv[2]);

async function importEpub() {
  const find = selector => document.querySelector(selector);
  async function waitFor(selector) {
    for (let i = 0; i < 200; i++) {
      if (find(selector)) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(`等待 ${selector} 超时，${find('#toast').textContent}`);
  }
  await waitFor('#bookList [data-filename]');
  const title = '<img src=x onerror="window.epubRan=1">';
  const encoded = title.replace('<', '&lt;').replace('>', '&gt;');
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip');
  zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>');
  zip.file('book.opf', `<package xmlns:dc="http://purl.org/dc/elements/1.1/">
    <metadata><dc:title>${encoded}</dc:title></metadata>
    <manifest><item id="ch" href="ch.xhtml" media-type="application/xhtml+xml"/></manifest>
    <spine><itemref idref="ch"/></spine></package>`);
  // 目录只在有多个章节时显示。书名来自文件名，章节名来自正文。
  zip.file('ch.xhtml', `<html><body><h1>${encoded}</h1><p>Hello</p><h1>End</h1></body></html>`);
  const file = new File([await zip.generateAsync({ type: 'blob' })], title + '.epub');
  const transfer = new DataTransfer();
  transfer.items.add(file);
  const input = find('#fileInput');
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor('#chapterList li:nth-child(2)');
  find('#includeBooksInBackup').click();
  await waitFor('#backupBookPicker input');

  const hasFile = selector => [...document.querySelectorAll(selector)].some(el => el.dataset.filename === file.name);
  return {
    scriptRan: !!window.epubRan,
    injectedImage: !!find('img[onerror]'),
    book: find('#bookTitle').textContent === title && find('#bookList').textContent.includes(title),
    chapter: find('#chapterList li').textContent === title && find('#paragraphs').textContent.includes(title),
    libraryFilename: hasFile('#bookList [data-filename]'),
    backupFilename: hasFile('#backupBookPicker input') && find('#backupBookPicker').textContent.includes(title),
  };
}

async function checkSettingsAndWordbook() {
  const find = selector => document.querySelector(selector);
  const url = 'https://test.invalid/chat';
  const key = 'test-only-key';
  const calls = [];
  window.fetch = async (target, { headers, redirect, signal }) => {
    calls.push([target, headers.Authorization, redirect, signal instanceof AbortSignal]);
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'pong' } }] }) };
  };
  await toggleSettings();
  setProvider('custom');
  find('#customApiUrl').value = url;
  find('#apiKey').value = key;
  await saveApiKey();
  const masked = !find('#apiKey').value && find('#apiKey').placeholder === '已配置';

  find('#apiKey').value = 'unsaved';
  find('#customApiUrl').value = 'https://other.invalid/chat';
  find('#customApiUrl').dispatchEvent(new Event('input'));
  const changed = !find('#apiKey').value && find('#apiKey').placeholder !== '已配置' && find('#apiStatus').textContent.includes('重新输入');
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(name, value) {
    if (value === 'over-quota') throw new DOMException('', 'QuotaExceededError');
    return setItem.call(this, name, value);
  };
  find('#apiKey').value = 'over-quota';
  try { await saveApiKey(); } finally { Storage.prototype.setItem = setItem; }
  setProvider('deepseek');

  const text = 'word" data-fake="x';
  const translation = '<img src=x onerror="window.epubRan=1">';
  const backup = { format: 'wusiyu-learning-backup', version: 1, data: {
    ai: { provider: 'custom', api_base: 'https://backup.invalid/chat' },
    wordbook: { entry: { type: 'phrase', text, translation, source: translation } },
  } };
  const file = new File([JSON.stringify(backup)], 'restore.json');
  await importLearningData({ target: { files: [file] } });
  toggleWordbook();
  const item = find('.wb-item');
  item.click();
  return {
    calls, masked, changed,
    preserved: localStorage.wusiyu_api_key === key && localStorage.wusiyu_api_provider === 'custom'
      && localStorage.wusiyu_api_custom_url === url && find('#toast').textContent.includes('保留本机 AI 设置'),
    safe: !item.dataset.fake && find('#wbDetailText').textContent === text
      && find('#wbDetailBody').textContent.includes(translation) && !find('#wbList img, #wbDetailBody img') && !window.epubRan,
  };
}

async function checkSameNameBooks() {
  const input = document.querySelector('#fileInput');
  const toast = document.querySelector('#toast');
  const body = document.querySelector('#paragraphs');
  const first = 'The red book.';
  const second = 'The tan book.';
  const filenames = ['same.txt', 'same (2).txt'];
  const row = filename => document.querySelector(`#bookList [data-filename="${filename}"]`);
  const read = () => body.textContent.trim();
  async function waitFor(check) {
    for (let i = 0; i < 200; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(`同名 TXT 操作超时，${toast.textContent}`);
  }
  async function upload(content) {
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], filenames[0]));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => toast.textContent.includes('成功导入') && read() === content);
  }
  await upload(first);
  await upload(second);
  const saved = filenames.filter(row);
  if (saved.length !== filenames.length) return { saved };
  for (const [filename, content] of [[filenames[0], first], [filenames[1], second], [filenames[0], first]]) {
    row(filename).click();
    await waitFor(() => read() === content);
  }
  await upload(second);
  const state = await import(new URL('state.js', document.baseURI));
  await state.syncWriteChain;
  const { activeRecords, legacyBookAlias, normalizeAnchor } = state.sharedCore;
  const positions = activeRecords(state.syncRecords, 'reading-position');
  return {
    saved,
    namesAfterRepeat: [...document.querySelectorAll('#bookList [data-filename^="same"]')].map(el => el.dataset.filename).sort(),
    separateProgress: [first, second].every((content, index) => positions.some(({ payload }) =>
      payload.textAnchor === normalizeAnchor(content) && payload.bookAliases.includes(legacyBookAlias(filenames[index])))),
  };
}

async function checkDocumentImports() {
  async function upload(file, marker) {
    const transfer = new DataTransfer(); transfer.items.add(file);
    const input = document.querySelector('#fileInput'); input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 300; i++) {
      if (document.querySelector('#paragraphs').textContent.includes(marker)) return true;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error('Document import failed: ' + file.name + ': ' + document.querySelector('#toast').textContent);
  }
  const pdfText = 'Original synthetic PDF paragraph.';
  const stream = `BT /F1 14 Tf 50 700 Td (${pdfText}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const start = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  const pdfImported = await upload(new File([pdf], 'synthetic.pdf'), pdfText);
  const docxText = 'Original synthetic DOCX paragraph.';
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${docxText}</w:t></w:r></w:p></w:body></w:document>`);
  const docxImported = await upload(new File([await zip.generateAsync({ type: 'blob' })], 'synthetic.docx'), docxText);
  return { pdfImported, docxImported };
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, '../web/index.html'));
  const result = await win.webContents.executeJavaScript(`(${importEpub})()`);
  assert.deepEqual(result, {
    scriptRan: false, injectedImage: false, book: true, chapter: true, libraryFilename: true, backupFilename: true,
  });
  console.log('EPUB 书名、章节名和备份选择器均安全显示，文件名完整');
  const sameName = await win.webContents.executeJavaScript(`(${checkSameNameBooks})()`);
  assert.deepEqual(sameName, {
    saved: ['same.txt', 'same (2).txt'], namesAfterRepeat: ['same (2).txt', 'same.txt'], separateProgress: true,
  });
  console.log('同名 TXT 独立保存和记录进度，单书导入自动打开，重复导入复用同一本');
  assert.deepEqual(await win.webContents.executeJavaScript(`(${checkDocumentImports})()`), { pdfImported: true, docxImported: true });
  console.log('Web PDF 与更新后的 DOCX 解析库真实导入通过');
  const settings = await win.webContents.executeJavaScript(`(${checkSettingsAndWordbook})()`);
  assert.deepEqual(settings, {
    calls: [['https://test.invalid/chat', 'Bearer test-only-key', 'error', true]],
    masked: true, changed: true, preserved: true, safe: true,
  });
  console.log('Web 密钥显示、写入失败回滚、备份保留本机 AI 设置和单词本转义通过');
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
