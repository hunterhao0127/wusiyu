import {
  $, el, state, showToast, escapeHtml, sharedCore, syncRecords,
  getDeviceId, runSyncMutation, readStoredObject, downloadBlob,
} from './state.js';
import { translateWord, translateSentence } from './api-settings.js';
import {
  addWbButtonToPopup, addToWordbook, detectType, getCurrentBookTitle,
  applyWordHighlights, applyPhraseSentenceToDOM,
} from './wordbook.js';

let buildingPageIndex = false;
let readerControls = null;
let annotationUI = null;
let readerSettingsTimer = null;

// ─── 主题 ──────────────────────────────────────────
export function setTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('wusiyu_theme', theme);
  document.querySelectorAll('.theme-btn[data-theme]').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === theme);
  });
  scheduleReaderSettingsSave();
}

// ─── 标记下划线配色 ──────────────────────────────
export function setWbTheme(wbTheme) {
  localStorage.setItem('wusiyu_wbTheme', wbTheme);
  document.documentElement.setAttribute('data-wb-theme', wbTheme);
  document.querySelectorAll('.wb-theme-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.wbTheme === wbTheme);
  });
  scheduleReaderSettingsSave();
}

// ─── 字号 / 行距 ──────────────────────────────────
export function setFontSize(val) {
  state.fontSize = parseInt(val);
  document.documentElement.style.setProperty('--font-size', state.fontSize + 'px');
  localStorage.setItem('wusiyu_fontSize', state.fontSize);
  $('fontSizeValue').textContent = state.fontSize;
  scheduleReaderSettingsSave();
}
export function setLineHeight(val) {
  state.lineHeight = parseFloat(val);
  document.documentElement.style.setProperty('--line-height', state.lineHeight);
  localStorage.setItem('wusiyu_lineHeight', state.lineHeight);
  $('lineHeightValue').textContent = state.lineHeight.toFixed(1);
  scheduleReaderSettingsSave();
}

function currentReaderSettings() {
  return sharedCore.normalizeReaderSettings({
    ...(state.readerSettings || {}),
    theme: state.theme,
    fontSize: state.fontSize,
    lineHeight: state.lineHeight,
    wordbookTheme: localStorage.getItem('wusiyu_wbTheme') || 'classic',
  });
}

function scheduleReaderSettingsSave() {
  if (!sharedCore || !state.readerSettings) return;
  clearTimeout(readerSettingsTimer);
  const saved = sharedCore.activeRecords(syncRecords, 'reading-settings')[0]?.payload;
  if (sharedCore.sameReaderSettings(currentReaderSettings(), saved)) return;
  readerSettingsTimer = setTimeout(() => {
    const record = sharedCore.createReadingSettingsRecord(currentReaderSettings(), {
      now: Date.now(), deviceId: getDeviceId(),
    });
    runSyncMutation(current => sharedCore.mergeRecords(current, [record]));
  }, 180);
}

async function changeReaderDisplaySettings(settings) {
  state.readerSettings = sharedCore.normalizeReaderSettings(settings);
  localStorage.setItem('wusiyu_readingMode', state.readerSettings.readingMode);
  localStorage.setItem('wusiyu_twoColumn', String(state.readerSettings.twoColumn));
  localStorage.setItem('wusiyu_pageMargin', state.readerSettings.pageMargin);
  localStorage.setItem('wusiyu_paragraphSpacing', state.readerSettings.paragraphSpacing);
  resetPageIndex();
  if (state.blocks.length) renderPage();
  scheduleReaderSettingsSave();
}

export function renderChapters() {
  if (!state.chapters || state.chapters.length <= 1) {
    el.chapterList.innerHTML = '<li style="color:var(--text-secondary);font-size:13px;">无章节信息</li>';
    return;
  }
  el.chapterList.replaceChildren();
  state.chapters.forEach((ch, i) => {
    const item = document.createElement('li');
    item.textContent = ch.title;
    item.classList.toggle('active', i === state.currentChapter);
    item.addEventListener('click', () => goToChapter(i));
    el.chapterList.appendChild(item);
  });
}

function goToChapter(idx) {
  if (!state.chapters[idx]) return;
  state.currentChapter = idx;
  state.currentParaIndex = state.paraBlockIndexes[state.chapters[idx].start] || 0;
  state._currentPageEnd = 0; // 重置页缓存
  renderPage();
  // 高亮
  el.chapterList.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === idx));
}

// ─── 分页 ──────────────────────────────────────────
export function calcPageSize() {
  // 不再估算，渲染时动态填满视口
  state.pageSize = 999; // 极大值，由 renderPage 按实际空间修剪
}

export function resetPageIndex() {
  state.pageStarts = [0];
  state.pageEnds = [];
}

export function renderPage() {
  const start = state.currentParaIndex;
  const total = state.blocks.length;

  if (total === 0) {
    el.emptyState.style.display = 'block';
    el.readingArea.style.display = 'none';
    return;
  }

  el.emptyState.style.display = 'none';
  el.readingArea.style.display = 'block';

  // 逐段渲染，实时测量高度，装满为止
  const container = el.paragraphs;
  // ⭐ 保存当前滚动位置，重建后恢复（避免跳回本页顶端）
  const prevScroll = container.scrollTop;
  const prevParaScrolls = [];
  container.querySelectorAll('.paragraph').forEach(p => prevParaScrolls.push(p.scrollTop));
  container.innerHTML = '';

  // 计算段落容器的固定高度：视口 - topbar - main padding - nav - jump
  const topbarH = 56;
  const mainPad = 30;
  const navH = (el.pageNum?.offsetHeight || 40) + 16 + 53;
  const availH = window.innerHeight - topbarH - mainPad - navH;
  container.style.height = Math.max(150, availH) + 'px';

  if (state.readerSettings?.readingMode === 'scroll') {
    for (let i = 0; i < total; i++) container.appendChild(renderBlock(state.blocks[i], i));
    applyPhraseSentenceToDOM(container);
    annotationUI?.applyHighlights(container);
    state._currentPageEnd = total;
    highlightCurrentChapter();
    readerControls?.setProgress(sharedCore.readingProgress(start, total));
    requestAnimationFrame(() => {
      const target = container.querySelector(`[data-block-index="${start}"]`);
      if (target) container.scrollTop = Math.max(0, target.offsetTop - container.offsetTop);
    });
    return;
  }

  // 一行的大约高度（用于判断"短段落"）
  const lineH = state.fontSize * state.lineHeight;

  // 一次性渲染所有候选段落
  let paraCount = 0;
  for (let i = start; i < total && paraCount < 80; i++) {
    container.appendChild(renderBlock(state.blocks[i], i));
    paraCount++;
  }

  // 词组/句子高亮：直接在 DOM 中搜文本节点包装
  applyPhraseSentenceToDOM(container);

  // 从后往前删，短段落有容差空间
  const useColumns = state.readerSettings?.twoColumn && window.innerWidth > 900;
  const overflowAmount = () => useColumns
    ? container.scrollWidth - container.clientWidth
    : container.scrollHeight - container.clientHeight;
  while (paraCount > 0) {
    const overflow = overflowAmount();
    if (overflow <= 2) break;

    // 检查最后一段是不是"短段落"（高度≈1行）
    const last = container.lastChild;
    const lastH = last.getBoundingClientRect().height;

    // 短段落（≤1.5行高）允许溢出 1 行高度
    const tolerance = (lastH <= lineH * 1.5) ? lineH * 1.2 : 2;

    if (overflow <= tolerance) break;

    container.removeChild(last);
    paraCount--;
  }

  // 如果只剩 1 个短段落，尝试看能不能再多加一段
  if (paraCount === 1 && total - start > 1) {
    const onlyOne = container.firstChild;
    const onlyH = onlyOne.getBoundingClientRect().height;
    if (onlyH <= lineH * 2) {
      // 只有一段而且是短的，强行再加一段
      const nextIdx = start + 1;
      if (nextIdx < total) {
        container.appendChild(renderBlock(state.blocks[nextIdx], nextIdx));
        paraCount++;
        // 如果再溢出就保持两段
        if (overflowAmount() > 4) {
          container.removeChild(container.lastChild);
          paraCount--;
        }
      }
    }
  }

  // 保证至少有 1 段（即使超高也要显示）
  if (paraCount === 0 && total > 0) {
    container.innerHTML = '';
    const block = renderBlock(state.blocks[start], start);
    block.style.overflow = 'auto';
    container.appendChild(block);
    paraCount = 1;
    // 超高段落重建后也要补词组/句子高亮
    applyPhraseSentenceToDOM(container);
  }

  if (!buildingPageIndex) annotationUI?.applyHighlights(container);

  const end = start + paraCount;
  state._currentPageEnd = end;
  rememberPageBoundary(start, end);
  if (buildingPageIndex) return;

  // 页信息
  const currentPage = pageNumberForStart(start);
  const totalPages = state.pageEnds[state.pageStarts.length - 1] >= total ? state.pageStarts.length : null;
  el.pageNum.textContent = totalPages ? `— ${currentPage} / ${totalPages} —` : `— 第 ${start+1}-${end} 项 —`;
  el.pageInfo.textContent = `第 ${start+1}-${end} 项 / 共 ${total} 项`;
  el.prevBtn.disabled = start === 0;
  el.nextBtn.disabled = end >= total;
  readerControls?.setProgress(sharedCore.readingProgress(start, total));

  // 更新章节高亮
  highlightCurrentChapter();

  // 保存阅读历史
  if (state.currentBook && state.currentBook.filename) {
    saveReadingHistory(state.currentBook.filename, start);
  }

  // ⭐ 恢复重建前的滚动位置（不跳回本页顶端）
  requestAnimationFrame(() => {
    if (container.scrollHeight > container.clientHeight) {
      container.scrollTop = Math.min(prevScroll, container.scrollHeight - container.clientHeight);
    } else {
      container.scrollTop = 0;
    }
    // 恢复各段落内部滚动位置（超长段落内阅读时不跳回段顶）
    container.querySelectorAll('.paragraph').forEach((p, i) => {
      if (prevParaScrolls[i] !== undefined && p.scrollHeight > p.clientHeight) {
        p.scrollTop = Math.min(prevParaScrolls[i], p.scrollHeight - p.clientHeight);
      }
    });
  });
}

function rememberPageBoundary(start, end) {
  let idx = state.pageStarts.indexOf(start);
  if (idx === -1 && start === (state.pageEnds[state.pageEnds.length - 1] || 0)) {
    idx = state.pageStarts.length;
    state.pageStarts.push(start);
    state.pageEnds.push(end);
  } else if (idx === -1) {
    return;
  }
  state.pageEnds[idx] = end;
  if (end < state.blocks.length && state.pageStarts[idx + 1] !== end) {
    state.pageStarts.splice(idx + 1);
    state.pageEnds.splice(idx + 1);
    state.pageStarts.push(end);
  }
}

function renderBlock(block, blockIndex = -1) {
  if (block && block.type === 'image' && block.src) {
    const div = document.createElement('div');
    div.className = 'book-image-block';
    if (blockIndex >= 0) div.dataset.blockIndex = blockIndex;
    if (!/^data:image\//i.test(block.src)) {
      div.textContent = block.alt || '已隐藏外部图片';
      return div;
    }
    const img = document.createElement('img');
    img.src = block.src;
    img.alt = block.alt || '';
    div.appendChild(img);
    return div;
  }

  const div = document.createElement('div');
  div.className = block && block.type === 'heading' ? 'paragraph heading' : 'paragraph';
  if (blockIndex >= 0) div.dataset.blockIndex = blockIndex;
  const text = block && block.text ? block.text : '';
  div.innerHTML = processParagraph(escapeHtml(text));
  applyWordHighlights(div);
  return div;
}

function pageNumberForStart(start) {
  const idx = state.pageStarts.indexOf(start);
  if (idx !== -1) return idx + 1;
  for (let i = state.pageStarts.length - 1; i >= 0; i--) {
    if (start >= state.pageStarts[i]) return i + 1;
  }
  return 1;
}

function processParagraph(text) {
  // 将单词用 span.word-clickable 包裹
  // 匹配英文单词（包括带连字符的）
  return text.replace(/&(?:amp|lt|gt|nbsp|quot);|\b([a-zA-Z]+(?:['’ʼ-][a-zA-Z]+)*)\b/g,
    (match, word) => !word ? match : `<span class="word-clickable" data-word="${match.toLowerCase()}">${match}</span>`
  );
}

function highlightCurrentChapter() {
  if (!state.chapters || state.chapters.length <= 1) return;
  let idx = 0;
  for (let i = state.chapters.length - 1; i >= 0; i--) {
    const blockStart = state.paraBlockIndexes[state.chapters[i].start] || 0;
    if (state.currentParaIndex >= blockStart) { idx = i; break; }
  }
  state.currentChapter = idx;
  el.chapterList.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === idx));
}

export function prevPage() {
  if (state.currentParaIndex <= 0) return;
  const idx = state.pageStarts.indexOf(state.currentParaIndex);
  state.currentParaIndex = idx > 0
    ? state.pageStarts[idx - 1]
    : Math.max(0, state.currentParaIndex - 1);
  renderPage();
}

export function nextPage() {
  const next = state._currentPageEnd || (state.currentParaIndex + 1);
  if (next >= state.blocks.length) return;
  state.currentParaIndex = next;
  renderPage();
}

let readerScrollTimer = null;
el.paragraphs.addEventListener('scroll', function() {
  if (state.readerSettings?.readingMode !== 'scroll' || !state.blocks.length) return;
  clearTimeout(readerScrollTimer);
  readerScrollTimer = setTimeout(() => {
    const top = el.paragraphs.scrollTop + 8;
    const children = [...el.paragraphs.children];
    const current = children.find(node => node.offsetTop + node.offsetHeight - el.paragraphs.offsetTop > top) || children.at(-1);
    const index = Math.max(0, Number(current?.dataset.blockIndex) || 0);
    state.currentParaIndex = index;
    highlightCurrentChapter();
    readerControls?.setProgress(sharedCore.readingProgress(index, state.blocks.length));
    if (state.currentBook?.filename) saveReadingHistory(state.currentBook.filename, index);
  }, 120);
});

// ─── 跳转 ─────────────────────────────────────────
export function jumpTo() {
  const input = $('jumpInput');
  const mode = $('jumpMode').value;
  let val = parseInt(input.value);
  if (!val || val < 1) { showToast('请输入有效数字', 'error'); return; }

  if (mode === 'page') {
    buildPageIndexTo(val);
    const maxPage = state.pageStarts.length;
    if (val > maxPage) {
      showToast(`页码超出范围（共 ${maxPage} 页）`, 'error');
      return;
    }
    state.currentParaIndex = state.pageStarts[val - 1];
  } else {
    // 段落跳转
    const paraIdx = val - 1; // 用户看到的 1-based 文本段落
    if (paraIdx >= state.paraBlockIndexes.length) {
      showToast(`段落超出范围（共 ${state.paragraphs.length} 段）`, 'error');
      return;
    }
    state.currentParaIndex = state.paraBlockIndexes[paraIdx];
  }

  input.value = '';
  renderPage();
  showToast(`已跳转到第 ${mode === 'page' ? val + ' 页' : val + ' 段'}`, 'success');
}

function buildPageIndexTo(pageNo) {
  const originalStart = state.currentParaIndex;
  const originalEnd = state._currentPageEnd;
  buildingPageIndex = true;
  try {
    let guard = 0;
    while (state.pageStarts.length < pageNo && guard++ < state.blocks.length + 1) {
      const lastStart = state.pageStarts[state.pageStarts.length - 1];
      state.currentParaIndex = lastStart;
      renderPage();
      if ((state.pageEnds[state.pageStarts.length - 1] || 0) >= state.blocks.length) break;
    }
  } finally {
    buildingPageIndex = false;
    state.currentParaIndex = originalStart;
    state._currentPageEnd = originalEnd;
  }
}

// Enter 键触发跳转
document.addEventListener('keydown', function(e) {
  if (e.key === 'Enter' && document.activeElement === $('jumpInput')) {
    jumpTo();
  }
});

// ─── 阅读历史 ────────────────────────────────────
function bookDescriptor(filename) {
  if (state.currentBook?.filename === filename) return state.currentBook;
  return state.books.find(book => book.filename === filename) || {
    filename,
    bookId: sharedCore.legacyBookAlias(filename),
    bookAliases: [sharedCore.legacyBookAlias(filename)],
  };
}

function readingRecordForBook(book) {
  const aliases = new Set([book.bookId, ...(book.bookAliases || [])].filter(Boolean));
  return sharedCore.activeRecords(syncRecords, 'reading-position').find(record => {
    const remoteAliases = [record.payload.bookId, ...(record.payload.bookAliases || [])];
    return remoteAliases.some(alias => aliases.has(alias));
  }) || null;
}

export function loadReadingHistory(filename) {
  const record = readingRecordForBook(bookDescriptor(filename));
  if (!record) return null;
  const resolved = sharedCore.resolveReadingPosition(record, state.blocks);
  return { paraIndex: resolved.blockIndex, timestamp: record.updatedAt, strategy: resolved.strategy };
}

function saveReadingHistory(filename, paraIndex) {
  const book = bookDescriptor(filename);
  const previous = readingRecordForBook(book);
  const identity = String(book.bookId || '').startsWith('sha256:')
    ? book.bookId
    : (previous?.payload?.bookId || book.bookId);
  const aliases = [...new Set([
    ...(previous?.payload?.bookAliases || []),
    ...(book.bookAliases || []),
    sharedCore.legacyBookAlias(filename, book.size),
    sharedCore.legacyBookAlias(filename),
  ])];
  const now = Date.now();
  const anchor = state.blocks[paraIndex]?.text || '';
  const chapterTitle = state.chapters[state.currentChapter]?.title || '';
  const record = sharedCore.createReadingPositionRecord({
    bookId: identity,
    bookAliases: aliases,
    blockIndex: paraIndex,
    progress: state.blocks.length > 1 ? paraIndex / (state.blocks.length - 1) : 0,
    chapterTitle,
    textAnchor: anchor,
  }, { now, deviceId: getDeviceId() });

  runSyncMutation(current => {
    const changes = [record];
    if (previous && previous.id !== record.id) {
      changes.push(sharedCore.tombstoneRecord(previous, { now, deviceId: getDeviceId() }));
    }
    return sharedCore.mergeRecords(current, changes);
  }).then(() => {
    const all = readStoredObject('wusiyu_history');
    all[filename] = { paraIndex, timestamp: now };
    localStorage.setItem('wusiyu_history', JSON.stringify(all));
  }).catch(error => console.error('保存阅读位置失败:', error));
}

export function syncLegacyHistory() {
  const history = {};
  for (const book of state.books) {
    const record = readingRecordForBook(book);
    if (!record) continue;
    history[book.filename] = {
      paraIndex: record.payload.blockIndex,
      timestamp: record.updatedAt,
    };
  }
  localStorage.setItem('wusiyu_history', JSON.stringify(history));
}

// ── 翻译结果渲染 ─────────────────────────────────────
function renderWordTranslation(text, mode, hasContext) {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l);
  if (lines.length === 0) return escapeHtml(text);

  let pronHtml = '';
  let extraHtml = '';
  let defHtml = '';
  let wordName = '';

  // 解析每一行
  for (const line of lines) {
    // 跳过 Word: 行（已显示在标题）
    if (/^Word:/i.test(line)) {
      wordName = line.replace(/^Word:\s*/i, '').trim();
      continue;
    }
    // British / American 发音
    if (/^British:/i.test(line)) {
      const ipa = line.replace(/^British:\s*/i, '').trim();
      pronHtml += `<span class="popup-pron-item"><span class="flag">🇬🇧</span><span class="ipa">${escapeHtml(ipa)}</span></span>`;
      continue;
    }
    if (/^American:/i.test(line)) {
      const ipa = line.replace(/^American:\s*/i, '').trim();
      pronHtml += `<span class="popup-pron-item"><span class="flag">🇺🇸</span><span class="ipa">${escapeHtml(ipa)}</span></span>`;
      continue;
    }
    // Difficulty
    if (/^Difficulty:/i.test(line)) {
      const val = line.replace(/^Difficulty:\s*/i, '').trim();
      const level = val.match(/[A-C][12]/)?.[0] || '';
      const badgeClass = level ? `popup-badge-${level.toLowerCase()}` : '';
      extraHtml += `<span class="popup-badge ${badgeClass}">🔶 ${escapeHtml(val)}</span>`;
      continue;
    }
    // 释义（简单模式）
    if (/^释义[:：]/.test(line)) {
      const val = line.replace(/^释义[:：]\s*/, '').trim();
      defHtml += renderDefLineSimple(val);
      if (hasContext) defHtml += ' <span class="context-tag">本句义</span>';
      continue;
    }
    // ── 详细模式的行 ──
    if (line.startsWith('【单词】')) {
      const w = line.replace('【单词】', '').trim();
      if (!wordName) wordName = w;
      continue;
    }
    if (line.startsWith('【英式发音】')) {
      const ipa = line.replace('【英式发音】', '').trim();
      pronHtml += `<span class="popup-pron-item"><span class="flag">🇬🇧</span><span class="ipa">${escapeHtml(ipa)}</span></span>`;
      continue;
    }
    if (line.startsWith('【美式发音】')) {
      const ipa = line.replace('【美式发音】', '').trim();
      pronHtml += `<span class="popup-pron-item"><span class="flag">🇺🇸</span><span class="ipa">${escapeHtml(ipa)}</span></span>`;
      continue;
    }
    if (line.startsWith('【难度等级】')) {
      const val = line.replace('【难度等级】', '').trim();
      const level = val.match(/[A-C][12]/)?.[0] || '';
      const badgeClass = level ? `popup-badge-${level.toLowerCase()}` : '';
      extraHtml += `<span class="popup-badge ${badgeClass}">🔶 ${escapeHtml(val)}</span>`;
      continue;
    }
    // 【英文释义】— English dictionary-style definition
    if (line.startsWith('【英文释义】')) {
      const val = line.replace('【英文释义】', '').trim();
      if (val && val !== '...') {
        defHtml += `<div class="popup-eng-def">📖 ${escapeHtml(val)}</div>`;
      }
      continue;
    }
    if (line.startsWith('【词性】')) {
      const val = line.replace('【词性】', '').trim();
      defHtml += `<span class="pos">${escapeHtml(val)}</span> `;
      continue;
    }
    // 【释义】— 多义列表，含 ⬅️ 本句标记
    if (line.startsWith('【释义】')) {
      const val = line.replace('【释义】', '').trim();
      defHtml += renderDefList(val);
      continue;
    }
    if (line.startsWith('【例句】')) {
      const val = line.replace('【例句】', '').trim();
      const examples = val.split(/\d+\.\s*/).filter(Boolean);
      if (examples.length > 0) {
        defHtml += `<div class="popup-section"><div class="popup-section-title">例句</div>`;
        for (const ex of examples) {
          const parts = ex.split('→');
          if (parts.length >= 2) {
            defHtml += `<div class="popup-example">📌 ${escapeHtml(parts[0].trim())}<br>➜ ${escapeHtml(parts.slice(1).join('→').trim())}</div>`;
          } else {
            defHtml += `<div class="popup-example">📌 ${escapeHtml(ex.trim())}</div>`;
          }
        }
        defHtml += `</div>`;
      }
      continue;
    }
    if (line.startsWith('【同义词】')) {
      const val = line.replace('【同义词】', '').trim();
      if (val && val !== '...') {
        defHtml += `<div class="popup-section"><span style="font-size:12px;color:var(--text-secondary);">↗ 同义: </span><span style="font-size:13px;">${escapeHtml(val)}</span></div>`;
      }
      continue;
    }
    if (line.startsWith('【反义词】')) {
      const val = line.replace('【反义词】', '').trim();
      if (val && val !== '...') {
        defHtml += `<div class="popup-section"><span style="font-size:12px;color:var(--text-secondary);">↘ 反义: </span><span style="font-size:13px;">${escapeHtml(val)}</span></div>`;
      }
      continue;
    }
    // 未匹配的行作为普通文本
    defHtml += `<div>${escapeHtml(line)}</div>`;
  }

  // 组装
  let result = '';
  if (pronHtml) {
    result += `<div class="popup-pron-row">${pronHtml}</div>`;
  }
  if (extraHtml) {
    result += `<div class="popup-extra-row">${extraHtml}</div>`;
  }
  if (defHtml) {
    const definition = `<div class="popup-def">${defHtml}</div>`;
    result = mode === 'simple' ? definition + result : result + definition;
  }
  if (!result) {
    result = escapeHtml(text).replace(/\n/g, '<br>');
  }
  return result;
}

// 简单模式的释义行： [词性] 中文释义
function renderDefLineSimple(val) {
  let text = escapeHtml(val);
  text = text.replace(/\[([^\]]+)\]/g, '<span class="pos">[$1]</span>');
  return text;
}

// 详细模式的释义列表：处理多条含义 + ⬅️ 本句高亮
function renderDefList(val) {
  // 按数字编号分割
  const items = val.split(/(?=\d+\.)/).filter(Boolean);
  if (items.length === 0) return escapeHtml(val);

  let html = '<div class="def-list">';
  for (const item of items) {
    const isContext = item.includes('⬅️');
    const cls = isContext ? 'def-item def-item-active' : 'def-item';
    // 高亮标记
    let display = item.replace('⬅️ 本句', '').replace('⬅️', '').trim();
    display = escapeHtml(display);
    // 数字加粗
    display = display.replace(/(\d+)\.(\s*)/g, '<strong>$1.</strong>$2');
    // 把英文引号中的内容用斜体
    display = display.replace(/'([^']+)'/g, "'<em>$1</em>'");
    html += `<div class="${cls}">${display}`;
    if (isContext) {
      html += ` <span class="context-tag">本句义</span>`;
    }
    html += `</div>`;
  }
  html += '</div>';
  return html;
}
document.addEventListener('click', function(e) {
  const wordSpan = e.target.closest('.word-clickable');
  if (wordSpan) {
    positionPopup(e);
    sharedCore.showWordPopup(wordSpan, { state, el, translateWord, renderWordTranslation, addWbButtonToPopup, showToast });
    return;
  }

  // 点击弹窗外关闭
  if (!el.wordPopup.contains(e.target) &&
      !el.sentenceBtn.contains(e.target) &&
      !e.target.closest('#annotationSelectionMenu [data-action="translate"]')) {
    closeWordPopup();
  }
});

export function closeWordPopup() {
  state.lookup = null;
  el.wordPopup.classList.remove('show');
}

function positionPopup(event) {
  const popup = el.wordPopup;
  const x = event.clientX;
  const y = event.clientY;
  const w = 340;
  const h = 250;
  const pad = 12;

  let left = Math.min(x - w / 2, window.innerWidth - w - pad);
  left = Math.max(pad, left);

  // 下方优先
  let top = y + 16;
  if (top + h > window.innerHeight - pad) {
    top = y - h - 12;
  }
  top = Math.max(pad, top);

  popup.style.left = left + 'px';
  popup.style.top = top + 'px';
}

// ─── 句子翻译 ─────────────────────────────────────
document.addEventListener('mouseup', function(e) {
  if (el.wordPopup.contains(e.target) || e.target.closest('#annotationSelectionMenu, #annotationEditor, #annotationPanel')) return;

  setTimeout(() => {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return annotationUI?.hideSelection();
    const range = selection.getRangeAt(0);
    const startElement = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer;
    const endElement = range.endContainer.nodeType === Node.TEXT_NODE ? range.endContainer.parentElement : range.endContainer;
    const startBlock = startElement?.closest?.('.paragraph[data-block-index]');
    const endBlock = endElement?.closest?.('.paragraph[data-block-index]');
    if (!startBlock || startBlock !== endBlock) {
      annotationUI?.hideSelection();
      if (startBlock || endBlock) showToast('请只选择同一段内的文字', 'error');
      return;
    }
    const blockIndex = Number(startBlock.dataset.blockIndex);
    const blockText = String(state.blocks[blockIndex]?.text || '');
    const startRange = document.createRange();
    startRange.selectNodeContents(startBlock);
    startRange.setEnd(range.startContainer, range.startOffset);
    const endRange = document.createRange();
    endRange.selectNodeContents(startBlock);
    endRange.setEnd(range.endContainer, range.endOffset);
    let startOffset = startRange.toString().length;
    let endOffset = endRange.toString().length;
    while (startOffset < endOffset && /\s/.test(blockText[startOffset])) startOffset++;
    while (endOffset > startOffset && /\s/.test(blockText[endOffset - 1])) endOffset--;
    const quote = blockText.slice(startOffset, endOffset);
    if (!quote || quote.length > 500) {
      annotationUI?.hideSelection();
      if (quote.length > 500) showToast('一次最多选择 500 个字符', 'error');
      return;
    }
    let chapterTitle = '';
    for (let index = state.chapters.length - 1; index >= 0; index--) {
      const chapterBlock = state.paraBlockIndexes[state.chapters[index].start] || 0;
      if (blockIndex >= chapterBlock) { chapterTitle = state.chapters[index].title || ''; break; }
    }
    const rect = range.getBoundingClientRect();
    el.sentenceBtn.dataset.text = quote;
    annotationUI?.showSelection({ blockIndex, blockText, startOffset, endOffset, quote, chapterTitle }, rect);
  }, 10);
});

document.addEventListener('mousedown', function(e) {
  if (!el.sentenceBtn.contains(e.target)) {
    el.sentenceBtn.classList.remove('show');
  }
  if (!e.target.closest('#annotationSelectionMenu')) annotationUI?.hideSelection();
});

export async function translateSelection() {
  const text = el.sentenceBtn.dataset.text;
  if (!text) return;
  el.sentenceBtn.classList.remove('show');

  closeWordPopup();

  // 显示翻译弹窗（借用单词弹窗）
  const lookup = state.lookup = { sentence: text };
  state.currentWord = text.substring(0, 20) + '...';
  el.popupWord.textContent = '📝 句子翻译';
  el.popupBody.innerHTML = '<span class="loading">翻译中...</span>';
  el.popupFooter.querySelector('.wb-popup-btn')?.remove();
  el.popupFooter.style.display = 'none';
  // 句子翻译隐藏详细按钮，但保留它在 DOM 中
  if (el.popupDetailBtn) el.popupDetailBtn.style.display = 'none';

  // 定位到选中区域
  const selection = window.getSelection();
  if (selection.rangeCount > 0) {
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    const fakeEvent = { clientX: rect.left + rect.width / 2, clientY: rect.top - 10 };
    positionPopup(fakeEvent);
  }

  el.wordPopup.classList.add('show');

  try {
    const content = await translateSentence(text);
    if (state.lookup !== lookup) return;
    el.popupBody.innerHTML = escapeHtml(content).replace(/\n/g, '<br>');
    addWbButtonToPopup(text, detectType(text));
  } catch(e) {
    if (state.lookup === lookup) el.popupBody.textContent = '翻译失败: ' + e.message;
  } finally {
    if (state.lookup === lookup) el.popupFooter.style.display = 'flex';
  }
}

// ─── 窗口变化 ─────────────────────────────────────
let resizeTimer;
window.addEventListener('resize', function() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    calcPageSize();
    // 只在阅读状态下重排
    if (state.paragraphs.length > 0) renderPage();
  }, 300);
});

export function mountReader() {
  const syncedReaderSettings = sharedCore.activeRecords(syncRecords, 'reading-settings')[0]?.payload || {};
  state.readerSettings = sharedCore.normalizeReaderSettings({
    theme: localStorage.getItem('wusiyu_theme') || 'light',
    fontSize: Number(localStorage.getItem('wusiyu_fontSize') || 18),
    lineHeight: Number(localStorage.getItem('wusiyu_lineHeight') || 1.9),
    wordbookTheme: localStorage.getItem('wusiyu_wbTheme') || 'classic',
    readingMode: localStorage.getItem('wusiyu_readingMode') || 'paged',
    twoColumn: localStorage.getItem('wusiyu_twoColumn') === 'true',
    pageMargin: Number(localStorage.getItem('wusiyu_pageMargin') || 20),
    paragraphSpacing: Number(localStorage.getItem('wusiyu_paragraphSpacing') || 6),
    ...syncedReaderSettings,
  });
  readerControls = sharedCore.mountReaderControls({
    settingsPanel: el.settingsPanel,
    readingArea: el.readingArea,
    settings: state.readerSettings,
    onChange: changeReaderDisplaySettings,
  });
  annotationUI = sharedCore.mountAnnotationPanel({
    getRecords: () => syncRecords,
    getBook: () => state.currentBook,
    getBlocks: () => state.blocks,
    getDeviceId,
    commitRecord: async record => {
      await runSyncMutation(current => sharedCore.mergeRecords(current, [record]));
    },
    onChanged: () => renderPage(),
    onJump: (location, record) => {
      state.currentParaIndex = location.blockIndex;
      renderPage();
      requestAnimationFrame(() => {
        const mark = document.querySelector(`[data-annotation-id="${CSS.escape(record.id)}"]`);
        mark?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        mark?.classList.add('annotation-focus');
        setTimeout(() => mark?.classList.remove('annotation-focus'), 1600);
      });
    },
    onTranslate: draft => {
      el.sentenceBtn.dataset.text = draft.quote;
      translateSelection();
    },
    onAddVocabulary: text => addToWordbook({
      text,
      type: detectType(text),
      translation: '',
      source: getCurrentBookTitle(),
      sentence: text,
    }),
    onMessage: showToast,
    onDownload: (filename, markdown) => downloadBlob(filename, new Blob([markdown], { type: 'text/markdown;charset=utf-8' })),
  });

  // 加载本地偏好
  const savedTheme = state.readerSettings.theme;
  const savedFontSize = state.readerSettings.fontSize;
  const savedLineHeight = state.readerSettings.lineHeight;

  setTheme(savedTheme);
  $('fontSizeRange').value = savedFontSize;
  $('fontSizeValue').textContent = savedFontSize;
  setFontSize(savedFontSize);
  $('lineHeightRange').value = savedLineHeight;
  $('lineHeightValue').textContent = savedLineHeight.toFixed(1);
  setLineHeight(savedLineHeight);

  // 加载配色偏好
  const wbTheme = state.readerSettings.wordbookTheme;
  localStorage.setItem('wusiyu_wbTheme', wbTheme);
  document.documentElement.setAttribute('data-wb-theme', wbTheme);
}
