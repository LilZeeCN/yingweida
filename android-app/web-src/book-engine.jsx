/* 本地书籍解析（TXT / EPUB / PDF）、章节分页与 IndexedDB 书架存储 */
(function initBookEngine() {
  const MAX_BOOK_BYTES = 60 * 1024 * 1024;
  const BOOK_DB_NAME = 'sparkread_books';
  const BOOK_STORE = 'books';
  const META_STORE = 'meta';

  const CHAPTER_EN_RE = /^\s*(chapter|part|book)\s+([0-9]+|[ivxlcdm]+|[a-z-]+)\b.*$/i;
  const CHAPTER_ZH_RE = /^\s*第.{1,9}[章回节卷].*$/;
  const BLOCK_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'BLOCKQUOTE', 'PRE', 'DIV']);

  function decodeText(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(u8);
    } catch (e) {
      text = new TextDecoder('gb18030').decode(u8);
    }
    return text.replace(/^\uFEFF/, '');
  }

  function isChapterHeading(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed || trimmed.length >= 80) return false;
    return CHAPTER_EN_RE.test(trimmed) || CHAPTER_ZH_RE.test(trimmed);
  }

  function joinSoftLines(lines) {
    let out = '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (!out) {
        out = line;
      } else if (/[A-Za-z]-$/.test(out) && /^[A-Za-z]/.test(line)) {
        out = out.slice(0, -1) + line;
      } else {
        out += ' ' + line;
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function countWords(chapters) {
    let total = 0;
    for (const ch of chapters) {
      for (const p of ch.paragraphs) {
        const matches = p.match(/[A-Za-z]+/g);
        if (matches) total += matches.length;
      }
    }
    return total;
  }

  function makeBookId() {
    return 'book-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function titleFromFileName(fileName) {
    const base = String(fileName || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
    return base || '未命名书籍';
  }

  function parseTxtBook(text, fileName = '未命名.txt') {
    const normalized = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');
    let blankCount = 0;
    let nonEmptyCount = 0;
    for (const line of lines) {
      if (line.trim()) nonEmptyCount += 1;
      else blankCount += 1;
    }

    // 粗估段落数用于判断是否为硬换行排版（每 4~5 行有空行）
    const approxParas = Math.max(1, blankCount + 1);
    const mergeWrappedLines = blankCount >= Math.max(2, Math.floor(nonEmptyCount / 4)) || blankCount >= Math.floor(approxParas / 4) && lines.some((l) => !l.trim());
    // 更准确的硬换行判断：有空行分隔，且空行数 >= 初步分段/4（至少存在若干连续非空多行块）
    const rawBlocks = normalized.split(/\n{2,}/).filter((b) => b.trim());
    const hasMultiLineBlocks = rawBlocks.some((b) => b.trim().includes('\n'));
    const shouldMerge = hasMultiLineBlocks && blankCount >= Math.max(1, Math.floor(rawBlocks.length / 4));

    const chapters = [];
    let current = { title: '', paragraphs: [], explicit: false };
    let anyExplicitHeading = false;
    let buf = [];

    const flushBuf = () => {
      if (!buf.length) return;
      if (shouldMerge || mergeWrappedLines && hasMultiLineBlocks) {
        const joined = joinSoftLines(buf);
        if (joined) current.paragraphs.push(joined);
      } else {
        for (const item of buf) {
          const clean = item.replace(/\s+/g, ' ').trim();
          if (clean) current.paragraphs.push(clean);
        }
      }
      buf = [];
    };

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        flushBuf();
        continue;
      }
      if (isChapterHeading(trimmed)) {
        flushBuf();
        anyExplicitHeading = true;
        if (current.paragraphs.length > 0 || current.explicit) {
          chapters.push({ title: current.title || '前言', paragraphs: current.paragraphs });
        }
        current = { title: trimmed, paragraphs: [], explicit: true };
        continue;
      }
      buf.push(trimmed);
    }
    flushBuf();
    if (current.paragraphs.length > 0) {
      chapters.push({ title: current.title || (chapters.length ? '正文' : titleFromFileName(fileName)), paragraphs: current.paragraphs });
    }

    const hadExplicitHeadings = anyExplicitHeading;

    let finalChapters = chapters.filter((ch) => ch.paragraphs.length > 0);
    if (!hadExplicitHeadings && finalChapters.length === 1 && finalChapters[0].paragraphs.length > 40) {
      const all = finalChapters[0].paragraphs;
      finalChapters = [];
      for (let i = 0; i < all.length; i += 40) {
        finalChapters.push({
          title: `第 ${finalChapters.length + 1} 部分`,
          paragraphs: all.slice(i, i + 40),
        });
      }
    } else if (!hadExplicitHeadings && finalChapters.length === 1) {
      finalChapters[0].title = '第 1 部分';
    }

    const paragraphCount = finalChapters.reduce((sum, ch) => sum + ch.paragraphs.length, 0);
    return {
      id: makeBookId(),
      title: titleFromFileName(fileName),
      author: '',
      format: 'txt',
      chapters: finalChapters,
      wordCount: countWords(finalChapters),
      paragraphCount,
      createdAt: Date.now(),
    };
  }

  async function deflateRawBytes(slice) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('当前环境不支持解压 EPUB（缺少 DecompressionStream）');
    }
    const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  function readZipEntries(arrayBuffer) {
    const u8 = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const len = u8.length;
    if (len < 22) throw new Error('无效的 EPUB/ZIP 文件');

    const minPos = Math.max(0, len - 65557);
    let eocdPos = -1;
    for (let i = len - 22; i >= minPos; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        const commentLen = view.getUint16(i + 20, true);
        if (i + 22 + commentLen === len) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos < 0) throw new Error('未找到 ZIP 目录，文件可能已损坏');

    const cdCount = view.getUint16(eocdPos + 10, true);
    const cdSize = view.getUint32(eocdPos + 12, true);
    const cdOffset = view.getUint32(eocdPos + 16, true);
    if (cdCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      throw new Error('暂不支持 ZIP64 格式文件');
    }
    if (cdOffset + cdSize > len) throw new Error('ZIP 中央目录越界，文件可能已损坏');

    const utf8 = new TextDecoder('utf-8');
    const entries = new Map();
    let ptr = cdOffset;
    for (let idx = 0; idx < cdCount; idx += 1) {
      if (ptr + 46 > len || view.getUint32(ptr, true) !== 0x02014b50) {
        throw new Error('ZIP 中央目录条目损坏');
      }
      const flags = view.getUint16(ptr + 8, true);
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const uncompSize = view.getUint32(ptr + 24, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);

      if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
        throw new Error('暂不支持 ZIP64 格式条目');
      }
      const name = utf8.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;
      if (name.endsWith('/')) continue;

      entries.set(name, {
        name,
        method,
        compSize,
        uncompSize,
        async read() {
          if (flags & 1) throw new Error('压缩包内容已加密，无法读取');
          if (localOffset + 30 > len || view.getUint32(localOffset, true) !== 0x04034b50) {
            throw new Error('ZIP 本地文件头损坏：' + name);
          }
          const lNameLen = view.getUint16(localOffset + 26, true);
          const lExtraLen = view.getUint16(localOffset + 28, true);
          const dataStart = localOffset + 30 + lNameLen + lExtraLen;
          if (dataStart + compSize > len) {
            throw new Error('ZIP 条目数据越界：' + name);
          }
          const slice = u8.subarray(dataStart, dataStart + compSize);
          if (method === 0) return new Uint8Array(slice);
          if (method === 8) return deflateRawBytes(slice);
          throw new Error(`暂不支持压缩算法 (${method})：${name}`);
        },
      });
    }
    return entries;
  }

  function resolveZipPath(baseDir, href) {
    const clean = String(href || '').split('#')[0].split('?')[0];
    let decoded = clean;
    try { decoded = decodeURIComponent(clean); } catch (e) {}
    const parts = (baseDir ? baseDir.split('/') : []).concat(decoded.split('/'));
    const out = [];
    for (const seg of parts) {
      if (!seg || seg === '.') continue;
      if (seg === '..') out.pop();
      else out.push(seg);
    }
    return out.join('/');
  }

  function hasNestedBlock(el) {
    const children = el.children || [];
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (BLOCK_TAGS.has(child.tagName.toUpperCase()) || hasNestedBlock(child)) return true;
    }
    return false;
  }

  function extractHtmlChapter(htmlText, fallbackIndex) {
    const parser = new DOMParser();
    let doc = parser.parseFromString(htmlText, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      doc = parser.parseFromString(htmlText, 'text/html');
    }
    for (const tag of ['script', 'style', 'noscript', 'details', 'nav']) {
      const els = [...doc.getElementsByTagName(tag)];
      els.forEach((el) => el.remove());
    }

    const root = doc.body || doc.documentElement;
    if (!root) return null;

    let heading = '';
    for (const hTag of ['h1', 'h2', 'h3']) {
      const h = root.getElementsByTagName(hTag)[0];
      if (h) {
        const t = (h.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) { heading = t; break; }
      }
    }
    if (!heading) {
      const docTitle = (doc.querySelector('title')?.textContent || '').replace(/\s+/g, ' ').trim();
      if (docTitle && docTitle.length < 120 && !/^(cover|title\s*page|unknown|table\s*of\s*contents|toc)$/i.test(docTitle)) {
        heading = docTitle;
      }
    }

    const paragraphs = [];
    const all = root.getElementsByTagName('*');
    for (let i = 0; i < all.length; i += 1) {
      const el = all[i];
      const tag = el.tagName.toUpperCase();
      if (!BLOCK_TAGS.has(tag)) continue;
      if (hasNestedBlock(el)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      // 如果第一个就是提取出的章节标题，避免正文中重复显示完全相同的一行
      if (paragraphs.length === 0 && heading && text === heading && /^H[1-3]$/.test(tag)) continue;
      paragraphs.push(text);
    }
    if (!paragraphs.length && heading) paragraphs.push(heading);
    if (!paragraphs.length) return null;

    return {
      title: heading || `第 ${fallbackIndex} 章`,
      paragraphs,
    };
  }

  const BOOK_HYGIENE_VERSION = 2;
  const READING_MARKS_KEY = 'sparkread_reading_marks_v1';

  // 读「哪些书已有划线批注」。不能依赖 React state（这个模块不知道 App 的渲染时序），
  // 读「哪些书已有划线批注」。不能依赖 React state（这个模块不知道 App 的渲染时序），
  // 直接从持久层取一份：原生 loadKv 优先，取不到再退回 localStorage。
  // 返回 null 表示「读不出来」——调用方必须据此保守跳过净化：
  // 读不到 ≠ 没有批注，若当成「没批注」去做结构手术，正好会毁掉用户的划线。
  function readAnnotatedBookIds() {
    const ids = new Set();
    let raw = '';
    let readable = false;
    try {
      if (window.AndroidApp?.loadKv) { raw = window.AndroidApp.loadKv(READING_MARKS_KEY) || ''; readable = true; }
    } catch (e) {}
    if (!raw) {
      try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem) {
          raw = localStorage.getItem(READING_MARKS_KEY) || '';
          readable = true;
        }
      } catch (e) {}
    }
    if (!readable) return null;
    if (!raw) return ids; // 确认读过、确实是空：全新安装或用户从没划过
    let marks;
    try { marks = JSON.parse(raw); } catch (e) { return null; }
    if (!marks || typeof marks !== 'object') return null;
    for (const key of Object.keys(marks)) {
      if (!key.startsWith('book:')) continue;
      const dict = marks[key];
      if (!dict || typeof dict !== 'object') continue;
      // 只有真正含划线段落（某个「章:段」下至少有一个 token 标记）才算有批注
      const hasInk = Object.keys(dict).some((pk) => {
        const toks = dict[pk];
        return toks && typeof toks === 'object' && Object.keys(toks).length > 0;
      });
      if (hasInk) ids.add(key.slice('book:'.length));
    }
    return ids;
  }
  const EPUB_NON_BODY_HREF_RE = /(^|\/)(ad[_-]?page|ads?|promo|advert|sponsor|recommend|book[_-]?toc|toc|nav|cover|titlepage|imprint|colophon|uncopyright|halftitlepage|loi)(\.|\/|$)/i;
  const AD_CHAPTER_TITLE_RE = /(优质\s*app|app\s*推荐|软件推荐|应用推荐|广告|赞助|公众号|微信号|微信扫码|二维码|关注我们|点击下载|免费领取|资源分享|免责声明|版权声明|下载链接|^(table\s+of\s+contents|contents|toc|cover|title\s*page|copyright|colophon|imprint|ad[\s_-]*page)$|^TheEconomist\.\d{4}\.\d{2}\.\d{2}$)/i;
  const AD_PARA_RE = /(英阅阅读器|点击下载|立即下载|扫码下载|长按识别|微信公众号|关注公众号|回复关键词|更多外刊|获取最新外刊|加入交流群|付费进群|加微信|防失联|z-?library|awesome-english-ebooks)/i;
  const BOILERPLATE_PARA_RE = /^(this article was downloaded by\b|downloaded\s+(by|from)\b.*https?:\/\/|generated by calibre\b|listen to this story\.?$|enjoy more audio and podcasts\b|subscribe to the economist\b|reuse this content\b|for more coverage of\b)/i;
  const DECOR_ONLY_RE = /^(■+|▪+|•+|\*{3,}|-{3,}|_{3,}|<\/?details>|<\/?summary>|appendix)$/i;

  function countMatches(str, re) {
    const m = String(str || '').match(re);
    return m ? m.length : 0;
  }

  // 批注坐标契约：readingMarks['book:<id>'] 是 { "章:段": { token下标: {...} } }，
  // 章号/段号就是渲染时的下标。sanitizeBook 会删章、删段、shift 首段、改写段内文本，
  // 任一都会让这些下标整体错位 —— 用户的划线会漂到别的单词上，或整段消失。
  // 因此对「已有批注的书」只做不改坐标的清理（只清标题），不做结构手术。
  function sanitizeBook(book, { pureEnglish, preserveCoordinates } = {}) {
    if (!book || !Array.isArray(book.chapters)) return book;

    if (preserveCoordinates) {
      // 内容一字不改：段落数组、顺序、段内文本全部原样，批注下标继续成立。
      // 仅打上版本号，避免每次启动重复尝试；同时留一个标记供排查。
      // 代价是这类书不会清掉内嵌的广告/装饰段 —— 相比用户批注整体错位，这个取舍是划算的。
      return {
        ...book,
        hygieneVersion: BOOK_HYGIENE_VERSION,
        coordinatesPreserved: true,
      };
    }

    let totalCjk = 0;
    let totalLatin = 0;
    for (const ch of book.chapters) {
      for (const p of (ch?.paragraphs || [])) {
        totalCjk += countMatches(p, /[\u4e00-\u9fff]/g);
        totalLatin += countMatches(p, /[A-Za-z]/g);
      }
    }

    const isEnglishBook = pureEnglish === true
      || Boolean(book.catalogId)
      || book.format === '外刊'
      || book.format === '名著'
      || (totalLatin >= 200 && totalLatin > totalCjk * 2);
    const isMagazine = book.category === 'magazine' || book.format === '外刊';
    const isAiCustom = book.format === 'ai';

    const cleanedChapters = [];
    for (const ch of book.chapters) {
      const rawTitle = String(ch?.title || '').replace(/\s+/g, ' ').trim();
      if (rawTitle && !isAiCustom && AD_CHAPTER_TITLE_RE.test(rawTitle)) {
        continue;
      }
      if (isEnglishBook && !isAiCustom && rawTitle) {
        const titleCjk = countMatches(rawTitle, /[\u4e00-\u9fff]/g);
        const titleLatin = countMatches(rawTitle, /[A-Za-z]/g);
        if (titleCjk >= 2 && titleLatin === 0) continue;
      }

      const paras = [];
      for (const rawPara of (ch?.paragraphs || [])) {
        let p = String(rawPara || '').replace(/\s+/g, ' ').trim();
        if (!p) continue;
        if (DECOR_ONLY_RE.test(p)) continue;
        if (AD_PARA_RE.test(p) || BOILERPLATE_PARA_RE.test(p)) continue;

        if (isEnglishBook) {
          const cjkCount = countMatches(p, /[\u4e00-\u9fff]/g);
          const latinCount = countMatches(p, /[A-Za-z]/g);
          if (cjkCount >= 1 && (latinCount === 0 || cjkCount * 2 >= latinCount)) {
            continue;
          }
          if (cjkCount > 0) {
            p = p
              .replace(/（[^）]*[\u4e00-\u9fff][^）]*）/g, ' ')
              .replace(/\([^)]*[\u4e00-\u9fff][^)]*\)/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            const restCjk = countMatches(p, /[\u4e00-\u9fff]/g);
            if (!p || restCjk >= 1) continue;
          }
        }
        paras.push(p);
      }

      // 去除与章节标题完全重复的首段（保留仍有其他正文的情况）
      if (paras.length > 1 && rawTitle && paras[0].toLowerCase() === rawTitle.toLowerCase()) {
        paras.shift();
      }

      if (!paras.length) continue;

      if (isMagazine && paras.length <= 8) {
        const chWords = paras.reduce((s, p) => s + countMatches(p, /[A-Za-z]+/g), 0);
        const hasSentencePunct = paras.some((p) => /[.!?]["'”’\)\]]*$/.test(p));
        if (chWords < 45 && !hasSentencePunct) {
          continue;
        }
      }

      cleanedChapters.push({
        title: rawTitle || `第 ${cleanedChapters.length + 1} 章`,
        paragraphs: paras,
      });
    }

    const finalChapters = cleanedChapters.length ? cleanedChapters : book.chapters;
    const paragraphCount = finalChapters.reduce((sum, ch) => sum + ch.paragraphs.length, 0);
    return {
      ...book,
      chapters: finalChapters,
      wordCount: countWords(finalChapters),
      paragraphCount,
      hygieneVersion: BOOK_HYGIENE_VERSION,
    };
  }

  async function parseEpubBook(arrayBuffer, fileName = '未命名.epub', overrides = {}) {
    const entries = readZipEntries(arrayBuffer);
    if (entries.has('META-INF/encryption.xml')) {
      throw new Error('该 EPUB 有 DRM 加密，无法读取');
    }
    const containerEntry = entries.get('META-INF/container.xml');
    if (!containerEntry) throw new Error('不是有效的 EPUB 文件（缺少 container.xml）');

    const parser = new DOMParser();
    const containerXml = decodeText(await containerEntry.read());
    const containerDoc = parser.parseFromString(containerXml, 'application/xml');
    const rootfile = containerDoc.getElementsByTagNameNS('*', 'rootfile')[0]
      || containerDoc.getElementsByTagName('rootfile')[0];
    const opfPath = rootfile?.getAttribute('full-path');
    if (!opfPath || !entries.has(opfPath)) throw new Error('未找到 EPUB 目录文件（OPF）');

    const opfXml = decodeText(await entries.get(opfPath).read());
    const opfDoc = parser.parseFromString(opfXml, 'application/xml');
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';

    const titleNode = opfDoc.getElementsByTagNameNS('*', 'title')[0];
    const creatorNode = opfDoc.getElementsByTagNameNS('*', 'creator')[0];
    const title = (titleNode?.textContent || '').replace(/\s+/g, ' ').trim() || titleFromFileName(fileName);
    const author = (creatorNode?.textContent || '').replace(/\s+/g, ' ').trim();

    const manifest = new Map();
    const itemNodes = opfDoc.getElementsByTagNameNS('*', 'item');
    for (let i = 0; i < itemNodes.length; i += 1) {
      const node = itemNodes[i];
      const id = node.getAttribute('id');
      const href = node.getAttribute('href');
      const mediaType = (node.getAttribute('media-type') || '').toLowerCase();
      if (id && href) manifest.set(id, { href, mediaType });
    }

    const spineRefs = [];
    const itemrefNodes = opfDoc.getElementsByTagNameNS('*', 'itemref');
    for (let i = 0; i < itemrefNodes.length; i += 1) {
      const idref = itemrefNodes[i].getAttribute('idref');
      if (idref) spineRefs.push(idref);
    }

    const chapters = [];
    for (const idref of spineRefs) {
      const item = manifest.get(idref);
      if (!item) continue;
      if (!item.mediaType.includes('html') && !/\.x?html?$/i.test(item.href)) continue;
      if (EPUB_NON_BODY_HREF_RE.test(item.href)) continue;
      const fullPath = resolveZipPath(opfDir, item.href);
      const entry = entries.get(fullPath) || entries.get(decodeURIComponent(fullPath));
      if (!entry) continue;
      const htmlText = decodeText(await entry.read());
      const chapter = extractHtmlChapter(htmlText, chapters.length + 1);
      if (chapter) chapters.push(chapter);
    }

    if (!chapters.length) throw new Error('该 EPUB 中未提取到可读正文');
    const paragraphCount = chapters.reduce((sum, ch) => sum + ch.paragraphs.length, 0);
    return sanitizeBook({
      id: makeBookId(),
      title: overrides?.title || title,
      author: overrides?.author !== undefined ? overrides.author : author,
      format: overrides?.format || 'epub',
      catalogId: overrides?.catalogId || '',
      category: overrides?.category || '',
      subtitle: overrides?.subtitle || '',
      chapters,
      wordCount: countWords(chapters),
      paragraphCount,
      createdAt: Date.now(),
    }, { pureEnglish: Boolean(overrides?.catalogId) });
  }

  function buildStructuredBook({ title, author = '', format = '名著', chapters = [], catalogId = '', category = '', subtitle = '' }) {
    const cleanChapters = (Array.isArray(chapters) ? chapters : [])
      .map((ch, idx) => ({
        title: String(ch?.title || `第 ${idx + 1} 章`).trim(),
        paragraphs: (Array.isArray(ch?.paragraphs) ? ch.paragraphs : [])
          .map((p) => String(p || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean),
      }))
      .filter((ch) => ch.paragraphs.length > 0);
    if (!cleanChapters.length) throw new Error('未能构建可读章节内容');
    const paragraphCount = cleanChapters.reduce((sum, ch) => sum + ch.paragraphs.length, 0);
    return sanitizeBook({
      id: makeBookId(),
      title: String(title || '未命名书籍').trim(),
      author: String(author || '').trim(),
      format: format || '名著',
      catalogId: catalogId || '',
      category: category || '',
      subtitle: subtitle || '',
      chapters: cleanChapters,
      wordCount: countWords(cleanChapters),
      paragraphCount,
      createdAt: Date.now(),
    }, { pureEnglish: Boolean(catalogId) });
  }

  async function parsePdfBook(file, onProgress) {
    if (!window.PdfSource?.readPdfDocument) {
      throw new Error('PDF 解析引擎尚未就绪');
    }
    const doc = await window.PdfSource.readPdfDocument(file, { thumbnails: false, onProgress });
    const chapters = [];
    for (let i = 0; i < doc.pages.length; i += 10) {
      const slice = doc.pages.slice(i, i + 10);
      const startNum = slice[0].number;
      const endNum = slice[slice.length - 1].number;
      const paragraphs = [];
      for (const page of slice) {
        for (const block of (page.blocks || [])) {
          const text = String(block.text || '')
            .replace(/-\n\s*/g, '')
            .replace(/\n+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (text) paragraphs.push(text);
        }
      }
      if (paragraphs.length) {
        chapters.push({
          title: startNum === endNum ? `第 ${startNum} 页` : `第 ${startNum}–${endNum} 页`,
          paragraphs,
        });
      }
    }
    if (!chapters.length) throw new Error('未能从 PDF 中提取到文字内容');
    const paragraphCount = chapters.reduce((sum, ch) => sum + ch.paragraphs.length, 0);
    return {
      id: makeBookId(),
      title: titleFromFileName(file.name),
      author: '',
      format: 'pdf',
      chapters,
      wordCount: countWords(chapters),
      paragraphCount,
      createdAt: Date.now(),
    };
  }

  async function importBookFile(file, { onProgress } = {}) {
    if (!file) throw new Error('未选择文件');
    if (file.size > MAX_BOOK_BYTES) throw new Error('书籍文件不能超过 60 MB');
    const name = String(file.name || '');
    const ext = name.toLowerCase().split('.').pop();
    if (ext === 'txt' || ext === 'md') {
      const buf = await file.arrayBuffer();
      return parseTxtBook(decodeText(buf), name);
    }
    if (ext === 'epub') {
      const buf = await file.arrayBuffer();
      return parseEpubBook(buf, name);
    }
    if (ext === 'pdf') {
      return parsePdfBook(file, onProgress);
    }
    throw new Error('仅支持 TXT / EPUB / PDF');
  }

  function paginateChapter(paragraphs, maxCharsOrMetrics = 1600) {
    const list = Array.isArray(paragraphs) ? paragraphs : [];
    if (!list.length) return [{ start: 0, end: 0 }];
    if (maxCharsOrMetrics && typeof maxCharsOrMetrics === 'object') {
      const charsPerLine = Math.max(18, Number(maxCharsOrMetrics.charsPerLine) || 64);
      const maxLines = Math.max(5, Number(maxCharsOrMetrics.maxLines) || 18);
      const indent = maxCharsOrMetrics.indent !== false;
      const titleLines = Math.max(0, Number(maxCharsOrMetrics.titleLines) || 2.5);
      const pages = [];
      let start = 0;
      let usedLines = 0;
      let pageBudget = Math.max(4, maxLines - titleLines);
      for (let i = 0; i < list.length; i += 1) {
        const len = String(list[i] || '').length;
        const paraLines = Math.max(1, Math.ceil((len + (indent ? 4 : 0)) / charsPerLine)) + 0.55;
        if (i > start && usedLines + paraLines > pageBudget) {
          pages.push({ start, end: i });
          start = i;
          pageBudget = maxLines;
          usedLines = paraLines;
        } else {
          usedLines += paraLines;
        }
      }
      pages.push({ start, end: list.length });
      return pages;
    }
    const limit = Math.max(200, Number(maxCharsOrMetrics) || 1600);
    const pages = [];
    let start = 0;
    let chars = 0;
    for (let i = 0; i < list.length; i += 1) {
      const len = String(list[i] || '').length;
      if (i > start && chars + len > limit) {
        pages.push({ start, end: i });
        start = i;
        chars = len;
      } else {
        chars += len;
      }
    }
    pages.push({ start, end: list.length });
    return pages;
  }

  const STARTER_SEED_KEY = 'sparkread_starter_books_v2';

  function buildStarterBook({ id, title, author, format = '内置', chapters, createdOffsetMs = 0 }) {
    const paragraphCount = chapters.reduce((sum, ch) => sum + ch.paragraphs.length, 0);
    return {
      id,
      title,
      author,
      format,
      chapters,
      wordCount: countWords(chapters),
      paragraphCount,
      createdAt: 1732500000000 + createdOffsetMs,
    };
  }

  const STARTER_BOOKS = [
    buildStarterBook({
      id: 'starter-fog-harbor',
      title: 'The Cartographer of Fog Harbor',
      author: 'Claire Mercer',
      format: '小说',
      createdOffsetMs: 9000,
      chapters: [
        {
          title: 'Chapter 1 Arrival on the Morning Ferry',
          paragraphs: [
            'The harbor did not emerge from the mist all at once; instead, it revealed itself in fragments—first the ironbell buoy tolling like a slow pendulum, then the pale timber gables clinging to the basalt cliffside, and finally the weathered granite breakwater where gulls stood motionless against the salt breeze.',
            'Eleanor Vance kept both hands wrapped around the brass railing of the ferry deck, steadying her leather portfolio against her coat. She was twenty-six, trained in historical cartography in Edinburgh, and accustomed to quiet archive rooms rather than Atlantic squalls.',
            'Three weeks earlier, a brief letter from the Fog Harbor Maritime Trust had offered her a seasonal fellowship: six weeks to catalog, preserve, and digitize the private chart collection of Captain Matthias Holt, who had vanished during an autumn survey voyage two winters before.',
            'Most mainland scholars dismissed Holt’s papers as eccentric folklore, a tangle of tide tables, marginal sketches, and unverified soundings. Yet Eleanor had studied one photograph of his handwriting attached to the trust’s invitation and recognized an obsessive precision that rarely belonged to a liar.',
            'When the ferry’s ramp clanged onto the wet planks, only one person stood waiting beside the customs shed: Thomas, the trust’s caretaker, wearing an oilskin jacket buttoned up to his gray beard and holding an unlit storm lantern.',
            '“You brought sturdy boots, I hope,” Thomas said after a brief nod, hoisting her canvas trunk onto a wooden handcart. “The stone steps up to the chart house stay slick until noon, and the fog settles back in before four.”',
            'They climbed a winding lane flanked by salt-bleached slate walls and small gardens where winter rosemary thrived despite the wind. Every doorway carried a painted wooden plaque showing a tide mark or a fishing boat’s hull number.',
            'At the crest of the ridge stood the former pilot station, built from pale limestone with tall, narrow windows facing the channel. Inside, the air smelled pleasantly of cedar shelves, dried kelp, and faint linseed oil.',
            'Thomas set her trunk by the staircase and handed over a heavy iron key. “Captain Holt’s study is upstairs on the seaward side. Nobody has moved a sheet of paper since the coast guard closed the inquiry. Take your time, Miss Vance, though folks around here prefer not to speak much about the outer reefs.”',
          ],
        },
        {
          title: 'Chapter 2 The Brass Map Cabinet',
          paragraphs: [
            'After unpacking and brewing a pot of strong black tea on the cast-iron stove, Eleanor unlocked the upstairs study. Afternoon light filtered dimly through tall panes streaked with salt spray, illuminating an immense oak drafting table anchored to the floorboards.',
            'Along the north wall stood a tall mahogany cabinet fitted with twelve shallow brass-handled drawers. Each drawer bore a tiny ivory label written in dark sepia ink: Outer Shoals, Winter Currents, Bell Buoy Bearings, and—at the very bottom—Uncharted Channels.',
            'Eleanor spread a clean cotton cloth over the drafting table, put on her linen archival gloves, and pulled open the top drawer. Instead of fragile parchment, she found thick linen-backed naval charts reinforced along the folds with neat strips of canvas.',
            'Every chart displayed conventional depth soundings printed in black, yet across those official numbers Captain Holt had drawn secondary contours in crimson ink. The red lines traced narrow underwater corridors weaving between submerged pinnacles where printed admiralty maps showed only solid hazard shading.',
            'At the margin of the third chart, Eleanor noticed a curious column of numbers paired with lunar phases and barometric readings. Beside one date—November 14—Holt had written a single sentence in steady capitals: THE SILL OPENS FOR FORTY MINUTES AT SPRING EBB.',
            'She leaned closer with her magnifying glass. A “sill” in coastal geography usually referred to a shallow submarine ridge separating a deeper basin from the open sea. If such a passage existed beneath the outer reefs, a small vessel might cross into sheltered water only during the lowest extreme of a spring tide.',
            'Why would an experienced hydrographer keep that passage off official naval records? In the nineteenth century, smugglers concealed deep channels to evade revenue cutters, yet Holt had lived and worked in an era of radar and satellite bathymetry.',
            'Unless, Eleanor reflected as the room grew cool, the channel was not meant to hide cargo at all—or unless something inside the outer basin had convinced the captain that public curiosity would destroy it.',
            'Before dusk swallowed the channel, she photographed four charts for her digital index and unlocked the lowest drawer. Inside lay no maps at all, only three bound leather ledgers wrapped in oiled canvas and a heavy brass plumb line etched with unfamiliar graduations.',
          ],
        },
        {
          title: 'Chapter 3 Voices at the Harbor Tavern',
          paragraphs: [
            'By six o’clock, rain began tapping steadily against the limestone gables, and Eleanor walked down the hill to the Anchor & Compass Tavern for a hot supper. The low-ceilinged room glowed warmly from a driftwood fire, smelling of roasted cod, damp wool, and malt vinegar.',
            'Half a dozen local fishermen occupied the corner booth, speaking in quiet, unhurried cadences that paused whenever the tavern door swung open. At the bar, the proprietor, a brisk woman named Mara with silver braids coiled neatly behind her ears, ladled chowder into thick ceramic bowls.',
            '“You must be the young woman from Edinburgh staying up at the pilot house,” Mara said, sliding a bowl and two slices of dark rye bread across the oak counter. “Word travels fast when the ferry brings someone new in November.”',
            '“I’m cataloging Captain Holt’s charts for the Maritime Trust,” Eleanor replied, warming her hands around the mug of cider Mara set beside the soup. “He left remarkably detailed notes on the outer shoals.”',
            'At the mention of the outer shoals, conversation in the corner booth dipped half an octave. One older skipper with weathered knuckles set down his glass and glanced briefly toward the counter before staring back into the embers.',
            '“Matthias Holt knew those waters better than the harbor seals,” Mara remarked calmly, wiping a pewter pitcher with a linen towel. “Still, even a careful man can misjudge an autumn squall. His dory washed ashore near Blackthorn Cove with the oars still lashed inside, and not a splinter missing from the gunwale.”',
            'Eleanor paused with her spoon halfway to the bowl. “With the oars lashed inside? If he wasn’t rowing when the boat came ashore, why would anyone assume he was caught in a storm?”',
            '“Because the alternative—that a seventy-year-old captain deliberately walked onto a tidal ledge at night—made everyone far more uncomfortable,” said the older skipper from the corner, finally turning on his bench. “My name is Callum Reid. I sailed supply runs with Matthias for twelve years.”',
            'Callum walked over and tapped the counter lightly. “If you’re reading his red-ink charts, Miss Vance, pay attention to the bird colonies he marked around Lantern Point. Matthias didn’t chase gold or ghosts. He spent his final summers listening to something beneath the cliffs, and he swore us to patience until he could prove it.”',
          ],
        },
        {
          title: 'Chapter 4 The Tide Ledger',
          paragraphs: [
            'Back in the pilot station after midnight, Eleanor built up the hearth fire and untied the oiled canvas from the three leather ledgers. The first two contained ordinary meteorological logs—wind direction, swell height, visibility in nautical miles—kept with the steady rhythm of a lifelong seafarer.',
            'The third ledger, however, dated from the final eighteen months before Holt’s disappearance, read less like a weather log and more like an acoustic diary. Page after page recorded timestamps, water temperatures, and brief descriptions of low-frequency vibrations detected with a weighted hydrophone.',
            'On June 8, Holt wrote: “Dropped the brass line forty fathoms west of Lantern Point. Distinct harmonic pulse at 03:14, lasting eleven seconds. Not engine noise; frequency rises as the ebb accelerates through the limestone fissures.”',
            'On August 22, his handwriting grew brisker, slanted forward as though written in haste on a pitching deck: “Crossed the sill at dead low water. Inside the submerged amphitheater, the cavern roof clears the swell by six feet. Cold freshwater spring feeds the pool from beneath the headland.”',
            'Eleanor read the paragraph three times, tracing the coast in her mind. Behind Lantern Point, the admiralty survey showed solid basalt cliffs plunging vertically into violent surf. No surveyor had ever entered that cove by boat because submerged fangs guarded the approach at every ordinary tide.',
            'Yet Holt had discovered an underwater arch or narrow reef gate—a sill—that briefly uncovered a calm inner basin during extreme spring ebbs. Even more remarkably, he had found an ancient freshwater upwelling meeting cold Atlantic currents inside a sea cave.',
            'Flipping near the back of the third ledger, Eleanor discovered pressed botanical specimens tucked between sheets of blotting paper, alongside careful pencil sketches of blind white crustaceans and luminous moss clinging above the tide line.',
            'Beneath the final sketch lay a folded slip of stationery addressed to the Scottish Marine Institute, stamped but never mailed. In it, Holt warned that a mainland quarrying syndicate had applied to dredge the outer breakwater for deep-water gravel barges—an operation that would collapse the fragile limestone arch within a week.',
            '“I will collect water samples and acoustic proof at the November spring tide,” the final dated entry read, “so the trust can petition for emergency sanctuary status before the dredgers arrive in spring.” That entry was dated two days before his empty dory drifted into Blackthorn Cove.',
          ],
        },
        {
          title: 'Chapter 5 Lantern Point at Low Water',
          paragraphs: [
            'Eleanor scarcely slept. At first light she checked the harbor almanac hanging beside the kitchen doorframe: by sheer coincidence—or the tidy symmetry of winter astronomy—the new moon spring tide was peaking that very afternoon, dropping the channel to its lowest mark of the season at 15:40.',
            'She packed her waterproof notebook, a headlamp, and her digital camera into a waxed rucksack, then hurried down the steps to Callum Reid’s boatyard at the far end of the quay, where the old skipper was scraping barnacles off a green wooden launch.',
            'When Eleanor laid the third ledger open on his workbench and pointed to the unmailed letter, Callum read in silence for three full minutes. Gradually his shoulders relaxed, as though a stubborn knot he had carried for two winters had finally given way.',
            '“So he did make it inside,” Callum murmured, resting one calloused thumb beside the sketch of the limestone arch. “The coast guard searched the outer surf for four days, never dreaming there was quiet water behind the cliff face. And the dredger permits—the council is voting on the renewal next Monday.”',
            'At two-thirty in the afternoon, Callum steered the launch clear of the breakwater, keeping half a throttle against the outgoing current while Thomas stood at the bow with a sounding pole and Eleanor checked Holt’s crimson bearings against the compass.',
            'As the tide fell, dark kelp-draped teeth broke the surface on both sides of the hull, churning white foam into twin crescents. Then, dead ahead where the admiralty chart showed unbroken rock, a narrow canal of dark emerald glass opened cleanly between two basalt walls.',
            'Callum cut the engine to an idle and guided the launch through the gap using long sweeps of the ash oars. Ten yards past the threshold, the roar of Atlantic breakers softened into a resonant hush, like stepping from a gale into a stone cathedral.',
            'Around them stretched a circular lagoon roofed by arched pale limestone streaked with mineral veins. High on a dry shelf above the watermark rested a neatly secured waterproof aluminum case, weighted down with two smooth river stones.',
            'Inside the case, untouched by two winters of storms, lay three sealed glass sample vials, a magnetic data card from Holt’s acoustic recorder, and a short note addressed simply: “To whoever reads the red ink—carry these north before the barges come.”',
          ],
        },
        {
          title: 'Chapter 6 New Lines on the Chart',
          paragraphs: [
            'They slipped back across the limestone sill twenty minutes before the rising flood sealed the passage again. Neither Callum nor Thomas spoke as the launch rounded the ironbell buoy and returned to the familiar shelter of the stone pier, yet the silence aboard felt lighter than any conversation.',
            'That evening, the Maritime Trust convened an emergency meeting inside the tavern’s back parlor. Mara brewed pots of spiced tea while Eleanor projected Holt’s scanned sketches, acoustic logs, and photographs of the sealed specimen case onto the whitewashed wall.',
            'By Friday morning, marine biologists from Edinburgh had verified the rare subterranean species from the vials, and the regional coastal authority suspended the quarrying application indefinitely pending full ecological protection for the Lantern Point basin.',
            'What happened to Captain Matthias Holt himself remained gentler in people’s memories than any official verdict could make it. Perhaps a sudden swell swept him from the ledge after he secured the case; perhaps he chose, in the quiet wisdom of an old navigator, to leave his final discovery intact rather than watch it argued over.',
            'Eleanor stayed through December to complete her fellowship. On her last afternoon in the pilot station, she unrolled a fresh sheet of heavy cotton rag paper across the oak drafting table and uncapped a bottle of fine crimson ink.',
            'Using Holt’s brass dividers and her own laser survey notes, she drew the hidden sanctuary cleanly into the Maritime Trust’s permanent archive—not as a blank hazard zone, but as a living harbor beneath the stone.',
            'Along the lower margin, beside the traditional scale bar and compass rose, she added a quiet dedication in neat archival script: “Surveyed from the red-ink bearings of Captain M. Holt, who listened long enough to hear the tide speak.”',
            'When the morning ferry sounded its brass whistle across the mist, Eleanor locked the limestone door, handed the iron key to Thomas, and walked down toward the pier with a lighter trunk and a dozen new notebooks waiting to be filled.',
          ],
        },
      ],
    }),
    buildStarterBook({
      id: 'starter-magi',
      title: 'The Gift of the Magi',
      author: 'O. Henry (Adapted)',
      createdOffsetMs: 3000,
      chapters: [
        {
          title: 'Chapter 1 One Dollar and Eighty-Seven Cents',
          paragraphs: [
            'Della counted her savings three times beside the narrow window. Even after months of careful bargaining at the local market, her small leather purse held only one dollar and eighty-seven cents.',
            'Tomorrow was Christmas Eve, and she longed to buy something genuinely worthy of her husband Jim. Their modest apartment offered little luxury, yet their affection turned every ordinary evening into a quiet celebration.',
            'In their tiny sitting room hung a tall mirror between two curtains. Stepping closer, Della unpinned her long chestnut hair, watching it cascade smoothly below her shoulders like a dark waterfall.',
            'She knew Jim cherished two possessions above all others: her remarkable hair and the antique gold pocket watch inherited from his grandfather. A sudden, courageous idea began to take shape in her mind.',
          ],
        },
        {
          title: 'Chapter 2 Madame Sofronie',
          paragraphs: [
            'Pulling on her worn wool coat, Della hurried downstairs into the crisp winter afternoon. She walked briskly along the crowded avenue until she spotted a modest sign advertising fine hair goods.',
            'Inside the shop, Madame Sofronie examined the thick chestnut locks with a practical eye and offered twenty dollars without hesitation. For a brief second Della paused, then nodded firmly and accepted the crisp bills.',
            'With newfound energy, she searched every jewelry counter on the street until she discovered a simple, elegant platinum chain. Its understated design matched the quiet dignity of Jim’s heirloom watch.',
            'Returning home before twilight, Della curled her shortened hair into neat waves and set the table. Though nervous about his reaction, she whispered a small hope that he would still find her lovely.',
          ],
        },
        {
          title: 'Chapter 3 The Wisest Gifts',
          paragraphs: [
            'When Jim stepped through the doorway at seven o’clock, his expression froze into an unreadable stillness. Della rushed forward to explain that her hair would grow quickly again, begging him not to be disappointed.',
            'Gently placing a small parcel on the table, Jim smiled with deep tenderness. Inside lay a set of tortoiseshell combs adorned with tiny stones that she had admired for months in a downtown display.',
            'Smiling through her tears, Della held out the gleaming platinum chain and asked to see his watch. Jim leaned back into his armchair and confessed that he had sold his grandfather’s watch to afford those very combs.',
            'Neither treasure could be used that evening, yet both revealed an unspoken devotion. In giving up what they prized most, the young couple discovered the richest meaning of generosity.',
          ],
        },
      ],
    }),
    buildStarterBook({
      id: 'starter-prince',
      title: 'The Happy Prince',
      author: 'Oscar Wilde (Adapted)',
      createdOffsetMs: 2000,
      chapters: [
        {
          title: 'Chapter 1 The Golden Statue',
          paragraphs: [
            'High above the city square stood a tall marble column supporting the statue of the Happy Prince. Covered entirely in thin sheets of pure gold, with sapphire eyes and a bright ruby on his sword, he drew admiration from every passerby.',
            'Citizens frequently pointed up at the statue whenever they wanted to remind their children of calm contentment. Behind the gilded facade, however, the Prince observed every quiet sorrow hidden inside narrow alleys.',
            'During his lifetime inside the palace walls, he had never witnessed hunger or cold, so his courtiers naturally assumed his bliss would last forever. Now, elevated above the rooftops, he saw how unevenly fortune was distributed.',
            'As autumn winds sharpened over the stone roofs, tears began to gather in the sapphire eyes, rolling silently down his metallic cheeks into the empty square below.',
          ],
        },
        {
          title: 'Chapter 2 The Little Swallow',
          paragraphs: [
            'One chilly evening, a migrating swallow paused between the statue’s feet to shelter from the wind. Just as he tucked his head beneath a wing, a cool drop of water splashed across his feathers.',
            'Looking upward under a clear starry sky, the bird was astonished to find the golden statue weeping. Moved by the Prince’s compassion, the swallow agreed to delay his journey south for a single night.',
            'At the Prince’s request, the swallow plucked the bright ruby from the sword hilt and carried it across the sleeping town to an exhausted seamstress whose sick child lay burning with fever.',
            'Over the following nights, the swallow remained as a loyal messenger, delivering sapphires and thin leaves of gold to struggling students, street musicians, and shivering families across the city.',
          ],
        },
        {
          title: 'Chapter 3 Two Precious Things',
          paragraphs: [
            'Eventually winter arrived in earnest, blanketing the cobblestones in white frost. Deprived of his golden coat and bright jewels, the statue looked dull and gray, while the faithful swallow grew steadily weaker.',
            'Knowing his strength was fading, the little bird flew up to the Prince’s shoulder for one final farewell before falling motionless onto the frozen stone below. At that exact moment, a sharp crack echoed inside the statue’s lead heart.',
            'The next morning, city officials ordered the shabby monument melted down in a foundry. Yet to the workers’ surprise, the broken lead heart refused to soften inside the furnace flames and was tossed onto a nearby heap.',
            'That evening, when an angel was asked to bring back the two finest treasures from the city, he chose the unbroken lead heart and the lifeless bird, recognizing quiet mercy above earthly wealth.',
          ],
        },
      ],
    }),
    buildStarterBook({
      id: 'starter-essays',
      title: 'Essays on Deep Reading',
      author: 'SparkRead Editorial',
      createdOffsetMs: 1000,
      chapters: [
        {
          title: 'Part 1 The Architecture of Attention',
          paragraphs: [
            'Modern readers often mistake rapid scrolling for genuine comprehension. When every paragraph competes with notifications and fragmented headlines, our minds adapt by skimming surfaces instead of tracing complex arguments.',
            'Deep reading requires a deliberate shift in pace. By slowing down to examine how a writer builds a metaphor or qualifies a claim, we allow working memory enough breathing room to connect new ideas with prior knowledge.',
            'Even fifteen uninterrupted minutes with a thoughtfully crafted book can restore mental clarity. Over weeks of steady practice, concentration stops feeling like rigid discipline and begins to resemble natural curiosity.',
            'Notice how physical cues—clean typography, generous margins, and the absence of visual clutter—quietly invite sustained focus without forcing willpower.',
          ],
        },
        {
          title: 'Part 2 Why Context Beats Lists',
          paragraphs: [
            'Memorizing isolated vocabulary lists often feels productive in the short term, yet words divorced from living sentences rarely survive real conversations or timed exam passages.',
            'A word encountered inside a compelling narrative carries emotional color, grammatical habits, and subtle register clues. You immediately sense whether a verb sounds formal in an academic journal or playful in dialogue.',
            'Instead of treating unknown words as obstacles to skip past, pause briefly to inspect how the surrounding clause shapes their meaning. Collecting words alongside their original sentences preserves the exact scene that first explained them.',
            'When you later review those cards through spaced repetition, the memory of the story returns alongside the definition, turning passive recognition into active recall.',
          ],
        },
        {
          title: 'Part 3 Reading as a Daily Craft',
          paragraphs: [
            'Consistency matters far more than occasional marathon sessions. Reading two concise chapters before sleep builds stronger linguistic intuition than forcing fifty exhausting pages once a month.',
            'Select texts that sit just slightly above your current comfort level—challenging enough to introduce fresh phrasing, yet smooth enough to preserve the pleasure of following a plot or an argument.',
            'Keep notes concise: underline an unexpected turn of phrase, translate a dense sentence only after guessing its structure, and revisit stubborn words at expanding intervals.',
            'In time, English stops feeling like an abstract subject tested on paper and becomes a quiet, reliable window into unfamiliar worlds and enduring ideas.',
          ],
        },
      ],
    }),
  ];

  const SparkReadBookDB = (() => {
    let dbPromise = null;

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('浏览器不支持本地书架数据库'));
          return;
        }
        const req = indexedDB.open(BOOK_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(BOOK_STORE)) db.createObjectStore(BOOK_STORE, { keyPath: 'id' });
          if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = req.onblocked = () => {
          dbPromise = null;
          reject(req.error || new Error('书架数据库打开失败'));
        };
      });
      return dbPromise;
    }

    function metaFromBook(book) {
      return {
        id: book.id,
        title: book.title,
        author: book.author || '',
        format: book.format || 'txt',
        catalogId: book.catalogId || '',
        category: book.category || '',
        subtitle: book.subtitle || '',
        hygieneVersion: Number(book.hygieneVersion) || 0,
        chapterCount: Array.isArray(book.chapters) ? book.chapters.length : 0,
        wordCount: book.wordCount || 0,
        paragraphCount: book.paragraphCount || 0,
        createdAt: book.createdAt || Date.now(),
        lastReadAt: book.lastReadAt || book.createdAt || Date.now(),
        progress: book.progress || { chapter: 0, paraIndex: 0, percent: 0 },
      };
    }

    const dbApi = {
      async listMeta() {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(META_STORE, 'readonly');
          const req = tx.objectStore(META_STORE).getAll();
          tx.oncomplete = () => {
            const list = Array.isArray(req.result) ? req.result : [];
            list.sort((a, b) => (b.lastReadAt || b.createdAt || 0) - (a.lastReadAt || a.createdAt || 0));
            resolve(list);
          };
          tx.onerror = tx.onabort = () => reject(tx.error || req.error || new Error('读取书架失败'));
        });
      },
      async getBook(id) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(BOOK_STORE, 'readonly');
          const req = tx.objectStore(BOOK_STORE).get(id);
          tx.oncomplete = () => resolve(req.result || null);
          tx.onerror = tx.onabort = () => reject(tx.error || req.error || new Error('读取书籍失败'));
        });
      },
      async putBook(book) {
        const db = await openDb();
        const meta = metaFromBook(book);
        return new Promise((resolve, reject) => {
          const tx = db.transaction([BOOK_STORE, META_STORE], 'readwrite');
          tx.objectStore(BOOK_STORE).put(book);
          tx.objectStore(META_STORE).put(meta);
          tx.oncomplete = () => resolve(meta);
          tx.onerror = tx.onabort = () => reject(tx.error || new Error('保存书籍失败'));
        });
      },
      async updateProgress(id, progress) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(META_STORE, 'readwrite');
          const store = tx.objectStore(META_STORE);
          const getReq = store.get(id);
          getReq.onsuccess = () => {
            const cur = getReq.result;
            if (!cur) return;
            store.put({
              ...cur,
              lastReadAt: Date.now(),
              progress: {
                chapter: progress?.chapter || 0,
                paraIndex: progress?.paraIndex || 0,
                percent: Math.max(0, Math.min(100, Number(progress?.percent) || 0)),
              },
            });
          };
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => reject(tx.error || new Error('保存阅读进度失败'));
        });
      },
      async remove(id) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction([BOOK_STORE, META_STORE], 'readwrite');
          tx.objectStore(BOOK_STORE).delete(id);
          tx.objectStore(META_STORE).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => reject(tx.error || new Error('移除书籍失败'));
        });
      },
      async seedStarterBooks({ force = false } = {}) {
        try {
          if (!force && typeof localStorage !== 'undefined' && localStorage.getItem(STARTER_SEED_KEY)) {
            return false;
          }
          const existing = await dbApi.listMeta();
          const haveIds = new Set(existing.map((item) => item.id));
          let added = false;
          for (const book of STARTER_BOOKS) {
            if (force || !haveIds.has(book.id)) {
              await dbApi.putBook({ ...book });
              added = true;
            }
          }
          try { localStorage.setItem(STARTER_SEED_KEY, '1'); } catch (e) {}
          return added;
        } catch (err) {
          return false;
        }
      },
      async migrateBookHygiene() {
        try {
          const metas = await dbApi.listMeta();
          // 哪些书已经有用户批注：键名就是 `book:<id>`，只认「有至少一条划线」的，
          // 空对象 / 空字典都不算（可能只是历史残留壳子）。
          // readAnnotatedBookIds 返回 null = 读不出来 → 这次迁移整体放弃，等下次启动再试。
          // 宁可少清一次内嵌广告，也不能在「不知道用户划没划过」的情况下重排段落。
          const annotated = readAnnotatedBookIds();
          if (annotated === null) return false;
          let updated = false;
          for (const meta of metas) {
            // 自愈：已经净化过（版本达标）但带着批注、却没打 preserved 标记的书。
            // 这类书是修复前就被净化过的存量，本身暂时不会再被处理；但只要将来提升
            // BOOK_HYGIENE_VERSION，它就会再净化一次、批注随之漂移。提前补标记挡住。
            if ((Number(meta.hygieneVersion) || 0) >= BOOK_HYGIENE_VERSION) {
              if (!annotated.has(meta.id)) continue;
              const stale = await dbApi.getBook(meta.id);
              if (!stale || stale.coordinatesPreserved) continue;
              await dbApi.putBook({ ...stale, coordinatesPreserved: true });
              updated = true;
              continue;
            }
            const isTarget = Boolean(
              meta.catalogId
              || meta.category === 'magazine'
              || meta.category === 'classic'
              || meta.format === '外刊'
              || meta.format === '名著'
              || meta.format === 'epub'
            );
            if (!isTarget) continue;
            const full = await dbApi.getBook(meta.id);
            if (!full) continue;
            const mustPreserve = annotated.has(meta.id);
            const cleaned = sanitizeBook(full, { pureEnglish: true, preserveCoordinates: mustPreserve });
            const maxCh = Math.max(0, cleaned.chapters.length - 1);
            const prevProg = meta.progress || full.progress || { chapter: 0, paraIndex: 0, percent: 0 };
            const safeCh = Math.min(Math.max(0, prevProg.chapter || 0), maxCh);
            const maxPara = Math.max(0, (cleaned.chapters[safeCh]?.paragraphs?.length || 1) - 1);
            const safePara = safeCh === (prevProg.chapter || 0)
              ? Math.min(Math.max(0, prevProg.paraIndex || 0), maxPara)
              : 0;
            await dbApi.putBook({
              ...cleaned,
              lastReadAt: meta.lastReadAt || full.lastReadAt || full.createdAt || Date.now(),
              progress: {
                chapter: safeCh,
                paraIndex: safePara,
                percent: prevProg.percent || 0,
              },
            });
            updated = true;
          }
          return updated;
        } catch (err) {
          return false;
        }
      },
    };
    return dbApi;
  })();

  window.BookEngine = {
    MAX_BOOK_BYTES,
    BOOK_HYGIENE_VERSION,
    STARTER_BOOKS,
    decodeText,
    parseTxtBook,
    readZipEntries,
    extractHtmlChapter,
    sanitizeBook,
    readAnnotatedBookIds,
    parseEpubBook,
    parsePdfBook,
    buildStructuredBook,
    importBookFile,
    paginateChapter,
  };
  window.SparkReadBookDB = SparkReadBookDB;
})();
