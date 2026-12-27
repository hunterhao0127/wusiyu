// node tests/desktop_restart.cjs — uses the local Electron installation and port 5980.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const desktop = process.platform === 'win32' ? '01-Windows版' : '02-Mac版';

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const electron = require(`../${desktop}/node_modules/electron`);
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'wusiyu-desktop-'));
  try {
    for (const step of ['save', 'restart']) {
      const child = spawnSync(electron, [__filename, dir, step], { stdio: 'inherit', timeout: 45000 });
      if (child.error) throw child.error;
      assert.equal(child.status, 0, step);
      assert.ok(fs.existsSync(path.join(dir, step + '.ok')), step);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return;
}

const { app, dialog } = require('electron');
const [, , dir, step] = process.argv;
app.setPath('userData', dir);
app.setPath('sessionData', dir);
fs.writeFileSync(path.join(dir, 'update-check.json'), JSON.stringify({ checkedAt: Date.now() }));
const file = path.join(dir, 'config.json');
const first = step === 'save';
const legacy = 'fixture-legacy-secret';
const replacement = 'fixture-replacement-secret';
const api = http.createServer((req, res) => {
  const authorized = req.headers.authorization === 'Bearer ' + (first ? legacy : replacement);
  res.writeHead(authorized ? 200 : 401, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content: '本地测试通过' } }] }));
});
function fail(error) {
  console.error(error);
  process.exitCode = 1;
  app.quit();
}
dialog.showMessageBox = async options => { fail(options.detail); return { response: 1 }; };
api.listen(first ? 0 : Number(fs.readFileSync(path.join(dir, 'port'))), '127.0.0.1', () => {
  if (first) {
    const port = api.address().port;
    fs.writeFileSync(path.join(dir, 'port'), String(port));
    fs.writeFileSync(file, JSON.stringify({
      api_key: legacy, provider: 'custom', api_base: 'http://127.0.0.1:' + port, model: 'local'
    }));
  }
  require(`../${desktop}/main.js`);
});
app.on('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      const run = script => win.webContents.executeJavaScript(script);
      await run('loadSettingsUI()');
      assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).encrypted);
      assert.equal(await run("fetch('/api/config').then(r => r.status)"), 403);
      assert.equal(await run('el.apiKeyInput.placeholder'), '已配置');
      assert.equal(await run('translateWord("test", "simple", "")'), '本地测试通过');
      await run("el.apiKeyInput.value = 'unsaved'; setProvider('openai')");
      assert.equal(await run('el.apiKeyInput.value'), '');
      assert.equal(await run('el.apiKeyInput.placeholder'), '请输入 API Key');
      await run('loadSettingsUI()');
      if (first) await run(`el.apiKeyInput.value = "${replacement}"; saveApiKey()`);
      assert.equal(await run('el.apiKeyInput.value'), '');
      const stored = fs.readFileSync(file, 'utf8');
      assert.ok(JSON.parse(stored).encrypted);
      const visible = await run('Promise.all([electronAPI.getApiConfig(), localStorage]).then(JSON.stringify)');
      for (const key of [legacy, replacement]) {
        assert.ok(!stored.includes(key) && !visible.includes(key));
      }
      fs.writeFileSync(path.join(dir, step + '.ok'), '');
      console.log(step, 'OK');
      app.quit();
    } catch (error) { fail(error); }
  });
});
