// creases.js —— 折痕：只叠暗部（暗色压痕），100% 强度
// 折痕素材是白底 AO 明暗图——白底=无折痕，越暗的地方=折痕越深。
// 渲染时 **只做减法**（变暗），不做加法（提亮），所以整体色值不会被抬上去。
// darkness = (255 - maskLum) / 255  → 0=无暗，1=满暗
// result = clamp(base - darkness * INTENSITY, 0, 255)

// 确定性随机数（每次生成胶带换种子 → 两次不出一样的褶）
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 暗部强度：乘以多少灰度
const INTENSITY = 180;

let creaseCanvas = null;

function applyCrecece(ctx, tape, img, rng) {
  // 覆盖范围 = 胶带轮廓包围盒（避免波浪/手撕端面露白）
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of tape.outline) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  const boxW = x1 - x0;
  const boxH = y1 - y0;
  const scale = Math.max(boxH / img.height, boxW / img.width);
  const drawW = Math.ceil(img.width * scale) + 2;
  const drawH = Math.ceil(img.height * scale) + 2;
  const offX = rng() * Math.max(0, drawW - boxW);
  const destX = Math.floor(x0 - offX);
  const destY = Math.floor((y0 + y1) / 2 - drawH / 2);

  // 读主 canvas 当前像素
  const src = ctx.getImageData(destX, destY, drawW, drawH);
  const srcData = src.data;

  // 画折痕素材到离屏，读亮度
  if (!creaseCanvas) creaseCanvas = document.createElement('canvas');
  if (creaseCanvas.width !== drawW || creaseCanvas.height !== drawH) {
    creaseCanvas.width = drawW;
    creaseCanvas.height = drawH;
  }
  const mc = creaseCanvas.getContext('2d', { willReadFrequently: true });
  mc.clearRect(0, 0, drawW, drawH);
  mc.drawImage(img, 0, 0, drawW, drawH);
  const maskData = mc.getImageData(0, 0, drawW, drawH).data;

  // 手动裁剪：射线法判断像素是否在胶带轮廓内
  const path = tape.outline;
  function inTape(px, py) {
    let inside = false;
    for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
      const xi = path[i].x, yi = path[i].y;
      const xj = path[j].x, yj = path[j].y;
      if (((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / (yj - yi + 1e-9) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  // 只减不加：darkness = (255 - maskLum) / 255，直接乘 INTENSITY
  for (let y = 0; y < drawH; y++) {
    for (let x = 0; x < drawW; x++) {
      const idx = (y * drawW + x) * 4;
      if (srcData[idx + 3] < 2) continue; // 透明跳过
      if (!inTape(destX + x, destY + y)) continue;

      const maskLum = 0.2126 * maskData[idx] + 0.7152 * maskData[idx + 1] + 0.0722 * maskData[idx + 2];
      const darkness = 255 - maskLum; // 白底的 255 - 255 = 0，黑折痕的 255 - 0 = 255

      if (darkness < 1) continue; // 白底附近不加不减

      const subtract = darkness * INTENSITY / 255; // 0~180
      srcData[idx]     = Math.max(0, srcData[idx]     - subtract);
      srcData[idx + 1] = Math.max(0, srcData[idx + 1] - subtract);
      srcData[idx + 2] = Math.max(0, srcData[idx + 2] - subtract);
    }
  }

  ctx.putImageData(src, destX, destY);
}

export function drawCreases(ctx, tape, crease, _texture) {
  if (!crease || !crease.style || crease.style === 'smooth') return;
  const imgs = (crease.imgs || {})[crease.style] || [];
  if (!imgs.length) return;
  const rng = mulberry32(crease.seed || 1);
  applyCrecece(ctx, tape, imgs[Math.floor(rng() * imgs.length)], rng);
}
