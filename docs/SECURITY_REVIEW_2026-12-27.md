# 合并前安全复审 · 2026-12-27

审查对象为 `codex/desktop-security-web-20261226` 的基准提交 `fcbb2b09b81265be9c3e8d0dadb2fa7f42a51082`，以及 Windows 验收和本轮复审产生的后续修复。整合分支为 `codex/windows-security-review-20261227`。

本记录用于源码合并判断，不是第三方安全认证，也不是桌面正式发版或网页部署授权。审查不收集真实密钥、个人电子书或学习数据。

## 已处理问题

1. **桌面凭据边界**：两端主进程使用 safeStorage 管理配置；preload 与 IPC 限制主框架、页面路径和来源；渲染器只获取配置状态。旧明文迁移失败时保留原文件，系统加密不可用时拒绝写入。查词请求不通过 Flask 传送密钥。
2. **服务地址与外部内容**：不同服务商/地址不能沿用旧密钥；备份不携带密钥且保护当前机器配置；AI 请求拒绝跳转，错误消息不回显服务端凭据内容。书名、章节、批注、词本及翻译结果的动态展示有转义，远程图片不自动加载。
3. **本机 HTTP 服务**：仅接受回环主机名；API 拒绝外站 Origin、空来源 `null` 和跨站 Fetch 请求。无 Origin 的本机主进程/API 客户端继续工作。功能测试覆盖外站写入不产生书籍文件、异常主机名被拒绝，以及同来源正常访问。
4. **依赖漏洞**：旧 Electron 33 改为受支持稳定版 45.8.2，构建器改为 26.18.0；按漏洞修复版本约束 semver、js-yaml、tar 和 minimatch。构建环境要求 Node >=22.12.0，通过项目 postinstall 显式安装 Electron。两个桌面端 manifest 与锁文件同步。
5. **Web 依赖**：DOCX 浏览器解析包从 Mammoth 1.6.0 更新为 1.13.1，静态文件、来源及 SHA-256 一起核对；EPUB 仍用 JSZip + 浏览器 DOMParser，移除没有被业务使用的 epubjs。
6. **后端依赖**：在独立构建环境更新 certifi、soupsieve、urllib3、Werkzeug 的安全下限；不会修改开发助手的运行环境。
7. **数据可靠性**：相同内容书籍复用、不同内容同名书独立保留；新档案默认设置不压过恢复的阅读设置；启动时不为未变化的设置制造新时间戳。
8. **验收可信度**：PyInstaller 非零退出即停止；后端冒烟采用唯一档案和启动标识，只清理本次启动的进程树，避免旧服务冒充成功或占用后续测试端口。PR 与 main 都运行 Windows 构建和测试。

## 验证方法

自动检查包括共享资源一致性、Python 合约测试、Node 共享测试、发布前检查、Electron Web 导入测试、桌面保存/重启测试、Windows 编译后端冒烟和 NSIS 构建。

Web 测试在真实 Electron 浏览器环境导入合成 TXT、EPUB、PDF、DOCX，覆盖标签/引号、独立进度、配置切换、写入失败恢复和备份设置保护。桌面真实加密测试仅使用假密钥及两个本机模拟地址。

Windows 打包程序的合成升级验收覆盖旧数据与加密配置、阅读/复习、批注、备份及重启。首次验收和本轮安全重建的产物分别记录，不能凭相同的 1.6.2 版本号认定二者相同。

依赖审计分别覆盖两个桌面锁文件、Web 依赖和实际后端运行依赖，不能用 `npm audit --omit=dev` 排除实际随安装包分发的 Electron 运行时。构建结果、检查状态与对应 SHA 以 PR/Actions 记录和本机验收记录为准。

## 已知缓解与发布边界

本地最终检查：Python 25/25、Node 38/38、共享资源一致、Electron Web 导入及桌面 save/restart 均通过。两个桌面锁文件的完整 npm 审计为零告警（包括开发依赖）；独立构建环境的 19 个后端运行依赖 pip-audit 为零已知漏洞。审计是检查当日公开数据库的结果，不能代替持续维护。

- PDF.js 3.11.174 的公告项仍会被 npm audit 标出。应用使用上游明确提供的 `isEvalSupported: false` 缓解措施，有安全合约测试保护该参数并实际验证 PDF 导入。没有将已缓解告警报告成“所有 Web 依赖零告警”。替换为新主版本需另做兼容性验证。
- PDF.js 的 Node 可选 canvas/安装工具不用于纯网页，不安装、不随静态页面分发；其告警不能等同于浏览器实际执行这些组件。
- Web 密钥仍为用户选择保存在 localStorage 的明文，页面有提示；桌面配置加密的保护范围不能扩展为任何本机程序均无法访问。
- 未签可信代码证书的 Windows 包可能出现系统提示；Defender 扫描结果不代表绝对安全。
- 本轮在 Windows 验证；macOS 锁文件与共享代码检查通过不等于 Mac 原生重建、Sparkle 签名或公证完成。Mac 正式发版仍须真机验收。
- 用户授权本轮审查后合入主线；网页部署、正式 Release、版本号提高和真实高版本自动升级分别处理。本轮不覆盖历史 Release 附件。

## 参考依据

- [Electron 安全建议](https://www.electronjs.org/docs/latest/tutorial/security)及[支持政策](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)，[稳定版本](https://releases.electronjs.org/)。
- [Mozilla PDF.js 官方公告与禁用 eval 缓解](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq)。
- [js-yaml 合并处理耗时漏洞](https://github.com/nodeca/js-yaml/security/advisories/GHSA-2883-xcg3-v3hh)、[node-semver 范围解析漏洞](https://github.com/npm/node-semver/security/advisories/GHSA-rfgr-cjwv-66j6)。
- [Werkzeug Windows 文件名漏洞](https://github.com/pallets/werkzeug/security/advisories/GHSA-g6x2-hccm-hh4m)。
