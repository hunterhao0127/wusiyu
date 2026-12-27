const sentences = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('en', { granularity: 'sentence' }) : null;

export function wordContext(text, offset, length) {
  const part = sentences?.segment(text).containing(offset);
  let start = part?.index ?? text.slice(0, offset).search(/[^.!?。！？\n]*$/);
  let end = part ? start + part.segment.length
    : offset + text.slice(offset).match(/^[^.!?。！？\n]*[.!?。！？]?/)[0].length;

  // 限制发给 AI 的原文长度，截断时保留被点击的词。
  if (end - start > 998) {
    const beforeLimit = Math.min(470, Math.max(0, 998 - length));
    start = Math.max(start, Math.min(offset - beforeLimit, end - 998));
    end = start + 998;
  }
  const before = text.slice(start, offset).trimStart();
  const word = text.slice(offset, offset + length);
  const after = text.slice(offset + length, end).trimEnd();
  if (!/[\p{L}\p{N}]/u.test(before + after)) return { sentence: '', context: '' };
  return { sentence: before + word + after, context: before + '【' + word + '】' + after };
}

function contextForSpan(span) {
  const paragraph = span.closest('.paragraph');
  if (!paragraph) return { sentence: '', context: '' };
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  range.setEndBefore(span);
  return wordContext(paragraph.textContent, range.toString().length, span.textContent.length);
}

export async function showWordPopup(span, { state, el, translateWord, renderWordTranslation, addWbButtonToPopup, showToast }) {
  const word = span.textContent.trim() || span.dataset.word;
  const lookup = contextForSpan(span);
  state.lookup = lookup;
  state.currentWord = word;
  const { popupBody: body, popupDetailBtn: button, popupFooter: footer } = el;
  el.popupWord.textContent = word;
  body.innerHTML = '<span class="loading">翻译中...</span>';
  footer.querySelector('.wb-popup-btn')?.remove();
  footer.style.display = 'flex';
  button.style.display = '';
  button.disabled = true;
  button.textContent = '查看详细释义';
  el.wordPopup.classList.add('show');

  let simple;
  try {
    const content = await translateWord(word, 'simple', lookup.context);
    if (state.lookup !== lookup) return;
    if (lookup.context) lookup.translation = content.match(/^\s*释义[:：][ \t]*([^\r\n]+)/m)?.[1].trim();
    simple = renderWordTranslation(content, 'simple', !!lookup.context);
    body.innerHTML = simple;
    addWbButtonToPopup(word, 'word', lookup.sentence);
  } catch (error) {
    if (state.lookup === lookup) body.textContent = '翻译失败: ' + error.message;
    return;
  }

  let detailed;
  let expanded = false;
  button.disabled = false;
  button.onclick = async () => {
    if (!detailed) {
      button.disabled = true;
      button.textContent = '加载中...';
      try {
        const content = await translateWord(word, 'detailed', lookup.context);
        if (state.lookup !== lookup) return;
        detailed = renderWordTranslation(content, 'detailed', !!lookup.context);
      } catch (error) {
        if (state.lookup !== lookup) return;
        showToast(error.message, 'error');
      }
      button.disabled = false;
    }
    expanded = !expanded && !!detailed;
    body.innerHTML = expanded ? detailed : simple;
    body.scrollTop = 0;
    button.textContent = expanded ? '收起' : '查看详细释义';
  };
}
