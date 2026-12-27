import {
  $, el, state, showToast, escapeHtml, sharedCore, syncRecords,
  getDeviceId, runSyncMutation, readStoredObject,
} from './state.js';

let refreshReader;

export function mountWordbook(onChanged) {
  refreshReader = onChanged;
  sharedCore.mountReviewPanel({
    getRecords: () => syncRecords,
    getDeviceId,
    commitRecord: async record => {
      await runSyncMutation(current => sharedCore.mergeRecords(current, [record]));
      syncLegacyWordbook();
      if ($('wbPanel').classList.contains('open')) renderWordbookList();
    },
    onDetail: entry => showWbDetail(entry.id),
  });
}

// ─── 单词本 ────────────────────────────────────────
const WB_KEY = 'wusiyu_wordbook';

function getWordbook() {
  return sharedCore ? sharedCore.vocabularyObject(syncRecords) : readStoredObject(WB_KEY);
}

export function syncLegacyWordbook() {
  localStorage.setItem(WB_KEY, JSON.stringify(getWordbook()));
}

export async function addToWordbook(entry) {
  try {
    const id = sharedCore.vocabularyId(entry.type, entry.text);
    await runSyncMutation(current => {
      const previous = current.find(record => record.type === 'vocabulary' && record.id === id) || null;
      if (previous && previous.deletedAt == null) throw new Error('已在单词本中');
      const record = sharedCore.upsertVocabularyRecord(entry, {
        now: Date.now(),
        deviceId: getDeviceId(),
        current: previous,
      });
      return sharedCore.mergeRecords(current, [record]);
    });
    syncLegacyWordbook();
    showToast(`✅ 已加入 ${entry.type === 'word' ? '单词' : entry.type === 'phrase' ? '词组' : '句子'}本`, 'success');
    refreshReader();
    return true;
  } catch(e) {
    showToast(e.message, 'error');
    return false;
  }
}

async function removeFromWordbook(id) {
  try {
    await runSyncMutation(current => {
      const previous = current.find(record => record.type === 'vocabulary' && record.id === id && record.deletedAt == null);
      if (!previous) return current;
      const deleted = sharedCore.deleteVocabularyRecord(previous, { now: Date.now(), deviceId: getDeviceId() });
      return sharedCore.mergeRecords(current, [deleted]);
    });
    syncLegacyWordbook();
    refreshReader();
    renderWordbookList();
  } catch(e) {
    showToast('删除失败: ' + e.message, 'error');
  }
}

function isInWordbook(text, type) {
  const wb = getWordbook();
  return wb[type + ':' + text.toLowerCase().trim()] || null;
}

function getHighlightClass(text, type) {
  const entry = isInWordbook(text, type);
  if (!entry) return '';
  return 'wb-highlight-' + entry.type;
}

// ─── 单词本面板 ────────────────────────────────────
let wbFilter = 'all';

export function toggleWordbook() {
  const p = $('wbPanel');
  const open = p.classList.toggle('open');
  if (open) renderWordbookList();
}

export function switchWbTab(filter, btn) {
  wbFilter = filter;
  document.querySelectorAll('.wb-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderWordbookList();
}

function renderWordbookList() {
  const wb = getWordbook();
  const items = Object.values(wb);
  const list = $('wbList');

  // 更新数量
  const counts = { all: items.length, word: 0, phrase: 0, sentence: 0 };
  items.forEach(i => { if (counts[i.type] !== undefined) counts[i.type]++; });
  $('wbCountAll').textContent = counts.all;
  $('wbCountWord').textContent = counts.word;
  $('wbCountPhrase').textContent = counts.phrase;
  $('wbCountSentence').textContent = counts.sentence;

  const filtered = wbFilter === 'all' ? items : items.filter(i => i.type === wbFilter);
  filtered.sort((a, b) => b.addedAt - a.addedAt);

  if (filtered.length === 0) {
    list.innerHTML = '<div class="wb-empty">暂无内容</div>';
    return;
  }

  const typeIcons = { word: '🔤', phrase: '🔗', sentence: '📝' };

  list.innerHTML = filtered.map(entry => {
    return `<div class="wb-item" data-id="${escapeHtml(entry.id)}" title="点击查看全部释义">
      <span class="wb-type-icon">${typeIcons[entry.type] || '📌'}</span>
      <div class="wb-main">
        <div class="wb-text">${escapeHtml(entry.text)}</div>
        <div class="wb-trans">${escapeHtml(entry.translation || '')}</div>
        <div class="wb-source">${escapeHtml(entry.source || '')}</div>
      </div>
      <button class="wb-del" data-del-id="${escapeHtml(entry.id)}" title="取消标记">✕</button>
    </div>`;
  }).join('');
}

// 点击单词本条目 → 显示全部释义（事件委托，避免行内 onclick 的引号转义问题）
document.getElementById('wbList').addEventListener('click', function(e) {
  const item = e.target.closest('.wb-item');
  if (!item) return;
  const delBtn = e.target.closest('.wb-del');
  if (delBtn) {
    e.stopPropagation();
    removeFromWordbook(delBtn.dataset.delId);
    return;
  }
  showWbDetail(item.dataset.id);
});

function showWbDetail(id) {
  const entry = getWordbook()[id];
  if (!entry) return;
  const typeLabels = { word: '🔤 单词', phrase: '🔗 词组', sentence: '📝 句子' };
  let html = `<div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px;">${typeLabels[entry.type] || '📌 词条'}</div>`;
  html += `<div class="wb-detail-trans">${escapeHtml(entry.translation || '暂无释义')}</div>`;
  if (entry.sentence) {
    html += `<div class="wb-detail-sec">📖 原文例句</div><div class="wb-detail-trans">${escapeHtml(entry.sentence)}</div>`;
  }
  if (entry.source) {
    html += `<div class="wb-detail-src">📚 来源：${escapeHtml(entry.source)}</div>`;
  }
  if (entry.addedAt) {
    const d = new Date(entry.addedAt);
    html += `<div class="wb-detail-src">🕐 添加时间：${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}</div>`;
  }
  $('wbDetailText').textContent = entry.text;
  $('wbDetailBody').innerHTML = html;
  $('wbDetailOverlay').style.display = 'flex';
}

export function closeWbDetail() {
  $('wbDetailOverlay').style.display = 'none';
}

// ─── 在翻译弹窗中加入单词本按钮 ──────────────────
export function getCurrentBookTitle() {
  return state.currentBook ? state.currentBook.name || '' : '';
}

function addCurrentWordToBook() {
  const word = state.currentWord;
  const trans = el.popupBody.textContent || '';
  const source = getCurrentBookTitle();
  addToWordbook({
    text: word,
    type: 'word',
    translation: trans,
    source: source,
    sentence: state.lookup?.sentence || ''
  });
}

function addCurrentSentenceToBook() {
  const text = el.sentenceBtn.dataset.text || state.currentWord || '';
  const trans = el.popupBody.textContent || '';
  const source = getCurrentBookTitle();
  addToWordbook({
    text: text,
    type: text.split(' ').length > 1 ? 'sentence' : 'word',
    translation: trans,
    source: source,
    sentence: text
  });
}

// ─── 自动识别类型 ──────────────────────────────────
export function detectType(text) {
  const words = text.trim().split(/\s+/);
  const len = words.length;
  if (len === 0) return 'word';
  if (len === 1) return 'word';
  if (len <= 5) return 'phrase';
  return 'sentence';
}

// ─── 高亮标记 ─────────────────────────────────────
export function applyWordHighlights(paragraph) {
  const wb = getWordbook();
  const wordEntries = Object.values(wb).filter(e => e.type === 'word');
  if (wordEntries.length === 0) return;

  const wordSet = new Set(wordEntries.map(e => e.text.toLowerCase()));
  paragraph.querySelectorAll('.word-clickable').forEach(span => {
    const w = (span.dataset.word || span.textContent).toLowerCase().trim();
    if (wordSet.has(w)) span.classList.add('wb-highlight-word');
  });
}

// 词组/句子高亮：跨文本节点匹配并包裹（支持词级 span 拆分）
export function applyPhraseSentenceToDOM(container) {
  const wb = getWordbook();
  // 长的先匹配（句子优先）：避免短词组先占位导致长句匹配被"已包裹"跳过
  const entries = Object.values(wb)
    .filter(e => e.type === 'phrase' || e.type === 'sentence')
    .sort((a, b) => (b.text.length - a.text.length));
  if (entries.length === 0) return;

  // 归一化引号/撇号：弯引号与直引号视为相同（长度不变，偏移不受影响）
  const normQuotes = s => s.replace(/[\u2018\u2019\u201C\u201D]/g,
    ch => (ch === '\u201C' || ch === '\u201D') ? '"' : "'");

  const paras = container.querySelectorAll('.paragraph');
  for (const entry of entries) {
    const cls = entry.type === 'phrase' ? 'wb-highlight-phrase' : 'wb-highlight-sentence';
    const entryText = normQuotes(entry.text);
    if (!entryText || !entryText.trim()) continue;
    const regex = new RegExp(escapeRegex(entryText), 'gi');

    for (const para of paras) {
      // 收集段落内所有文本节点（含词级 span 内部的）
      const normed = [];
      const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while (node = walker.nextNode()) normed.push(node);
      if (normed.length === 0) continue;

      // 拼接全文（文本归一化，长度不变）
      let fullText = '';
      for (const n of normed) fullText += normQuotes(n.textContent);

      // 每次包裹后 DOM 结构会变，重新收集节点+偏移（文本内容不变，长度不变）
      let nodes = [], offsets = [];
      const collect = () => {
        nodes = []; offsets = [];
        let pos = 0;
        const w2 = document.createTreeWalker(para, NodeFilter.SHOW_TEXT, null, false);
        let n2;
        while (n2 = w2.nextNode()) {
          offsets.push(pos);
          pos += n2.textContent.length;
          nodes.push(n2);
        }
      };
      collect();

      const matches = [...fullText.matchAll(regex)];
      if (matches.length === 0) continue;

      // 从后往前包裹（避免位置偏移），跨节点用 Range 抽取
      for (let i = matches.length - 1; i >= 0; i--) {
        const mStart = matches[i].index;
        const mEnd = mStart + matches[i][0].length;

        // 定位起始/结束节点（用最新节点快照）
        let si = -1, ei = -1;
        for (let j = 0; j < nodes.length; j++) {
          if (offsets[j] + nodes[j].textContent.length > mStart && si === -1) si = j;
          if (offsets[j] + nodes[j].textContent.length >= mEnd) { ei = j; break; }
        }
        if (si === -1 || ei === -1) continue;

        // 跳过已包裹的区域
        const sp = nodes[si].parentNode;
        if (sp && sp.closest && sp.closest('.wb-highlight-phrase, .wb-highlight-sentence')) continue;

        try {
          const range = document.createRange();
          range.setStart(nodes[si], Math.max(0, mStart - offsets[si]));
          range.setEnd(nodes[ei], Math.max(0, mEnd - offsets[ei]));
          if (range.collapsed) continue;
          const wrap = document.createElement('span');
          wrap.className = cls;
          const frag = range.extractContents();
          wrap.appendChild(frag);
          range.insertNode(wrap);
          // DOM 结构已变：刷新节点快照（文本内容未变，后续匹配仍有效）
          collect();
        } catch (e) { /* 边界情况忽略 */ }
      }
    }
  }
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ─── 翻译弹窗加「加入单词本」按钮 ─────────────────
export function addWbButtonToPopup(text, type, sentence = text) {
  const existing = isInWordbook(text, type);
  const footer = el.popupFooter;
  footer.querySelectorAll('.wb-popup-btn').forEach(b => b.remove());
  const btn = document.createElement('button');
  btn.className = 'wb-popup-btn';
  btn.style.cssText = 'margin-left:auto;';
  if (existing) {
    btn.textContent = '❌ 取消标记';
    btn.style.color = '#ef4444';
    btn.onclick = async function() {
      const key = type + ':' + text.toLowerCase().trim();
      await removeFromWordbook(key);
      // 刷新弹窗按钮
      if (btn.isConnected) addWbButtonToPopup(text, type, sentence);
    };
  } else {
    btn.textContent = '📝 加入单词本';
    btn.onclick = async function() {
      const source = getCurrentBookTitle();
      const trans = state.lookup?.translation || el.popupBody.textContent || '';
      const success = await addToWordbook({
        text: text, type: type,
        translation: trans,
        source: source, sentence
      });
      if (success) {
        // 刷新弹窗按钮（变为取消标记）
        if (btn.isConnected) addWbButtonToPopup(text, type, sentence);
      }
    };
  }
  footer.appendChild(btn);
}
