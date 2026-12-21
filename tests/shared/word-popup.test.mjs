import test from 'node:test';
import assert from 'node:assert/strict';
import { wordContext } from '../../shared/ui/word-popup.js';

test('点词只取所在句，并区分同一句里重复的词', () => {
  const text = 'I went to the bank. The bank owns the river bank. Next page.';
  assert.equal(wordContext(text, text.indexOf('bank'), 4).context, 'I went to the 【bank】.');
  assert.deepEqual(wordContext(text, text.lastIndexOf('bank'), 4), {
    sentence: 'The bank owns the river bank.',
    context: 'The bank owns the river 【bank】.',
  });
});

test('孤立词不猜本句义，长句截取时保留目标词和搭配', () => {
  assert.equal(wordContext('Bank!', 0, 4).context, '');
  const text = 'word '.repeat(400) + 'give up ' + 'word '.repeat(400);
  const { context } = wordContext(text, text.indexOf('give'), 4);
  assert.ok(context.length <= 1000);
  assert.match(context, /【give】 up/);
});

test('目标词靠后且句长未超限时保留完整原句', () => {
  const text = 'A ' + 'word '.repeat(140) + 'bank owns the land.';
  assert.equal(wordContext(text, text.indexOf('bank'), 4).sentence, text);
});
