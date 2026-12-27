# 务思语维护约定

先读 `docs/HANDOFF.md`、`docs/WINDOWS_FOLLOWUP.md` 顶部最新段落和 Git 状态，再开始修改。历史 README、旧交接中的版本和下载地址不能代替当前源码核对。

## 产品与范围

- 英语沉浸阅读优先，界面低打扰、简洁、易读。桌面使用独立 Electron 窗口。
- 维护 Windows、macOS、Web；Android 已停止维护。复习功能以当前候选实现为准。
- 先复用已有共享实现，只修复已确认问题，不扩大为无关重构或整套依赖升级。
- 保留现有修改；不要强制重置、清理或覆盖工作区。真实密钥、个人书籍和学习数据不能进入提交、日志、报告或上传内容。

## 架构

- Windows：`01-Windows版/main.js`、`preload.js`。
- Mac：`02-Mac版/main.js`、`preload.js`。
- 两个桌面端共用 `02-Mac版/flask-app/app.py` 与 `static/index.html`。
- 密钥由主进程 `shared/desktop-ai.cjs` 使用 Electron safeStorage 管理，渲染器只获取已配置状态。
- 共享业务和 UI 在 `shared/`；修改原件后运行 `node scripts/prepare-shared-assets.mjs`，不要单改生成副本。
- Web 入口为 `web/index.html`，设置、书库、阅读器和单词本分别使用 ES 模块。

## 构建与验证

使用锁文件和既有工作流。参考环境为 Python 3.11、Node 22.12 或以上；不要替换用户的全局工具环境。Electron 45 使用项目的 `postinstall: install-electron` 显式安装运行时。Windows 后端必须在 Windows 构建。

```text
node scripts/prepare-shared-assets.mjs --check
python -m unittest discover -s tests
node --test tests/shared/*.test.mjs tests/test_mac_update_helpers.js
node tests/web_epub.cjs
node tests/desktop_restart.cjs
python pre-release-check.py
```

Windows 构建依次执行 `scripts/build-windows-backend.ps1`、`scripts/smoke-windows-backend.ps1`、`npm ci --prefix 01-Windows版`、`npm run dist --prefix 01-Windows版`。每个原生命令均检查退出码，打包后再运行发布前检查，核对 app.asar、后端、安装包与更新元数据。

测试只使用隔离档案、合成书籍、假密钥和本机模拟接口。5980 端口被占用时先识别归属，不结束未知进程。源码测试和实际安装包验收分别记录；新版本自动升级不能用同版本覆盖安装代替。

## 安装、数据与发布

- 更新本机前退出应用，完整备份旧程序与实际 userData，并校验文件和备份访问权限。
- NSIS 会处理同一 appId 的既有注册安装。改变安装目录也可能移除原目录，不能当作完全独立安装；先备份程序、数据、快捷方式和安装信息。
- 回退使用配套的旧程序和升级前数据副本；先保留升级后数据，不把加密配置改回明文来适配旧版。
- 开发验证、本机安装、合并 main、Web 部署、Release 发布是不同操作。后面三项等待用户明确授权。
- 不覆盖历史正式包冒充新版本，不强推 main；保留 Web 部署中的 appcast.xml。Windows exe、blockmap、latest.yml 必须来自同一构建。
- 每轮更新交接记录，公开文档只记录可公开技术信息。本机绝对路径、个人记录和备份清单放在仓库外受保护位置。
