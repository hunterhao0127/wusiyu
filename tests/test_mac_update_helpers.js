const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');

function loadDesktopMain(relativePath, platform, unavailable = []) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const app = {
    getPath: () => '/tmp',
    getVersion: () => '1.6.0',
    isPackaged: false,
    on: () => {},
    quit: () => {},
    requestSingleInstanceLock: () => true,
    setAppUserModelId: () => {},
    whenReady: () => ({ then: () => {} })
  };
  const handlers = {};
  const electron = {
    app, BrowserWindow: function () {}, dialog: {}, net: {}, shell: {},
    ipcMain: { handle: (channel, handler) => { handlers[channel] = handler; } }
  };
  const autoUpdater = { on: () => {} };
  const childProcess = {
    execFileSync: command => { if (unavailable.includes(command)) throw new Error('fixture: interpreter unavailable'); },
    execSync: () => {},
    spawn: () => { throw new Error('spawn must not run while loading helpers'); }
  };
  const sandbox = {
    __dirname: path.dirname(path.join(root, relativePath)),
    URL,
    console,
    process: { ...process, platform },
    setTimeout,
    clearTimeout,
    require: name => {
      if (name === 'electron') return electron;
      if (name === 'electron-updater') return { autoUpdater };
      if (name === 'child_process') return childProcess;
      return require(name);
    }
  };
  vm.runInNewContext(
    source + '\nthis.__test = { isNewerVersion: typeof isNewerVersion === "function" ? isNewerVersion : null, setWindow: value => { mainWindow = value; }, safeDownloadUrl, getBackendCommand: typeof getBackendCommand === "function" ? getBackendCommand : null };',
    sandbox,
    { filename: relativePath }
  );
  return { source, handlers, ...sandbox.__test };
}

for (const [relativePath, platform] of [
  ['02-Mac版/main.js', 'darwin'],
  ['01-Windows版/main.js', 'win32']
]) {
  const desktop = loadDesktopMain(relativePath, platform);
  if (platform === 'darwin') {
    assert.strictEqual(desktop.isNewerVersion('1.6.1', '1.6.0'), true);
    assert.strictEqual(desktop.isNewerVersion('1.6.0', '1.6.0'), false);
    assert.strictEqual(desktop.isNewerVersion('1.5.9', '1.6.0'), false);
  }
  assert.strictEqual(
    desktop.safeDownloadUrl('https://github.com/hunterhao0127/wusiyu/releases/latest'),
    'https://github.com/hunterhao0127/wusiyu/releases/latest'
  );
  assert.strictEqual(desktop.safeDownloadUrl('https://example.com/fake.exe'), '');
}

const windows = loadDesktopMain('01-Windows版/main.js', 'win32');
const devBackend = windows.getBackendCommand();
assert.strictEqual(devBackend.cmd, 'python');
assert.ok(devBackend.args.at(-1).endsWith(path.join('02-Mac版', 'flask-app', 'app.py')));
assert.ok(windows.source.includes("'backend', 'wusiyu_backend.exe'"));
const launcherFallback = loadDesktopMain('01-Windows版/main.js', 'win32', ['python']).getBackendCommand();
assert.strictEqual(launcherFallback.cmd, 'py');
assert.strictEqual(launcherFallback.args[0], '-3');
assert.strictEqual(loadDesktopMain('01-Windows版/main.js', 'win32', ['python', 'py']).getBackendCommand().cmd, 'python3');

(async () => {
  const handleCheck = windows.handlers['check-for-updates'];
  const frame = { url: 'http://127.0.0.1:5980/' };
  const sender = { mainFrame: frame };
  windows.setWindow({ webContents: sender });
  assert.strictEqual(await handleCheck({ sender, senderFrame: frame }), '安装版支持自动更新。');
  assert.strictEqual(await handleCheck({ sender: {}, senderFrame: frame }), '当前页面无法检查更新。');
  assert.strictEqual(await handleCheck({ sender, senderFrame: { ...frame } }), '当前页面无法检查更新。');
  frame.url = 'https://example.com';
  assert.strictEqual(await handleCheck({ sender, senderFrame: frame }), '当前页面无法检查更新。');
  console.log('Desktop update and shared backend helpers: OK');
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
