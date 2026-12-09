"""批量复制纹理素材到 assets 目录，自动重命名。"""
import os, re, shutil, sys

SRC = r"D:\Scheme\tape-tool素材\纹理\final"
DST = r"D:\Scheme\tape-tool\assets"

THEME_MAP = {
    "几何基础": "geo",
    "动物萌宠": "animal",
    "食物甜品": "food",
    "自然天气": "nature",
    "植物枝叶": "plant",
    "梦幻少女": "dream",
    "暗黑哥特": "gothic",
}

PAL_MAP = {
    "01": "ink-mono",
    "02": "warm-red-blue",
    "03": "wine-lime",
    "04": "night-rose",
    "05": "yellow-green-orange",
    "06": "sky-orange-black",
}

REAL_MAP = {
    "01": "packing",
    "02": "duct",
    "03": "masking",
    "04": "film",
    "05": "electrical",
    "06": "kraft",
    "07": "foil",
    "08": "filament",
    "09": "kapton",
}

ok = 0
err = 0

# --- 纹样主题 ---
for zh, key in THEME_MAP.items():
    src_dir = os.path.join(SRC, zh)
    if not os.path.isdir(src_dir):
        print(f"!!! 源目录不存在: {src_dir}")
        err += 1
        continue

    dst_dir = os.path.join(DST, "patterns", key)
    os.makedirs(dst_dir, exist_ok=True)

    # 清理旧文件
    for f in os.listdir(dst_dir):
        if f.endswith(".png"):
            os.remove(os.path.join(dst_dir, f))

    for fn in os.listdir(src_dir):
        if not fn.endswith(".png"):
            continue
        base = fn[:-4]  # 去掉 .png

        # 匹配格式：主题-XX-YY 或 主题-XX-mask
        # 主题名里可能也有数字，所以只取最后两段 -XX-YY / -XX-mask
        parts = base.rsplit("-", 2)
        if len(parts) != 3 or parts[0] != zh:
            print(f"!!! 文件名不匹配: {fn}")
            err += 1
            continue

        p01, p02 = parts[1], parts[2]

        if p02 == "mask":
            dest_name = f"p{p01}-mask.png"
        else:
            pal = PAL_MAP.get(p02)
            if not pal:
                print(f"!!! 未知配色编号: {fn}")
                err += 1
                continue
            dest_name = f"p{p01}-{pal}.png"

        shutil.copy2(os.path.join(src_dir, fn), os.path.join(dst_dir, dest_name))
        ok += 1

    print(f"  {zh} -> {key}")

# --- 真实纹理 ---
src_real = os.path.join(SRC, "真实纹理")
if os.path.isdir(src_real):
    dst_dir = os.path.join(DST, "textures")
    for f in os.listdir(dst_dir):
        if f.endswith(".png"):
            os.remove(os.path.join(dst_dir, f))

    for fn in os.listdir(src_real):
        if not fn.endswith(".png"):
            continue
        m = re.match(r"^(\d{2})_", fn)
        if not m:
            print(f"!!! 真实纹理文件名不匹配: {fn}")
            err += 1
            continue
        num = m.group(1)
        key = REAL_MAP.get(num)
        if not key:
            print(f"!!! 未知真实纹理编号: {fn}")
            err += 1
            continue
        shutil.copy2(os.path.join(src_real, fn), os.path.join(dst_dir, f"{key}.png"))
        ok += 1
    print(f"  真实纹理")
else:
    print(f"!!! 真实纹理目录不存在: {src_real}")
    err += 1

print(f"\n完成: ok={ok}  err={err}")
