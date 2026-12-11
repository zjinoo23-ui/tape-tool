// pdf.js —— 极小单页 PDF：把一张 JPEG 按物理尺寸 1:1 铺满一页
// 不引第三方库：PDF 只需要「一个图片 XObject + 一次全页绘制」，
// 手写对象表就够了，也避开容器内的体积和 CSP 限制。

function asciiBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

const num = v => (Math.round(v * 100) / 100).toString();

/**
 * @param {HTMLCanvasElement} canvas 整版画布（白底）
 * @param {number} mmW 纸张宽（毫米）
 * @param {number} mmH 纸张高（毫米）
 * @param {number} [quality] JPEG 质量
 * @returns {{blob: Blob, jpeg: Uint8Array}} PDF 与其中的 JPEG 字节
 */
export function canvasToPdf(canvas, mmW, mmH, quality) {
  const dataUrl = canvas.toDataURL('image/jpeg', quality == null ? 0.92 : quality);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(base64);
  const jpeg = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);

  // PDF 单位是 1/72 英寸，物理尺寸必须 1:1（不做「适应页面」缩放）
  const pageW = (mmW * 72) / 25.4;
  const pageH = (mmH * 72) / 25.4;

  const chunks = [];
  let offset = 0;
  const push = data => {
    const bytes = typeof data === 'string' ? asciiBytes(data) : data;
    chunks.push(bytes);
    offset += bytes.length;
  };

  const offsets = [];
  push('%PDF-1.4\n');

  offsets[1] = offset;
  push('1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n');

  offsets[2] = offset;
  push('2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n');

  offsets[3] = offset;
  push('3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + num(pageW) + ' ' + num(pageH) +
    ']/Resources<</XObject<</Im0 4 0 R>>>>/Contents 5 0 R>>\nendobj\n');

  offsets[4] = offset;
  push('4 0 obj\n<</Type/XObject/Subtype/Image/Width ' + canvas.width + '/Height ' + canvas.height +
    '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ' + jpeg.length + '>>\nstream\n');
  push(jpeg);
  push('\nendstream\nendobj\n');

  const content = 'q\n' + num(pageW) + ' 0 0 ' + num(pageH) + ' 0 0 cm\n/Im0 Do\nQ\n';
  offsets[5] = offset;
  push('5 0 obj\n<</Length ' + content.length + '>>\nstream\n' + content + 'endstream\nendobj\n');

  const xrefPos = offset;
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i++) {
    xref += ('000000000' + offsets[i]).slice(-10) + ' 00000 n \n';
  }
  push(xref);
  push('trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n' + xrefPos + '\n%%EOF\n');

  return { blob: new Blob(chunks, { type: 'application/pdf' }), jpeg };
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
