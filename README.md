# 📖 务思语 — 英语沉浸阅读器

> **📢 平台调整（2026-08-24）**：Android 版已停止维护，现专注 **Windows / macOS / 网页版**。

> 一个支持 **Windows / macOS / 网页版** 的英语阅读器，内置 AI 翻译、单词本、本地书库和阅读进度保存，让英语阅读像微信一样轻快自然。

[![🚀 在线体验网页版（点击直达）](https://img.shields.io/badge/%F0%9F%9A%80_%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C_%E7%BD%91%E9%A1%B5%E7%89%88-%E7%82%B9%E5%87%BB%E7%9B%B4%E8%BE%BE-2ea44f?style=for-the-badge)](https://hunterhao0127.github.io/wusiyu/)

![version](https://img.shields.io/badge/version-1.6.2-blue)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Web-green)
![license](https://img.shields.io/badge/license-MIT-orange)

> v1.6.2 支持按当前句子查词。已安装旧版的桌面用户，请先手动更新一次，再使用应用内更新。

---

## 🚀 快速下载 / 安装

| 使用方式 | 入口 | 适合 |
|---------|------|------|
| 网页版 | [在线打开](https://hunterhao0127.github.io/wusiyu/) | 不想安装，直接体验 |
| macOS 版 | [Releases 下载页](https://github.com/hunterhao0127/wusiyu/releases) | 想安装为 Mac 原生窗口应用 |
| Windows 版 | [下载 x64 安装包](https://github.com/hunterhao0127/wusiyu/releases/latest) | Windows 电脑 |
| 源码包 | [Download ZIP](https://github.com/hunterhao0127/wusiyu/archive/refs/heads/main.zip) | 想自己构建或二次开发 |

macOS 源码构建：

```bash
cd 02-Mac版
bash build-mac.sh
```

构建完成后，安装包在 `dist/务思语-1.6.2-arm64.dmg`。仓库不提交 `.dmg`、书籍、API Key、单词本和阅读历史；这些都只保存在用户本机。

开发和多端跟进文档：

- [多端修改经验记录](docs/UPDATE_EXPERIENCE.md)
- [Windows 端跟进修改建议](docs/WINDOWS_FOLLOWUP.md)
- [当前跨设备交接](docs/HANDOFF.md)
- [2026-12-27 安全复审与发布边界](docs/SECURITY_REVIEW_2026-12-27.md)

当前源码构建需要 Python 3.11 和 Node.js 22.12 或以上。桌面运行时为 Electron 45，按锁文件执行 `npm ci` 安装；源码合入不代表官网或正式安装包已经发布。

---

## 🌐 网页版（无需安装，任何设备直接访问）

> 浏览器打开即用：`https://hunterhao0127.github.io/wusiyu/`

- 手机 / 平板 / 电脑浏览器直接访问，**无需安装任何 App**
- 支持 TXT · EPUB · PDF · DOCX · HTML 导入
- 🔒 **本地存储**：书籍和学习记录保存在当前浏览器。
  - GitHub 只托管网页程序。点词时会将单词及所在句（长句取局部）发给所选 AI 服务，划句翻译时发送选中文字。
  - 网页版把 API Key 明文存入 localStorage，同源脚本或能访问此浏览器的人可能读取。请勿在公共或共享设备保存。
  - 换浏览器或清除浏览器数据后需重新导入（纯前端设计，无账号体系）

---

## ✨ 功能特性

### 📚 全格式阅读
- 支持 **TXT / EPUB / PDF / DOCX / HTML** 五种常见格式
- 智能分页排版，段落自动适配屏幕
- 章节识别、页码/段落跳转、阅读历史自动保存

### 🖱️ 沉浸式查词
- **点击任意单词** → 优先显示该词在当前句子中的词性和中文释义，兼顾短语搭配。没有上下文时显示常用义。
- 点「查看详细释义」→ 展开完整解析：英式/美式发音、CEFR 难度、英文释义、本句义高亮、例句、同义词、反义词
- **选中句子** → 句子翻译 + 结构解析
- AI 引擎：支持 **8 家 AI 大模型供应商**（DeepSeek / 千问 DashScope / OpenAI / Gemini / Claude / Kimi / 智谱 GLM / 自定义）

### 📕 单词本与标注
- 单词 / 词组 / 句子一键加入单词本（AI 自动识别类型）
- 原文中标记内容显示三色下划线（单词=金、词组=绿、句子=蓝），可选经典/温和/极简三套配色
- 单词本保留收藏、查看、删除；不成熟的背单词模式已先移除，避免干扰主阅读流程

### 🎨 阅读体验
- 白天 / 护眼 / 夜间 三主题
- 字号、行距自由调节
- 标记后阅读位置**不跳页**，保持进度
- TXT 自动识别 UTF-8 / GBK / GB18030 / ANSI 编码，减少乱码
- 支持按页码或段落跳转，阅读历史自动恢复
- 学习备份不含 API Key，ZIP 可选带上原书
- Mac 和网页版可检测新版本并提醒更新

---

## 📱 三端支持

| 平台 | 技术方案 | 形态 |
|------|---------|------|
| **Windows** | Electron + Flask | 原生窗口 .exe 安装包 |
| **macOS** | Flask + Electron | 原生窗口 .dmg 安装包 |

> 🎯 设计宗旨：桌面端永远弹出**自己的原生窗口**（像微信一样），绝不打开浏览器。

---

## 📂 项目结构

```
务思语项目/
├── 01-Windows版/         # Electron 原生窗口版（Windows）
│   ├── main.js            # Electron 主进程
│   └── backend/           # 构建时生成的共享后端（不提交）
├── web/                   # 静态页面、样式和 ES 模块
├── shared/                # 共享核心、界面和桌面 AI 主进程模块
└── 02-Mac版/              # macOS 版项目
│   ├── main.js            # Electron 主进程
│   ├── build-mac.sh       # 一键构建脚本
│   └── flask-app/         # Flask 后端源码
```

---

## 🚀 快速开始

### Windows

```bash
# 从仓库根目录用源码运行
py -3 -m pip install -r 02-Mac版/flask-app/requirements.txt
cd 01-Windows版
npm ci
npm start
```

首次使用：⚙️ 设置 → 选择任一支持的 AI 服务商，填入 API Key → 保存并测试 → 开始阅读。

### macOS

```bash
cd 02-Mac版
bash build-mac.sh   # 自动安装依赖、打包 Flask 后端并生成 .dmg
```

macOS 版使用 Electron 原生窗口和内置 Flask 后端，安装后不需要用户手动启动 Python 服务。用户书籍、API Key、单词本和阅读历史保存在本机应用数据目录，不会提交到仓库。


## 🔑 API Key 说明

务思语调用 AI 大模型进行翻译，支持七个预设和自定义 OpenAI 兼容服务，Claude 使用原生 Messages 接口：

| 服务商 | 接口地址 | 默认模型 |
|--------|---------|---------|
| 🟢 DeepSeek | `api.deepseek.com/v1` | `deepseek-chat` |
| 🔵 千问 DashScope | `dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| ⚪ OpenAI | `api.openai.com/v1` | `gpt-4o-mini` |
| 🔴 Google Gemini | `generativelanguage.googleapis.com/v1beta/openai` | `gemini-1.5-flash` |
| 🟠 Anthropic Claude | `api.anthropic.com/v1` | `claude-3-5-haiku-latest` |
| 🟣 Kimi 月之暗面 | `api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 🟡 智谱 GLM | `open.bigmodel.cn/api/paas/v4` | `glm-4-flash` |
| ✨ 自定义 | 任意 OpenAI 兼容接口 | 自定义 |

在 **⚙️ 设置** 中配好 Key。当前源码的 macOS 和 Windows 版用 Electron safeStorage 加密本机配置，首次启动时会迁移旧版 config.json。若系统安全存储不可用，旧文件会原样保留，恢复后再启动即可重试。独立运行 Python WebView 时只在本次会话保留配置。切换服务地址时需要重新填 Key。

导入书籍时，阅读器保留内嵌图片，默认隐藏远程图片以避免向外部站点发送阅读请求。Web 第三方依赖的版本和校验步骤见[静态依赖说明](web/lib/README.md)。

---

## 🛠️ 更新机制

「设置」顶部显示当前版本，点「检查更新」可随时检查。网页版会提示刷新。桌面版从 v1.6.2 开始在应用内检查并下载更新。Mac 使用 Sparkle 验证更新包签名，Windows 使用 electron-updater，下载完成后可选择重启安装或稍后处理。

旧版用户请退出程序后覆盖安装，保留原数据目录。建议先在设置中导出学习数据备份，需要书籍原文件时可勾选书籍。备份不含 API Key。Mac 安装包未做 Apple Developer ID 签名和公证，系统可能提示无法验证开发者。Windows 真机升级仍待验证。

---

## 📄 License

MIT License © 2026

---

*Made with ❤️ for English learners*
