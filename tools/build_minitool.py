"""把 tape-tool 打包成小红书小工具 zip。

产出 dist/（index.html 在根）+ 最终 zip。关键约束：
- 脚本必须是经典脚本（不能有 type="module" / import / export）
- 不允许 a[download]，保存图片走容器 API
- 全部资源打进包内，总包不超过 10 MiB
"""
import os
import re
import shutil
import zipfile
from PIL import Image

ROOT = r'd:\Scheme\tape-tool'
DIST = os.path.join(ROOT, 'dist')
ZIP_OUT = os.path.join(ROOT, 'tape-tool-minitool.zip')

PATTERN_PX = 256      # 纹样图每格边长（胶带最宽 270px，256 足够）
PATTERN_COLORS = 64
PATTERN_COUNT = 9     # 每个主题 9 个图案
MASK_PX = 256
TEXTURE_H = 288       # 真实纹理高度
FOLD_H = 320
END_PX = 256


def fresh_dir(path):
    if os.path.isdir(path):
        shutil.rmtree(path)
    os.makedirs(path)


def save_png(im, out, **kw):
    im.save(out, 'PNG', optimize=True, **kw)


def palette_order():
    """从 config.js 的 PALETTES 里取配色顺序，拼图格子必须与运行时一致。"""
    src = open(os.path.join(ROOT, 'js', 'config.js'), encoding='utf-8').read()
    block = re.search(r'export const PALETTES\s*=\s*\[(.*?)\];', src, re.S).group(1)
    return re.findall(r"key:\s*'([^']+)'", block)


def build_patterns():
    """小工具有 200 个文件上限：同一图案的 6 套配色拼成一张横图，
    文件名 pNN-atlas.png，格子顺序 = PALETTES 顺序。蒙版仍单独一张。"""
    order = palette_order()
    src = os.path.join(ROOT, 'assets', 'patterns')
    dst = os.path.join(DIST, 'assets', 'patterns')
    os.makedirs(dst)
    n = 0
    for theme in sorted(os.listdir(src)):
        sdir = os.path.join(src, theme)
        if not os.path.isdir(sdir):
            continue
        ddir = os.path.join(dst, theme)
        os.makedirs(ddir)
        for i in range(PATTERN_COUNT):
            motif = 'p%02d' % (i + 1)
            # 素材并非都是正方形：长条图案是 6401x2134（3:1）。
            # 这里按原比例缩放，只固定高度；否则长条会被压成正方形而变形。
            probe = Image.open(os.path.join(sdir, '%s-%s.png' % (motif, order[0])))
            pw, ph = probe.size
            tile_h = PATTERN_PX
            tile_w = max(1, int(round(pw * tile_h / float(ph))))
            probe.close()

            tiles = []
            for key in order:
                p = os.path.join(sdir, '%s-%s.png' % (motif, key))
                if not os.path.isfile(p):
                    raise SystemExit('缺素材：%s' % p)
                tiles.append(Image.open(p).convert('RGB').resize((tile_w, tile_h), Image.LANCZOS))
            atlas = Image.new('RGB', (tile_w * len(tiles), tile_h))
            for idx, t in enumerate(tiles):
                atlas.paste(t, (idx * tile_w, 0))
            q = atlas.quantize(colors=PATTERN_COLORS, method=Image.MEDIANCUT, dither=Image.NONE)
            save_png(q, os.path.join(ddir, motif + '-atlas.png'))

            # 蒙版与图案同尺寸，保证 alpha 能逐像素对上
            mask = Image.open(os.path.join(sdir, motif + '-mask.png'))
            m = mask.convert('L').resize((tile_w, tile_h), Image.LANCZOS)
            m = m.point(lambda v: 255 if v > 128 else 0)
            save_png(m.convert('1'), os.path.join(ddir, motif + '-mask.png'))
            n += 2
    return n


def build_textures():
    src = os.path.join(ROOT, 'assets', 'textures')
    dst = os.path.join(DIST, 'assets', 'textures')
    os.makedirs(dst)
    n = 0
    for f in sorted(os.listdir(src)):
        if not f.endswith('.png'):
            continue
        im = Image.open(os.path.join(src, f))
        if f == 'grain.png':
            # 纸纹只有 256x256 灰度，原样保留
            save_png(im.convert('L'), os.path.join(dst, f))
            n += 1
            continue
        w, h = im.size
        nh = TEXTURE_H
        nw = max(1, round(w * nh / h))
        im = im.resize((nw, nh), Image.LANCZOS)
        if im.mode == 'RGBA':
            q = im.quantize(colors=128, method=Image.FASTOCTREE)
            save_png(q, os.path.join(dst, f))
        else:
            save_png(im.convert('RGB').quantize(colors=128, method=Image.MEDIANCUT, dither=Image.NONE),
                     os.path.join(dst, f))
        n += 1
    return n


def build_folds():
    src = os.path.join(ROOT, 'assets', 'folds')
    dst = os.path.join(DIST, 'assets', 'folds')
    os.makedirs(dst)
    n = 0
    for f in sorted(os.listdir(src)):
        if not f.endswith('.png'):
            continue
        im = Image.open(os.path.join(src, f)).convert('L')
        w, h = im.size
        nh = FOLD_H
        nw = max(1, round(w * nh / h))
        im = im.resize((nw, nh), Image.LANCZOS)
        q = im.quantize(colors=64, method=Image.MEDIANCUT, dither=Image.NONE)
        save_png(q, os.path.join(dst, f))
        n += 1
    return n


def build_ends():
    src = os.path.join(ROOT, 'assets', 'ends')
    dst = os.path.join(DIST, 'assets', 'ends')
    if not os.path.isdir(src):
        return 0
    os.makedirs(dst)
    n = 0
    for f in sorted(os.listdir(src)):
        if not f.endswith('.png'):
            continue
        im = Image.open(os.path.join(src, f)).convert('L').resize((END_PX, END_PX), Image.LANCZOS)
        im = im.point(lambda v: 255 if v > 128 else 0)
        save_png(im.convert('1'), os.path.join(dst, f))
        n += 1
    return n


def used_chars():
    text = ''
    for rel in ['index.html'] + ['css/style.css'] + \
               ['js/%s' % f for f in os.listdir(os.path.join(ROOT, 'js'))]:
        p = os.path.join(ROOT, rel)
        if os.path.isfile(p):
            text += open(p, encoding='utf-8').read()
    chars = set(text)
    chars |= set(' 0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
                 '.,:;!?()[]{}<>/\\|-_+=*&^%$#@~`\'"'
                 '，。、；：？！“”‘’（）【】《》—…·￥％＋－×÷＝')
    return ''.join(sorted(chars))


def build_fonts():
    from fontTools import subset
    from fontTools.ttLib import TTFont

    src = os.path.join(ROOT, 'assets', 'fonts')
    dst = os.path.join(DIST, 'assets', 'fonts')
    os.makedirs(dst)
    text = used_chars()
    n = 0
    for f in sorted(os.listdir(src)):
        if not f.endswith('.woff2'):
            continue
        opts = subset.Options()
        opts.flavor = 'woff2'
        opts.layout_features = ['*']
        font = subset.load_font(os.path.join(src, f), opts)
        subsetter = subset.Subsetter(options=opts)
        subsetter.populate(text=text)
        subsetter.subset(font)
        subset.save_font(font, os.path.join(dst, f), opts)
        n += 1
    return n


JS_ORDER = ['config.js', 'assets.js', 'geometry.js', 'creases.js',
            'platform.js', 'export.js', 'renderer.js', 'texture-card.js',
            'layout.js', 'main.js']


def build_js():
    parts = []
    for name in JS_ORDER:
        txt = open(os.path.join(ROOT, 'js', name), encoding='utf-8').read()
        # 去掉 import 语句
        txt = re.sub(r"(?m)^\s*import\s+.*?from\s+['\"].*?['\"];?\s*$", '', txt)
        # export 前缀去掉（经典脚本不支持模块导出）
        txt = re.sub(r"(?m)^export\s+default\s+", '', txt)
        txt = re.sub(r"(?m)^export\s+", '', txt)
        parts.append('\n/* ===== %s ===== */\n' % name + txt)
    body = '\n'.join(parts)

    leftovers = re.findall(r'(?m)^\s*(?:import|export)\b.*', body)
    if leftovers:
        raise SystemExit('还有未剥离的模块语法：\n' + '\n'.join(leftovers[:5]))

    js = '(function () {\n"use strict";\n' + body + '\n})();\n'
    out = os.path.join(DIST, 'app.js')
    open(out, 'w', encoding='utf-8').write(js)
    return out


def build_html():
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    # 去掉缓存控制 meta（容器内无意义）
    html = re.sub(r'(?is)\s*<meta[^>]*http-equiv=["\']cache-control["\'][^>]*>', '', html)
    html = re.sub(r'(?is)\s*<meta[^>]*http-equiv=["\']pragma["\'][^>]*>', '', html)
    html = re.sub(r'(?is)\s*<meta[^>]*http-equiv=["\']expires["\'][^>]*>', '', html)
    # 样式表：改成本地相对路径
    html = re.sub(r'<link[^>]*rel=["\']stylesheet["\'][^>]*>',
                  '<link rel="stylesheet" href="./style.css" />', html, count=1)
    # 模块脚本 -> 经典脚本
    html = re.sub(r'<script\s+type=["\']module["\'][^>]*>\s*</script>',
                  '<script src="./app.js"></script>', html)
    open(os.path.join(DIST, 'index.html'), 'w', encoding='utf-8').write(html)
    return html


def copy_css():
    css = open(os.path.join(ROOT, 'css', 'style.css'), encoding='utf-8').read()
    # style.css 挪到 dist 根目录，字体相对路径要跟着改，否则会指到包外
    css = css.replace("url('../assets/", "url('./assets/")
    if '../' in css:
        raise SystemExit('CSS 里还有越界的相对路径（../）')
    open(os.path.join(DIST, 'style.css'), 'w', encoding='utf-8').write(css)


def main():
    fresh_dir(DIST)
    print('patterns:', build_patterns())
    print('textures:', build_textures())
    print('folds:', build_folds())
    print('ends:', build_ends())
    print('fonts:', build_fonts())
    build_js()
    build_html()
    copy_css()
    shutil.copy(os.path.join(ROOT, 'assets', 'footer-logo.webp'),
                os.path.join(DIST, 'assets', 'footer-logo.webp'))

    total = sum(os.path.getsize(os.path.join(dp, f))
                for dp, _, fs in os.walk(DIST) for f in fs)
    print('dist size: %.2f MB' % (total / 1048576))

    if os.path.exists(ZIP_OUT):
        os.remove(ZIP_OUT)
    with zipfile.ZipFile(ZIP_OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for dp, _, fs in os.walk(DIST):
            for f in fs:
                full = os.path.join(dp, f)
                rel = os.path.relpath(full, DIST).replace('\\', '/')
                z.write(full, rel)
    print('zip: %s  %.2f MB' % (ZIP_OUT, os.path.getsize(ZIP_OUT) / 1048576))


if __name__ == '__main__':
    main()
