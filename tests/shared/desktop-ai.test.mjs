import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const source = new URL('../../shared/desktop-ai.cjs', import.meta.url);
const origin = 'http://127.0.0.1:5980';
const config = { provider: 'openai', api_base: 'https://api.example/v1', model: 'test-model' };
const key = 'test-only-key';
const legacy = JSON.stringify({ ...config, api_key: key });

function load(t, { plaintext, encryption = true, fetch = () => assert.fail('unexpected request') } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-ai-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json');
  if (plaintext) fs.writeFileSync(file, plaintext);
  const frame = { url: origin + '/#reader' };
  const sender = { mainFrame: frame };
  let handler;
  const electron = {
    app: { getPath: () => dir },
    ipcMain: { handle: (channel, callback) => { assert.equal(channel, 'desktop-ai'); handler = callback; } },
    safeStorage: {
      isEncryptionAvailable: () => encryption,
      encryptString: value => Buffer.from(value).reverse(),
      decryptString: value => Buffer.from(value).reverse().toString(),
    },
  };
  const register = vm.runInNewContext(fs.readFileSync(source, 'utf8'), {
    module: {}, Buffer, AbortSignal, fetch, console: { warn() {} },
    require: name => name === 'electron' ? electron : require(name),
  }, { filename: source.pathname });
  register(() => ({ webContents: sender }), origin);
  const call = (action, data, senderFrame = frame) => handler({ sender, senderFrame }, action, data);
  return { file, frame, call };
}

test('IPC rejects subframes and a main frame from another origin', async t => {
  const { frame, call } = load(t);
  assert.equal((await call('get')).success, true);
  assert.equal((await call('get', {}, { ...frame })).success, false);
  frame.url = 'https://other.example/';
  assert.equal((await call('get')).success, false);
});

test('unavailable safeStorage preserves the legacy file and refuses new writes', async t => {
  const old = load(t, { plaintext: legacy, encryption: false });
  assert.equal((await old.call('get')).success, false);
  assert.equal(fs.readFileSync(old.file, 'utf8'), legacy);
  const fresh = load(t, { encryption: false });
  assert.equal((await fresh.call('save', { ...config, api_key: key })).success, false);
  assert.deepEqual(fs.readdirSync(path.dirname(fresh.file)), []);
});

test('migration hides the key and requires a fresh key for a different address', async t => {
  const requests = [];
  const { file, call } = load(t, { plaintext: legacy, fetch: url => { requests.push(url); } });
  const encrypted = fs.readFileSync(file, 'utf8');
  assert.equal(typeof JSON.parse(encrypted).encrypted, 'string');
  assert.ok(!encrypted.includes(key));
  assert.deepEqual(structuredClone(await call('get')), { success: true, config: { ...config, configured: true } });
  const changed = { ...config, api_base: 'https://other.example/v1', api_key: '  ' };
  for (const action of ['save', 'test']) assert.equal((await call(action, changed)).success, false);
  assert.deepEqual(requests, []);
  assert.equal(fs.readFileSync(file, 'utf8'), encrypted);
});

for (const provider of ['openai', 'claude']) {
  test(`${provider} translation sends the expected request and disables redirects`, async t => {
    const claude = provider === 'claude';
    const user = { role: 'user', content: 'hello' };
    const messages = [{ role: 'system', content: 'Translate' }, user];
    const input = { text: 'hello' };
    const settings = { ...config, provider, api_key: key };
    const calls = [];
    const { call } = load(t, { plaintext: JSON.stringify(settings), fetch: async (url, options) => {
      calls.push({ url, method: options.method, headers: options.headers, body: JSON.parse(options.body), redirect: options.redirect });
      const completion = claude ? { content: [{ text: ' OK ' }] } : { choices: [{ message: { content: ' OK ' } }] };
      return { ok: true, json: async () => url.startsWith(origin) ? { success: true, messages } : completion };
    } });
    assert.deepEqual(structuredClone(await call('word', input)), { success: true, translation: 'OK' });
    const headers = { 'Content-Type': 'application/json' };
    assert.deepEqual(structuredClone(calls), [
      { url: origin + '/api/translate/word', method: 'POST', headers, body: input, redirect: 'error' },
      {
        url: config.api_base + (claude ? '/messages' : '/chat/completions'), method: 'POST', redirect: 'error',
        headers: claude ? { ...headers, 'x-api-key': key, 'anthropic-version': '2023-06-01' } : { ...headers, Authorization: 'Bearer ' + key },
        body: { model: config.model, messages: claude ? [user] : messages, temperature: 0.3, max_tokens: claude ? 1500 : 600,
          ...(claude ? { system: 'Translate' } : {}) },
      },
    ]);
  });
}
