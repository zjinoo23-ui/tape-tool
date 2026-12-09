"""把用户选的纸纹（纯色背景1.jpg）处理成可平铺的中性灰纹理图。
输出 256x256 灰度 PNG：均值严格 = 128（中性，乘上去不改色），
颗粒放大到 ±9% 左右才看得见，镜像拼接保证无缝。
"""
from PIL import Image, ImageStat

SRC = r'c:\Users\z5745\.trae-cn\attachments\b3111f99-b654-4087-ab88-1c3a6724e14e_6b2221a6-52d1-489e-8339-3e241b631870_纯色背景1.jpg'
OUT = r'd:\Scheme\tape-tool\assets\textures\grain.png'

GAIN = 3.0      # 放大倍数（原始 std≈3.7，×3 后≈±9%）
CROP = 128      # 从原图中心裁 128x128，再镜像拼成 256x256 → 天然无缝

im = Image.open(SRC).convert('L')
w, h = im.size
cx, cy = w // 2, h // 2
tile = im.crop((cx - CROP // 2, cy - CROP // 2, cx + CROP // 2, cy + CROP // 2))

# 放大对比度并重新居中到 128
px = list(tile.getdata())
mean = sum(px) / len(px)
out = [int(round(128 + (v - mean) * GAIN)) for v in px]
out = [min(160, max(96, v)) for v in out]
# 钳位后再校正一次均值，保证严格中性
delta = 128 - sum(out) / len(out)
out = [min(160, max(96, int(round(v + delta)))) for v in out]

tile = Image.new('L', (CROP, CROP))
tile.putdata(out)

# 2x2 镜像拼接 → 无缝
canvas = Image.new('L', (CROP * 2, CROP * 2))
canvas.paste(tile, (0, 0))
canvas.paste(tile.transpose(Image.FLIP_LEFT_RIGHT), (CROP, 0))
canvas.paste(tile.transpose(Image.FLIP_TOP_BOTTOM), (0, CROP))
canvas.paste(tile.transpose(Image.FLIP_TOP_BOTTOM).transpose(Image.FLIP_LEFT_RIGHT), (CROP, CROP))

canvas.save(OUT)

st = ImageStat.Stat(canvas)
print('written:', OUT)
print('size=%dx%d mean=%.2f std=%.2f range=%s' % (
    canvas.size[0], canvas.size[1], st.mean[0], st.stddev[0], canvas.getextrema()))
print('相对纹理幅度 = %.1f%%' % (st.stddev[0] / st.mean[0] * 100))
