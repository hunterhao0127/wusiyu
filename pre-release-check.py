# -*- coding: utf-8 -*-
"""
务思语 发布前自动检查（pre-release check）
用法: python pre-release-check.py
退出码: 0=全部通过, 1=有问题（禁止发布）

检查项:
  1. 版本号一致性: Windows 和 Mac 的 package.json / web/version.json / app.py
  2. dist 隐私扫描: 禁止 config.json / 用户书籍 / 阅读历史 / 单词本 / 密钥文件
  3. 前端语法: 检查桌面内联脚本和 Web ES modules
  4. 后端语法: 编译 app.py，检查 Electron 入口和共享 AI 模块
  5. API Key 泄漏扫描: 检查应用源码中的 sk- 模式
"""
import os, re, sys, json, subprocess

ROOT = os.path.dirname(os.path.abspath(__file__))
WIN = os.path.join(ROOT, '01-Windows版')
DIST = os.path.join(WIN, 'dist', 'win-unpacked')
DESKTOP_JS = ('01-Windows版/main.js', '01-Windows版/preload.js',
              '02-Mac版/main.js', '02-Mac版/preload.js', 'shared/desktop-ai.cjs')

errors = []
warnings = []

def err(msg): errors.append(msg); print(f'  ❌ {msg}')
def warn(msg): warnings.append(msg); print(f'  ⚠️  {msg}')
def ok(msg): print(f'  ✅ {msg}')

def section(title):
    print(f'\n━━━ {title} ━━━')

def check_js(relative, source=None, input_type='commonjs'):
    args = ['node', '--check']
    if source is None:
        args.append(os.path.join(ROOT, relative))
    else:
        args.append(f'--input-type={input_type}')
    result = subprocess.run(args, input=source, encoding='utf-8', capture_output=True)
    if result.returncode == 0:
        ok(f'{relative} JS 语法正确')
    else:
        err(f'{relative} JS 语法错误')

# ─── 1. 版本号一致性 ─────────────────────────────
section('1. 版本号一致性')
versions = {}

for relative in ('01-Windows版/package.json', '02-Mac版/package.json', 'web/version.json'):
    with open(os.path.join(ROOT, relative), encoding='utf-8') as manifest:
        versions[relative] = json.load(manifest).get('version')

ap = open(os.path.join(ROOT, '02-Mac版', 'flask-app', 'app.py'), encoding='utf-8').read()
m = re.search(r'APP_VERSION = "([\d.]+)"', ap)
versions['app.py'] = m.group(1) if m else None

vals = set(versions.values())
for k, v in versions.items():
    print(f'  {k}: {v}')
if len(vals) == 1 and None not in vals:
    ok(f'全部一致: v{list(vals)[0]}')
else:
    for k, v in versions.items():
        if v is None:
            err(f'{k} 未找到版本号')
    if len(vals - {None}) > 1:
        err(f'版本号不一致: {versions}')

# ─── 2. dist 隐私扫描 ─────────────────────────────
section('2. dist 隐私扫描')
if not os.path.isdir(DIST):
    warn(f'dist 不存在（跳过）: {DIST}')
else:
    FORBIDDEN_FILES = {'config.json', 'reading_history.json', 'wordbook.json'}
    FORBIDDEN_EXT = {'.epub', '.pdf', '.docx', '.mobi', '.azw3', '.db', '.sqlite'}
    bad = []
    total = 0
    for root, dirs, files in os.walk(DIST):
        # 只查 flask-app 数据区 + 根目录，跳过纯运行时目录提速
        for f in files:
            total += 1
            fl = f.lower()
            p = os.path.join(root, f)
            rel = os.path.relpath(p, DIST).replace('\\', '/')
            if fl in FORBIDDEN_FILES:
                bad.append(rel)
            elif os.path.splitext(fl)[1] in FORBIDDEN_EXT:
                # 允许示例书 The Wonderful World of Words.txt 以外的一切书类
                bad.append(rel)
    if bad:
        for b in bad:
            err(f'dist 含用户数据/禁传文件: {b}')
    else:
        ok(f'扫描 {total} 个文件，无用户数据')

    # API key 内容扫描（resources 目录下的文本文件）
    leak = []
    resources_dir = os.path.join(DIST, 'resources')
    for root, dirs, files in os.walk(resources_dir):
        for f in files:
            if f.endswith(('.json', '.txt', '.py', '.js', '.html')):
                p = os.path.join(root, f)
                try:
                    content = open(p, encoding='utf-8', errors='ignore').read()
                    if re.search(r'sk-[a-zA-Z0-9]{20,}', content):
                        leak.append(os.path.relpath(p, DIST))
                except Exception:
                    pass
    if leak:
        for l in leak:
            err(f'dist 文件含疑似 API Key: {l}')
    else:
        ok('无 API Key 泄漏')

# ─── 3. 前端语法 ─────────────────────────────
section('3. 前端语法检查')
fe = '02-Mac版/flask-app/static/index.html'
with open(os.path.join(ROOT, fe), encoding='utf-8') as html:
    scripts = re.findall(r'<script>(.*?)</script>', html.read(), re.S)
check_js(fe, '\n'.join(scripts))

for name in sorted(os.listdir(os.path.join(ROOT, 'web'))):
    if name.endswith('.js'):
        relative = f'web/{name}'
        with open(os.path.join(ROOT, relative), encoding='utf-8') as script:
            check_js(relative, script.read(), input_type='module')

# ─── 4. 后端语法 ─────────────────────────────
section('4. 后端语法检查')
try:
    compile(ap, 'app.py', 'exec')
except SyntaxError:
    err('app.py 语法错误')
else:
    ok('app.py 编译通过')

for relative in DESKTOP_JS:
    check_js(relative)

# ─── 5. 全仓库源码 Key 泄漏扫描 ─────────────────────
section('5. 源码 Key/token 扫描')
SCAN_PATHS = ('02-Mac版/flask-app/static', '02-Mac版/flask-app/app.py',
              '03-Android版/www', 'web', *DESKTOP_JS)
leak = []
for item in SCAN_PATHS:
    full = os.path.join(ROOT, item)
    paths = []
    if os.path.isfile(full):
        paths = [full]
    elif os.path.isdir(full):
        for root, dirs, files in os.walk(full):
            dirs[:] = [d for d in dirs if d not in ('node_modules', 'lib')]
            paths += [os.path.join(root, f) for f in files]
    for p in paths:
        try:
            c = open(p, encoding='utf-8', errors='ignore').read()
            # sk- 开头的真实 key（排除占位符/文档示例）
            if re.search(r'sk-[a-zA-Z0-9]{28,}', c):
                leak.append(os.path.relpath(p, ROOT))
        except Exception:
            pass
if leak:
    for l in leak:
        err(f'源码含疑似 API Key: {l}')
else:
    ok('无泄漏')

# ─── 汇总 ─────────────────────────────
print('\n' + '=' * 50)
if errors:
    print(f'❌ 未通过: {len(errors)} 个错误, {len(warnings)} 个警告')
    for e in errors:
        print('  ❌', e)
    sys.exit(1)
else:
    print(f'✅ 全部通过 ({len(warnings)} 个警告)')
    sys.exit(0)
