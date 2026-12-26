const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');

let mainWindow = null;
let flaskProcess = null;
const SERVER_URL = 'http://127.0.0.1:5980';
let updateCheck = null;
let downloadedVersion = null;

autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.on('error', err => console.log('检查或安装更新失败:', err.message));

function getBackendCommand() {
  if (app.isPackaged) {
    return { cmd: path.join(process.resourcesPath, 'backend', 'wusiyu_backend.exe'), args: [] };
  }

  const appPy = path.join(__dirname, '..', '02-Mac版', 'flask-app', 'app.py');
  for (const cmd of ['py', 'python', 'python3']) {
    try {
      execFileSync(cmd, cmd === 'py' ? ['-3', '--version'] : ['--version'], { stdio: 'ignore' });
      return { cmd, args: cmd === 'py' ? ['-3', appPy] : [appPy] };
    } catch(e) {}
  }
  return { cmd: 'python', args: [appPy] };
}

function startFlask() {
  return new Promise((resolve, reject) => {
    const backend = getBackendCommand();
    const source = app.isPackaged ? backend.cmd : backend.args[backend.args.length - 1];
    if (!fs.existsSync(source)) {
      reject(new Error(`找不到共享后端: ${source}`));
      return;
    }

    const backendId = require('node:crypto').randomUUID();
    flaskProcess = spawn(backend.cmd, backend.args, {
      cwd: path.dirname(source),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        WUSIYU_ELECTRON: '1',
        WUSIYU_BACKEND_ID: backendId,
        WUSIYU_DATA_DIR: app.getPath('userData')
      }
    });

    flaskProcess.stdout.on('data', data => console.log(`[Flask] ${data}`));
    flaskProcess.stderr.on('data', data => console.log(`[Flask] ${data}`));
    flaskProcess.on('error', reject);
    const backendProcess = flaskProcess;
    backendProcess.on('exit', () => {
      if (flaskProcess === backendProcess) flaskProcess = null;
    });

    let retries = 0;
    const check = () => {
      retries++;
      http.get(`${SERVER_URL}/api/version`, res => {
        res.resume();
        if (res.headers['x-wusiyu-backend'] !== backendId) return reject(new Error('端口 5980 已被其他服务占用'));
        if (res.statusCode === 200) resolve();
        else if (retries < 80) setTimeout(check, 500);
        else reject(new Error('后端启动超时'));
      }).on('error', () => {
        if (retries < 80) setTimeout(check, 500);
        else reject(new Error('后端启动超时'));
      });
    };
    setTimeout(check, 1500);
  });
}

function stopFlask() {
  if (!flaskProcess) return;
  const backend = flaskProcess;
  try {
    // PyInstaller 的单文件后端会启动子进程，退出前需要停止整个进程树。
    execFileSync('taskkill', ['/pid', String(backend.pid), '/t', '/f'], {
      stdio: 'ignore',
      windowsHide: true
    });
    flaskProcess = null;
  } catch {
    backend.kill();
  }
}

function safeDownloadUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'github.com' &&
      url.pathname.startsWith('/hunterhao0127/wusiyu/') ? url.href : '';
  } catch(e) { return ''; }
}

async function downloadAndOfferUpdate() {
  if (!downloadedVersion) {
    const result = await autoUpdater.checkForUpdates();
    if (!result?.downloadPromise) return '当前已是最新版本。';
    await result.downloadPromise;
    downloadedVersion = result.updateInfo.version;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: '务思语更新已就绪',
      message: `新版本 v${downloadedVersion} 已下载完成。`,
      buttons: ['重启并安装', '稍后再说'],
      defaultId: 0,
      cancelId: 1
    });
    if (result.response === 0) {
      autoUpdater.quitAndInstall();
      return '正在重启并安装更新。';
    }
  }
  return '更新已下载，可稍后安装。';
}

function checkForUpdates() {
  if (!app.isPackaged) return Promise.resolve('安装版支持自动更新。');
  if (!updateCheck) {
    updateCheck = downloadAndOfferUpdate().catch(err => {
      console.log('检查更新失败:', err.message);
      return '更新失败，请稍后重试。';
    }).finally(() => { updateCheck = null; });
  }
  return updateCheck;
}

ipcMain.handle('check-for-updates', event => {
  const contents = mainWindow?.webContents;
  const frame = event.senderFrame;
  if (!contents || event.sender !== contents || !frame ||
      frame !== contents.mainFrame || !frame.url ||
      new URL(frame.url).origin !== SERVER_URL) {
    return '当前页面无法检查更新。';
  }
  return checkForUpdates();
});

app.setAppUserModelId('com.wusiyu.reader');
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: '务思语 - 英语沉浸阅读器',
    icon: path.join(__dirname, 'wusiyu_logo.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      additionalArguments: [`--wusiyu-version=${app.getVersion()}`]
    },
    show: false,
    backgroundColor: '#fafaf9'
  });

  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.loadURL(SERVER_URL);
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    void checkForUpdates();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const external = safeDownloadUrl(url);
    if (external) shell.openExternal(external);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function initializeDesktop() {
  const registerDesktopAI = require(app.isPackaged ? './desktop-ai.cjs' : '../shared/desktop-ai.cjs');
  registerDesktopAI(() => mainWindow, SERVER_URL);
  return startApplication();
}

async function startApplication() {
  try {
    await startFlask();
    createWindow();
  } catch (err) {
    stopFlask();
    const result = await dialog.showMessageBox({
      type: 'error',
      title: '务思语启动失败',
      message: '本地阅读服务未能启动',
      detail: `${err.message || err}\n\n可能是端口 5980 被占用，或应用文件不完整。`,
      buttons: ['重试', '退出'],
      defaultId: 0,
      cancelId: 1
    });
    if (result.response === 0) return startApplication();
    app.quit();
  }
}

if (gotLock) app.whenReady().then(initializeDesktop);
app.on('window-all-closed', () => app.quit());
app.on('before-quit', stopFlask);
