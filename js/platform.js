// platform.js —— 把画布保存到系统相册
// 容器内走 miniTool.saveImageToPhotosAlbum；容器外返回 false，由界面用大图长按兜底

function getMiniTool() {
  const xhs = window.xhs;
  const miniTool = xhs && xhs.miniTool;
  if (!miniTool || typeof miniTool.saveImageToPhotosAlbum !== 'function') return null;
  return miniTool;
}

/**
 * 把画布保存到相册。
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<boolean>} 是否已交给容器保存
 */
export async function saveImage(canvas) {
  const miniTool = getMiniTool();
  if (!miniTool) return false;

  let filePath = canvas.toDataURL('image/png');

  // 大图先落成临时文件，避免超长 base64 上行
  if (typeof miniTool.writeTempFile === 'function') {
    try {
      const res = await miniTool.writeTempFile({ data: filePath });
      if (res && res.filePath) filePath = res.filePath;
    } catch (err) {
      // 写临时文件失败就退回直接传 data URI
      filePath = canvas.toDataURL('image/png');
    }
  }

  try {
    await miniTool.saveImageToPhotosAlbum({ filePath });
    return true;
  } catch (err) {
    return false;
  }
}
