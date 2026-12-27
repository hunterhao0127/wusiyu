const fs = require('node:fs');
const path = require('node:path');
const { app, ipcMain, safeStorage } = require('electron');

const defaults = { provider: 'deepseek', api_base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' };

function publicConfig({ provider, api_base, model, api_key }) {
  return { provider, api_base, model, configured: !!api_key };
}

// Keep the destination and key together. Only replace the old file after a verified write.
function save(file, config) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用');
  const json = JSON.stringify(config);
  const encrypted = safeStorage.encryptString(json);
  if (safeStorage.decryptString(encrypted) !== json) throw new Error('加密校验失败');
  fs.writeFileSync(file + '.tmp', JSON.stringify({ encrypted: encrypted.toString('base64') }), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

function read(file) {
  if (!fs.existsSync(file)) return defaults;
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (stored.encrypted) {
    return JSON.parse(safeStorage.decryptString(Buffer.from(stored.encrypted, 'base64')));
  }
  const legacy = { ...defaults, ...stored };
  if (legacy.api_key) save(file, legacy);
  return legacy;
}

async function translate(config, messages) {
  const { api_base, api_key, model, provider } = config;
  if (!api_key) return { success: false, error: '请先在设置中配置 API Key' };
  const claude = provider === 'claude' || api_base.toLowerCase().includes('anthropic');
  const headers = { 'Content-Type': 'application/json' };
  const body = { model, messages, temperature: 0.3, max_tokens: claude ? 1500 : 600 };
  if (claude) {
    headers['x-api-key'] = api_key;
    headers['anthropic-version'] = '2023-06-01';
    body.system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
    body.messages = messages.filter(m => m.role !== 'system');
  } else {
    headers.Authorization = 'Bearer ' + api_key;
  }
  const url = api_base.replace(/\/+$/, '') + (claude ? '/messages' : '/chat/completions');
  try {
    const response = await fetch(url, {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) return { success: false, error: 'API 返回错误 ' + response.status };
    const data = await response.json();
    const content = claude ? data.content.map(part => part.text).join('') : data.choices[0].message.content;
    return { success: true, translation: content.trim() };
  } catch (error) {
    return { success: false, error: error.name === 'TimeoutError' ? '请求超时，请检查网络' : '无法连接或解析 API 响应' };
  }
}

module.exports = function registerDesktopAI(getWindow, origin) {
  const file = path.join(app.getPath('userData'), 'config.json');
  try { read(file); } catch { console.warn('API 配置暂时无法解密或迁移，原文件已保留。'); }

  ipcMain.handle('desktop-ai', async (event, action, data = {}) => {
    const contents = getWindow()?.webContents;
    const frame = event.senderFrame;
    if (!contents || event.sender !== contents || !frame || frame !== contents.mainFrame ||
        frame.url.split('#')[0] !== origin + '/') {
      return { success: false, error: '仅本地阅读窗口可以使用 AI。' };
    }
    try {
      const current = read(file);
      if (action === 'get') return { success: true, config: publicConfig(current) };
      if (action === 'save' || action === 'test') {
        const { provider, api_base, model } = data;
        const key = data.api_key?.trim();
        if (!key && current.api_key && (provider !== current.provider || api_base !== current.api_base)) {
          return { success: false, error: '切换服务商或地址时请重新输入 API Key' };
        }
        const config = { provider, api_base, model, api_key: key || current.api_key };
        if (action === 'test') return translate(config, [{ role: 'user', content: '回复 OK 表示连接正常' }]);
        save(file, config);
        return { success: true, config: publicConfig(config) };
      }
      if (action !== 'word' && action !== 'sentence') return { success: false, error: '不支持的操作' };
      // Flask prepares the existing dictionary prompts. No key travels over the loopback server.
      const response = await fetch(origin + '/api/translate/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data), redirect: 'error', signal: AbortSignal.timeout(5000)
      });
      const result = await response.json();
      if (!result.success) return result;
      return translate(current, result.messages);
    } catch {
      return { success: false, error: '无法读取或保存 API 配置，请检查系统安全存储和本地服务。' };
    }
  });
};
