// assets.js —— 纹理素材加载
// 纹理图必须能无缝平铺；加载失败时该条目不参与选择，不静默替换成别的图。

import { PATTERN } from './config.js';

const images = [];

function loadImage(path) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = path;
  });
}

export async function loadTextures(list) {
  const results = await Promise.all(list.map(t => loadImage(t.path)));
  images.length = 0;
  list.forEach((t, i) => {
    if (results[i]) images.push({ key: t.key, name: t.name, image: results[i], cover: !!t.cover });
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
// 256×256 纯色画布，按颜色缓存；与其他纹理走同一条贴图管线
const solidCache = new Map();
export function solidTexture(hex) {
  let t = solidCache.get(hex);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = hex;
  g.fillRect(0, 0, 256, 256);
  t = { key: 'solid:' + hex, name: hex, image: c };
  solidCache.set(hex, t);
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

export function loadPatternSet(themeKey, paletteKey) {
  const id = themeKey + '|' + paletteKey;
  if (patternSets.has(id)) return patternSets.get(id);

  const jobs = [];
  for (let i = 0; i < PATTERN.count; i++) {
    const motifKey = String(i + 1).padStart(2, '0');
    const path = `${PATTERN.dir}/${themeKey}/p${motifKey}-${paletteKey}.png`;
    jobs.push(Promise.all([loadImage(path), loadMask(themeKey, motifKey)])
      .then(([img, mask]) => (img ? { key: motifKey, image: img, motifAlpha: mask } : null)));
  }

  const job = Promise.all(jobs).then(items => items.filter(Boolean));
  patternSets.set(id, job);
  return job;
}
