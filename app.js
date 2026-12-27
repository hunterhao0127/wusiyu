import { $, el, state, showToast, initSharedData } from './state.js';
import { getProvider, setProvider, saveApiKey, checkForUpdates, readApiSettings } from './api-settings.js';
import {
  dbGetAllBooks, initLibrary, importBookFromPath, toggleSidebar, handleFileSelect,
  renderBackupBookPicker, toggleBookBackupOptions, exportLearningData, importLearningData,
} from './library.js';
import {
  mountReader, renderPage, setTheme, setWbTheme, setFontSize, setLineHeight,
  prevPage, nextPage, jumpTo, closeWordPopup, translateSelection,
} from './reader.js';
import { mountWordbook, toggleWordbook, switchWbTab, closeWbDetail } from './wordbook.js';

// 仅向页面按钮和原生传书入口提供所需的函数。
Object.assign(window, {
  toggleSettings, setProvider, saveApiKey, checkForUpdates,
  toggleSidebar, handleFileSelect, importBookFromPath, toggleBookBackupOptions, exportLearningData, importLearningData,
  setTheme, setWbTheme, setFontSize, setLineHeight, prevPage, nextPage, jumpTo, closeWordPopup, translateSelection,
  toggleWordbook, switchWbTab, closeWbDetail,
});

async function toggleSettings() {
  if (!el.settingsPanel.classList.toggle('open')) {
    el.apiKeyInput.value = '';
    return;
  }
  setProvider(getProvider());
  if ($('includeBooksInBackup').checked) await renderBackupBookPicker();
}

// ─── 键盘快捷键 ──────────────────────────────────
document.addEventListener('keydown', function(e) {
  // 如果弹窗开着，ESC 关闭
  if (e.key === 'Escape') {
    if (el.wordPopup.classList.contains('show')) { closeWordPopup(); return; }
    if (el.settingsPanel.classList.contains('open')) { toggleSettings(); return; }
    if (el.sidebar.classList.contains('open')) { toggleSidebar(); return; }
  }
  // 左右箭头翻页
  if (state.readerSettings?.readingMode !== 'scroll' && e.key === 'ArrowLeft' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    if (!el.wordPopup.classList.contains('show')) prevPage();
  }
  if (state.readerSettings?.readingMode !== 'scroll' && e.key === 'ArrowRight' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    if (!el.wordPopup.classList.contains('show')) nextPage();
  }
});

(async function init() {
  try {
    await initSharedData(dbGetAllBooks, readApiSettings());
  } catch(e) {
    console.error('共享数据初始化失败:', e);
    showToast('本地学习数据初始化失败: ' + e.message, 'error');
    return;
  }
  mountReader();
  mountWordbook(() => {
    if (state.paragraphs.length > 0) renderPage();
  });
  void checkForUpdates();
  await initLibrary();
  showToast('✅ 务思语已就绪，选择书籍开始阅读', 'success');
})();
