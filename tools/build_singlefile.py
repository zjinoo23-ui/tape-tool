"""把 tape-tool 整合成一个可离线运行的单文件 HTML。
所有 CSS / JS / 字体 / 图片都内联成 data URI，双击即可打开，无需服务器。
"""
import os
import re
import json
import base64

ROOT = r'd:\Scheme\tape-tool'
import re as _re
_ver = _re.search(r"VERSION\s*=\s*'([^']+)'",
                  open(os.path.join(ROOT, 'js', 'config.js'), encoding='utf-8').read()).group(1)
OUT_NAME = 'tape-tool-%s-单文件版.html' % _ver
OUT = os.path.join(ROOT, OUT_NAME)

MIME = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2', '.woff': 'font/woff',
}

# ---- 1. 资源映射：项目根相对路径 -> data URI ----
asset_map = {}
asset_root = os.path.join(ROOT, 'assets')
for dirpath, _, files in os.walk(asset_root):
    for f in files:
        full = os.path.join(dirpath, f)
        rel = os.path.relpath(full, ROOT).replace('\\', '/')  # assets/fonts/x.woff2
        ext = os.path.splitext(f)[1].lower()
        mime = MIME.get(ext, 'application/octet-stream')
        b64 = base64.b64encode(open(full, 'rb').read()).decode('ascii')
        asset_map[rel] = 'data:%s;base64,%s' % (mime, b64)
print('assets inlined:', len(asset_map))

# ---- 2. CSS：内联 + 字体 url 换 data URI ----
css = open(os.path.join(ROOT, 'css', 'style.css'), encoding='utf-8').read()

def css_url_sub(m):
    raw = m.group(1).strip().strip('"\'')
    if raw.startswith('data:') or raw.startswith('#'):
        return m.group(0)
    # css 文件在 css/ 下，把 ../assets/... 解析成项目根相对路径
    norm = os.path.normpath(os.path.join('css', raw)).replace('\\', '/')
    if norm in asset_map:
        return 'url("%s")' % asset_map[norm]
    return m.group(0)

css = re.sub(r'url\(([^)]+)\)', css_url_sub, css)

# ---- 3. JS 合并：按依赖拓扑顺序，剥离 import，注入资源表 ----
js_order = [
    'config.js', 'assets.js', 'geometry.js', 'creases.js',
    'export.js', 'platform.js', 'renderer.js', 'texture-card.js',
    'layout.js', 'main.js',
]
parts = []
for name in js_order:
    txt = open(os.path.join(ROOT, 'js', name), encoding='utf-8').read()
    txt = re.sub(r"(?m)^\s*import\s+.*?from\s+['\"].*?['\"];?\s*$", '', txt)
    parts.append('\n// ===== %s =====\n' % name + txt)
merged_js = '\n'.join(parts)

# 注入资源查找表，并把 loadImage 里的 src 改成查表回退
asset_map_js = 'const __ASSETS__ = ' + json.dumps(asset_map, ensure_ascii=False) + ';'
merged_js = asset_map_js + '\n' + merged_js
merged_js = merged_js.replace(
    '    img.src = path;',
    '    img.src = __ASSETS__[path] || path;')

# ---- 4. HTML：替换样式表、脚本、资源 src ----
html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

html = re.sub(
    r'<link[^>]*rel=["\']stylesheet["\'][^>]*>',
    '<style>\n' + css + '\n</style>', html, count=1)

html = re.sub(
    r'<script\s+type=["\']module["\']\s+src=["\'][^"\']+["\']\s*>\s*</script>',
    '', html)

merged_tag = '<script type="module">\n' + merged_js + '\n</script>'
html = html.replace('</body>', merged_tag + '\n</body>')

def html_src_sub(m):
    src = m.group(1)
    return 'src="%s"' % asset_map[src] if src in asset_map else m.group(0)

html = re.sub(r'src="(assets/[^"]+)"', html_src_sub, html)
html = re.sub(r"src='(assets/[^']+)'", html_src_sub, html)

open(OUT, 'w', encoding='utf-8').write(html)
print('written:', OUT)
print('size: %.2f MB' % (os.path.getsize(OUT) / 1e6))
