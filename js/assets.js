// assets.js —— 纹理素材加载
// 纹理图必须能无缝平铺；加载失败时该条目不参与选择，不静默替换成别的图。

import { PATTERN, PALETTES } from './config.js';

const images = [];

function loadImage(path) {
  return new Promise(resolve => {
    const img = new Image();
    // 解码完再交出：否则首次绘制时浏览器还要解码，会出现「先空一帧再补上」
    img.onload = () => {
      if (img.decode) img.decode().then(() => resolve(img), () => resolve(img));
      else resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = path;
  });
}

export async function loadTextures(list) {
  const results = await Promise.all(list.map(t => loadImage(t.path)));
  images.length = 0;
  list.forEach((t, i) => {
    if (results[i]) images.push({ key: t.key, name: t.name, image: results[i] });
  });
  if (images.length === 0) throw new Error('纹理素材加载失败');
  return images;
}

export function getTextures() {
  return images;
}

export function getTexture(key) {
  return images.find(t => t.key === key) || images[0] || null;
}

// ---- 折痕素材（预烘焙 PNG，加载失败则对应效果退化为无折痕） ----
const folds = { light: [], crumple: [], skew: [] };

export async function loadFolds(paths) {
  for (const key of Object.keys(folds)) {
    const results = await Promise.all((paths[key] || []).map(loadImage));
    folds[key] = results.filter(Boolean);
  }
  return folds;
}

export function getFolds() {
  return folds;
}

// ---- 端头贴图：从黑白图里只取「剪口那条曲线」 ----
// 约定：黑 = 胶带保留，白 = 裁掉；竖向对应胶带宽度方向。
// 每行只记录黑白交界的位置，所以图片宽度、左右留白都不影响结果，
// 广度（裁切深浅）由 config 里的 depth 控制。
const endMasks = new Map();

function extractEndProfile(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;

  const SAMPLES = 256;
  const xs = new Float32Array(SAMPLES);
  for (let i = 0; i < SAMPLES; i++) {
    const y = Math.round((i / (SAMPLES - 1)) * (h - 1));
    const row = y * w * 4;
    let x = w; // 整行没有白点：胶带铺到最右，算作不裁
    for (let cx = 0; cx < w; cx++) {
      const o = row + cx * 4;
      if (px[o] * 0.299 + px[o + 1] * 0.587 + px[o + 2] * 0.114 > 128) {
        x = cx;
        break;
      }
    }
    xs[i] = x;
  }

  let min = Infinity;
  let max = -Infinity;
  for (const x of xs) {
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const range = Math.max(1, max - min);

  // 归一化成「裁切深度」：0 = 齿尖齐平（不裁），1 = 裁到最深
  const profile = new Float32Array(SAMPLES);
  for (let i = 0; i < SAMPLES; i++) {
    profile[i] = Math.min(1, Math.max(0, (max - xs[i]) / range));
  }
  return profile;
}

export async function loadEndMasks(list) {
  await Promise.all(Object.keys(list).map(async key => {
    const img = await loadImage(list[key].path);
    if (img) {
      endMasks.set(key, {
        profile: extractEndProfile(img),
        depth: list[key].depth,
        rot180: !!list[key].rot180,
      });
    }
  }));
  return endMasks;
}

export function getEndMasks() {
  return endMasks;
}

// 纹理缩到 1×1 取均色：用作裁剪区的兜底底色、折痕明度归一化的基准（结果缓存在纹理对象上）
export function textureBaseColor(texture) {
  if (texture._baseColor) return texture._baseColor;
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  const m = c.getContext('2d', { willReadFrequently: true });
  m.drawImage(texture.image, 0, 0, 1, 1);
  const d = m.getImageData(0, 0, 1, 1).data;
  texture._baseColor = `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
  return texture._baseColor;
}

// ---- 纯色 / 配色底色的合成纹理 ----
// 纯色不是一块死色块：叠一层中性灰纸纹再上机，纹理均值严格等于中性，
// 所以乘上去只改明暗细节、不改平均色值（导出图的平均色 = 用户选的 hex）。
const solidCache = new Map();
let grainData = null;   // 纸纹像素（灰度，均值 128）
let grainSize = 256;

export async function loadGrain(path) {
  const img = await loadImage(path);
  if (!img) return null;
  const c = document.createElement('canvas');
  grainSize = img.naturalWidth || img.width;
  c.width = grainSize;
  c.height = img.naturalHeight || img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  grainData = g.getImageData(0, 0, c.width, c.height).data;
  return img;
}

export function solidTexture(hex, withGrain) {
  const cacheKey = withGrain ? 'grain:' + hex : 'flat:' + hex;
  let t = solidCache.get(cacheKey);
  if (t) return t;
  const S = grainSize;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = hex;
  g.fillRect(0, 0, S, S);

  if (withGrain && grainData) {
    const img = g.getImageData(0, 0, S, S);
    const px = img.data;
    for (let i = 0; i < px.length; i += 4) {
      // k 的均值 = 1（因为纸纹均值 = 128），保证平均色不变
      const k = grainData[i] / 128;
      px[i] = Math.min(255, px[i] * k);
      px[i + 1] = Math.min(255, px[i + 1] * k);
      px[i + 2] = Math.min(255, px[i + 2] * k);
    }
    g.putImageData(img, 0, 0);
  }

  t = { key: 'solid:' + hex, name: hex, image: c };
  solidCache.set(cacheKey, t);
  return t;
}

// ---- 纹样组素材：按「主题 + 配色」懒加载，一套 9 个图案 ----
// 蒙版按「主题 + 图案」缓存，同一个主题的 6 套配色共用一张。
// 蒙版是灰度图，加载时把灰度搬进 alpha 通道，方便直接当遮罩用。
const patternSets = new Map();
const maskCache = new Map();

function maskToAlpha(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    px[i + 3] = px[i];
    px[i] = 255;
    px[i + 1] = 255;
    px[i + 2] = 255;
  }
  g.putImageData(d, 0, 0);
  return c;
}

function loadMask(themeKey, motifKey) {
  const id = themeKey + '|' + motifKey;
  if (!maskCache.has(id)) {
    const path = `${PATTERN.dir}/${themeKey}/p${motifKey}-mask.png`;
    maskCache.set(id, loadImage(path).then(img => (img ? maskToAlpha(img) : null)));
  }
  return maskCache.get(id);
}

// 小工具包有 200 个文件上限，纹样做成拼图：一张图横向排 6 套配色，
// 顺序与 PALETTES 一致，运行时按索引切出一格。仓库里仍是单张素材，
// 所以拿不到拼图时回退到单张文件。
const atlasCache = new Map();

function loadAtlas(themeKey, motifKey) {
  const id = themeKey + '|' + motifKey;
  if (!atlasCache.has(id)) {
    const path = `${PATTERN.dir}/${themeKey}/p${motifKey}-atlas.png`;
    atlasCache.set(id, loadImage(path));
  }
  return atlasCache.get(id);
}

function sliceTile(img, index) {
  const n = PALETTES.length;
  const tileW = Math.round((img.naturalWidth || img.width) / n);
  const tileH = img.naturalHeight || img.height;
  const c = document.createElement('canvas');
  c.width = tileW;
  c.height = tileH;
  c.getContext('2d').drawImage(img, index * tileW, 0, tileW, tileH, 0, 0, tileW, tileH);
  return c;
}

function loadPatternImage(themeKey, motifKey, paletteKey, paletteIndex) {
  return loadAtlas(themeKey, motifKey).then(img => {
    if (img) return sliceTile(img, paletteIndex);
    return loadImage(`${PATTERN.dir}/${themeKey}/p${motifKey}-${paletteKey}.png`);
  });
}

export function loadPatternSet(themeKey, paletteKey) {
  const id = themeKey + '|' + paletteKey;
  if (patternSets.has(id)) return patternSets.get(id);

  const paletteIndex = Math.max(0, PALETTES.findIndex(p => p.key === paletteKey));
  const jobs = [];
  for (let i = 0; i < PATTERN.count; i++) {
    const motifKey = String(i + 1).padStart(2, '0');
    jobs.push(Promise.all([loadPatternImage(themeKey, motifKey, paletteKey, paletteIndex), loadMask(themeKey, motifKey)])
      .then(([img, mask]) => (img ? { key: motifKey, image: img, motifAlpha: mask } : null)));
  }

  const job = Promise.all(jobs).then(items => items.filter(Boolean));
  patternSets.set(id, job);
  return job;
}
