/* 本地 PDF 读取与版面重建。
 * 主力路径是文字层：教师用 Word 导出的 PDF 自带文本与坐标，抽取零误差；
 * 纯图片页才落到本地 Tesseract。对外只暴露"页 → 行/块"的中间模型，
 * 分节、拆题和答案对齐都在 import-agent 里完成。 */
const PDF_IMPORT_MAX_BYTES = 60 * 1024 * 1024;
// 一页文字少于该值且渲染后有明显墨迹，判定为扫描页转 OCR
const PDF_TEXT_PAGE_MIN_CHARS = 120;
const PDF_RENDER_SCALE = 2.5;
const PDF_OCRLANG = 'eng+chi_sim';

let pdfjsPromise = null;
let ocrWorkerPromise = null;

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === 'true') resolve();
      else {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('脚本加载失败')), { once: true });
      }
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.src = src;
    script.addEventListener('load', () => { script.dataset.loaded = 'true'; resolve(); }, { once: true });
    script.addEventListener('error', () => {
      script.remove();
      reject(new Error('脚本加载失败：' + src));
    }, { once: true });
    document.head.appendChild(script);
  });
}

async function loadPdfjs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  if (!pdfjsPromise) {
    pdfjsPromise = loadScriptOnce('vendor/pdfjs/pdf.min.js').then(() => {
      const lib = window.pdfjsLib;
      if (!lib) throw new Error('PDF 引擎不可用');
      lib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      return lib;
    }).catch((error) => {
      pdfjsPromise = null;
      throw error;
    });
  }
  return pdfjsPromise;
}

async function loadOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = loadScriptOnce('vendor/tesseract/tesseract.min.js').then(() => {
      if (!window.Tesseract) throw new Error('OCR 引擎不可用');
      return window.Tesseract.createWorker(PDF_OCRLANG, 1, {
        workerPath: 'vendor/tesseract/worker.min.js',
        corePath: 'vendor/tesseract/',
        langPath: 'vendor/tesseract/tessdata',
        workerBlobURL: false,
        gzip: true,
        logger: () => {},
      });
    }).catch((error) => {
      ocrWorkerPromise = null;
      throw error;
    });
  }
  return ocrWorkerPromise;
}

async function openPdfFile(file) {
  if (!file) throw new Error('没有选择文件');
  if (!/\.pdf$/i.test(file.name || '') && file.type !== 'application/pdf') {
    throw new Error('请选择 PDF 文件');
  }
  if (file.size > PDF_IMPORT_MAX_BYTES) {
    throw new Error(`PDF 超过 ${Math.round(PDF_IMPORT_MAX_BYTES / 1024 / 1024)} MB，请拆分后再导入`);
  }
  const lib = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = lib.getDocument({ data, isEvalSupported: false, useSystemFonts: true });
  const pdf = await task.promise;
  if (!pdf.numPages) throw new Error('PDF 没有可读页面');
  return pdf;
}

function textItemsOfPage(page, viewport, content) {
  const items = [];
  for (const item of content.items) {
    if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
    const transform = item.transform || [];
    const x = Number(transform[4]) || 0;
    const baseline = Number(transform[5]) || 0;
    // PDF 坐标原点在左下，统一换成页面左上原点，方便后续按 y 排序
    const height = Math.abs(Number(transform[3]) || Number(item.height) || 10) || 10;
    const y = viewport.height - baseline;
    items.push({
      str: item.str,
      x,
      y,
      width: Math.max(0, Number(item.width) || 0),
      height,
    });
  }
  return items;
}

function joinLineItems(items) {
  const sorted = items.slice().sort((a, b) => a.x - b.x);
  let text = '';
  let prevEnd = null;
  for (const item of sorted) {
    if (prevEnd != null) {
      const gap = item.x - prevEnd;
      // 逐字符 PDF 的 item.width 偶尔为 0；用字高估一个保守字宽，避免把单词拆成字母
      const needsSpace = gap > Math.max(1.35, item.height * 0.14);
      if (needsSpace && text && !/\s$/.test(text) && !/^[,.;:!?%)\]]/.test(item.str)) text += ' ';
    }
    text += item.str;
    prevEnd = item.x + (Number(item.width) > 0.1 ? item.width : Math.max(1, item.height * 0.45));
  }
  return text.replace(/\s+/g, ' ').trim();
}

function buildLines(items, pageWidth) {
  const sorted = items.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const lines = [];
  let current = null;
  for (const item of sorted) {
    const tolerance = Math.max(2.5, (item.height || 10) * 0.55);
    if (current && Math.abs(item.y - current.y) <= tolerance) {
      current.items.push(item);
      current.y = (current.y * (current.items.length - 1) + item.y) / current.items.length;
      current.height = Math.max(current.height, item.height || 10);
      continue;
    }
    if (current) lines.push(current);
    current = { y: item.y, height: item.height || 10, items: [item] };
  }
  if (current) lines.push(current);
  // 两栏基线对齐时，同一 y 上会同时出现左右栏。只有多行都在中线处留出
  // 明显列间距才拆行，避免将单个标题或段落里的空格认作分栏。
  const center = pageWidth / 2;
  const splits = lines.map((line) => {
    line.items.sort((a, b) => a.x - b.x);
    return line.items.findIndex((item, index) => {
      if (!index || item.x < center) return false;
      const previous = line.items[index - 1];
      const end = previous.x + previous.width;
      return end < center && item.x - end >= Math.max(line.height * 2, pageWidth * 0.035);
    });
  });
  const hasColumns = splits.filter((split, index) => split > 0
    && joinLineItems(lines[index].items.slice(0, split)).length >= 12
    && joinLineItems(lines[index].items.slice(split)).length >= 12).length >= 4;
  const rows = hasColumns ? lines.flatMap((line, index) => {
    const split = splits[index];
    if (split <= 0) return [line];
    return [{ ...line, items: line.items.slice(0, split) }, { ...line, items: line.items.slice(split) }];
  }) : lines;
  return rows.map((line, index) => {
    const xs = line.items.map((item) => item.x);
    const x1s = line.items.map((item) => item.x + item.width);
    const text = joinLineItems(line.items);
    return {
      id: 'l' + (index + 1),
      text,
      x0: Math.min(...xs),
      x1: Math.max(...x1s),
      y: line.y,
      height: line.height,
      column: 0,
    };
  }).filter((line) => line.text);
}

// 双栏检测：只拿"明显不是整行宽"的行做左右聚类，避免被通栏标题带偏
function detectGutter(lines, pageWidth) {
  const narrow = lines.filter((line) => line.text.length >= 12 && line.x1 - line.x0 < pageWidth * 0.72);
  if (narrow.length < 6) return null;
  const mid = pageWidth / 2;
  const left = narrow.filter((line) => line.x1 <= mid + pageWidth * 0.08);
  const right = narrow.filter((line) => line.x0 >= mid - pageWidth * 0.08);
  if (left.length < 4 || right.length < 4) return null;
  const leftEdge = Math.max(...left.map((line) => line.x1));
  const rightEdge = Math.min(...right.map((line) => line.x0));
  if (rightEdge - leftEdge < pageWidth * 0.015) return mid;
  return (leftEdge + rightEdge) / 2;
}

// 通栏行当分隔带：每段内部先左栏后右栏，段与段之间按 y 顺序衔接
function orderLines(lines, gutter) {
  if (gutter == null) {
    return lines.slice().sort((a, b) => (a.y - b.y) || (a.x0 - b.x0))
      .map((line) => ({ ...line, column: 0 }));
  }
  const sorted = lines.slice().sort((a, b) => a.y - b.y);
  const output = [];
  let segment = [];
  const flush = () => {
    if (!segment.length) return;
    const left = segment.filter((line) => (line.x0 + line.x1) / 2 < gutter)
      .sort((a, b) => a.y - b.y);
    const right = segment.filter((line) => (line.x0 + line.x1) / 2 >= gutter)
      .sort((a, b) => a.y - b.y);
    output.push(...left.map((line) => ({ ...line, column: 0 })));
    output.push(...right.map((line) => ({ ...line, column: 1 })));
    segment = [];
  };
  for (const line of sorted) {
    const spanning = line.x0 < gutter - 6 && line.x1 > gutter + 6;
    if (spanning) {
      flush();
      output.push({ ...line, column: -1 });
    } else {
      segment.push(line);
    }
  }
  flush();
  return output;
}

function groupBlocks(lines) {
  const blocks = [];
  let current = null;
  for (const line of lines) {
    const gap = current ? line.y - current.lastY : Infinity;
    const sameColumn = current ? line.column === current.column : false;
    const paragraphBreak = !current || !sameColumn || gap > current.lineHeight * 1.9;
    if (paragraphBreak) {
      if (current) blocks.push(current);
      current = {
        id: 'b' + (blocks.length + 1),
        column: line.column,
        lines: [line],
        lastY: line.y,
        lineHeight: Math.max(8, line.height || 10),
      };
    } else {
      current.lines.push(line);
      current.lastY = line.y;
      current.lineHeight = Math.max(current.lineHeight, line.height || 10);
    }
  }
  if (current) blocks.push(current);
  return blocks.map((block) => ({
    id: block.id,
    column: block.column,
    lines: block.lines,
    text: block.lines.map((line) => line.text).join('\n'),
    x0: Math.min(...block.lines.map((line) => line.x0)),
    x1: Math.max(...block.lines.map((line) => line.x1)),
    y0: block.lines[0].y,
    y1: block.lastY,
  }));
}

async function renderPageCanvas(page, scale = PDF_RENDER_SCALE) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  await page.render({ canvasContext: context, viewport }).promise;
  return { canvas, viewport };
}

// 从页面操作符还原图片的实际绘制矩形。PDF 里的海报/图表/表格照片往往是一整张
// 位图，getTextContent() 看不到任何文字；不抽出来题目就会缺图。
async function imageRectsOfPage(page, viewport) {
  const lib = window.pdfjsLib;
  if (!lib || !lib.OPS) return [];
  const OPS = lib.OPS;
  const ops = await page.getOperatorList();
  const multiply = (a, b) => [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
  let matrix = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const found = [];
  for (let index = 0; index < ops.fnArray.length; index += 1) {
    const fn = ops.fnArray[index];
    const args = ops.argsArray[index];
    if (fn === OPS.save) { stack.push(matrix.slice()); continue; }
    if (fn === OPS.restore) { if (stack.length) matrix = stack.pop(); continue; }
    if (fn === OPS.transform) { matrix = multiply(matrix, args); continue; }
    if (fn !== OPS.paintImageXObject && fn !== OPS.paintInlineImageXObject && fn !== OPS.paintImageMaskXObject) continue;
    const points = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [
      matrix[0] * x + matrix[2] * y + matrix[4],
      matrix[1] * x + matrix[3] * y + matrix[5],
    ]);
    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    const x0 = Math.min(...xs);
    const y0 = viewport.height - Math.max(...ys);
    const x1 = Math.max(...xs);
    const y1 = viewport.height - Math.min(...ys);
    const width = x1 - x0;
    const height = y1 - y0;
    if (width < 60 || height < 40) continue;
    if (width * height < viewport.width * viewport.height * 0.04) continue;
    found.push({ x: x0, y: y0, width, height });
  }
  // 同页重复绘制（阴影/蒙版）去重
  const unique = [];
  for (const rect of found) {
    if (unique.some((row) => Math.abs(row.x - rect.x) < 3 && Math.abs(row.y - rect.y) < 3
      && Math.abs(row.width - rect.width) < 6 && Math.abs(row.height - rect.height) < 6)) continue;
    unique.push(rect);
  }
  return unique.slice(0, 6);
}

function pdfPageImageIsUsable(image, page) {
  const area = image.width * image.height / (page.width * page.height);
  if (page.mode !== 'text' && area >= 0.75) return false;
  if (page.mode === 'ocr' || area < 0.15) return true;
  const linesOverImage = page.lines.filter((line) => line.text.length >= 35
    && line.y >= image.y && line.y <= image.y + image.height
    && Math.min(line.x1, image.x + image.width) - Math.max(line.x0, image.x) >= image.width * 0.45);
  // Cropping a background rectangle on a rendered page would copy the body text drawn above it.
  return linesOverImage.length < 5;
}

async function extractPageImages(page, viewport, lines, mode) {
  const pageLayout = { width: viewport.width, height: viewport.height, lines, mode };
  const rects = (await imageRectsOfPage(page, viewport)).filter((rect) => pdfPageImageIsUsable(rect, pageLayout));
  if (!rects.length) return [];
  const maxSide = Math.max(viewport.width, viewport.height);
  const scale = Math.min(3, Math.max(1.6, 1400 / Math.max(1, maxSide)));
  let canvas = null;
  try {
    canvas = (await renderPageCanvas(page, scale)).canvas;
  } catch (error) {
    return [];
  }
  const output = [];
  for (const rect of rects) {
    const sx = Math.max(0, Math.floor(rect.x * scale) - 1);
    const sy = Math.max(0, Math.floor(rect.y * scale) - 1);
    const sw = Math.min(canvas.width - sx, Math.ceil(rect.width * scale) + 2);
    const sh = Math.min(canvas.height - sy, Math.ceil(rect.height * scale) + 2);
    if (sw < 40 || sh < 30) continue;
    const part = document.createElement('canvas');
    part.width = sw;
    part.height = sh;
    const context = part.getContext('2d');
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, sw, sh);
    context.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    output.push({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      src: part.toDataURL('image/jpeg', 0.86),
    });
  }
  return output;
}

function quickThumbnail(page, maxWidth = 520) {
  const viewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.6, maxWidth / Math.max(1, viewport.width));
  return renderPageCanvas(page, scale).then(({ canvas }) => ({
    dataUrl: canvas.toDataURL('image/jpeg', 0.72),
    width: canvas.width,
    height: canvas.height,
  }));
}

// 简单灰度 + 对比度拉伸；扫描件过灰时能明显抬高 OCR 命中率
function preprocessCanvas(canvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < data.length; i += 4) {
    const value = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = Math.max(32, max - min);
  for (let i = 0; i < data.length; i += 4) {
    const value = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    const normalized = Math.max(0, Math.min(255, ((value - min) / span) * 255));
    data[i] = data[i + 1] = data[i + 2] = normalized;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function detectRasterGutter(canvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  if (width < 400) return null;
  const image = context.getImageData(0, Math.floor(height * 0.1), width, Math.floor(height * 0.8)).data;
  const rowWidth = width;
  const ink = new Float32Array(width);
  for (let y = 0; y < Math.floor(height * 0.8); y += 2) {
    const rowOffset = y * rowWidth * 4;
    for (let x = 0; x < width; x += 2) {
      const value = (image[rowOffset + x * 4] * 299 + image[rowOffset + x * 4 + 1] * 587
        + image[rowOffset + x * 4 + 2] * 114) / 1000;
      if (value < 128) ink[x] += 1;
    }
  }
  let bestStart = -1;
  let bestWidth = 0;
  let start = -1;
  for (let x = Math.floor(width * 0.3); x < Math.floor(width * 0.7); x += 1) {
    if (ink[x] === 0) {
      if (start < 0) start = x;
    } else if (start >= 0) {
      if (x - start > bestWidth) { bestWidth = x - start; bestStart = start; }
      start = -1;
    }
  }
  if (start >= 0 && width * 0.7 - start > bestWidth) { bestWidth = Math.floor(width * 0.7) - start; bestStart = start; }
  if (bestWidth < width * 0.02) return null;
  return bestStart + bestWidth / 2;
}

function linesFromOcrResult(result) {
  const lines = [];
  const blocks = result?.data?.lines;
  if (Array.isArray(blocks) && blocks.length) {
    for (const row of blocks) {
      const text = String(row.text || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const box = row.bbox || { x0: 0, y0: 0, x1: 0, y1: 0 };
      lines.push({
        text,
        x0: box.x0, x1: box.x1, y: (box.y0 + box.y1) / 2,
        height: Math.max(8, box.y1 - box.y0),
        confidence: typeof row.confidence === 'number' ? row.confidence : null,
      });
    }
  }
  if (!lines.length) {
    const raw = String(result?.data?.text || '');
    raw.split(/\r?\n/).forEach((text, index) => {
      const clean = text.replace(/\s+/g, ' ').trim();
      if (!clean) return;
      lines.push({ text: clean, x0: 0, x1: 1000, y: index * 20, height: 14, confidence: null });
    });
  }
  return lines;
}

async function ocrCanvasPage(canvas) {
  const worker = await loadOcrWorker();
  const gutter = detectRasterGutter(canvas);
  if (gutter == null) {
    const result = await worker.recognize(canvas);
    return linesFromOcrResult(result);
  }
  // 双栏分别识别，再把右栏按页面宽度平移回原坐标，阅读顺序由调用方统一处理
  const strips = [
    { x: 0, width: Math.floor(gutter), offset: 0 },
    { x: Math.floor(gutter), width: canvas.width - Math.floor(gutter), offset: Math.floor(gutter) },
  ];
  const output = [];
  for (const strip of strips) {
    const part = document.createElement('canvas');
    part.width = Math.max(1, strip.width);
    part.height = canvas.height;
    part.getContext('2d').drawImage(canvas, strip.x, 0, strip.width, canvas.height, 0, 0, strip.width, canvas.height);
    const result = await worker.recognize(part);
    for (const line of linesFromOcrResult(result)) {
      output.push({ ...line, x0: line.x0 + strip.offset, x1: line.x1 + strip.offset });
    }
  }
  return output;
}

async function ocrPdfPage(page) {
  const { canvas } = await renderPageCanvas(page, PDF_RENDER_SCALE);
  preprocessCanvas(canvas);
  const rawLines = await ocrCanvasPage(canvas);
  return rawLines.map((line, index) => ({
    id: 'o' + (index + 1),
    text: line.text,
    x0: line.x0 / PDF_RENDER_SCALE,
    x1: line.x1 / PDF_RENDER_SCALE,
    y: line.y / PDF_RENDER_SCALE,
    height: line.height / PDF_RENDER_SCALE,
    column: 0,
    confidence: line.confidence,
  })).filter((line) => line.text);
}

async function readPdfDocument(file, { onProgress, signal, thumbnails = true } = {}) {
  const pdf = await openPdfFile(file);
  try {
    const pages = [];
    const warnings = [];
    for (let index = 1; index <= pdf.numPages; index += 1) {
      if (signal?.aborted) throw new Error('已取消导入');
      const page = await pdf.getPage(index);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      let lines = buildLines(textItemsOfPage(page, viewport, content), viewport.width);
      let mode = 'text';
      let confidence = null;
      const charCount = lines.reduce((total, line) => total + line.text.length, 0);
      // 只有几乎没有任何文字层（扫描页/拍照页）才走 OCR；答案页这类文字很少但
      // 确实带文字层的页面保持原样，避免白白花几秒 OCR 还可能识别得更差
      const textItems = content.items.filter((item) => item && typeof item.str === 'string' && item.str.trim());
      if (charCount < 40 && textItems.length <= 2) {
        mode = 'ocr';
        try {
          const recognized = await ocrPdfPage(page);
          if (recognized.length) {
            lines = recognized;
            confidence = 'ocr';
          } else {
            warnings.push(`第 ${index} 页看起来是扫描件，OCR 没有识别到文字`);
          }
        } catch (error) {
          warnings.push(`第 ${index} 页 OCR 失败：${error.message}`);
        }
      }
      const gutter = detectGutter(lines, viewport.width);
      const ordered = orderLines(lines, gutter);
      let images = [];
      try {
        images = await extractPageImages(page, viewport, ordered, mode);
      } catch (error) {
        images = [];
        warnings.push(`第 ${index} 页图片提取失败：${error.message}`);
      }
      let thumb = null;
      if (thumbnails) {
        try {
          thumb = await quickThumbnail(page);
        } catch (error) {
          thumb = null;
        }
      }
      pages.push({
        index: index - 1,
        number: index,
        width: viewport.width,
        height: viewport.height,
        mode,
        confidence,
        gutter,
        lines: ordered,
        blocks: groupBlocks(ordered),
        images,
        thumbnail: thumb?.dataUrl || null,
      });
      onProgress?.({ stage: 'extract', page: index, total: pdf.numPages, mode });
    }
    return {
      id: `pdf-${Date.now().toString(36)}`,
      name: String(file.name || '未命名试卷.pdf'),
      size: file.size,
      pageCount: pdf.numPages,
      pages,
      warnings,
    };
  } finally {
    await pdf.destroy();
  }
}

Object.assign(window, {
  PDF_IMPORT_MAX_BYTES,
  PDF_TEXT_PAGE_MIN_CHARS,
  PdfSource: {
    MAX_BYTES: PDF_IMPORT_MAX_BYTES,
    loadPdfjs,
    loadOcrWorker,
    openPdfFile,
    readPdfDocument,
    renderPageCanvas,
    buildLines,
    detectGutter,
    orderLines,
    groupBlocks,
    isPageImageUsable: pdfPageImageIsUsable,
  },
});
