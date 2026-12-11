// platform.js —— 把画布保存到系统相册
// 容器内走 miniTool.saveImageToPhotosAlbum；容器外返回 false，由界面用大图长按兜底

function getMiniTool() {
  const xhs = window.xhs;
  const miniTool = xhs && xhs.miniTool;
  if (!miniTool || typeof miniTool.saveImageToPhotosAlbum !== 'function') return null;
  return miniTool;
}

// 容器内才有相册能力；整版导出据此切换「保存整版图 / 导出 PDF」
export function canSaveToAlbum() {
  return !!getMiniTool();
}

/**
 * 把画布保存到相册。
 * @param {HTMLCanvasElement} canvas
 * @param {{type?: string, quality?: number}} [options] 默认 PNG；整版印刷用 JPEG 压体积
 * @returns {Promise<boolean>} 是否已交给容器保存
 */
export async function saveImage(canvas, options) {
  const miniTool = getMiniTool();
  if (!miniTool) return false;

  const type = (options && options.type) || 'image/png';
  const quality = options && options.quality;
  let filePath = quality ? canvas.toDataURL(type, quality) : canvas.toDataURL(type);

  // 大图先落成临时文件，避免超长 base64 上行
  if (typeof miniTool.writeTempFile === 'function') {
    try {
      const res = await miniTool.writeTempFile({ data: filePath });
      if (res && res.filePath) filePath = res.filePath;
    } catch (err) {
      // 写临时文件失败就退回直接传 data URI
      filePath = canvas.toDataURL(type, quality);
    }
  }

  try {
    await miniTool.saveImageToPhotosAlbum({ filePath });
    return true;
  } catch (err) {
    return false;
  }
}

// 浏览器里触发下载（容器内不支持 a[download]，由调用方分支处理）
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
