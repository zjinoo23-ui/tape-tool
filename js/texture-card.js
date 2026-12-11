// texture-card.js —— 纹理卡片
// 主题选项卡（横向拖动、无限循环）+ 3×3 图标墙 + 纹样组整套配色 + 纯色组 HSV 取色盘。

import { TAPE_THEMES, PALETTES, SOLID_DEFAULT } from './config.js';
import { getTextures, getTexture, solidTexture, loadPatternSet } from './assets.js';

const themeOf = key => TAPE_THEMES.find(t => t.key === key);

// ---- HSV ↔ HEX ----
function hexToHsv(hex) {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex({ h, s, v }) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const to = n => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return ('#' + to(r) + to(g) + to(b)).toUpperCase();
}

export function initTextureCard({ onChange }) {
  const tabsTrack = document.getElementById('themeTabsTrack');
  const motifWell = document.getElementById('motifWell');
  const motifWall = document.getElementById('motifWall');
  const paletteRow = document.getElementById('paletteRow');
  const colorPicker = document.getElementById('colorPicker');
  const svPanel = document.getElementById('svPanel');
  const hueBar = document.getElementById('hueBar');
  const hexInput = document.getElementById('hexInput');
  const hexPreview = document.getElementById('hexPreview');

  const state = {
    theme: 'geo',
    textureKey: 'packing',
    paletteKey: PALETTES[0].key,
    motifKey: '01',
    color: SOLID_DEFAULT,
  };
  // 当前已加载的 9 个图案，连同它属于哪套「主题 + 配色」一起记，
  // 切换后旧结果不会先闪一下；token 防止快速切换时旧请求覆盖新结果
  let patternSet = null;
  let patternTheme = '';
  let patternPalette = '';
  let patternToken = 0;
  let hsv = hexToHsv(state.color);

  // ===== 主题滚轮：3 份拷贝拼成无限循环，滚动结束后吸附到中心 =====
  const COPIES = 3;
  for (let c = 0; c < COPIES; c++) {
    for (const t of TAPE_THEMES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'theme-tab';
      b.dataset.key = t.key;
      b.textContent = t.name;
      tabsTrack.appendChild(b);
    }
  }

  // 主题宽度和每个 tab 的中心只量一次，滚动时不再反复读布局，动画更稳
  let tabMeta = [];
  let copyWidth = 0;
  let viewWidth = 0;

  function measureTabs() {
    const tabs = [...tabsTrack.querySelectorAll('.theme-tab')];
    if (!tabs.length) return;
    tabMeta = tabs.map(el => ({
      el,
      center: el.offsetLeft + el.offsetWidth / 2,
    }));
    viewWidth = tabsTrack.clientWidth;
    const n = TAPE_THEMES.length;
    copyWidth = tabs.length > n ? tabs[n].offsetLeft - tabs[0].offsetLeft : 0;
  }

  function normalizeScroll() {
    if (snapping || copyWidth <= 0) return;
    if (tabsTrack.scrollLeft < copyWidth) tabsTrack.scrollLeft += copyWidth;
    else if (tabsTrack.scrollLeft >= copyWidth * 2) tabsTrack.scrollLeft -= copyWidth;
  }

  function nearestMeta(center) {
    let best = null;
    let bestDist = Infinity;
    for (const m of tabMeta) {
      const d = Math.abs(m.center - center);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  let activeTab = null;
  function setActiveTab(el) {
    if (!el || el === activeTab) return;
    if (activeTab) activeTab.classList.remove('active');
    activeTab = el;
    activeTab.classList.add('active');
  }

  function highlightCentered() {
    const meta = nearestMeta(tabsTrack.scrollLeft + viewWidth / 2);
    setActiveTab(meta && meta.el);
  }

  let snapping = false;
  let snapFinish = 0;

  function smoothScrollTo(left) {
    snapping = true;
    clearTimeout(snapFinish);
    tabsTrack.scrollTo({ left, behavior: 'smooth' });
    // 动画期间不做归一化，等滚完再允许下一次换算
    snapFinish = setTimeout(() => { snapping = false; }, 500);
  }

  function targetFor(key) {
    const current = tabsTrack.scrollLeft;
    let best = null;
    let bestDist = Infinity;
    for (const m of tabMeta) {
      if (m.el.dataset.key !== key) continue;
      const d = Math.abs(m.center - viewWidth / 2 - current);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  function centerTab(key, smooth) {
    snapping = false;
    clearTimeout(snapFinish);
    normalizeScroll();
    const target = targetFor(key);
    if (!target) return;
    const left = target.center - viewWidth / 2;
    if (smooth) smoothScrollTo(left);
    else tabsTrack.scrollLeft = left;
    setActiveTab(target.el);
  }

  let commitTimer = 0;

  function commitTheme() {
    syncGroupUI();
    ensurePatternSet();
    buildMotifWall();
    // 新图案还在解码时不重绘：否则先画一张过渡图、解码完又换一张，看着就是闪
    if (!patternPending()) onChange();
  }

  // 纹样组的目标图案是否还没就绪
  function patternPending() {
    return themeOf(state.theme).group === 'pattern' && !currentPatternSet();
  }

  // 纹样组：图案按需加载，加载完再补图标墙
  function ensurePatternSet() {
    const theme = themeOf(state.theme);
    if (theme.group !== 'pattern') {
      patternToken++;
      return;
    }
    const token = ++patternToken;
    const themeKey = state.theme;
    const paletteKey = state.paletteKey;
    loadPatternSet(themeKey, paletteKey).then(items => {
      if (token !== patternToken) return;
      patternSet = items;
      patternTheme = themeKey;
      patternPalette = paletteKey;
      buildMotifWall();
      onChange();
    });
  }

  // 图案是否已经是当前主题 + 配色的一套
  function currentPatternSet() {
    return patternTheme === state.theme && patternPalette === state.paletteKey ? patternSet : null;
  }

  function applyTheme(key, { center = false, smooth = false, defer = false, force = false } = {}) {
    const changed = key !== state.theme;
    state.theme = key;
    if (center) centerTab(key, smooth);
    else if (!snapping) highlightCentered();
    if (!changed && !force) return;
    // 滚轮还在动时先不重建图标墙、不触发预览渲染，避免动画中间掉帧
    clearTimeout(commitTimer);
    if (smooth || defer) commitTimer = setTimeout(commitTheme, 360);
    else commitTheme();
  }

  function snapToNearest() {
    if (!tabMeta.length) return;
    normalizeScroll();
    const meta = nearestMeta(tabsTrack.scrollLeft + viewWidth / 2);
    if (!meta) return;
    const left = meta.center - viewWidth / 2;
    if (Math.abs(tabsTrack.scrollLeft - left) > 1) smoothScrollTo(left);
    if (meta.el.dataset.key !== state.theme) applyTheme(meta.el.dataset.key, { defer: true });
  }

  let scrollIdle = 0;
  let scrollRaf = 0;
  tabsTrack.addEventListener('scroll', () => {
    normalizeScroll();
    if (!scrollRaf) {
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        // 程序化滑动时保持目标主题高亮，避免中途闪过其他主题
        if (!snapping) highlightCentered();
      });
    }
    clearTimeout(scrollIdle);
    scrollIdle = setTimeout(() => {
      if (snapping) return;
      snapToNearest();
    }, 140);
  }, { passive: true });

  // 拖动滚动 + 点击区分
  let drag = null;
  let suppressClick = false;
  tabsTrack.addEventListener('pointerdown', e => {
    snapping = false;
    clearTimeout(snapFinish);
    drag = { x: e.clientX, left: tabsTrack.scrollLeft, moved: false };
    clearTimeout(scrollIdle);
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 4) {
      drag.moved = true;
      suppressClick = true;
      tabsTrack.classList.add('dragging');
    }
    if (drag.moved) tabsTrack.scrollLeft = drag.left - dx;
  }, { passive: true });
  window.addEventListener('pointerup', () => {
    const moved = drag && drag.moved;
    drag = null;
    tabsTrack.classList.remove('dragging');
    if (moved) {
      clearTimeout(scrollIdle);
      snapToNearest();
    }
    // click 紧跟 pointerup 触发，给一点窗口期把这次 click 吞掉
    setTimeout(() => { suppressClick = false; }, 80);
  });
  tabsTrack.addEventListener('click', e => {
    if (suppressClick) return;
    const tab = e.target.closest('.theme-tab');
    if (tab) applyTheme(tab.dataset.key, { center: true, smooth: true });
  });

  // ===== 图标墙：3×3，真实胶带组放 9 种纹理，纹样组放当前配色的 9 个图案 =====
  function buildMotifWall() {
    const theme = themeOf(state.theme);
    if (theme.group === 'solid') {
      motifWall.innerHTML = '';
      return;
    }

    const isReal = theme.group === 'real';
    const icons = isReal ? getTextures() : currentPatternSet();

    // 纹样组的新一套还没解码完：先保留上一套图标不动，
    // 否则会先闪一版 9 个空占位，等解码完再补上。
    if (!icons || !icons.length) return;

    motifWall.innerHTML = '';
    const activeKey = isReal ? state.textureKey : state.motifKey;

    for (let i = 0; i < 9; i++) {
      const item = icons[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'motif-item' + (item ? '' : ' empty');

      const icon = document.createElement('span');
      icon.className = 'motif-icon';
      btn.appendChild(icon);

      // 每个图标下都保留名称区域，空位也能和真实素材保持同样行高
      const name = document.createElement('span');
      name.className = 'texture-name';
      btn.appendChild(name);

      if (item) {
        const c = document.createElement('canvas');
        c.width = 96;
        c.height = 96;
        // 长图不裁剪素材，只在图标里居中取正方形
        const iw = item.image.naturalWidth || item.image.width;
        const ih = item.image.naturalHeight || item.image.height;
        const side = Math.min(iw, ih);
        c.getContext('2d').drawImage(item.image, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, 96, 96);
        icon.appendChild(c);
        name.textContent = isReal ? item.name : '';
        if (item.key === activeKey) btn.classList.add('active');
        btn.addEventListener('click', () => {
          if (isReal) state.textureKey = item.key;
          else state.motifKey = item.key;
          motifWall.querySelectorAll('.motif-item').forEach(el => el.classList.remove('active'));
          btn.classList.add('active');
          onChange();
        });
      } else {
        btn.disabled = true;
        btn.tabIndex = -1;
      }
      motifWall.appendChild(btn);
    }
  }

  // ===== 纹样组：整套配色 =====
  function buildPaletteRow() {
    paletteRow.innerHTML = '';
    for (const p of PALETTES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-item' + (p.key === state.paletteKey ? ' active' : '');

      const dots = document.createElement('span');
      dots.className = 'palette-dots';
      for (const color of [p.base, p.main, p.accent].filter(Boolean)) {
        const d = document.createElement('span');
        d.className = 'palette-dot';
        d.style.background = color;
        dots.appendChild(d);
      }
      const name = document.createElement('span');
      name.className = 'palette-name';
      name.textContent = p.name;
      btn.append(dots, name);

      btn.addEventListener('click', () => {
        state.paletteKey = p.key;
        paletteRow.querySelectorAll('.palette-item').forEach(el => el.classList.remove('active'));
        btn.classList.add('active');
        ensurePatternSet();
        if (!patternPending()) onChange();
      });
      paletteRow.appendChild(btn);
    }
  }

  // ===== 纯色组：HSV 取色盘 =====
  function sizeCanvas(el, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, el.clientWidth);
    el.width = Math.round(w * dpr);
    el.height = Math.round(cssH * dpr);
  }

  function drawSV() {
    const w = svPanel.width;
    const h = svPanel.height;
    if (!w || !h) return;
    const g = svPanel.getContext('2d');
    g.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
    g.fillRect(0, 0, w, h);
    let grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, '#000000');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    const x = hsv.s * w;
    const y = (1 - hsv.v) * h;
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.4)';
    g.shadowBlur = 4;
    g.beginPath();
    g.arc(x, y, 9 * (w / Math.max(1, svPanel.clientWidth)) || 9, 0, Math.PI * 2);
    g.fillStyle = state.color;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#FFFFFF';
    g.stroke();
    g.restore();
  }

  function drawHue() {
    const w = hueBar.width;
    const h = hueBar.height;
    if (!w || !h) return;
    const g = hueBar.getContext('2d');
    g.clearRect(0, 0, w, h);
    const grad = g.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, `hsl(${i * 60}, 100%, 50%)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    const x = (hsv.h / 360) * w;
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.4)';
    g.shadowBlur = 3;
    g.beginPath();
    g.arc(x, h / 2, h / 2 + 1, 0, Math.PI * 2);
    g.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = '#FFFFFF';
    g.stroke();
    g.restore();
  }

  function sizeAndDrawPicker() {
    if (colorPicker.hidden) return;
    sizeCanvas(svPanel, 150);
    sizeCanvas(hueBar, 16);
    drawSV();
    drawHue();
  }

  function applyColor(fromHex) {
    if (fromHex) hsv = hexToHsv(fromHex);
    state.color = hsvToHex(hsv);
    drawSV();
    drawHue();
    hexInput.value = state.color;
    hexPreview.style.background = state.color;
    onChange();
  }

  function bindPad(el, handler) {
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      const move = ev => {
        const r = el.getBoundingClientRect();
        handler(
          Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
          Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
        );
      };
      move(e);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', () => el.removeEventListener('pointermove', move), { once: true });
      el.addEventListener('pointercancel', () => el.removeEventListener('pointermove', move), { once: true });
    });
  }

  bindPad(svPanel, (x, y) => { hsv.s = x; hsv.v = 1 - y; applyColor(); });
  bindPad(hueBar, x => { hsv.h = Math.min(359.99, x * 360); applyColor(); });

  hexInput.addEventListener('change', () => {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(hexInput.value.trim());
    if (m) applyColor('#' + m[1]);
    else hexInput.value = state.color;
  });

  window.addEventListener('resize', sizeAndDrawPicker);

  let wheelResize = 0;
  window.addEventListener('resize', () => {
    clearTimeout(wheelResize);
    wheelResize = setTimeout(() => {
      measureTabs();
      centerTab(state.theme, false);
    }, 120);
  });

  // ===== 分组控件切换 =====
  function syncGroupUI() {
    const group = themeOf(state.theme).group;
    motifWell.hidden = group === 'solid';
    paletteRow.hidden = group !== 'pattern';
    colorPicker.hidden = group !== 'solid';
    if (group === 'solid') requestAnimationFrame(sizeAndDrawPicker);
  }

  // ===== 对外：当前渲染用的纹理源 =====
  // lastSource：上一次真正交出去的图案。新图案还在解码时原样退回它，
  // 保证等待期间预览完全不变，不会先冒出一张过渡图再闪成目标图
  let lastSource = null;

  function getSource() {
    const group = themeOf(state.theme).group;
    if (group === 'solid') return solidTexture(state.color, true);
    if (group === 'real') return getTexture(state.textureKey);
    // 纹样组：图案素材还没加载完时先用底色兜底，加载完会自动重绘
    const set = currentPatternSet();
    const motif = set && set.find(m => m.key === state.motifKey);
    if (motif) {
      lastSource = { key: 'pattern:' + state.theme, name: motif.key, image: motif.image, motifAlpha: motif.motifAlpha };
      return lastSource;
    }
    // 新的一套还在解码：原样退回上一张纹理，预览保持不变
    const prev = lastSource;
    if (prev) return prev;
    const p = PALETTES.find(pl => pl.key === state.paletteKey) || PALETTES[0];
    return solidTexture(p.base);
  }

  // ===== 主题滚轮初始化 =====
  // 关键：这里不调 centerTab（centerTab 会先 snapping=false、再触发 scroll、最后 140ms 后
  // snapToNearest 里判断 scroll 位置算不准的话，会把 state.theme 又改回去）。
  // 改为手动：先 measure 拿到布局，再直接滚到第二份 geo、set active、commitTheme。
  // 期间屏蔽 snap 一段时间，防止任何 scroll 事件和 resize 覆盖。
  buildPaletteRow();
  buildMotifWall();
  syncGroupUI();
  hexInput.value = state.color;
  hexPreview.style.background = state.color;
  requestAnimationFrame(() => {
    measureTabs();
    const tabs = [...tabsTrack.querySelectorAll('.theme-tab')];
    const n = TAPE_THEMES.length;
    const geoTab = tabs[n];
    if (geoTab) {
      snapping = true;
      tabsTrack.scrollLeft = geoTab.offsetLeft + geoTab.offsetWidth / 2 - viewWidth / 2;
      setActiveTab(geoTab);
      setTimeout(() => { snapping = false; }, 1500);
    }
    commitTheme();
  });

  // ===== 试试手气：随机一套纹理（不含纯色组） =====
  // 纹样组还要随机图案编号和配色；长度、宽度、透明度、凹凸这些一概不动
  function randomize() {
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const theme = pick(TAPE_THEMES.filter(t => t.group !== 'solid'));
    if (theme.group === 'real') {
      const list = getTextures();
      if (list.length) state.textureKey = pick(list).key;
    } else {
      state.motifKey = String(1 + Math.floor(Math.random() * 9)).padStart(2, '0');
      state.paletteKey = pick(PALETTES).key;
    }
    buildPaletteRow();   // 刷新配色行的选中态
    applyTheme(theme.key, { center: true, force: true });
  }

  return {
    getSource,
    randomize,
    // 版面快照用：当前纹理的身份（主题/配色/图案/纯色值），不含渲染结果
    getSnapshot() {
      return {
        group: themeOf(state.theme).group,
        theme: state.theme,
        textureKey: state.textureKey,
        paletteKey: state.paletteKey,
        motifKey: state.motifKey,
        color: state.color,
      };
    },
    // 图案解码中：调用方应跳过重绘，等 loaded 后那一次统一更新
    isPending: patternPending,
    // 导出文件名用的短标签
    fileTag() {
      const group = themeOf(state.theme).group;
      if (group === 'solid') return 'solid-' + state.color.slice(1);
      if (group === 'real') return state.textureKey;
      return [state.theme, state.paletteKey, state.motifKey].join('-');
    },
  };
}
