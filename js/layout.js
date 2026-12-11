// layout.js —— 版面（整版）：参数快照、容量计算、缩略预览、整版导出
// 快照存的是「加入那一刻的完整参数」，之后改参数不会影响已加入的那些。

import { WIDTHS, PX_PER_CM, BUMP_STYLES, SEED, PALETTES, TEXTURES } from './config.js';
import { getTexture, getFolds, getEndMasks, loadPatternSet, solidTexture } from './assets.js';
import { renderTape } from './renderer.js';
import { saveImage, canSaveToAlbum, downloadBlob } from './platform.js';

const MARGIN_MM = 5;      // 可打印边距
const GAP_MM = 3;         // 胶带间距
const PRINT_PX_PER_CM = 118.11; // 300dpi
const MIN_PAPER_MM = 60;
const MAX_PAPER_MM = 600;

const PAPERS = [
  { key: 'a4', label: 'A4', w: 210, h: 297 },
  { key: '10x15', label: '10×15', w: 100, h: 150 },
  { key: 'a5', label: 'A5', w: 148, h: 210 },
  { key: 'a6', label: 'A6', w: 105, h: 148 },
  { key: 'b5', label: 'B5', w: 176, h: 250 },
  { key: 'custom', label: '自定义', w: 210, h: 297 },
];

function cloneSnap(snap) {
  return {
    texture: Object.assign({}, snap.texture),
    lengthCm: snap.lengthCm,
    width: snap.width,
    opacity: snap.opacity,
    endLeft: snap.endLeft,
    endRight: snap.endRight,
    fold: snap.fold,
    bump: snap.bump,
    creaseSeed: snap.creaseSeed,
  };
}

function sizeText(lenMm, hMm) {
  return (lenMm / 10).toFixed(1).replace(/\.0$/, '') + '×' + (hMm / 10).toFixed(1).replace(/\.0$/, '') + 'cm';
}

export function initLayout({ getSnapshot }) {
  const layoutBtn = document.getElementById('layoutBtn');
  const drawer = document.getElementById('layoutDrawer');
  const maskEl = document.getElementById('drawerMask');
  const statusEl = document.getElementById('layoutStatus');
  const addBtn = document.getElementById('layoutAdd');
  const clearBtn = document.getElementById('layoutClear');
  const paperChips = document.getElementById('paperChips');
  const customRow = document.getElementById('paperCustom');
  const paperWInput = document.getElementById('paperW');
  const paperHInput = document.getElementById('paperH');
  const orientBtns = [...document.querySelectorAll('.orient-btn')];
  const previewWrap = document.getElementById('sheetPreviewWrap');
  const preview = document.getElementById('sheetPreview');
  const captionEl = document.getElementById('sheetCaption');
  const deleteBtn = document.getElementById('layoutDelete');
  const fillBtn = document.getElementById('layoutFill');
  const exportBtn = document.getElementById('layoutExport');
  const toastEl = document.getElementById('toast');

  const items = [];
  let paper = PAPERS[0];
  let orient = 'portrait';
  let selected = -1;
  let renderToken = 0;
  let cellRects = [];
  let toastTimer = 0;

  // ---- 轻提示 ----
  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 1200);
  }

  // ---- 纹理解析：快照 → 可渲染的纹理对象 ----
  const textureCache = new Map();

  function textureKeyOf(snap) {
    const t = snap.texture;
    if (t.group === 'solid') return 'solid:' + t.color;
    if (t.group === 'real') return 'real:' + t.textureKey;
    return 'pattern:' + t.theme + ':' + t.paletteKey + ':' + t.motifKey;
  }

  function resolveTexture(snap) {
    const key = textureKeyOf(snap);
    if (textureCache.has(key)) return Promise.resolve(textureCache.get(key));
    const t = snap.texture;

    let job;
    if (t.group === 'solid') {
      job = Promise.resolve(solidTexture(t.color, true));
    } else if (t.group === 'real') {
      job = Promise.resolve(getTexture(t.textureKey));
    } else {
      job = loadPatternSet(t.theme, t.paletteKey).then(set => {
        const motif = set.find(m => m.key === t.motifKey) || set[0];
        if (!motif) return solidTexture(PALETTES[0].base);
        return { key: 'pattern:' + t.theme, name: motif.key, image: motif.image, motifAlpha: motif.motifAlpha };
      });
    }

    const promise = job.then(tex => {
      textureCache.set(key, tex);
      return tex;
    });
    textureCache.set(key, promise);
    return promise;
  }

  // ---- 单根胶带渲染成一块画布 ----
  function tapeCanvas(snap, texture, pxPerCm) {
    const k = pxPerCm / PX_PER_CM;
    const lengthPx = snap.lengthCm * pxPerCm;
    const widthPx = WIDTHS[snap.width].cm * pxPerCm;
    // 整版关了投影，只需要留出边缘模糊的余量
    const pad = Math.max(4 * k, widthPx * 0.06);
    const W = Math.ceil(lengthPx + pad * 2);
    const H = Math.ceil(widthPx + pad * 2);

    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;

    const masks = getEndMasks();
    renderTape(c.getContext('2d'), W, H, {
      lengthPx,
      widthPx,
      endLeft: snap.endLeft,
      endRight: snap.endRight,
      endLeftMask: masks.get(snap.endLeft) || null,
      endRightMask: masks.get(snap.endRight) || null,
      tiltDeg: 0,
      opacity: snap.opacity,
      bump: BUMP_STYLES[snap.bump],
      crease: { style: snap.fold, seed: snap.creaseSeed, imgs: getFolds() },
      seed: SEED,
      shadow: false,
      pxScale: k,
    }, texture);

    return { canvas: c, pad };
  }

  // ---- 容量与排布 ----
  function paperSize() {
    return orient === 'landscape'
      ? { w: paper.h, h: paper.w }
      : { w: paper.w, h: paper.h };
  }

  // 允许混尺寸：格子按版面里最大的长/宽算，保证互不重叠
  function measure(snaps, candidate) {
    const list = candidate ? snaps.concat([candidate]) : snaps;
    let lenMm = 0;
    let hMm = 0;
    for (const s of list) {
      lenMm = Math.max(lenMm, s.lengthCm * 10);
      hMm = Math.max(hMm, WIDTHS[s.width].cm * 10);
    }
    const p = paperSize();
    const usableW = Math.max(0, p.w - MARGIN_MM * 2);
    const usableH = Math.max(0, p.h - MARGIN_MM * 2);
    const cols = lenMm > 0 ? Math.max(0, Math.floor(usableW / (lenMm + GAP_MM))) : 0;
    const rows = hMm > 0 ? Math.max(0, Math.floor(usableH / (hMm + GAP_MM))) : 0;
    return { paper: p, lenMm, hMm, cols, rows, capacity: cols * rows };
  }

  // 第 i 根胶带在纸上的位置（毫米）
  function tapeRect(index, snap, m) {
    const cellW = m.lenMm + GAP_MM;
    const cellH = m.hMm + GAP_MM;
    const blockW = m.cols * cellW - GAP_MM;
    const blockH = m.rows * cellH - GAP_MM;
    const x0 = (m.paper.w - blockW) / 2;
    const y0 = (m.paper.h - blockH) / 2;
    const col = index % m.cols;
    const row = Math.floor(index / m.cols);
    const tapeW = snap.lengthCm * 10;
    const tapeH = WIDTHS[snap.width].cm * 10;
    return {
      x: x0 + col * cellW + (m.lenMm - tapeW) / 2,
      y: y0 + row * cellH + (m.hMm - tapeH) / 2,
      w: tapeW,
      h: tapeH,
      cellX: x0 + col * cellW,
      cellY: y0 + row * cellH,
      cellW: m.lenMm,
      cellH: m.hMm,
    };
  }

  // ---- 底部按钮 ----
  function updateActionButton() {
    const n = items.length;
    layoutBtn.classList.toggle('is-active', n > 0);
    layoutBtn.innerHTML = n > 0
      ? '<span class="action-layout-sign" aria-hidden="true">▣</span><span class="action-layout-text">版面 <b class="action-layout-count">' + n + '</b></span>'
      : '<span class="action-layout-sign" aria-hidden="true">＋</span><span class="action-layout-text">版面</span>';
  }

  // ---- 缩略预览 ----
  async function renderPreview() {
    const token = ++renderToken;
    const mAdd = measure(items, getSnapshot());
    // 排布只按已加入的胶带算，避免用户调大当前参数后已放的那些被挤出纸外
    const m = items.length ? measure(items, null) : mAdd;

    const textures = await Promise.all(items.map(resolveTexture));
    if (token !== renderToken) return;

    const availW = Math.max(60, previewWrap.clientWidth - 12);
    const availH = Math.max(60, previewWrap.clientHeight - 12);
    const scale = Math.min(availW / m.paper.w, availH / m.paper.h);
    const cssW = Math.max(40, Math.floor(m.paper.w * scale));
    const cssH = Math.max(40, Math.floor(m.paper.h * scale));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    preview.width = Math.round(cssW * dpr);
    preview.height = Math.round(cssH * dpr);
    preview.style.width = cssW + 'px';
    preview.style.height = cssH + 'px';

    const g = preview.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#FFFFFF';
    g.fillRect(0, 0, preview.width, preview.height);

    const pxPerCm = preview.width / (m.paper.w / 10);
    const px = mm => (mm / 10) * pxPerCm;

    // 可打印区虚线
    g.save();
    g.strokeStyle = 'rgba(38, 38, 31, 0.16)';
    g.lineWidth = Math.max(1, dpr);
    g.setLineDash([4 * dpr, 3 * dpr]);
    g.strokeRect(px(MARGIN_MM), px(MARGIN_MM), px(m.paper.w - MARGIN_MM * 2), px(m.paper.h - MARGIN_MM * 2));
    g.restore();

    cellRects = [];
    for (let i = 0; i < items.length; i++) {
      const rect = tapeRect(i, items[i], m);
      const t = tapeCanvas(items[i], textures[i], pxPerCm);
      g.drawImage(t.canvas, px(rect.x) - t.pad, px(rect.y) - t.pad);

      // 选中：整根描一圈，删除靠下面的整行大按钮
      if (i === selected) {
        g.save();
        g.strokeStyle = '#BF5156';
        g.lineWidth = Math.max(2, 2 * dpr);
        g.strokeRect(px(rect.x) - 2 * dpr, px(rect.y) - 2 * dpr, px(rect.w) + 4 * dpr, px(rect.h) + 4 * dpr);
        g.restore();
      }

      cellRects.push({
        index: i,
        x: rect.cellX * scale,
        y: rect.cellY * scale,
        w: rect.cellW * scale,
        h: rect.cellH * scale,
      });
    }

    // 文案
    const drawn = items.concat([getSnapshot()]);
    let same = true;
    for (const s of drawn) {
      if (s.lengthCm !== drawn[0].lengthCm || s.width !== drawn[0].width) { same = false; break; }
    }
    const label = papersLabel();
    const text = same && drawn.length
      ? sizeText(drawn[0].lengthCm * 10, WIDTHS[drawn[0].width].cm * 10)
      : '最大 ' + sizeText(mAdd.lenMm, mAdd.hMm);
    const orientText = orient === 'landscape' ? '横向' : '竖向';
    captionEl.textContent = label + ' ' + orientText + ' · ' + text + ' · 最多 ' + mAdd.capacity + ' 根';

    const left = Math.max(0, mAdd.capacity - items.length);
    statusEl.textContent = '已放 ' + items.length + ' 根 · 还能放 ' + left + ' 根';
    addBtn.disabled = mAdd.capacity === 0 || items.length >= mAdd.capacity;
    fillBtn.textContent = items.length ? '铺满・已选' + items.length + '条' : '铺满・本主题';
    fillBtn.disabled = mAdd.capacity === 0 || items.length >= mAdd.capacity;
    clearBtn.hidden = items.length === 0;

    if (selected >= items.length) selected = -1;
    if (selected >= 0) {
      const s = items[selected];
      deleteBtn.hidden = false;
      deleteBtn.textContent = '删除这根 · ' + sizeText(s.lengthCm * 10, WIDTHS[s.width].cm * 10);
    } else {
      deleteBtn.hidden = true;
    }
  }

  function papersLabel() {
    if (paper.key === 'custom') return paper.w + '×' + paper.h + 'mm';
    return paper.label;
  }

  // ---- 纸张选择 ----
  paperWInput.value = String(paper.w);
  paperHInput.value = String(paper.h);
  PAPERS.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'paper-chip' + (p.key === paper.key ? ' active' : '');
    btn.dataset.key = p.key;
    btn.textContent = p.label;
    btn.addEventListener('click', () => {
      if (p.key === 'custom') {
        const w = Number(paperWInput.value);
        const h = Number(paperHInput.value);
        paper = { key: 'custom', w: w > 0 ? w : 210, h: h > 0 ? h : 297 };
        paperWInput.value = String(paper.w);
        paperHInput.value = String(paper.h);
      } else {
        paper = { key: p.key, w: p.w, h: p.h };
      }
      customRow.hidden = p.key !== 'custom';
      paperChips.querySelectorAll('.paper-chip').forEach(el => {
        el.classList.toggle('active', el.dataset.key === p.key);
      });
      selected = -1;
      renderPreview();
    });
    paperChips.appendChild(btn);
  });

  function syncCustomPaper() {
    let w = Math.round(Number(paperWInput.value));
    let h = Math.round(Number(paperHInput.value));
    if (!(w > 0)) w = 210;
    if (!(h > 0)) h = 297;
    w = Math.min(MAX_PAPER_MM, Math.max(MIN_PAPER_MM, w));
    h = Math.min(MAX_PAPER_MM, Math.max(MIN_PAPER_MM, h));
    paperWInput.value = String(w);
    paperHInput.value = String(h);
    paper = { key: 'custom', w, h };
    renderPreview();
  }
  paperWInput.addEventListener('change', syncCustomPaper);
  paperHInput.addEventListener('change', syncCustomPaper);

  // ---- 横竖 ----
  orientBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      orient = btn.dataset.orient;
      orientBtns.forEach(el => el.classList.toggle('active', el === btn));
      selected = -1;
      renderPreview();
    });
  });

  // ---- 加入 / 删除 / 清空 / 铺满 ----
  function addCurrent() {
    const snap = cloneSnap(getSnapshot());
    const m = measure(items, snap);
    if (!m.capacity) {
      toast('这张纸放不下这个尺寸，换更大的纸');
      return;
    }
    if (items.length >= m.capacity) {
      toast('这张纸放不下了，换更大的纸或清空');
      return;
    }
    items.push(snap);
    selected = -1;
    toast('已加入 · 共 ' + items.length + ' 根');
    updateActionButton();
    renderPreview();
  }

  addBtn.addEventListener('click', addCurrent);

  deleteBtn.addEventListener('click', () => {
    if (selected < 0 || selected >= items.length) return;
    items.splice(selected, 1);
    selected = -1;
    updateActionButton();
    renderPreview();
  });

  clearBtn.addEventListener('click', () => {
    if (!items.length) return;
    if (!window.confirm('清空版面里的 ' + items.length + ' 根胶带？')) return;
    items.length = 0;
    selected = -1;
    updateActionButton();
    renderPreview();
  });

  // 铺满：没加入过就用「本主题」的图案轮换，有已选的就按已选顺序循环
  function themeVariants(snap) {
    const t = snap.texture;
    const list = [];
    if (t.group === 'pattern') {
      const start = Number(t.motifKey) || 1;
      for (let n = 0; n < 9; n++) {
        const v = cloneSnap(snap);
        v.texture.motifKey = String(((start - 1 + n) % 9) + 1).padStart(2, '0');
        list.push(v);
      }
    } else if (t.group === 'real') {
      const keys = TEXTURES.map(x => x.key);
      const start = Math.max(0, keys.indexOf(t.textureKey));
      for (let n = 0; n < keys.length; n++) {
        const v = cloneSnap(snap);
        v.texture.textureKey = keys[(start + n) % keys.length];
        list.push(v);
      }
    } else {
      list.push(snap);
    }
    return list;
  }

  fillBtn.addEventListener('click', () => {
    const m = measure(items, getSnapshot());
    if (!m.capacity) {
      toast('这张纸放不下这个尺寸，换更大的纸');
      return;
    }
    if (items.length >= m.capacity) {
      toast('已经铺满了');
      return;
    }

    const base = items.length ? items.slice() : themeVariants(cloneSnap(getSnapshot()));

    let guard = 0;
    while (items.length < m.capacity && guard < 400) {
      items.push(cloneSnap(base[items.length % base.length]));
      guard++;
    }
    updateActionButton();
    renderPreview();
  });

  // ---- 预览点击：选中某根，交给下面的整行按钮删除 ----
  preview.addEventListener('click', e => {
    const r = preview.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    let hit = -1;
    for (const cell of cellRects) {
      if (x >= cell.x && x <= cell.x + cell.w && y >= cell.y && y <= cell.y + cell.h) {
        hit = cell.index;
        break;
      }
    }
    selected = hit;
    renderPreview();
  });

  // ---- 整版导出 ----
  exportBtn.addEventListener('click', async () => {
    if (!items.length) {
      toast('先加入一根胶带');
      return;
    }

    const m = measure(items, null);
    const label = exportBtn.textContent;
    exportBtn.disabled = true;
    exportBtn.textContent = '生成中…';

    try {
      const pxPerCm = PRINT_PX_PER_CM;
      const W = Math.round((m.paper.w / 10) * pxPerCm);
      const H = Math.round((m.paper.h / 10) * pxPerCm);
      const sheet = document.createElement('canvas');
      sheet.width = W;
      sheet.height = H;
      const g = sheet.getContext('2d');
      g.fillStyle = '#FFFFFF';
      g.fillRect(0, 0, W, H);

      const px = mm => Math.round((mm / 10) * pxPerCm);
      for (let i = 0; i < items.length; i++) {
        const tex = await resolveTexture(items[i]);
        const t = tapeCanvas(items[i], tex, pxPerCm);
        const rect = tapeRect(i, items[i], m);
        g.drawImage(t.canvas, px(rect.x) - t.pad, px(rect.y) - t.pad);
      }

      if (canSaveToAlbum()) {
        // 手机端容器：整版图直接写相册
        const ok = await saveImage(sheet);
        if (ok) window.alert('已保存到相册');
        else toast('保存失败，请重试');
      } else {
        // 浏览器：下载白底 PNG
        const blob = await new Promise(resolve => {
          if (sheet.toBlob) sheet.toBlob(resolve, 'image/png');
          else resolve(null);
        });
        if (blob) downloadBlob(blob, 'tape-layout-' + m.paper.w + 'x' + m.paper.h + '.png');
        else toast('导出失败，请重试');
      }
    } catch (err) {
      console.error(err);
      toast('导出失败，请重试');
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = label;
    }
  });

  // ---- 抽屉开关 ----
  function openDrawer() {
    drawer.hidden = false;
    document.body.classList.add('modal-open');
    selected = -1;
    renderPreview();
  }

  function closeDrawer() {
    drawer.hidden = true;
    document.body.classList.remove('modal-open');
  }

  layoutBtn.addEventListener('click', openDrawer);
  maskEl.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !drawer.hidden) closeDrawer();
  });

  window.addEventListener('resize', () => {
    if (!drawer.hidden) renderPreview();
  });

  updateActionButton();
  return { open: openDrawer };
}
