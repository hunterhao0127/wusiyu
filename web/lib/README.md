# Web 静态依赖

浏览器直接加载本目录的发布文件。npm 校验环境在 [scripts/web-libs](../../scripts/web-libs/)，无需在网页目录安装依赖。

| 文件 | npm 包和版本 | 包内来源 |
| --- | --- | --- |
| epub.min.js | [epubjs 0.3.93](https://www.npmjs.com/package/epubjs/v/0.3.93) | dist/epub.min.js |
| jszip.min.js | [jszip 3.10.1](https://www.npmjs.com/package/jszip/v/3.10.1) | dist/jszip.min.js |
| mammoth.min.js | [mammoth 1.6.0](https://www.npmjs.com/package/mammoth/v/1.6.0) | mammoth.browser.min.js |
| pdf.min.js、pdf.worker.min.js | [pdfjs-dist 3.11.174](https://www.npmjs.com/package/pdfjs-dist/v/3.11.174) | build/pdf.min.js、build/pdf.worker.min.js |

在仓库根目录运行 `node --test tests/shared/web-libs.test.mjs` 可离线检查版本锁和 SHA-256。要与 npm 发布包逐字节比对，先运行以下安装命令，再跑同一测试。

```sh
npm ci --prefix scripts/web-libs --ignore-scripts --omit=optional --no-audit
node --test tests/shared/web-libs.test.mjs
npm outdated --prefix scripts/web-libs
```

[Dependabot](../../.github/dependabot.yml) 配置合入默认分支后每月检查 npm 版本。升级建议须连同静态文件和哈希一起复核。升级时用 `npm install --prefix scripts/web-libs --save-dev --save-exact --ignore-scripts --omit=optional 包名@版本` 更新锁文件，从上表路径复制对应文件，更新本表与[测试](../../tests/shared/web-libs.test.mjs)中的哈希，再验证导入功能。

PDF.js 主文件和 worker 必须同步更新。当前版本需按 [Mozilla 安全公告](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq) 保留 `isEvalSupported: false`。
