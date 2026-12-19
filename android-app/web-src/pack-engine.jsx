/* SparkRead ExamPack Protocol v1: Open/Commercial Multi-Source Downloader, Adapters (Kaoyan / CET-4 / Custom Manifest), & IndexedDB Vault */
const { useState: useStatePK, useEffect: useEffectPK } = React;

const PACK_SCHEMA_VERSION = 1;
const PACK_DB_NAME = 'sparkread_packs_db';
const PACK_DB_STORE = 'packs';
const PACK_LS_FALLBACK = 'sparkread_installed_packs_v1';
const CUSTOM_SOURCES_KEY = 'sparkread_custom_sources_v1';
const CET6_SOURCE_KEY = 'sparkread_cet6_source_v1';

const BUILTIN_PACK_SOURCES = [
  {
    id: 'cet4_gongyining',
    name: '大学英语四级历年真题库 (2015–2026)',
    shortLabel: '英语四级',
    badgeText: '76 套 · 含听力',
    repo: 'gongyining0601/cet4',
    exams: ['cet4'],
    licenseName: '公开学习题库（自动清洗卷面与水印）',
    commercialNote: '收录 2015–2026 年四级历年真题（含选词填空、段落匹配、仔细阅读及在线听力音频）。下载入库前会自动净化卷面指令与多余注释。'
  },
  {
    id: 'cet6_official_api',
    name: '大学英语六级历年真题库 (2015–2026)',
    shortLabel: '英语六级',
    badgeText: '70 套 · 含听力',
    repo: 'gongyining0601/cet6-trainer',
    exams: ['cet6'],
    licenseName: '内置 18 套离线 + 历年全量在线扩展',
    commercialNote: '应用已内置 18 套六级基准卷；在此可按需补齐 2015–2026 年全量六级历年真题（支持在线原声音轨与云端校准覆盖）。'
  },
  {
    id: 'kaoyan_liziak',
    name: '考研英语一 / 英语二真题库 (1998–2025)',
    shortLabel: '考研英语',
    badgeText: '44 套 · 完形/阅读',
    repo: 'LIziak112/structured-kaoyan-english',
    exams: ['kaoyan1', 'kaoyan2'],
    licenseName: 'Layered License（分层开放题库 · 纯净入库）',
    commercialNote: '覆盖 1998–2025 年考研英语一与英语二真题（含完形填空、阅读 Part A 4 篇及 Part B 新题型）。入库时自动清除多余广告与非题目内容。'
  },
  {
    id: 'tem_market',
    name: '英语专业四级 / 八级真题库 (TEM-4 / TEM-8)',
    shortLabel: '专业英语',
    badgeText: '15 套 · 含听力',
    repo: 'assets/market-packs/tem',
    exams: ['tem4', 'tem8'],
    licenseName: '预清洗专业英语真题包（含原声听力与逐句听力稿）',
    commercialNote: '内置已清洗干净的专四（TEM-4）与专八（TEM-8）真题包，含 6 套完整原声听力（对话 10 题真题 + 讲座/听写逐句精听），已剔除卷面水印与广告。'
  },
  {
    id: 'ielts_salloway',
    name: '雅思 IELTS 听读真题库 (听力 + P1/P2/P3 阅读)',
    shortLabel: '雅思 IELTS',
    badgeText: '含听力 · 200+ 篇',
    repo: 'sallowayma-git/IELTS-practice · LuchoBazz',
    exams: ['ielts'],
    licenseName: '公开雅思真题听力 + 高中低频阅读精选题源',
    commercialNote: '整合 Band 8 原声模考与 10 套四节双语精听（含单选/地图配对判分 + 逐句听力稿），以及 P1/P2/P3 高频阅读真题（TFNG/选择/匹配）。'
  },
  {
    id: 'toefl_open',
    name: '托福 TOEFL 原声听力 & 学术阅读真题库',
    shortLabel: '托福 TOEFL',
    badgeText: '44 套 · 含听力',
    repo: 'Roti18/toefl-api · ZekkCode · TOEFL-QA',
    exams: ['toefl'],
    licenseName: '开源托福原声听力（60 题四选一 + 逐句同步）与学术阅读',
    commercialNote: '整合托福校园对话/讲座真题听力（带在线 MP3 与逐句听力稿）、Longman 短对话诊断，以及学术长篇阅读与 TPO 精读。'
  },
  {
    id: 'gaokao_bench',
    name: '高考英语历年真题库 (2010–2024 · 含原声听力)',
    shortLabel: '高考英语',
    badgeText: '32 套 · 含听力',
    repo: 'OpenLMLab/GAOKAO-Bench · hackler-chan',
    exams: ['gaokao'],
    licenseName: 'OpenLMLab GAOKAO-Bench + 2021–2024 高考真题原声听力',
    commercialNote: '收录 2021–2024 年高考新课标Ⅰ卷/全国乙卷原声听力（20 题 A/B/C 真题 + 逐句对话时间戳）及 2010–2022 全国卷阅读与完形。'
  },
  {
    id: 'custom_manifest',
    name: '本地导入 / 自定义标准源 (Manifest v1)',
    shortLabel: '导入与自定义',
    badgeText: 'PDF / JSON / API',
    repo: 'local & manifest v1',
    exams: ['cet4', 'cet6', 'kaoyan1', 'kaoyan2', 'tem4', 'tem8', 'ielts', 'toefl', 'gaokao'],
    licenseName: '本地导入与第三方扩展接口',
    commercialNote: '支持上传 PDF 试卷、导入本地 JSON 题包，或接入自定义 HTTPS Manifest v1 接口与官方发布压缩包。'
  }
];

const SparkReadPackDB = (() => {
  let ready;
  let quarantine = [];
  const transaction = (db, mode, action) => new Promise((resolve, reject) => {
    const tx = db.transaction(PACK_DB_STORE, mode);
    const req = action(tx.objectStore(PACK_DB_STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(tx.error || req.error || new Error('题包数据库不可用'));
  });
  const openDb = () => new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(PACK_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(PACK_DB_STORE)) req.result.createObjectStore(PACK_DB_STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(req.error || new Error('题包数据库不可用'));
  });
  const localRows = () => {
    try {
      const rows = JSON.parse(localStorage.getItem(PACK_LS_FALLBACK) || '[]');
      return Array.isArray(rows) ? rows : [];
    } catch (error) { return []; }
  };
  async function initialize() {
    quarantine = [];
    const native = window.AndroidApp?.listPacks ? window.AndroidApp : null;
    const migrate = !native || (location.port === '27182' && !native.loadKv('sparkread_pack_migration_v1'));
    let db;
    let previous = [];
    if (migrate) {
      previous = localRows();
      try { db = await openDb(); } catch (error) { /* Read the previous fallback when available. */ }
      if (db) previous = [...previous, ...await transaction(db, 'readonly', (store) => store.getAll())];
    }
    const nativeRows = native ? JSON.parse(native.listPacks()) : [];
    const items = new Map();
    for (const row of [...previous, ...nativeRows]) {
      try { items.set(row.id, validateExamPack(row, true)); }
      catch (error) { quarantine.push({ id: typeof row?.id === 'string' ? row.id : '', reason: error.message }); }
    }
    if (migrate && native) {
      let copied = true;
      const have = new Set(nativeRows.map((row) => row.id));
      for (const [id, pack] of items) {
        if (!have.has(id) && !native.putPack(id, JSON.stringify(pack))) copied = false;
      }
      if (copied && db) native.saveKv('sparkread_pack_migration_v1', 'true');
      if (db) db.close();
    } else if (db && localRows().length) {
      for (const pack of items.values()) await transaction(db, 'readwrite', (store) => store.put(pack));
      localStorage.removeItem(PACK_LS_FALLBACK);
    }
    return { items, native, db };
  }
  function open() {
    if (!ready) ready = initialize().catch((error) => { ready = null; throw error; });
    return ready;
  }
  return {
    async getAll() { return [...(await open()).items.values()]; },
    getQuarantine() { return quarantine.slice(); },
    async put(pack) {
      const { items, native, db } = await open();
      if (native) {
        if (!native.putPack(pack.id, JSON.stringify(pack))) throw new Error('设备未能保存题包');
      } else if (db) {
        await transaction(db, 'readwrite', (store) => store.put(pack));
      } else {
        localStorage.setItem(PACK_LS_FALLBACK, JSON.stringify([...items.values()].filter((item) => item.id !== pack.id).concat(pack)));
      }
      items.set(pack.id, pack);
    },
    async remove(id) {
      const { items, native, db } = await open();
      if (native) {
        if (!native.removePack(id)) throw new Error('设备未能卸载题包');
      } else if (db) {
        await transaction(db, 'readwrite', (store) => store.delete(id));
      } else {
        localStorage.setItem(PACK_LS_FALLBACK, JSON.stringify([...items.values()].filter((item) => item.id !== id)));
      }
      items.delete(id);
      quarantine = quarantine.filter((row) => row.id !== id);
    }
  };
})();

async function sparkFetch(url, options = {}, timeout = 25000) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (options.signal?.aborted) cancel();
  options.signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const limit = 12 * 1024 * 1024;
    const chunks = [];
    let size = 0;
    const reader = response.body?.getReader();
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          controller.abort();
          throw new Error('响应内容超过 12 MB');
        }
        chunks.push(value);
      }
    }
    const data = size ? new Blob(chunks) : null;
    return new Response(data, {
      status: response.status, statusText: response.statusText, headers: response.headers
    });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}

function httpsPackUrl(input, base) {
  const url = new URL(input, base);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('题源必须使用有效的 HTTPS 地址');
  return url;
}

async function smartPackFetch(url, opts = {}) {
  const targetUrl = httpsPackUrl(url).href;
  if (window.AndroidApp?.sessionToken) {
    return sparkFetch('/proxy-fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SparkRead-Session': window.AndroidApp.sessionToken() },
      body: JSON.stringify({ targetUrl, sourceId: opts.sourceId, requiresToken: Boolean(opts.requiresToken) }),
      signal: opts.signal
    });
  }
  const headers = opts.token ? { Authorization: 'Bearer ' + opts.token } : {};
  return sparkFetch(targetUrl, { headers, redirect: 'error', signal: opts.signal });
}

async function fetchTextWithMirrors(urls, opts = {}) {
  const list = Array.isArray(urls) ? urls.filter(Boolean) : [urls];
  let lastErr = new Error('网络请求失败');
  for (const url of list) {
    if (opts.signal?.aborted) throw new Error('请求已取消');
    try {
      const res = await smartPackFetch(url, opts);
      if (res.ok) return await res.text();
      lastErr = new Error('HTTP ' + res.status);
    } catch (error) { lastErr = error; }
  }
  throw lastErr;
}

function cleanMarkdownAnalysis(md) {
  return String(md || '')
    .replace(/^>\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\|[\s\S]*?\|/g, (row) => row.replace(/\|/g, ' ').trim())
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitParagraphBlocks(rawPassage) {
  if (Array.isArray(rawPassage)) {
    return rawPassage.map((p) => String(p || '').trim()).filter(Boolean);
  }
  return String(rawPassage || '')
    .split(/\n{2,}|\r?\n(?=[A-Z0-9“"'\(])/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function evidenceParagraph(analysis, paragraphCount) {
  const match = /第\s*([1-9]\d*|[一二三四五六七八九十])\s*段|paragraph\s+(\d+)/i.exec(String(analysis || ''));
  if (!match) return null;
  const token = match[1] || match[2];
  const index = Number(token) || '一二三四五六七八九十'.indexOf(token) + 1;
  return index >= 1 && index <= paragraphCount ? index : null;
}

function normalizeOptionsArray(optsObj) {
  if (Array.isArray(optsObj)) {
    return optsObj.map((o, i) => {
      if (o && typeof o === 'object' && o.key) return { key: String(o.key).trim(), text: String(o.text || '').trim() };
      const s = String(o || '').trim();
      const m = /^([A-Z])\s*[)）.\]:]\s*(.*)$/.exec(s);
      if (m) return { key: m[1], text: m[2].trim() };
      return { key: String.fromCharCode(65 + i), text: s };
    });
  }
  if (optsObj && typeof optsObj === 'object') {
    return Object.entries(optsObj).map(([k, v]) => ({ key: String(k).trim(), text: String(v || '').trim() }));
  }
  return [];
}

function githubRawMirrors(owner, repo, branch, relPath) {
  const clean = String(relPath || '').replace(/^\/+/, '');
  return [
    `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${clean}`,
    `https://gh-proxy.com/https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${clean}`
  ];
}

function extractBalancedJson(txt, anchorRegex) {
  const m = anchorRegex.exec(String(txt || ''));
  const startSearch = m ? m.index + m[0].length - 1 : 0;
  const sIdx = txt.indexOf('{', startSearch);
  if (sIdx < 0) throw new Error('无法定位 JSON 起始括号');
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = sIdx; i < txt.length; i += 1) {
    const ch = txt[i];
    if (inStr) {
      if (esc) { esc = false; }
      else if (ch === '\\') { esc = true; }
      else if (ch === '"') { inStr = false; }
    } else if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(txt.slice(sIdx, i + 1));
    }
  }
  throw new Error('JSON 括号未闭合');
}

const KAOYAN_CODES = [
  '2025-2', '2025-1', '2024-2', '2024-1', '2023-2', '2023-1', '2022-2', '2022-1',
  '2021-2', '2021-1', '2020-2', '2020-1', '2019-2', '2019-1', '2018-2', '2018-1',
  '2017-2', '2017-1', '2016-2', '2016-1', '2015-2', '2015-1', '2014-2', '2014-1',
  '2013-2', '2013-1', '2012-2', '2012-1', '2011-2', '2011-1', '2010-2', '2010-1',
  '2009', '2008', '2007', '2006', '2005', '2004', '2003', '2002', '2001', '2000', '1999', '1998'
];

/** 适配器 1：考研英语目录（内置精确年份索引 + 双线国内镜像，免调限流目录 API） */
async function fetchKaoyanCatalog() {
  return KAOYAN_CODES.map((code) => {
    const [year, sub] = code.split('-');
    const isEng2 = sub === '2';
    const examType = isEng2 ? 'kaoyan2' : 'kaoyan1';
    const examLabel = isEng2 ? '考研英语二' : '考研英语一';
    const title = Number(year) >= 2010
      ? `${year}年考研${isEng2 ? '英语（二）' : '英语（一）'}真题`
      : `${year}年考研英语真题`;
    const mirrorUrls = githubRawMirrors('LIziak112', 'structured-kaoyan-english', 'main', `data/${code}/${code}.json`);
    return {
      id: `${examType}-${code}`,
      sourceId: 'kaoyan_liziak',
      examType,
      examLabel,
      year,
      title,
      subtitle: '完形填空 20 题 + 阅读 Part A 4 篇 + Part B 新题型',
      sizeKB: 58,
      packUrl: mirrorUrls[0],
      mirrorUrls
    };
  });
}

/** 转换考研英语原始 JSON 为 SparkRead Paper Pack v1 */
function convertKaoyanJsonToPack(raw, entry, options = {}) {
  const commercialClean = Boolean(options.commercialClean);
  const year = String(raw.year || entry.year);
  const sections = [];

  const getAnalysis = (exp) => {
    if (commercialClean) {
      return '（商用纯净模式：仅加载可自由使用的试题结构与标准答案；错题后可点击由内置 AI 助教实时生成讲解）';
    }
    return cleanMarkdownAnalysis(exp) || '暂无解析，可交卷后由 AI 助教深入解析。';
  };

  (raw.sections || []).forEach((sec) => {
    const sTitle = sec.title || '';
    const groups = sec.groups || [];

    // 1. Section I Use of English (20 题四选一完形填空)
    if (/Use of English|Cloze/i.test(sTitle) && groups[0]) {
      const g = groups[0];
      const rawParas = splitParagraphBlocks(g.passage);
      const paragraphs = rawParas.map((p) => p.replace(/\{\{(\d+)\}\}/g, '[[BLANK:$1]]'));
      const questions = (g.questions || []).map((q) => {
        const blankTag = `[[BLANK:${q.number}]]`;
        const pIdx = paragraphs.findIndex((p) => p.includes(blankTag));
        return {
          id: `${entry.id}-uoe-q${q.number}`,
          number: Number(q.number),
          options: normalizeOptionsArray(q.options),
          answer: String(q.answer || '').trim(),
          evidencePara: pIdx >= 0 ? pIdx + 1 : 1,
          officialAnalysis: getAnalysis(q.explanation)
        };
      });
      if (paragraphs.length && questions.length) {
        sections.push({
          id: 'cloze_uoe',
          type: 'reading_cloze_mc',
          label: 'Section I 完形填空',
          title: 'Use of English（20题 · 四选一）',
          range: `Q${questions[0].number}–Q${questions[questions.length - 1].number}`,
          paragraphs,
          questions
        });
      }
      return;
    }

    // 2. Section II Reading Comprehension Part A (4 篇仔细阅读)
    if (/Part A/i.test(sTitle) && /Reading/i.test(sTitle)) {
      groups.forEach((g, gi) => {
        const paragraphs = splitParagraphBlocks(g.passage).map((p, idx) =>
          idx === 0 ? p.replace(/^Text\s*\d+\s*[:.\-—]?\s*/i, '') : p
        );
        const questions = (g.questions || []).map((q) => {
          const expTxt = String(q.explanation || '');
          const pm = /第\s*([1-9])\s*段|第一段|第二段|第三段|第四段|第五段|第六段|第七段/.exec(expTxt);
          const zhMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7 };
          const evPara = pm ? (pm[1] ? Number(pm[1]) : (zhMap[pm[0][1]] || 1)) : 1;
          return {
            id: `${entry.id}-pa${gi + 1}-q${q.number}`,
            number: Number(q.number),
            prompt: String(q.stem || '').trim(),
            options: normalizeOptionsArray(q.options),
            answer: String(q.answer || '').trim(),
            evidencePara: Math.min(paragraphs.length || 1, Math.max(1, evPara)),
            officialAnalysis: getAnalysis(q.explanation)
          };
        });
        if (paragraphs.length && questions.length) {
          sections.push({
            id: `reading_pa${gi + 1}`,
            type: 'reading_choice',
            label: `Part A 阅读 ${gi + 1}`,
            title: g.title || `Text ${gi + 1}`,
            range: `Q${questions[0].number}–Q${questions[questions.length - 1].number}`,
            paragraphs,
            questions
          });
        }
      });
      return;
    }

    // 3. Section II Part B (新题型：匹配 / 7选5 / 排序)
    if (/Part B/i.test(sTitle) && /Reading/i.test(sTitle) && groups[0]) {
      const g = groups[0];
      const optEntries = normalizeOptionsArray(g.options);
      const hasPassage = Boolean(g.passage && splitParagraphBlocks(g.passage).length > 0);
      const passageBlocks = hasPassage
        ? splitParagraphBlocks(g.passage).map((txt, idx) => ({
            label: `P${idx + 1}`,
            text: txt.replace(/\{\{(\d+)\}\}/g, '[ __$1__ ]')
          }))
        : [];
      const optBlocks = optEntries.map((o) => ({ label: o.key, text: o.text }));
      const paragraphs = [...passageBlocks, ...optBlocks];
      const matchChoices = optEntries.map((o) => o.key);
      if (!matchChoices.length) return;
      const questions = (g.questions || []).map((q) => ({
        id: `${entry.id}-pb-q${q.number}`,
        number: Number(q.number),
        prompt: String(q.stem || '').trim() || `请为第 ${q.number} 题选择最恰当的段落/标题选项 (${matchChoices.join('–')})`,
        answer: String(q.answer || '').trim(),
        evidencePara: String(q.answer || 'A').trim(),
        officialAnalysis: getAnalysis(q.explanation)
      }));
      if (paragraphs.length && questions.length) {
        sections.push({
          id: 'matching_pb',
          type: 'reading_matching',
          label: 'Part B 新题型',
          title: g.title || '新题型专项（段落匹配 / 排序 / 选句）',
          range: `Q${questions[0].number}–Q${questions[questions.length - 1].number}`,
          matchChoices,
          paragraphs,
          questions
        });
      }
    }
  });

  if (sections.length === 0) {
    throw new Error('该年份暂无可导入的完形/阅读题目结构');
  }

  return {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: entry.id,
    examType: entry.examType,
    examLabel: entry.examLabel,
    year,
    title: entry.title,
    sourceId: entry.sourceId,
    sourceTag: `${entry.examLabel} · ${commercialClean ? '商用合规第一层' : '开源全解析版'}`,
    licenseType: commercialClean ? 'Layer-1 Free (Commercial Clean)' : 'Layered License (CC BY-NC Explanations)',
    commercialClean,
    updatedAt: new Date().toISOString().slice(0, 10),
    readingPaper: {
      id: entry.id,
      examType: entry.examType,
      examLabel: entry.examLabel,
      year,
      title: entry.title,
      isCustomPack: true,
      sections
    },
    listeningPaper: null
  };
}

function extractJsAssignedJson(txt, markerRegex, endToken = '};(') {
  const m = markerRegex.exec(txt);
  const startSearch = m ? m.index + m[0].length - 1 : 0;
  const sIdx = txt.indexOf('{', startSearch);
  const eIdx = txt.lastIndexOf(endToken);
  if (sIdx < 0 || eIdx <= sIdx) throw new Error('无法解析 meta.js 目录结构');
  return JSON.parse(txt.slice(sIdx, eIdx + 1));
}

function buildGongyiningUrls(repo, relPath) {
  return [
    ...githubRawMirrors('gongyining0601', repo, 'main', relPath),
    `https://gongyining0601.github.io/${repo}/${relPath}`
  ];
}

/** 适配器 2 & 3：通用 CET-4 / CET-6 全量历年结构化库拉取 (2015–2026, gongyining0601) */
async function fetchGongyiningCatalog({
  repo,
  filePrefix,
  sourceId,
  examType,
  examLabel,
  idPrefix,
  includeListeningMeta = true, signal
}) {
  const metaTxt = await fetchTextWithMirrors(buildGongyiningUrls(repo, 'bank/meta.js'), { signal });
  const meta = extractJsAssignedJson(metaTxt, /var\s+M\s*=\s*\{/);

  let listeningMetaMap = {};
  if (includeListeningMeta) {
    try {
      const lmTxt = await fetchTextWithMirrors(buildGongyiningUrls(repo, 'bank/listeningMeta.js'), { signal });
      listeningMetaMap = extractJsAssignedJson(lmTxt, /var\s+M\s*=\s*\{/);
    } catch (e) {}
  }

  const order = meta.order || Object.keys(meta.papers || {});
  const items = [];
  order.forEach((pid) => {
    const info = (meta.papers || {})[pid] || {};
    const units = Array.isArray(info.units) ? info.units : null;
    if (includeListeningMeta && units && units.length === 0) {
      // 跳过仅含共用写作/翻译的重复空壳套卷，保留全量 70 套独立真题
      return;
    }
    const ym = pid.slice(0, 7).replace('-', '.');
    const lMetaRaw = listeningMetaMap[pid] || null;
    const hasListening = Boolean(units ? units.some((u) => u.type === 'listening') : false);
    const hasCloze = Boolean(units ? units.some((u) => u.type === 'cloze') : true);
    const subtitleParts = [];
    if (hasListening && lMetaRaw) subtitleParts.push('含听力 · 在线音频');
    else if (hasListening) subtitleParts.push('缺少音频元数据 · 本次仅导入阅读');
    if (hasCloze) subtitleParts.push('选词填空');
    subtitleParts.push('段落匹配', '仔细阅读');

    const packMirrors = buildGongyiningUrls(repo, `bank/${filePrefix}-${pid}.js`);
    items.push({
      id: `${idPrefix}-${pid}`,
      rawId: pid,
      sourceId,
      examType,
      examLabel,
      year: ym,
      title: `${info.source || `${ym} 真题`}${hasListening ? '' : '（阅读卷）'}`,
      subtitle: subtitleParts.join(' · '),
      isHistoricalGap: examType === 'cet6' && ym < '2023.12',
      hasListening: Boolean(hasListening && lMetaRaw),
      sizeKB: hasListening ? 115 : 75,
      packUrl: packMirrors[0],
      mirrorUrls: packMirrors,
      listeningMeta: lMetaRaw
    });
  });
  return items;
}

const fetchCet4Catalog = ({ signal } = {}) =>
  fetchGongyiningCatalog({
    repo: 'cet4',
    filePrefix: 'cet4',
    sourceId: 'cet4_gongyining',
    examType: 'cet4',
    examLabel: '英语四级 CET-4',
    idPrefix: 'cet4',
    signal
  });

const fetchCet6ArchiveCatalog = ({ signal } = {}) =>
  fetchGongyiningCatalog({
    repo: 'cet6-trainer',
    filePrefix: 'cet6',
    sourceId: 'cet6_official_api',
    examType: 'cet6',
    examLabel: '英语六级 CET-6',
    idPrefix: 'cet6',
    signal
  });

function resolveAudioMirrorUrls(rawSrc) {
  const m = String(rawSrc || '').match(/listening\.lazynote\.cn\/(cet[46])\/(\d+)\//i);
  if (!m) {
    try { return { audioUrl: httpsPackUrl(rawSrc).href, audioFallbackUrl: '' }; }
    catch (error) { return { audioUrl: '', audioFallbackUrl: '' }; }
  }
  return {
    audioUrl: `https://gongyining0601.github.io/cet-audio/${m[1].toLowerCase()}/${m[2]}.m4a`,
    audioFallbackUrl: `https://cdn.jsdelivr.net/gh/gongyining0601/cet-audio@v1.0/${m[1].toLowerCase()}/${m[2]}.m4a`
  };
}

function parseListeningEvidenceFromAnalysis(analysis) {
  const raw = String(analysis || '').trim();
  const locM = /【定位】([\s\S]*?)(?=\n【|$)/.exec(raw);
  const sigM = /【信号】([^\n]+)/.exec(raw);
  const ansM = /【答案】([^\n]+)/.exec(raw);
  const stripPromo = (t) => String(t || '').replace(/https?:\/\/\S*lazynote\S*/gi, '').replace(/关注.{0,8}公众号\S*/g, '').trim();
  let evEn = '';
  let evZh = '';
  if (locM) {
    const lines = locM[1].split(/\r?\n/).map((s) => stripPromo(s)).filter(Boolean);
    const enLines = lines.filter((l) => /[A-Za-z]{3,}/.test(l) && !/^[\u4e00-\u9fff]/.test(l));
    const zhLines = lines.filter((l) => /[\u4e00-\u9fff]{3,}/.test(l) && !/[A-Za-z]{6,}/.test(l));
    evEn = enLines.join(' ').replace(/\s+/g, ' ').trim();
    evZh = zhLines.join(' ').replace(/\s+/g, ' ').trim();
  }
  const reasonHint = stripPromo(sigM ? sigM[1] : (ansM ? ansM[1] : ''));
  return { evEn, evZh, reasonHint };
}

function buildListeningPaperFromGongyining(raw, entry, listeningQs, lMetaRaw, stripAnalysis) {
  if (!listeningQs.length) return null;
  const { audioUrl, audioFallbackUrl } = resolveAudioMirrorUrls(lMetaRaw?.src);
  if (!audioUrl) return null;

  const pieces = Array.isArray(lMetaRaw?.pieces) ? lMetaRaw.pieces : [];
  const isCet4 = entry.examType === 'cet4';
  const secDefs = isCet4
    ? [
        { id: 'secA', label: 'Section A', titlePrefix: '新闻报道', fallbackRange: [1, 7] },
        { id: 'secB', label: 'Section B', titlePrefix: '长对话', fallbackRange: [8, 15] },
        { id: 'secC', label: 'Section C', titlePrefix: '听力篇章', fallbackRange: [16, 25] }
      ]
    : [
        { id: 'secA', label: 'Section A', titlePrefix: '长对话', fallbackRange: [1, 8] },
        { id: 'secB', label: 'Section B', titlePrefix: '听力篇章', fallbackRange: [9, 15] },
        { id: 'secC', label: 'Section C', titlePrefix: '讲座 / 讲话', fallbackRange: [16, 25] }
      ];

  const sections = [];
  secDefs.forEach((def) => {
    const secPieces = pieces.filter((p) => String(p.label || '').toUpperCase().includes(def.label.toUpperCase()));
    let minQ = def.fallbackRange[0];
    let maxQ = def.fallbackRange[1];
    const parsedBounds = secPieces
      .map((p) => /(\d+)\s*[–-]\s*(\d+)\s*题/.exec(String(p.label || '')))
      .filter(Boolean)
      .map((m) => [Number(m[1]), Number(m[2])]);
    if (parsedBounds.length > 0) {
      minQ = Math.min(...parsedBounds.map((b) => b[0]));
      maxQ = Math.max(...parsedBounds.map((b) => b[1]));
    }
    const secQs = listeningQs
      .filter((q) => {
        const n = Number(q.qno);
        return n >= minQ && n <= maxQ;
      })
      .sort((a, b) => Number(a.qno) - Number(b.qno));
    if (!secQs.length || !secPieces.length) return;

    const clipStart = Math.max(0, Math.floor(secPieces[0].start - 1));
    const clipEnd = Math.ceil(secPieces[secPieces.length - 1].end + 1);
    if (!Number.isFinite(clipStart) || !Number.isFinite(clipEnd) || clipEnd <= clipStart) return;
    const durationSec = clipEnd - clipStart;

    const sentences = [];
    const qEvidenceMap = new Map();
    const parsedEvByQno = new Map();
    secQs.forEach((q) => parsedEvByQno.set(Number(q.qno), parseListeningEvidenceFromAnalysis(q.analysis)));

    secPieces.forEach((p, index) => {
      const bounds = /(\d+)\s*[–-]\s*(\d+)\s*题/.exec(String(p.label || ''));
      const start = Number(p.start);
      const end = Number(p.end);
      if (!Number.isFinite(start) || !(end > start)) return;
      const pQs = bounds
        ? secQs.filter((q) => Number(q.qno) >= Number(bounds[1]) && Number(q.qno) <= Number(bounds[2]))
        : [];
      const evQs = pQs.filter((q) => {
        const ev = parsedEvByQno.get(Number(q.qno));
        return Boolean(ev && ev.evEn && ev.evEn.length >= 8);
      });
      if (evQs.length > 0) {
        const span = Math.max(4, end - start);
        evQs.forEach((q, ei) => {
          const n = Number(q.qno);
          const ev = parsedEvByQno.get(n);
          const cid = `${entry.id}-${def.id}-q${n}-ev`;
          const sTime = Number((start + (span * ei) / evQs.length).toFixed(2));
          const eTime = Number((start + (span * (ei + 1)) / evQs.length).toFixed(2));
          sentences.push({
            id: cid,
            start: sTime,
            end: Math.max(sTime + 1, eTime),
            en: ev.evEn,
            zh: ev.evZh || `第 ${n} 题原声定位句`
          });
          qEvidenceMap.set(n, { id: cid, quote: ev.evEn });
        });
      } else {
        const cid = `${entry.id}-${def.id}-piece-${index}`;
        sentences.push({ id: cid, start, end, en: String(p.label || def.label), zh: '整段音频 · 点击跳转听原声' });
        pQs.forEach((q) => qEvidenceMap.set(Number(q.qno), { id: cid, quote: String(p.label || def.label) }));
      }
    });
    if (!sentences.length) return;
    sentences.sort((a, b) => a.start - b.start);

    const mappedQuestions = secQs.map((q) => {
      const n = Number(q.qno);
      const ev = parsedEvByQno.get(n) || { evEn: '', evZh: '', reasonHint: '' };
      const mappedEv = qEvidenceMap.get(n) || { id: sentences[0].id, quote: ev.evEn || sentences[0].en };
      const rawAnalysis = String(q.analysis || '').replace(/https?:\/\/\S*lazynote\S*/gi, '').trim();
      const optsObj = {};
      normalizeOptionsArray(q.options).forEach((o) => { optsObj[o.key] = o.text; });
      return {
        id: `${entry.id}-l-${n}`,
        number: n,
        stem: String(q.stem || '').trim(),
        options: optsObj,
        answer: String(q.answer || '').trim(),
        evidenceSentenceId: mappedEv.id,
        evidenceQuote: ev.evEn || mappedEv.quote || '',
        reasonHint: ev.reasonHint || '结合左侧音频定位句与题干关键词排查错因',
        officialAnalysis: stripAnalysis
          ? '（已隐藏第三方长题解；可查看左侧定位句或点击问问 AI 助教）'
          : rawAnalysis
      };
    });

    const firstQ = mappedQuestions[0].number;
    const lastQ = mappedQuestions[mappedQuestions.length - 1].number;
    sections.push({
      id: def.id,
      label: def.label,
      topic: `${def.titlePrefix} (Q${firstQ}–Q${lastQ})`,
      durationSec,
      clipStart,
      clipEnd,
      audioUrl,
      audioFallbackUrl,
      timingAccuracy: 'sentence',
      questions: mappedQuestions,
      sentences
    });
  });

  if (!sections.length) return null;
  return {
    id: entry.id,
    examType: entry.examType || 'cet6',
    examLabel: entry.examLabel || '英语六级 CET-6',
    year: entry.year,
    title: `${entry.year} ${entry.examType === 'cet4' ? '四级' : '六级'}真题 · ${raw.source || entry.rawId}`,
    isCustomPack: true,
    sections
  };
}

function convertGongyiningBankToPack(rawJsText, entry, options = {}) {
  const stripAnalysis = Boolean(options.commercialClean);
  const mPush = /window\.(?:CET4|CET6)_BANKS\.push\s*\(/.exec(rawJsText);
  if (!mPush) throw new Error('真题卷 JSON 格式解析失败');
  const startPos = mPush.index + mPush[0].length;
  const trimmed = rawJsText.trimEnd();
  const endPos = trimmed.endsWith(');') ? trimmed.length - 2 : (trimmed.endsWith(')') ? trimmed.length - 1 : trimmed.length);
  const raw = JSON.parse(rawJsText.slice(startPos, endPos));

  const getAnalysis = (txt) => (
    stripAnalysis
      ? '（已隐藏第三方题解文本；错题后可由 AI 助教根据题干与原文生成分析）'
      : String(txt || '').trim()
  );

  const qs = raw.questions || [];
  const readingSections = [];

  // 1. Banked Cloze (Q26-Q35)
  const clozeQs = qs.filter((q) => q.type === 'cloze');
  if (raw.clozePassage && clozeQs.length > 0) {
    const paragraphs = splitParagraphBlocks(
      String(raw.clozePassage).replace(/__(?:\((\d+)\)|(\d+))__/g, (tag, wrapped, plain) => '[[BLANK:' + (wrapped || plain) + ']]')
    );
    const wordBank = normalizeOptionsArray(clozeQs[0].options).map((o) => ({
      key: o.key,
      word: o.text
    }));
    const questions = clozeQs.map((q) => {
      const tag = `[[BLANK:${q.qno}]]`;
      const pIdx = paragraphs.findIndex((p) => p.includes(tag));
      return {
        id: `${entry.id}-q${q.qno}`,
        number: Number(q.qno),
        answer: String(q.answer || '').trim(),
        evidencePara: pIdx >= 0 ? pIdx + 1 : 1,
        officialAnalysis: getAnalysis(q.analysis)
      };
    });
    readingSections.push({
      id: 'banked',
      type: 'reading_banked',
      label: 'Section A 选词填空',
      title: '选词填空 (Q26–Q35)',
      range: '26–35 题',
      paragraphs,
      wordBank,
      questions
    });
  }

  // 2. Paragraph Matching (Q36-Q45)
  const matchQs = qs.filter((q) => q.type === 'match');
  if (Array.isArray(raw.matchParagraphs) && raw.matchParagraphs.length > 0 && matchQs.length > 0) {
    const paragraphs = raw.matchParagraphs.map((p) => ({ label: String(p.label), text: String(p.text || '') }));
    const questions = matchQs.map((q) => ({
      id: `${entry.id}-q${q.qno}`,
      number: Number(q.qno),
      prompt: String(q.stem || '').trim(),
      answer: String(q.answer || '').trim(),
      evidencePara: String(q.answer || 'A').trim(),
      officialAnalysis: getAnalysis(q.analysis)
    }));
    readingSections.push({
      id: 'matching',
      type: 'reading_matching',
      label: 'Section B 长篇阅读',
      title: raw.matchIntro || '段落信息匹配 (Q36–Q45)',
      range: '36–45 题',
      paragraphs,
      questions
    });
  }

  // 3. Careful Reading Passages 1 & 2 (Q46-Q50, Q51-Q55)
  const readingQs = qs.filter((q) => q.type === 'reading');
  const rp = raw.readingPassages || {};
  const groups = [
    { id: 'reading1', label: 'Section C 阅读一', title: '仔细阅读 · Passage One (Q46–Q50)', range: '46–50 题', items: readingQs.filter((q) => Number(q.qno) <= 50) },
    { id: 'reading2', label: 'Section C 阅读二', title: '仔细阅读 · Passage Two (Q51–Q55)', range: '51–55 题', items: readingQs.filter((q) => Number(q.qno) >= 51) }
  ];
  groups.forEach((grp) => {
    if (!grp.items.length) return;
    const rawPass = rp[String(grp.items[0].qno)] || '';
    const paragraphs = splitParagraphBlocks(rawPass);
    if (!paragraphs.length) return;
    const questions = grp.items.map((q) => ({
      id: `${entry.id}-q${q.qno}`,
      number: Number(q.qno),
      prompt: String(q.stem || '').trim(),
      options: normalizeOptionsArray(q.options),
      answer: String(q.answer || '').trim(),
      evidencePara: evidenceParagraph(q.analysis, paragraphs.length),
      officialAnalysis: getAnalysis(q.analysis)
    }));
    readingSections.push({
      id: grp.id,
      type: 'reading_choice',
      label: grp.label,
      title: grp.title,
      range: grp.range,
      paragraphs,
      questions
    });
  });

  // 4. Listening Paper (Q1-Q25 when present on CET-6 with listeningMeta audio stream)
  const listeningQs = qs.filter((q) => q.type === 'listening');
  const listeningPaper = buildListeningPaperFromGongyining(raw, entry, listeningQs, entry.listeningMeta, stripAnalysis);

  if (!readingSections.length && !listeningPaper) throw new Error('该试卷未包含可导入的题组');

  const isCet4 = entry.examType === 'cet4';
  const examLabel = isCet4 ? '英语四级 CET-4' : '英语六级 CET-6';
  const shortTitle = `${entry.year} ${isCet4 ? '四级' : '六级'}真题 · ${raw.source || entry.rawId}`;

  return {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: entry.id,
    examType: entry.examType || (isCet4 ? 'cet4' : 'cet6'),
    examLabel,
    year: entry.year,
    title: shortTitle,
    sourceId: entry.sourceId,
    sourceTag: isCet4 ? 'CET-4 全量结构化源' : 'CET-6 2015–2026 全量历年源',
    licenseType: 'Third-party Research Adapter',
    commercialClean: stripAnalysis,
    updatedAt: new Date().toISOString().slice(0, 10),
    readingPaper: readingSections.length
      ? {
          id: entry.id,
          examType: entry.examType || (isCet4 ? 'cet4' : 'cet6'),
          examLabel,
          year: entry.year,
          title: shortTitle,
          isCustomPack: true,
          sections: readingSections
        }
      : null,
    listeningPaper
  };
}

const convertCet4BankToPack = (rawJsText, entry, options = {}) =>
  convertGongyiningBankToPack(rawJsText, { ...entry, examType: 'cet4' }, options);

const convertCet6BankToPack = (rawJsText, entry, options = {}) =>
  convertGongyiningBankToPack(rawJsText, { ...entry, examType: 'cet6' }, options);

/** 适配器 4：专业英语（专四 TEM-4 / 专八 TEM-8 预清洗市场包） */
async function fetchTemCatalog(opts = {}) {
  const res = await fetch('assets/market-packs/tem/index.json', { signal: opts.signal });
  if (!res.ok) throw new Error('专四专八题库目录加载失败 HTTP ' + res.status);
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    ...row,
    sourceId: 'tem_market',
    packFile: 'assets/market-packs/tem/' + row.file
  }));
}

/** 适配器 5：雅思阅读题库 (sallowayma-git/IELTS-practice) */
const IELTS_OBJECTIVE_TYPES = new Set([
  'true-false-not-given', 'yes-no-not-given', 'multiple-choice',
  'heading-matching', 'matching-features', 'matching-information', 'matching-headings'
]);

async function fetchIeltsCatalog(opts = {}) {
  const listeningItems = [];
  try {
    const lRes = await fetch('assets/market-packs/ielts/index.json', { signal: opts.signal });
    if (lRes.ok) {
      const lRows = await lRes.json();
      (Array.isArray(lRows) ? lRows : []).forEach((row) => {
        listeningItems.push({
          ...row,
          sourceId: 'ielts_salloway',
          hasListening: true,
          packFile: 'assets/market-packs/ielts/' + row.file
        });
      });
    }
  } catch (e) {}

  let items = [];
  try {
    const txt = await fetchTextWithMirrors(
      githubRawMirrors('sallowayma-git', 'IELTS-practice', 'main', 'assets/generated/reading-exams/manifest.js'),
      { signal: opts.signal }
    );
    const manifest = extractBalancedJson(txt, /const\s+manifest\s*=\s*\{/);
    Object.values(manifest || {}).forEach((raw) => {
      if (!raw || !raw.examId) return;
      const types = Array.isArray(raw.questionTypes) ? raw.questionTypes : [];
      const hasObjective = types.some((t) => IELTS_OBJECTIVE_TYPES.has(t));
      if (!hasObjective) return;
      const rawTitle = String(raw.title || raw.examId)
        .replace(/【[^】]{1,8}】/g, '')
        .replace(/_/g, '? ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      const cat = String(raw.category || 'P1').toUpperCase();
      const freq = String(raw.frequency || '中频');
      const typeHints = [];
      if (types.includes('true-false-not-given') || types.includes('yes-no-not-given')) typeHints.push('判断 TFNG');
      if (types.includes('multiple-choice')) typeHints.push('选择');
      if (types.some((t) => t.includes('matching'))) typeHints.push('匹配');
      const mirrorUrls = githubRawMirrors(
        'sallowayma-git', 'IELTS-practice', 'main',
        `assets/generated/reading-exams/${String(raw.examId)}.js`
      );
      items.push({
        id: `ielts-${raw.examId}`,
        rawId: String(raw.examId),
        sourceId: 'ielts_salloway',
        examType: 'ielts',
        examLabel: '雅思 IELTS',
        category: cat,
        frequency: freq,
        year: String(raw.frequencyMonth || '2026').slice(0, 4),
        title: `${cat} · ${rawTitle}`,
        subtitle: `${freq} · ${typeHints.join(' · ') || '阅读精练'}`,
        sizeKB: 32,
        packUrl: mirrorUrls[0],
        mirrorUrls
      });
    });
    const freqRank = { 高频: 0, 次高频: 1, 中频: 2, 低频: 3 };
    items.sort((a, b) => (freqRank[a.frequency] ?? 4) - (freqRank[b.frequency] ?? 4) || a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
  } catch (e) {
    if (!listeningItems.length) throw e;
  }
  return [...listeningItems, ...items];
}

function cleanIeltsSnippet(txt) {
  return String(txt || '').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
}

function convertIeltsExamToPack(rawJsText, entry) {
  const obj = extractBalancedJson(rawJsText, /\.register\([^,]+,\s*\{/);
  const parser = new DOMParser();
  const blocksHtml = (obj?.passage?.blocks || []).map((b) => String(b?.html || '')).join('\n');
  const pDoc = parser.parseFromString(`<div>${blocksHtml}</div>`, 'text/html');

  // 先采集左侧正文里嵌入的段落标题匹配锚点（如 Paragraph A (Q1)）
  const dropzoneParaMap = new Map();
  pDoc.querySelectorAll('.paragraph-dropzone[data-question], .dropzone[data-question]').forEach((el) => {
    const qid = String(el.getAttribute('data-question') || '').trim();
    const para = String(el.getAttribute('data-paragraph') || '').trim();
    if (qid && para) dropzoneParaMap.set(qid, para);
    el.remove();
  });
  pDoc.querySelectorAll('script, style, button, input, .dropped-items').forEach((el) => el.remove());

  const titleNorm = cleanIeltsSnippet(obj?.meta?.title || '').toLowerCase();
  const rawParas = [];
  pDoc.querySelectorAll('p, li, blockquote').forEach((el) => {
    const t = cleanIeltsSnippet(el.textContent);
    if (!t || t.length < 18) return;
    if (/^you should spend about \d+ minutes/i.test(t)) return;
    if (/^reading passage\s*\d+/i.test(t)) return;
    if (titleNorm && titleNorm.startsWith(t.toLowerCase())) return;
    if (!rawParas.length || rawParas[rawParas.length - 1] !== t) rawParas.push(t);
  });
  if (!rawParas.length) {
    const fallbackText = cleanIeltsSnippet(pDoc.body?.textContent || '');
    if (fallbackText) rawParas.push(fallbackText);
  }
  if (!rawParas.length) throw new Error('该雅思文章正文解析为空');

  const answerKey = obj?.answerKey || {};
  const displayMap = obj?.questionDisplayMap || {};
  const usedNumbers = new Set();
  const seenQIds = new Set();
  let autoQNum = 1;
  const pickUniqueNum = (qid, rawLabel) => {
    const fromMap = Number(displayMap[qid]);
    const fromLabel = Number(String(rawLabel || '').match(/\d+/)?.[0]);
    const fromId = Number(String(qid || '').match(/\d+/)?.[0]);
    let cand = (Number.isInteger(fromMap) && fromMap > 0) ? fromMap
      : (Number.isInteger(fromLabel) && fromLabel > 0) ? fromLabel
        : (Number.isInteger(fromId) && fromId > 0) ? fromId : autoQNum;
    while (usedNumbers.has(cand)) cand += 1;
    usedNumbers.add(cand);
    if (cand >= autoQNum) autoQNum = cand + 1;
    return cand;
  };

  const sections = [];
  const groups = Array.isArray(obj?.questionGroups) ? obj.questionGroups : [];
  groups.forEach((grp, gi) => {
    const gHtml = String(grp?.bodyHtml || '');
    if (!gHtml) return;
    const gDoc = parser.parseFromString(`<div>${gHtml}</div>`, 'text/html');
    const kind = String(grp.kind || '').toLowerCase();
    const qIds = Array.isArray(grp.questionIds) ? grp.questionIds : [];
    const headerTitle = cleanIeltsSnippet(gDoc.querySelector('h4, h3')?.textContent || `题组 ${gi + 1}`);
    const outQs = [];

    if (kind === 'true_false_not_given' || kind === 'yes_no_not_given') {
      const isYN = kind === 'yes_no_not_given';
      const fixedOpts = isYN
        ? [{ key: 'Y', text: 'YES' }, { key: 'N', text: 'NO' }, { key: 'NG', text: 'NOT GIVEN' }]
        : [{ key: 'T', text: 'TRUE' }, { key: 'F', text: 'FALSE' }, { key: 'NG', text: 'NOT GIVEN' }];
      const normAns = (val) => {
        const up = String(val || '').trim().toUpperCase();
        if (up === 'NOT GIVEN' || up === 'NG') return 'NG';
        if (isYN) return (up === 'YES' || up === 'Y') ? 'Y' : (up === 'NO' || up === 'N') ? 'N' : '';
        return (up === 'TRUE' || up === 'T') ? 'T' : (up === 'FALSE' || up === 'F') ? 'F' : '';
      };
      const tfngPreferred = [...gDoc.querySelectorAll('.tfng-item')];
      const items = tfngPreferred.length ? tfngPreferred : [...gDoc.querySelectorAll('.question-item')];
      items.forEach((itemEl, idx) => {
        const qid = itemEl.querySelector('input[name]')?.getAttribute('name') || qIds[idx];
        if (!qid || seenQIds.has(qid)) return;
        const ans = normAns(answerKey[qid]);
        if (!ans) return;
        const pClone = itemEl.querySelector('p')?.cloneNode(true);
        if (!pClone) return;
        const strongNum = pClone.querySelector('strong')?.textContent;
        pClone.querySelectorAll('strong').forEach((st) => {
          if (/^\d{1,2}$/.test(st.textContent.trim())) st.remove();
        });
        const prompt = cleanIeltsSnippet(pClone.textContent).replace(/^\d{1,2}[\s.)]+/, '');
        if (!prompt) return;
        seenQIds.add(qid);
        const num = pickUniqueNum(qid, strongNum);
        outQs.push({
          id: `${entry.id}-${qid}`,
          number: num,
          prompt,
          options: fixedOpts,
          answer: ans,
          evidencePara: 1,
          officialAnalysis: ''
        });
      });
    } else if (kind === 'single_choice') {
      const items = [...gDoc.querySelectorAll('.question-item')];
      items.forEach((itemEl, idx) => {
        const firstRadio = itemEl.querySelector('input[type="radio"][name]');
        const qid = firstRadio?.getAttribute('name') || qIds[idx];
        if (!qid || seenQIds.has(qid)) return;
        const ans = String(answerKey[qid] || '').trim().toUpperCase();
        const opts = [];
        itemEl.querySelectorAll('label').forEach((lbl) => {
          const inp = lbl.querySelector('input[type="radio"]');
          const key = String(inp?.getAttribute('value') || '').trim().toUpperCase();
          if (!key) return;
          const clone = lbl.cloneNode(true);
          clone.querySelectorAll('input').forEach((x) => x.remove());
          let txt = cleanIeltsSnippet(clone.textContent);
          txt = txt.replace(new RegExp(`^${key}[\\s.)]+`, 'i'), '').trim();
          if (txt) opts.push({ key, text: txt });
        });
        const pEl = itemEl.querySelector('p');
        const pClone = pEl?.cloneNode(true);
        const strongNum = pClone?.querySelector('strong')?.textContent;
        pClone?.querySelectorAll('strong').forEach((st) => {
          if (/^\d{1,2}$/.test(st.textContent.trim())) st.remove();
        });
        const prompt = cleanIeltsSnippet(pClone?.textContent || '').replace(/^\d{1,2}[\s.)]+/, '');
        if (!prompt || opts.length < 2 || !opts.some((o) => o.key === ans)) return;
        seenQIds.add(qid);
        outQs.push({
          id: `${entry.id}-${qid}`,
          number: pickUniqueNum(qid, strongNum),
          prompt,
          options: opts,
          answer: ans,
          evidencePara: 1,
          officialAnalysis: ''
        });
      });
    } else if (kind === 'matching' || kind === 'summary_completion') {
      const poolOpts = [];
      gDoc.querySelectorAll('.headings-pool .drag-item, .options-pool .drag-item').forEach((el) => {
        const k = String(el.getAttribute('data-heading') || el.getAttribute('data-option') || '').trim();
        let t = cleanIeltsSnippet(el.textContent);
        if (!k || !t) return;
        t = t.replace(new RegExp(`^${k}[.\\s)]+`, 'i'), '').trim() || t;
        if (!poolOpts.some((o) => o.key === k)) poolOpts.push({ key: k, text: t });
      });
      if (poolOpts.length >= 2) {
        const validKeys = new Set(poolOpts.map((o) => o.key));
        const matchPreferred = [...gDoc.querySelectorAll('.match-question-item')];
        const matchItems = matchPreferred.length ? matchPreferred : [...gDoc.querySelectorAll('.question-item')];
        if (matchItems.length) {
          matchItems.forEach((mEl, idx) => {
            const qid = mEl.querySelector('[data-question]')?.getAttribute('data-question') || qIds[idx];
            if (!qid || seenQIds.has(qid)) return;
            const ans = String(answerKey[qid] || '').trim();
            if (!validKeys.has(ans)) return;
            const pEl = mEl.querySelector('p');
            const pClone = pEl?.cloneNode(true);
            const strongNum = pClone?.querySelector('strong')?.textContent;
            pClone?.querySelectorAll('strong').forEach((st) => {
              if (/^\d{1,2}$/.test(st.textContent.trim())) st.remove();
            });
            const prompt = cleanIeltsSnippet(pClone?.textContent || '').replace(/^\d{1,2}[\s.)]+/, '');
            if (!prompt) return;
            seenQIds.add(qid);
            outQs.push({
              id: `${entry.id}-${qid}`,
              number: pickUniqueNum(qid, strongNum),
              prompt,
              options: poolOpts,
              answer: ans,
              evidencePara: 1,
              officialAnalysis: ''
            });
          });
        } else if (gDoc.querySelectorAll('.summary-text [data-question]').length) {
          const sumClone = gDoc.querySelector('.summary-text').cloneNode(true);
          sumClone.querySelectorAll('[data-question]').forEach((sp) => {
            const qid = sp.getAttribute('data-question');
            sp.replaceWith(` [[SUMBLANK:${qid}]] `);
          });
          const fullSum = cleanIeltsSnippet(sumClone.textContent);
          qIds.forEach((qid) => {
            if (!qid || seenQIds.has(qid)) return;
            const ans = String(answerKey[qid] || '').trim();
            if (!validKeys.has(ans)) return;
            const tag = `[[SUMBLANK:${qid}]]`;
            const sents = fullSum.split(/(?<=[.!?])\s+/);
            const hit = sents.find((s) => s.includes(tag)) || fullSum;
            const prompt = hit.replace(/\[\[SUMBLANK:[^\]]+\]\]/g, '______').replace(/\s+/g, ' ').trim();
            seenQIds.add(qid);
            outQs.push({
              id: `${entry.id}-${qid}`,
              number: pickUniqueNum(qid, ''),
              prompt,
              options: poolOpts,
              answer: ans,
              evidencePara: 1,
              officialAnalysis: ''
            });
          });
        } else {
          // 标题匹配（题目编号挂在正文 .paragraph-dropzone[data-paragraph="A"] 上）
          qIds.forEach((qid) => {
            if (!qid || seenQIds.has(qid)) return;
            const paraLabel = dropzoneParaMap.get(qid);
            const ans = String(answerKey[qid] || '').trim();
            if (!paraLabel || !validKeys.has(ans)) return;
            seenQIds.add(qid);
            outQs.push({
              id: `${entry.id}-${qid}`,
              number: pickUniqueNum(qid, ''),
              prompt: `Choose the most suitable heading for Paragraph ${paraLabel}.`,
              options: poolOpts,
              answer: ans,
              evidencePara: 1,
              officialAnalysis: ''
            });
          });
        }
      }
    }

    if (outQs.length) {
      const kindLabel = kind.includes('true_false') ? '判断 TFNG'
        : (kind.includes('yes_no') ? '判断 YNNG' : (kind === 'single_choice' ? '选择题' : '匹配选择'));
      sections.push({
        id: `ielts-g${gi + 1}`,
        type: 'reading_choice',
        label: `${kindLabel} · ${headerTitle}`,
        title: cleanIeltsSnippet(obj?.meta?.title || entry.title),
        range: `${outQs[0].number}–${outQs[outQs.length - 1].number} 题`,
        paragraphs: rawParas,
        questions: outQs
      });
    }
  });

  if (!sections.length) {
    throw new Error('该篇仅含开放填空题，暂不支持客观题判分（请选择含判断/选择/匹配题型的篇目）');
  }

  return {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: entry.id,
    examType: 'ielts',
    examLabel: '雅思 IELTS',
    year: entry.year || '2026',
    title: entry.title,
    sourceId: 'ielts_salloway',
    sourceTag: '雅思阅读高频题库 · 已清洗',
    licenseType: 'Clean Open Study Pack',
    commercialClean: true,
    updatedAt: new Date().toISOString().slice(0, 10),
    readingPaper: {
      id: entry.id,
      examType: 'ielts',
      examLabel: '雅思 IELTS',
      year: entry.year || '2026',
      title: entry.title,
      isCustomPack: true,
      sections
    },
    listeningPaper: null
  };
}

/** 适配器 6：托福 TOEFL（学术阅读 + TPO 讲座/对话真题） */
const TOEFL_TPO_CATALOG = [
  { id: 'tpo-26-conv1', spec: 'dev/tpo_26-conversation_1:1,2,3,4', title: 'TPO 26 对话 1 · 校园打印与家教宣传' },
  { id: 'tpo-26-conv2', spec: 'dev/tpo_26-conversation_2:1,2,3,4,5', title: 'TPO 26 对话 2 · 学术咨询与课程安排' },
  { id: 'tpo-26-lec1', spec: 'dev/tpo_26-lecture_1:6,7,8,9,10', title: 'TPO 26 讲座 1 · 考古学与生态研究' },
  { id: 'tpo-26-lec2', spec: 'dev/tpo_26-lecture_2:12,13,14,15,16,17', title: 'TPO 26 讲座 2 · 自然科学专题' },
  { id: 'tpo-26-lec3', spec: 'dev/tpo_26-lecture_3:6,7,8,9,10,11', title: 'TPO 26 讲座 3 · 人文与历史演进' },
  { id: 'tpo-26-lec4', spec: 'dev/tpo_26-lecture_4:12,13,14,15,16', title: 'TPO 26 讲座 4 · 物理与地球科学' },
  { id: 'tpo-27-conv1', spec: 'dev/tpo_27-conversation_1:1,2,3,4', title: 'TPO 27 对话 1 · 校园科研与实验室' },
  { id: 'tpo-27-conv2', spec: 'dev/tpo_27-conversation_2:18,19,20,21,22', title: 'TPO 27 对话 2 · 图书馆与论文选题' },
  { id: 'tpo-27-lec1', spec: 'dev/tpo_27-lecture_1:6,7,8,9,10,11', title: 'TPO 27 讲座 1 · 地质与环境演化' },
  { id: 'tpo-27-lec2', spec: 'dev/tpo_27-lecture_2:12,13,14,15,16', title: 'TPO 27 讲座 2 · 戏剧与文学艺术' },
  { id: 'tpo-27-lec3', spec: 'dev/tpo_27-lecture_3:23,24,25,26,27,28', title: 'TPO 27 讲座 3 · 生物学专题解析' },
  { id: 'tpo-27-lec4', spec: 'dev/tpo_27-lecture_4:29,30,31,32,33', title: 'TPO 27 讲座 4 · 天文与行星探索' },
  { id: 'tpo-28-conv2', spec: 'dev/tpo_28-conversation_2:1,2,3,4', title: 'TPO 28 对话 2 · 导师办公室研讨' },
  { id: 'tpo-28-lec1', spec: 'dev/tpo_28-lecture_1:6,7,8,9,10,11', title: 'TPO 28 讲座 1 · 动物行为学研究' },
  { id: 'tpo-28-lec2', spec: 'dev/tpo_28-lecture_2:12,13,14,15,16,17', title: 'TPO 28 讲座 2 · 建筑设计与材料' },
  { id: 'tpo-28-lec3', spec: 'dev/tpo_28-lecture_3:6,7,8,9,10,11', title: 'TPO 28 讲座 3 · 海洋生态与气候' },
  { id: 'tpo-28-lec4', spec: 'dev/tpo_28-lecture_4:12,13,14,15,16,17', title: 'TPO 28 讲座 4 · 古代文明遗迹' },
  { id: 'tpo-29-conv1', spec: 'dev/tpo_29-conversation_1:1,2,3,4,5', title: 'TPO 29 对话 1 · 社团活动与策划' },
  { id: 'tpo-29-lec1', spec: 'dev/tpo_29-lecture_1:6,7,8,9,10,11', title: 'TPO 29 讲座 1 · 心理学认知实验' },
  { id: 'tpo-29-lec2', spec: 'dev/tpo_29-lecture_2:12,13,14,15,16', title: 'TPO 29 讲座 2 · 植物群落适应性' },
  { id: 'tpo-22-lec1', spec: 'test/tpo_22-lecture_1:6,7,8,9,10,11', title: 'TPO 22 讲座 1 · 社会学观察分析' },
  { id: 'tpo-22-lec2', spec: 'test/tpo_22-lecture_2:12,13,14,15,16,17', title: 'TPO 22 讲座 2 · 化学结构与性质' },
  { id: 'tpo-22-lec3', spec: 'test/tpo_22-lecture_3:23,24,25,26,27', title: 'TPO 22 讲座 3 · 美术史专题讨论' },
  { id: 'tpo-22-lec4', spec: 'test/tpo_22-lecture_4:29,30,31,32,33,34', title: 'TPO 22 讲座 4 · 地球科学理论' }
];

let _toeflRotiCache = null;
let _toeflZekkCache = null;

function prettifyToeflSentence(s) {
  let out = String(s || '')
    .replace(/\s+([,.;:!?'])/g, '$1')
    .replace(/\s+'\s*(s|t|m|re|ve|ll|d)\b/gi, "'$1")
    .replace(/\bi\b/g, 'I')
    .replace(/\bi'm\b/gi, "I'm")
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!out) return '';
  return out.charAt(0).toUpperCase() + out.slice(1);
}

async function fetchToeflCatalog(opts = {}) {
  const items = [];
  try {
    const lRes = await fetch('assets/market-packs/toefl/index.json', { signal: opts.signal });
    if (lRes.ok) {
      const lRows = await lRes.json();
      (Array.isArray(lRows) ? lRows : []).forEach((row) => {
        items.push({
          ...row,
          sourceId: 'toefl_open',
          toeflKind: 'listening',
          subKind: 'listening',
          hasListening: true,
          packFile: 'assets/market-packs/toefl/' + row.file
        });
      });
    }
  } catch (e) {}

  try {
    if (!_toeflRotiCache) {
      const txt = await fetchTextWithMirrors(githubRawMirrors('Roti18', 'toefl-api', 'main', 'data/soal.json'), { signal: opts.signal });
      _toeflRotiCache = JSON.parse(txt);
    }
    (_toeflRotiCache?.reading || []).forEach((p, idx) => {
      items.push({
        id: `toefl-acad-${idx + 1}`,
        sourceId: 'toefl_open',
        toeflKind: 'acad',
        subKind: 'reading',
        rawIndex: idx,
        examType: 'toefl',
        examLabel: '托福 TOEFL',
        year: '2026',
        title: `TOEFL 学术长篇 0${idx + 1} · ${p.passage_title || 'Academic Reading'}`,
        subtitle: `学术阅读长文 · ${p.questions?.length || 5} 道四选一真题`,
        sizeKB: 12
      });
    });
  } catch (e) {}

  try {
    if (!_toeflZekkCache) {
      const txt = await fetchTextWithMirrors(githubRawMirrors('ZekkCode', 'OnlineTest-TOEFL_DPW', 'main', 'src/data/reading.json'), { signal: opts.signal });
      _toeflZekkCache = JSON.parse(txt);
    }
    const qs = _toeflZekkCache?.questions || [];
    for (let i = 0; i < qs.length; i += 5) {
      const slice = qs.slice(i, i + 5);
      if (!slice.length) break;
      const setNo = Math.floor(i / 5) + 1;
      items.push({
        id: `toefl-drill-${String(setNo).padStart(2, '0')}`,
        sourceId: 'toefl_open',
        toeflKind: 'drill',
        subKind: 'reading',
        rawStart: i,
        rawCount: slice.length,
        examType: 'toefl',
        examLabel: '托福 TOEFL',
        year: '2025',
        title: `TOEFL 学术阅读精练集 第 ${setNo} 组`,
        subtitle: `包含 ${slice.length} 篇跨学科短文 + 逐题解析`,
        sizeKB: 14
      });
    }
  } catch (e) {}

  TOEFL_TPO_CATALOG.forEach((tpo) => {
    const qCount = tpo.spec.split(':')[1].split(',').length;
    items.push({
      id: `toefl-${tpo.id}`,
      sourceId: 'toefl_open',
      toeflKind: 'tpo',
      subKind: 'tpo',
      spec: tpo.spec,
      examType: 'toefl',
      examLabel: '托福 TOEFL',
      year: 'TPO',
      title: tpo.title,
      subtitle: `TPO 讲座/对话精读原文 + ${qCount} 道四选一题目`,
      sizeKB: 10
    });
  });

  if (!items.length) throw new Error('托福题库列表加载失败');
  return items;
}

async function downloadToeflPack(entry, opts = {}) {
  if (entry.toeflKind === 'listening' && entry.packFile) {
    const res = await fetch(entry.packFile, { signal: opts.signal });
    if (!res.ok) throw new Error('托福听力包读取失败 HTTP ' + res.status);
    return normalizeCustomPack(await res.json(), entry);
  }
  const sections = [];
  if (entry.toeflKind === 'acad') {
    if (!_toeflRotiCache) {
      const txt = await fetchTextWithMirrors(githubRawMirrors('Roti18', 'toefl-api', 'main', 'data/soal.json'), opts);
      _toeflRotiCache = JSON.parse(txt);
    }
    const p = _toeflRotiCache?.reading?.[entry.rawIndex];
    if (!p) throw new Error('未找到对应的托福学术文章');
    const paras = splitParagraphBlocks(p.passage_text);
    const questions = (p.questions || []).map((q, qi) => ({
      id: `${entry.id}-q${qi + 1}`,
      number: qi + 1,
      prompt: String(q.question || '').trim(),
      options: normalizeOptionsArray(q.options),
      answer: String(q.correct_answer || '').trim().toUpperCase(),
      evidencePara: 1,
      officialAnalysis: ''
    }));
    sections.push({
      id: 'toefl-acad-sec',
      type: 'reading_choice',
      label: '学术阅读',
      title: String(p.passage_title || entry.title),
      range: `1–${questions.length} 题`,
      paragraphs: paras,
      questions
    });
  } else if (entry.toeflKind === 'drill') {
    if (!_toeflZekkCache) {
      const txt = await fetchTextWithMirrors(githubRawMirrors('ZekkCode', 'OnlineTest-TOEFL_DPW', 'main', 'src/data/reading.json'), opts);
      _toeflZekkCache = JSON.parse(txt);
    }
    const slice = (_toeflZekkCache?.questions || []).slice(entry.rawStart, entry.rawStart + entry.rawCount);
    if (!slice.length) throw new Error('托福阅读组数据为空');
    const keys = ['A', 'B', 'C', 'D'];
    slice.forEach((item, idx) => {
      const ansIdx = Number(item.correct);
      const ansKey = keys[ansIdx] || 'A';
      sections.push({
        id: `toefl-drill-${idx + 1}`,
        type: 'reading_choice',
        label: `Passage ${idx + 1}`,
        title: `学术短文阅读 ${idx + 1}`,
        range: `Q${idx + 1}`,
        paragraphs: splitParagraphBlocks(item.passage),
        questions: [{
          id: `${entry.id}-q${idx + 1}`,
          number: idx + 1,
          prompt: String(item.question || '').trim(),
          options: (item.options || []).map((t, oi) => ({ key: keys[oi], text: String(t || '').trim() })),
          answer: ansKey,
          evidencePara: 1,
          officialAnalysis: (() => {
            if (opts.commercialClean) return '';
            const rawExp = String(item.explanation || '').trim();
            return /\b(?:Jawaban|karena|dari bacaan|teks tersebut|mengatakan)\b/i.test(rawExp) ? '' : rawExp;
          })()
        }]
      });
    });
  } else if (entry.toeflKind === 'tpo') {
    const [prefix, numsStr] = String(entry.spec || '').split(':');
    const nums = numsStr.split(',').filter(Boolean);
    const rawFiles = await Promise.all(
      nums.map((n) => fetchTextWithMirrors(githubRawMirrors('iamyuanchung', 'TOEFL-QA', 'master', `data/${prefix}_${n}`), opts))
    );
    const lines0 = rawFiles[0].split(/\r?\n/);
    const sents = [];
    lines0.forEach((ln) => {
      if (ln.startsWith('SENTENCE ')) {
        const ps = prettifyToeflSentence(ln.slice(9));
        if (ps) sents.push(ps);
      }
    });
    const paras = [];
    for (let i = 0; i < sents.length; i += 4) {
      paras.push(sents.slice(i, i + 4).join(' '));
    }
    const questions = rawFiles.map((rawTxt, qi) => {
      let stem = '';
      const rawOpts = [];
      let ansKey = '';
      rawTxt.split(/\r?\n/).forEach((ln) => {
        if (ln.startsWith('QUESTION ')) {
          stem = prettifyToeflSentence(ln.slice(9));
          if (stem && !/[?.!]$/.test(stem)) stem += '?';
        } else if (ln.startsWith('OPTION ')) {
          const mOpt = /^OPTION\s+(.+)\s+([01])$/.exec(ln.trim());
          if (mOpt) {
            const key = String.fromCharCode(65 + rawOpts.length);
            rawOpts.push({ key, text: prettifyToeflSentence(mOpt[1]) });
            if (mOpt[2] === '1') ansKey = key;
          }
        }
      });
      return {
        id: `${entry.id}-q${qi + 1}`,
        number: qi + 1,
        prompt: stem,
        options: rawOpts,
        answer: ansKey,
        evidencePara: 1,
        officialAnalysis: ''
      };
    }).filter((q) => q.prompt && q.options.length === 4 && q.answer);

    if (!paras.length || !questions.length) throw new Error('TPO 篇目解析为空');
    sections.push({
      id: 'toefl-tpo-sec',
      type: 'reading_choice',
      label: 'TPO 精读',
      title: entry.title,
      range: `1–${questions.length} 题`,
      paragraphs: paras,
      questions
    });
  }

  return {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: entry.id,
    examType: 'toefl',
    examLabel: '托福 TOEFL',
    year: entry.year || '2026',
    title: entry.title,
    sourceId: 'toefl_open',
    sourceTag: '托福开源精选库 · 已清洗',
    licenseType: 'Clean Open Study Pack',
    commercialClean: true,
    updatedAt: new Date().toISOString().slice(0, 10),
    readingPaper: {
      id: entry.id,
      examType: 'toefl',
      examLabel: '托福 TOEFL',
      year: entry.year || '2026',
      title: entry.title,
      isCustomPack: true,
      sections
    },
    listeningPaper: null
  };
}

/** 适配器 7：高考英语全国卷 (OpenLMLab/GAOKAO-Bench, 2010–2022) */
let _gaokaoReadingCache = null;
let _gaokaoClozeCache = null;

async function fetchGaokaoCatalog(opts = {}) {
  let localListening = [];
  try {
    const lRes = await fetch('assets/market-packs/gaokao/index.json', { signal: opts.signal });
    if (lRes.ok) {
      const lRows = await lRes.json();
      localListening = Array.isArray(lRows) ? lRows : [];
    }
  } catch (e) {}

  try {
    if (!_gaokaoReadingCache) {
      const rTxt = await fetchTextWithMirrors(
        githubRawMirrors('OpenLMLab', 'GAOKAO-Bench', 'main', 'Data/Objective_Questions/2010-2022_English_Reading_Comp.json'),
        { signal: opts.signal }
      );
      _gaokaoReadingCache = JSON.parse(rTxt)?.example || [];
    }
    if (!_gaokaoClozeCache) {
      try {
        const cTxt = await fetchTextWithMirrors(
          githubRawMirrors('OpenLMLab', 'GAOKAO-Bench', 'main', 'Data/Objective_Questions/2010-2022_English_Fill_in_Blanks.json'),
          { signal: opts.signal }
        );
        _gaokaoClozeCache = JSON.parse(cTxt)?.example || [];
      } catch (e) { _gaokaoClozeCache = []; }
    }
  } catch (e) {
    _gaokaoReadingCache = _gaokaoReadingCache || [];
    _gaokaoClozeCache = _gaokaoClozeCache || [];
  }

  const byPaper = new Map();
  const normCat = (cat) => String(cat || '全国卷').replace(/[（）()]/g, '').trim() || '全国卷';
  const ensureGroup = (year, cat) => {
    const cleanCat = normCat(cat);
    const key = `${year}-${cleanCat}`;
    if (!byPaper.has(key)) {
      byPaper.set(key, { year: String(year), category: cleanCat, readings: [], clozes: [] });
    }
    return byPaper.get(key);
  };
  _gaokaoReadingCache.forEach((ex) => {
    if (ex?.year && ex?.question && Array.isArray(ex?.answer)) ensureGroup(ex.year, ex.category).readings.push(ex);
  });
  _gaokaoClozeCache.forEach((ex) => {
    if (ex?.year && ex?.question && Array.isArray(ex?.answer)) ensureGroup(ex.year, ex.category).clozes.push(ex);
  });

  const usedListenIds = new Set();
  const entries = [];
  [...byPaper.values()].forEach((grp, idx) => {
    const slug = `${grp.year}-${idx}`;
    const rQs = grp.readings.reduce((s, r) => s + (r.answer?.length || 0), 0);
    const cQs = grp.clozes.reduce((s, c) => s + (c.answer?.length || 0), 0);
    const parts = [];
    const matchedL = localListening.find((row) =>
      row.mergeYear && String(row.mergeYear) === grp.year && (!row.mergeKeyword || grp.category.includes(row.mergeKeyword))
    );
    if (matchedL) {
      usedListenIds.add(matchedL.id);
      parts.push('原声听力 20 题');
    }
    if (grp.readings.length) parts.push(`阅读 ${grp.readings.length} 篇 (${rQs} 题)`);
    if (grp.clozes.length) parts.push(`完形 (${cQs} 题)`);
    entries.push({
      id: `gaokao-${slug}`,
      sourceId: 'gaokao_bench',
      examType: 'gaokao',
      examLabel: '高考英语',
      year: grp.year,
      hasListening: Boolean(matchedL),
      listeningPackFile: matchedL ? ('assets/market-packs/gaokao/' + matchedL.file) : null,
      title: `${grp.year}年高考英语 · ${grp.category}`,
      subtitle: `${parts.join(' + ')} · ${matchedL ? '听读全真套卷' : 'GAOKAO-Bench'}`,
      sizeKB: matchedL ? 28 : 18,
      _gaokaoGroup: grp
    });
  });

  // Standalone Gaokao listening packs (e.g. 2024 新课标Ⅰ卷, 2023 全国乙卷, or unmatched local rows)
  const standaloneListening = [];
  localListening.forEach((row) => {
    if (usedListenIds.has(row.id)) return;
    standaloneListening.push({
      ...row,
      sourceId: 'gaokao_bench',
      hasListening: true,
      gaokaoListeningOnly: true,
      packFile: 'assets/market-packs/gaokao/' + row.file
    });
  });

  entries.sort((a, b) => (b.hasListening ? 1 : 0) - (a.hasListening ? 1 : 0) || Number(b.year) - Number(a.year) || a.title.localeCompare(b.title));
  const combined = [...standaloneListening, ...entries];
  if (!combined.length) throw new Error('高考英语题库列表加载失败');
  return combined;
}

function parseGaokaoOptionsLine(block, expectedKeys = ['A', 'B', 'C', 'D']) {
  const hits = [...block.matchAll(/(?:^|\s)([A-D])\s*[.．、]\s*/g)];
  const ordered = [];
  for (const h of hits) {
    if (h[1] === expectedKeys[ordered.length]) ordered.push(h);
    else if (h[1] === 'A' && !ordered.length) ordered.push(h);
  }
  if (ordered.length !== 4) return null;
  const stem = block.slice(0, ordered[0].index).replace(/\s+/g, ' ').trim();
  const options = ordered.map((m, idx) => {
    const start = m.index + m[0].length;
    const end = idx + 1 < 4 ? ordered[idx + 1].index : block.length;
    return { key: expectedKeys[idx], text: block.slice(start, end).replace(/\s+/g, ' ').trim() };
  });
  if (options.some((o) => !o.text)) return null;
  return { stem, options };
}

async function convertGaokaoPaperToPack(entry, opts = {}) {
  if (entry.gaokaoListeningOnly && entry.packFile) {
    const res = await fetch(entry.packFile, { signal: opts.signal });
    if (!res.ok) throw new Error('高考听力包读取失败 HTTP ' + res.status);
    return normalizeCustomPack(await res.json(), entry);
  }
  const grp = entry._gaokaoGroup;
  if (!grp) throw new Error('未找到高考真题卷数据');
  const sections = [];
  const usedNums = new Set();
  const nextUniqueNum = (cand, fallbackStart) => {
    let n = Number.isInteger(cand) && cand > 0 ? cand : fallbackStart;
    while (usedNums.has(n)) n += 1;
    usedNums.add(n);
    return n;
  };

  grp.readings.forEach((item, ri) => {
    const raw = String(item.question || '').replace(/\r\n/g, '\n');
    const qBlockMatch = /\n\s*(\d{1,2})\s*[.．]\s+[\s\S]{5,240}?\n\s*A\s*[.．]/.exec(raw);
    if (!qBlockMatch) return;
    const passageRaw = raw.slice(0, qBlockMatch.index).trim();
    const qsRaw = '\n' + raw.slice(qBlockMatch.index).trim();
    const paras = passageRaw
      .split(/\n+/)
      .map((p) => p.replace(/^[A-D]\s*$/, '').replace(/\s+/g, ' ').trim())
      .filter((p) => p.length > 2);
    const qMatches = [...qsRaw.matchAll(/(?:^|\n)\s*(\d{1,2})\s*[.．]\s*/g)];
    const parsedQs = [];
    for (let i = 0; i < qMatches.length; i += 1) {
      const num = Number(qMatches[i][1]);
      const start = qMatches[i].index + qMatches[i][0].length;
      const end = i + 1 < qMatches.length ? qMatches[i + 1].index : qsRaw.length;
      const parsed = parseGaokaoOptionsLine(qsRaw.slice(start, end));
      if (parsed && parsed.stem) parsedQs.push({ rawNum: num, ...parsed });
    }
    const ansList = item.answer || [];
    if (!parsedQs.length || parsedQs.length !== ansList.length || !paras.length) return;
    const outQs = parsedQs.map((q, qi) => {
      const n = nextUniqueNum(q.rawNum, 21 + ri * 5 + qi);
      return {
        id: `${entry.id}-r${ri + 1}-q${n}`,
        number: n,
        prompt: q.stem,
        options: q.options,
        answer: String(ansList[qi] || '').trim().toUpperCase(),
        evidencePara: 1,
        officialAnalysis: ''
      };
    });
    sections.push({
      id: `gaokao-r${ri + 1}`,
      type: 'reading_choice',
      label: `阅读 ${String.fromCharCode(65 + ri)} 篇`,
      title: `阅读理解 Passage ${String.fromCharCode(65 + ri)} (${outQs[0].number}–${outQs[outQs.length - 1].number})`,
      range: `${outQs[0].number}–${outQs[outQs.length - 1].number} 题`,
      paragraphs: paras,
      questions: outQs
    });
  });

  grp.clozes.forEach((item, ci) => {
    const raw = String(item.question || '').replace(/\r\n/g, '\n');
    const optStart = /\n\s*(\d{1,2})\s*[.．]\s*A\s*[.．]/.exec(raw);
    if (!optStart) return;
    const passageRaw = raw.slice(0, optStart.index)
      .replace(/_{2,}\s*(\d{1,3})\s*_{2,}/g, '[[BLANK:$1]]')
      .trim();
    const paras = splitParagraphBlocks(passageRaw).filter((p) => !/^阅读下面短文/.test(p));
    const optRaw = '\n' + raw.slice(optStart.index).trim();
    const qMatches = [...optRaw.matchAll(/(?:^|\n)\s*(\d{1,2})\s*[.．]\s*/g)];
    const parsedQs = [];
    for (let i = 0; i < qMatches.length; i += 1) {
      const num = Number(qMatches[i][1]);
      const start = qMatches[i].index + qMatches[i][0].length;
      const end = i + 1 < qMatches.length ? qMatches[i + 1].index : optRaw.length;
      const parsed = parseGaokaoOptionsLine(optRaw.slice(start, end));
      if (parsed) parsedQs.push({ rawNum: num, ...parsed });
    }
    const ansList = item.answer || [];
    if (!parsedQs.length || parsedQs.length !== ansList.length || !paras.length) return;
    // Check that all [[BLANK:rawNum]] appear once; re-number to globally unique numbers if needed
    const outQs = [];
    const mappedParas = paras.slice();
    let ok = true;
    parsedQs.forEach((q, qi) => {
      const origTag = `[[BLANK:${q.rawNum}]]`;
      const hitCnt = mappedParas.reduce((s, p) => s + p.split(origTag).length - 1, 0);
      if (hitCnt !== 1) { ok = false; return; }
      const n = nextUniqueNum(q.rawNum, 41 + qi);
      if (n !== q.rawNum) {
        for (let pi = 0; pi < mappedParas.length; pi += 1) {
          mappedParas[pi] = mappedParas[pi].replace(origTag, `[[BLANK:${n}]]`);
        }
      }
      outQs.push({
        id: `${entry.id}-c${ci + 1}-q${n}`,
        number: n,
        options: q.options,
        answer: String(ansList[qi] || '').trim().toUpperCase(),
        evidencePara: 1,
        officialAnalysis: ''
      });
    });
    if (!ok || !outQs.length) return;
    sections.push({
      id: `gaokao-cloze${ci + 1}`,
      type: 'reading_cloze_mc',
      label: '完形填空',
      title: `完形填空 (${outQs[0].number}–${outQs[outQs.length - 1].number})`,
      range: `${outQs[0].number}–${outQs[outQs.length - 1].number} 题`,
      paragraphs: mappedParas,
      questions: outQs
    });
  });

  let listeningPaper = null;
  if (entry.listeningPackFile) {
    const lRes = await fetch(entry.listeningPackFile, { signal: opts.signal });
    if (lRes.ok) {
      const lPack = await lRes.json();
      if (lPack?.listeningPaper) {
        listeningPaper = { ...lPack.listeningPaper, id: entry.id, year: entry.year, title: entry.title };
      }
    }
  }

  if (!sections.length && !listeningPaper) throw new Error('该年份高考英语卷暂无可解析的客观题');
  return {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: entry.id,
    examType: 'gaokao',
    examLabel: '高考英语',
    year: entry.year,
    title: entry.title,
    sourceId: 'gaokao_bench',
    sourceTag: listeningPaper ? '高考听读全真卷 · 已清洗' : '高考英语开源题库 · 已清洗',
    licenseType: 'GAOKAO-Bench Apache-2.0',
    commercialClean: true,
    updatedAt: new Date().toISOString().slice(0, 10),
    readingPaper: sections.length ? {
      id: entry.id,
      examType: 'gaokao',
      examLabel: '高考英语',
      year: entry.year,
      title: entry.title,
      isCustomPack: true,
      sections
    } : null,
    listeningPaper
  };
}

function getSourceStorageKey(sourceId) {
  if (sourceId === 'cet6_official_api') return CET6_SOURCE_KEY;
  if (sourceId === 'custom_manifest') return CUSTOM_SOURCES_KEY;
  return null;
}

const browserSourceTokens = new Map();

function readSourceConfig(sourceId) {
  const key = getSourceStorageKey(sourceId);
  if (!key) return { url: '', token: '', savedToken: false };
  const cfg = loadJsonKey(key, {});
  const url = String(cfg?.url || '');
  if (cfg?.token) {
    try { writeSourceConfig(sourceId, url, String(cfg.token)); }
    catch (error) { writeKvRaw(key, JSON.stringify({ url }), false); }
  }
  return { url, token: '', savedToken: hasSourceToken(sourceId, url) };
}

function hasSourceToken(sourceId, url) {
  if (!url) return false;
  if (window.AndroidApp?.hasSecret) return window.AndroidApp.hasSecret(sourceId, url);
  try { return browserSourceTokens.get(sourceId)?.origin === httpsPackUrl(url).origin; }
  catch (error) { return false; }
}

function writeSourceConfig(sourceId, url, token = '') {
  const key = getSourceStorageKey(sourceId);
  if (!key) return;
  if (token.trim()) {
    const origin = httpsPackUrl(url).origin;
    if (window.AndroidApp?.storeSecret) {
      if (!window.AndroidApp.storeSecret(sourceId, url, token.trim())) throw new Error('系统未能保存题源凭据');
    } else {
      browserSourceTokens.set(sourceId, { origin, token: token.trim() });
    }
  }
  writeKvRaw(key, JSON.stringify({ url: String(url || '') }), false);
}

async function fetchCustomManifestCatalog(manifestUrl, bearerToken = '', opts = {}) {
  const sourceId = opts.sourceId || 'custom_manifest';
  const url = httpsPackUrl(String(manifestUrl || '').trim());
  if (bearerToken) writeSourceConfig(sourceId, url.href, bearerToken);
  const requiresToken = hasSourceToken(sourceId, url.href);
  const auth = requiresToken ? { sourceId, requiresToken, token: browserSourceTokens.get(sourceId)?.token } : {};
  const res = await smartPackFetch(url.href, { ...auth, signal: opts.signal });
  if (!res.ok) throw new Error('接口响应异常 HTTP ' + res.status);
  const data = await res.json();
  if (data?.schemaVersion != null && data.schemaVersion !== PACK_SCHEMA_VERSION) throw new Error('清单版本不受支持');
  if (data?.authRequired && !requiresToken) throw new Error('该题源需要 Bearer Token');
  const rawList = Array.isArray(data?.papers) ? data.papers : (Array.isArray(data) ? data : []);
  const seen = new Set();
  const entries = [];
  const builtInIds = sourceId === 'cet6_official_api' ? getBuiltInCet6IdSet() : null;
  for (const item of rawList) {
    if (!item || typeof item.id !== 'string' || !item.id.trim() || item.id.length > 90 || seen.has(item.id)) {
      throw new Error('清单包含缺失或重复的试卷 ID');
    }
    seen.add(item.id);
    const ex = item.examType || opts.examType || 'cet6';
    if (opts.examType && ex !== opts.examType) continue;
    const labels = {
      cet6: '英语六级 CET-6', cet4: '英语四级 CET-4',
      kaoyan1: '考研英语一', kaoyan2: '考研英语二',
      tem4: '专业四级 TEM-4', tem8: '专业八级 TEM-8',
      ielts: '雅思 IELTS', toefl: '托福 TOEFL', gaokao: '高考英语'
    };
    if (!Object.prototype.hasOwnProperty.call(labels, ex)) throw new Error('清单考种无效');
    const packUrl = item.packUrl ? httpsPackUrl(item.packUrl, url).href : null;
    if (!packUrl && !item.pack) throw new Error('试卷缺少题包地址或内联内容');
    if (item.sha256 && !/^[a-fA-F0-9]{64}$/.test(item.sha256)) throw new Error('清单的 SHA-256 格式无效');
    if (item.sha256 && item.pack) throw new Error('带 SHA-256 的题包必须提供独立文件');
    const sameOrigin = Boolean(packUrl && new URL(packUrl).origin === url.origin);
    const isOverride = sourceId === 'cet6_official_api' && ex === 'cet6' && builtInIds.has(item.id);
    const storageId = isOverride ? item.id : [sourceId, url.origin, item.id].join('|');
    entries.push({
      id: item.id, storageId, sourceId, examType: ex, examLabel: String(item.examLabel || labels[ex]),
      year: String(item.year || ''), title: String(item.title || item.id),
      subtitle: String(item.subtitle || data.providerName || '自定义标准扩展源'),
      sizeKB: Number(item.sizeKB || 90), packUrl, inlinePack: item.pack || null,
      sha256: item.sha256 || '', sameOrigin, requiresToken: Boolean(sameOrigin && requiresToken)
    });
  }
  if (!entries.length) throw new Error('清单中没有可用试卷');
  return entries;
}

function validateExamPack(pack, legacy = false) {
  const text = (value) => typeof value === 'string' && value.trim().length > 0;
  const bad = (message) => { throw new Error(message); };
  if (!pack || !text(pack.id) || pack.id.length > 200 || pack.schemaVersion !== PACK_SCHEMA_VERSION) bad('题包 ID 或协议版本无效');
  if (!pack.readingPaper && !pack.listeningPaper) bad('该题包没有阅读或听力');
  const sectionIds = new Set();
  const questionIds = new Set();
  const result = { ...pack };
  for (const domain of ['reading', 'listening']) {
    const key = domain + 'Paper';
    const paper = pack[key];
    if (!paper) continue;
    if (!Array.isArray(paper.sections) || !paper.sections.length) bad('题包缺少题组');
    const sections = paper.sections.map((row) => {
      const section = { ...row };
      delete section.usesBaselineState;
      if (!text(section.id) || sectionIds.has(section.id)) bad('题组编号无效或重复');
      sectionIds.add(section.id);
      const isListenOnly = domain === 'listening' && Boolean(section.listenOnly);
      if (!isListenOnly && (!Array.isArray(section.questions) || !section.questions.length)) bad('题组没有题目');
      if (isListenOnly) section.questions = Array.isArray(section.questions) ? section.questions : [];
      section.label = text(section.label) ? section.label : section.id;
      section.title = text(section.title) ? section.title : section.label;
      const numbers = new Set();
      if (domain === 'reading') {
        if (!['reading_banked', 'reading_matching', 'reading_choice', 'reading_cloze_mc'].includes(section.type)) bad('阅读题组类型无效');
        const hasFigures = Array.isArray(section.figures) && section.figures.length > 0;
        if (!Array.isArray(section.paragraphs) || (!section.paragraphs.length && !hasFigures)) bad('阅读缺少原文');
        if (hasFigures && (!section.figures.every((fig) => text(fig?.src)
          && /^data:image\/(?:png|jpeg|webp);base64,/.test(fig.src))) ) bad('题图格式无效');
        if (section.type === 'reading_matching') {
          if (!section.paragraphs.every((para) => text(para?.label) && text(para?.text))) bad('匹配段落格式无效');
          if (section.matchChoices != null && (!Array.isArray(section.matchChoices) || !section.matchChoices.length || !section.matchChoices.every(text))) bad('匹配题缺少选项');
        } else if (!section.paragraphs.every(text)) bad('阅读段落格式无效');
        if (section.type === 'reading_banked' && (!Array.isArray(section.wordBank) || !section.wordBank.length || !section.wordBank.every((w) => text(w?.key) && text(w?.word)))) bad('选词缺少词库');
      } else {
        if (!Array.isArray(section.sentences)) bad('听力稿格式无效');
        const cueIds = new Set();
        section.sentences = section.sentences.map((cue) => {
          const untimed = section.timingAccuracy === 'untimed' && cue.start === null && cue.end === null;
          const timed = Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.start >= 0 && cue.end > cue.start;
          if (!text(cue?.id) || cueIds.has(cue.id) || (!untimed && !timed) || !text(cue.en)) bad('音频时间或听力稿有误');
          cueIds.add(cue.id);
          return { ...cue, zh: typeof cue.zh === 'string' ? cue.zh : '' };
        }).sort((a, b) => a.start - b.start);
        for (const name of ['audioUrl', 'audioFallbackUrl']) {
          const value = section[name];
          if (value && !(typeof value === 'string' && /^(?:assets\/audio\/[a-zA-Z0-9_.-]+\.(?:mp3|m4a)|imports\/cet-practice\/[a-zA-Z0-9_-]+\.(?:mp3|m4a)|imports\/pdf\/[a-zA-Z0-9_.-]+\.(?:mp3|m4a|wav|ogg|aac|flac)|web-audio\/[a-zA-Z0-9_.-]+\.(?:mp3|m4a|wav|ogg|aac|flac))$/.test(value) && !value.includes('..'))) httpsPackUrl(value);
        }
        // PDF 导入允许先入库、音频后补：题目与答案照常可用，播放区提示未上传音频
        if (!section.audioUrl && !(pack.sourceId === 'cet_practice_local' && section.transcriptOnly)
            && !(pack.sourceId === 'pdf_import' && section.audioMissing)) bad('听力题组没有音频');
        if (section.clipStart != null && (!Number.isFinite(section.clipStart) || section.clipStart < 0)) bad('分段起点无效');
        if (section.clipEnd != null && (!Number.isFinite(section.clipEnd) || section.clipEnd <= (section.clipStart || 0))) bad('分段终点无效');
        section.durationSec = Number.isFinite(section.durationSec) ? section.durationSec
          : section.clipEnd || section.sentences[section.sentences.length - 1]?.end || 180;
      }
      section.questions = section.questions.map((raw) => {
        if (!raw || !text(raw.id) || questionIds.has(raw.id)) bad('题目 ID 无效或重复');
        questionIds.add(raw.id);
        const number = Number(raw.number);
        if (!Number.isInteger(number) || number < 1 || numbers.has(number)) bad('题号无效或重复');
        numbers.add(number);
        const q = { ...raw, number };
        q.officialAnalysis = typeof q.officialAnalysis === 'string' ? q.officialAnalysis : '';
        q.prompt = typeof q.prompt === 'string' ? q.prompt : '';
        q.stem = typeof q.stem === 'string' ? q.stem : '';
        let options;
        if (domain === 'listening') {
          if (!q.options || typeof q.options !== 'object' || Array.isArray(q.options) || !Object.values(q.options).every(text)) bad('听力选项无效');
          options = Object.keys(q.options);
          if (q.evidenceSentenceId && !section.sentences.some((cue) => cue.id === q.evidenceSentenceId)) q.evidenceSentenceId = null;
        } else if (section.type === 'reading_banked') {
          options = section.wordBank.map((w) => w.key);
          if (!section.paragraphs.some((para) => para.includes('[[BLANK:' + q.number + ']]'))) bad('选词题缺少对应空位');
        } else if (section.type === 'reading_matching') {
          options = section.matchChoices || section.paragraphs.map((para) => para.label);
        } else {
          if (!Array.isArray(q.options) || !q.options.every((o) => text(o?.key) && text(o?.text))) bad('阅读选项无效');
          options = q.options.map((o) => o.key);
          if (!legacy && pack.sourceId === 'pdf_import' && section.type === 'reading_cloze_mc') {
            const tag = '[[BLANK:' + number + ']]';
            const count = section.paragraphs.reduce((sum, paragraph) => sum + paragraph.split(tag).length - 1, 0);
            if (count !== 1) bad('第 ' + number + ' 题需要恰好一个正文空位');
          }
        }
        const pendingAnswer = pack.sourceId === 'pdf_import' && (q.answer == null || q.answer === '');
        if (pendingAnswer) {
          if (options.length < 2) bad('题目缺少可作答的选项');
          q.answer = '';
        }
        if (new Set(options).size !== options.length || (!pendingAnswer && !options.includes(q.answer))) bad('答案与选项不匹配');
        return q;
      });
      return section;
    });
    const year = String(paper.year || pack.year || '');
    const title = text(paper.title) ? paper.title : (text(pack.title) ? pack.title : pack.id);
    const normalized = { ...paper, id: pack.id, year, title, examType: pack.examType || paper.examType || 'cet6', sections };
    if (legacy && paper.revision) {
      // 启动装载沿用已存 revision，跳过 stringify+逐字符哈希
      normalized.revision = paper.revision;
    } else if (!legacy) {
      const raw = JSON.stringify(sections);
      let hash = 2166136261;
      for (let i = 0; i < raw.length; i += 1) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
      normalized.revision = raw.length + '-' + (hash >>> 0).toString(16);
    }
    result[key] = normalized;
  }
  return result;
}

function normalizeCustomPack(raw, entryHint = {}) {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!obj || typeof obj !== 'object') throw new Error('真题包 JSON 对象无效');
  if (obj.schemaVersion != null && obj.schemaVersion !== PACK_SCHEMA_VERSION) throw new Error('题包协议版本不受支持');
  // 兼容：1) 标准 SparkRead Pack v1 ({ readingPaper, listeningPaper }) 2) 单卷 readingPaper ({ sections }) 3) LIziak 考研原始 JSON ({ year, sections })
  if (obj.readingPaper || obj.listeningPaper) {
    const declaredId = obj.id || obj.readingPaper?.id || obj.listeningPaper?.id;
    if (entryHint.storageId && declaredId && declaredId !== entryHint.id) throw new Error('清单 ID 与题包 ID 不一致');
    const id = String(entryHint.storageId || declaredId || entryHint.id || ('pack-' + Date.now()));
    const examType = obj.examType || entryHint.examType || 'cet6';
    const examLabel = obj.examLabel || entryHint.examLabel || '自定义扩展真题';
    const rp = obj.readingPaper ? { ...obj.readingPaper, id, examType, examLabel, isCustomPack: true } : null;
    const lp = obj.listeningPaper ? { ...obj.listeningPaper, id, examType, examLabel, isCustomPack: true } : null;
    if (lp && examType === 'cet6' && Array.isArray(lp.sections)) {
      const baseline = (window.CET6_PAPERS || []).find((paper) => paper.id === id);
      if (baseline) lp.sections = lp.sections.map((section) => {
        const original = baseline.sections.find((row) => row.id === section?.id);
        return original && !section.audioUrl ? { ...section, audioUrl: original.audioUrl } : section;
      });
    }
    return {
      schemaVersion: PACK_SCHEMA_VERSION,
      id,
      examType,
      examLabel,
      year: String(obj.year || rp?.year || lp?.year || entryHint.year || '2026'),
      title: String(obj.title || rp?.title || lp?.title || id),
      sourceId: entryHint.sourceId || (obj.sourceId === 'pdf_import' ? 'pdf_import' : 'custom_manifest'),
      sourceTag: String(obj.sourceTag || entryHint.subtitle || '标准 SparkRead Pack v1'),
      licenseType: String(obj.license || 'Custom / Commercial'),
      commercialClean: Boolean(obj.commercialClean),
      updatedAt: new Date().toISOString().slice(0, 10),
      readingPaper: rp,
      listeningPaper: lp
    };
  }
  if (Array.isArray(obj.sections) && obj.sections[0]?.groups) {
    // 兼容直接上传 LIziak 考研 JSON
    const synthEntry = {
      id: `ky-${/二/.test(String(obj.exam || '')) ? '2' : '1'}-${obj.year || Date.now()}`,
      sourceId: 'local_file',
      examType: /二/.test(String(obj.exam || '')) ? 'kaoyan2' : 'kaoyan1',
      examLabel: /二/.test(String(obj.exam || '')) ? '考研英语二' : '考研英语一',
      year: String(obj.year || '2025'),
      title: `${obj.year || ''}年考研${obj.exam || '英语'}真题`
    };
    return convertKaoyanJsonToPack(obj, synthEntry, { commercialClean: Boolean(entryHint.commercialClean) });
  }
  if (Array.isArray(obj.sections) && (obj.sections[0]?.paragraphs || obj.sections[0]?.sentences)) {
    const id = String(entryHint.storageId || obj.id || entryHint.id || ('custom-' + Date.now()));
    const isL = Boolean(obj.sections[0]?.sentences);
    const examType = obj.examType || entryHint.examType || 'cet6';
    const examLabel = obj.examLabel || entryHint.examLabel || '英语六级 CET-6';
    return {
      schemaVersion: PACK_SCHEMA_VERSION,
      id,
      examType,
      examLabel,
      year: String(obj.year || '2026'),
      title: String(obj.title || id),
      sourceId: 'local_file',
      sourceTag: '本地 JSON 真题包',
      licenseType: 'Custom / Local',
      commercialClean: false,
      updatedAt: new Date().toISOString().slice(0, 10),
      readingPaper: isL ? null : { ...obj, id, examType, examLabel, isCustomPack: true },
      listeningPaper: isL ? { ...obj, id, examType, examLabel, isCustomPack: true } : null
    };
  }
  throw new Error('未识别的 JSON 格式：请符合 SparkRead Pack v1 或考研/四六级标准结构');
}

function preservePdfPracticeRevisions(pack, previous, preserveSelections = false) {
  if (pack.sourceId !== 'pdf_import') return;
  const practiceContent = (section) => JSON.stringify({
    type: section.type, paragraphs: section.paragraphs, figures: section.figures,
    wordBank: section.wordBank, matchChoices: section.matchChoices, sentences: section.sentences,
    questions: section.questions.map(({ id, number, prompt, stem, options }) => ({
      id, number, prompt, stem, options,
    })),
  });
  const selectionContent = (section) => JSON.stringify({
    type: section.type,
    questions: section.questions.map(({ id, options }) => [id, Array.isArray(options) ? options.map(({ key }) => key) : Object.keys(options || {})]),
    wordBank: section.wordBank?.map(({ key }) => key),
    matchChoices: section.type === 'reading_matching' ? (section.matchChoices || section.paragraphs.map(({ label }) => label)) : undefined,
  });
  for (const domain of ['readingPaper', 'listeningPaper']) {
    const paper = pack[domain];
    if (!paper) continue;
    const oldPaper = previous?.[domain];
    for (const section of paper.sections) {
      const oldSection = oldPaper?.sections.find((item) => item.id === section.id);
      const sameQuestions = oldSection && practiceContent(oldSection) === practiceContent(section);
      const keepsPriorAnswers = sameQuestions && oldSection.questions.every((question, index) =>
        !question.answer || question.answer === section.questions[index]?.answer);
      section.practiceRevision = keepsPriorAnswers
        ? (oldSection.practiceRevision ?? oldPaper.revision ?? '') : paper.revision;
      const sameSelections = sameQuestions || (preserveSelections && oldSection && selectionContent(oldSection) === selectionContent(section));
      section.selectionRevision = sameSelections
        ? (oldSection.selectionRevision ?? oldSection.practiceRevision ?? oldPaper.revision ?? '') : paper.revision;
    }
  }
}

function buildSampleManifestAndPack() {
  const sampleManifest = {
    schemaVersion: 1,
    providerName: 'SparkRead 商业真题 CDN 示例清单',
    authRequired: false,
    papers: [
      {
        id: 'cet6-2022-12-set1',
        examType: 'cet6',
        examLabel: '英语六级 CET-6',
        year: '2022.12',
        title: '2022年12月英语六级真题 · 卷一',
        subtitle: '阅读 30 题 + 听力 25 题（商业自建源标准格式）',
        sizeKB: 145,
        packUrl: 'https://your-cdn.example.com/packs/cet6-2022-12-set1.json',
        // sha256 may be supplied as a 64-character hexadecimal string.
      }
    ]
  };
  const samplePack = {
    schemaVersion: 1,
    id: 'cet6-2022-12-set1',
    examType: 'cet6',
    examLabel: '英语六级 CET-6',
    year: '2022.12',
    title: '2022年12月英语六级真题 · 卷一',
    readingPaper: {
      id: 'cet6-2022-12-set1',
      year: '2022.12',
      title: '2022年12月英语六级真题 · 卷一',
      sections: [
        {
          id: 'reading1',
          type: 'reading_choice',
          label: 'Section C 阅读一',
          title: 'Passage One (Q46–Q50)',
          range: '46–50 题',
          paragraphs: ['First paragraph text...', 'Second paragraph text...'],
          questions: [
            {
              id: 'cet6-2022-12-s1-q46',
              number: 46,
              prompt: 'Question stem here?',
              options: [
                { key: 'A', text: 'Option A' },
                { key: 'B', text: 'Option B' },
                { key: 'C', text: 'Option C' },
                { key: 'D', text: 'Option D' }
              ],
              answer: 'A',
              evidencePara: 1,
              officialAnalysis: '解析文本'
            }
          ]
        }
      ]
    },
    listeningPaper: null
  };
  return { sampleManifest, samplePack };
}

let _builtInCet6IdsCache = null;
function getBuiltInCet6IdSet() {
  if (_builtInCet6IdsCache) return _builtInCet6IdsCache;
  const s = new Set();
  (window.CET6_READING_PAPERS || []).forEach((p) => { if (p?.id) s.add(p.id); });
  (window.CET6_PAPERS || []).forEach((p) => { if (p?.id) s.add(p.id); });
  _builtInCet6IdsCache = s;
  return s;
}

function getBuiltInCet6BaselinePairs() {
  const rArr = window.CET6_READING_PAPERS || [];
  const lArr = window.CET6_PAPERS || [];
  const rMap = new Map(rArr.map((p) => [p.id, p]));
  const lMap = new Map(lArr.map((p) => [p.id, p]));
  const orderedIds = [];
  const seen = new Set();
  rArr.forEach((p) => { if (p?.id && !seen.has(p.id)) { seen.add(p.id); orderedIds.push(p.id); } });
  lArr.forEach((p) => { if (p?.id && !seen.has(p.id)) { seen.add(p.id); orderedIds.push(p.id); } });
  return orderedIds.map((id) => {
    const rp = rMap.get(id) || null;
    const lp = lMap.get(id) || null;
    return {
      id,
      year: String(rp?.year || lp?.year || ''),
      title: String(lp?.title || rp?.title || id),
      readingPaper: rp,
      listeningPaper: lp
    };
  });
}

function buildSingleCet6Pack(paperId) {
  const pair = getBuiltInCet6BaselinePairs().find((x) => x.id === paperId);
  if (!pair) return null;
  return {
    schemaVersion: PACK_SCHEMA_VERSION,
    id: pair.id,
    examType: 'cet6',
    examLabel: '英语六级 CET-6',
    year: pair.year,
    title: pair.title,
    sourceId: 'cet6_official_api',
    sourceTag: '内置 OCR 基准导出版 (Pack v1)',
    license: 'SparkRead Builtin Baseline',
    readingPaper: pair.readingPaper,
    listeningPaper: pair.listeningPaper
  };
}

function buildBuiltInCet6BaselineCatalog() {
  return getBuiltInCet6BaselinePairs().map((pair) => {
    const readQ = (pair.readingPaper?.sections || []).reduce((n, s) => n + (s.questions?.length || 0), 0);
    const listQ = (pair.listeningPaper?.sections || []).reduce((n, s) => n + (s.questions?.length || 0), 0);
    const approxKB = Math.max(12, Math.round(JSON.stringify(pair).length / 1024));
    const firstSecId = pair.listeningPaper?.sections?.[0]?.id || pair.readingPaper?.sections?.[0]?.id || null;
    return {
      id: pair.id,
      sourceId: 'cet6_official_api',
      examType: 'cet6',
      examLabel: '英语六级 CET-6',
      year: pair.year,
      title: pair.title,
      subtitle: `ID: ${pair.id} · 听力 ${listQ} 题 + 阅读 ${readQ} 题（可由同名云端 id 热更覆盖）`,
      sizeKB: approxKB,
      firstSecId,
      isBuiltinBaseline: true
    };
  });
}

function buildBuiltInCet6Bundle() {
  const pairs = getBuiltInCet6BaselinePairs();
  const packs = pairs.map((p) => buildSingleCet6Pack(p.id)).filter(Boolean);
  const manifest = {
    schemaVersion: PACK_SCHEMA_VERSION,
    providerName: 'SparkRead 英语六级云端热更与扩充清单 (基于内置 18 套标准导出)',
    authRequired: false,
    papers: packs.map((pk) => {
      const readQ = (pk.readingPaper?.sections || []).reduce((n, s) => n + (s.questions?.length || 0), 0);
      const listQ = (pk.listeningPaper?.sections || []).reduce((n, s) => n + (s.questions?.length || 0), 0);
      return {
        id: pk.id,
        examType: 'cet6',
        examLabel: '英语六级 CET-6',
        year: pk.year,
        title: pk.title,
        subtitle: `六级校对热更包 · 听力 ${listQ} 题 + 阅读 ${readQ} 题`,
        sizeKB: Math.max(12, Math.round(JSON.stringify(pk).length / 1024)),
        packUrl: `https://your-cdn.example.com/sparkread/cet6/packs/${pk.id}.json`
      };
    })
  };
  return { manifest, packs };
}

function triggerJsonExport(filename, dataObj) {
  const jsonText = JSON.stringify(dataObj, null, 2);
  if (window.AndroidApp?.saveDocument) {
    window.AndroidApp.saveDocument(filename, jsonText);
    return { filename, jsonText, sizeKB: Math.max(1, Math.round(new Blob([jsonText]).size / 1024)), downloaded: false };
  }
  let downloaded = false;
  try {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {}
    }, 600);
    downloaded = true;
  } catch (e) {}
  return { filename, jsonText, sizeKB: Math.max(1, Math.round(jsonText.length / 1024)), downloaded };
}

/** 对外暴露的标准编程接口（支持商业后端扩展 / 自动化脚本 / WebView 桥接调用） */
function createSparkReadExamAPI({ getPacks, onPacksChanged }) {
  const running = new Map();
  const downloadSingle = async (entry, opts = {}) => {
    let pack;
    if (entry.sourceId === CET_PRACTICE_SOURCE) {
      pack = convertCetPracticePaper(parseUpstreamJson(window.AndroidApp?.cetPracticePaper?.(entry.rawId), null), entry);
    } else if (entry.inlinePack) {
      pack = normalizeCustomPack(entry.inlinePack, entry);
    } else if (entry.sourceId === 'tem_market') {
      const res = await fetch(entry.packFile, { signal: opts.signal });
      if (!res.ok) throw new Error('本地市场包读取失败 HTTP ' + res.status);
      pack = normalizeCustomPack(await res.json(), entry);
    } else if (entry.sourceId === 'ielts_salloway') {
      if (entry.packFile) {
        const res = await fetch(entry.packFile, { signal: opts.signal });
        if (!res.ok) throw new Error('雅思听力包读取失败 HTTP ' + res.status);
        pack = normalizeCustomPack(await res.json(), entry);
      } else {
        const rawJs = await fetchTextWithMirrors(entry.mirrorUrls || [entry.packUrl], opts);
        pack = convertIeltsExamToPack(rawJs, entry);
      }
    } else if (entry.sourceId === 'toefl_open') {
      pack = await downloadToeflPack(entry, opts);
    } else if (entry.sourceId === 'gaokao_bench') {
      pack = await convertGaokaoPaperToPack(entry, opts);
    } else if (entry.sourceId === 'kaoyan_liziak') {
      const raw = await fetchTextWithMirrors(entry.mirrorUrls || [entry.packUrl], opts);
      pack = convertKaoyanJsonToPack(JSON.parse(raw), entry, opts);
    } else if (entry.sourceId === 'cet4_gongyining' || (entry.sourceId === 'cet6_official_api' && entry.rawId)) {
      const raw = await fetchTextWithMirrors(entry.mirrorUrls || [entry.packUrl], opts);
      pack = convertGongyiningBankToPack(raw, entry, opts);
    } else {
      const credential = browserSourceTokens.get(entry.sourceId);
      const token = entry.sameOrigin && credential?.origin === new URL(entry.packUrl).origin ? credential.token : null;
      const res = await smartPackFetch(entry.packUrl, {
        sourceId: entry.sameOrigin ? entry.sourceId : '', token,
        requiresToken: entry.requiresToken, signal: opts.signal
      });
      if (!res.ok) throw new Error('下载失败 HTTP ' + res.status);
      const bytes = await res.arrayBuffer();
      if (entry.sha256) {
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        const hex = [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('');
        if (hex !== entry.sha256.toLowerCase()) throw new Error('题包完整性校验失败');
      }
      pack = normalizeCustomPack(JSON.parse(new TextDecoder().decode(bytes)), entry);
    }
    if (opts.signal?.aborted) throw new Error('下载已取消');
    if (window.ReadingTextHygiene?.deepCleanExamPack) {
      pack = window.ReadingTextHygiene.deepCleanExamPack(pack);
    }
    pack = validateExamPack(pack);
    await SparkReadPackDB.put(pack);
    return pack;
  };

  function download(entry, opts) {
    const key = entry.storageId || entry.id;
    if (running.has(key)) return running.get(key);
    const task = downloadSingle(entry, opts).finally(() => running.delete(key));
    running.set(key, task);
    return task;
  }

  return {
    VERSION: '1.2',
    SCHEMA_VERSION: PACK_SCHEMA_VERSION,
    listSources: () => BUILTIN_PACK_SOURCES,
    getInstalledPacks: () => (getPacks ? getPacks() : []),
    getSourceConfig: readSourceConfig,
    setSourceConfig: (sourceId, cfg = {}) => writeSourceConfig(sourceId, cfg.url, cfg.token),
    getBuiltInCet6Baseline: buildBuiltInCet6BaselineCatalog,
    buildSingleCet6Pack,
    buildBuiltInCet6Bundle,
    fetchCatalog: async (sourceId, opts = {}) => {
      if (sourceId === CET_PRACTICE_SOURCE) return fetchCetPracticeCatalog();
      if (sourceId === 'kaoyan_liziak') return fetchKaoyanCatalog(opts);
      if (sourceId === 'cet4_gongyining') return fetchCet4Catalog(opts);
      if (sourceId === 'tem_market') return fetchTemCatalog(opts);
      if (sourceId === 'ielts_salloway') return fetchIeltsCatalog(opts);
      if (sourceId === 'toefl_open') return fetchToeflCatalog(opts);
      if (sourceId === 'gaokao_bench') return fetchGaokaoCatalog(opts);
      if (sourceId === 'cet6_official_api') {
        if (opts.mode === 'baseline') return buildBuiltInCet6BaselineCatalog();
        const saved = readSourceConfig('cet6_official_api');
        const url = opts.manifestUrl !== undefined ? opts.manifestUrl : (opts.mode === 'remote' ? saved.url : '');
        const tok = opts.bearerToken !== undefined ? opts.bearerToken : saved.token;
        if (String(url || '').trim()) {
          return fetchCustomManifestCatalog(url, tok, { sourceId: 'cet6_official_api', examType: 'cet6', signal: opts.signal });
        }
        return fetchCet6ArchiveCatalog(opts);
      }
      if (sourceId === 'custom_manifest') {
        const saved = readSourceConfig('custom_manifest');
        return fetchCustomManifestCatalog(
          opts.manifestUrl !== undefined ? opts.manifestUrl : saved.url,
          opts.bearerToken !== undefined ? opts.bearerToken : saved.token,
          { sourceId: 'custom_manifest', signal: opts.signal }
        );
      }
      throw new Error(`未知数据源: ${sourceId}`);
    },
    downloadCatalogEntry: async (entry, opts = {}) => {
      const pack = await download(entry, opts);
      if (onPacksChanged) await onPacksChanged();
      return pack;
    },
    batchDownloadEntries: async (entries, opts = {}, onProgress, shouldAbortFn) => {
      const list = Array.isArray(entries) ? entries : [];
      let done = 0;
      let okCount = 0;
      let failCount = 0;
      const failures = [];
      for (const entry of list) {
        if (opts.signal?.aborted || (shouldAbortFn && shouldAbortFn())) break;
        try {
          await download(entry, opts);
          okCount += 1;
        } catch (error) {
          if (opts.signal?.aborted) break;
          failCount += 1;
          failures.push({ id: entry.id, title: entry.title, error: error.message });
        }
        done += 1;
        if (onProgress) onProgress({ done, total: list.length, okCount, failCount, current: entry });
        if (onPacksChanged && (done % 3 === 0 || done === list.length)) {
          await onPacksChanged();
        }
      }
      if (onPacksChanged) await onPacksChanged();
      return { done, okCount, failCount, total: list.length, failures };
    },
    installPackObject: async (rawObj, entryHint = {}) => {
      const rawPacks = Array.isArray(rawObj?.packs) ? rawObj.packs : [rawObj];
      if (!rawPacks.length || rawPacks.length > 150) throw new Error('导入的题包数量无效');
      const packs = rawPacks.map((item) => validateExamPack(normalizeCustomPack(item, entryHint)));
      if (new Set(packs.map((pack) => pack.id)).size !== packs.length) throw new Error('文件含有重复的题包编号');
      const previous = packs.some((pack) => pack.sourceId === 'pdf_import') ? await SparkReadPackDB.getAll() : [];
      let saved = 0;
      try {
        for (const pack of packs) {
          preservePdfPracticeRevisions(pack, previous.find((row) => row.id === pack.id && row.sourceId === 'pdf_import'), entryHint.preservePdfSelections);
          await SparkReadPackDB.put(pack);
          saved += 1;
        }
      } catch (error) {
        throw new Error('已保存 ' + saved + '/' + packs.length + ' 套：' + error.message);
      } finally {
        if (onPacksChanged) await onPacksChanged();
      }
      return packs.length === 1 ? packs[0] : { id: '', title: packs.length + ' 套真题' };
    },
    removePack: async (packId) => {
      await SparkReadPackDB.remove(packId);
      if (onPacksChanged) await onPacksChanged();
    },
    buildSampleManifestAndPack
  };
}

/** 满屏整洁双栏 / 单栏自适应的「题库市场」（四六级 / 考研 / 专四专八 / 雅思 / 托福 / 高考，按需下载并自动清洗入库） */
function ExamPackHubView({ deviceMode, installedPacks, onEnterPaper, onBackLibrary, onShowToast }) {
  const [sourceTab, setSourceTab] = useStatePK('cet4_gongyining');
  const [cet6Mode, setCet6Mode] = useStatePK('archive'); // archive (2015-2026) | baseline (18 built-in) | remote (Manifest v1)
  const [cet6EraFilter, setCet6EraFilter] = useStatePK('ALL'); // ALL | GAP | RECENT
  const [commercialClean, setCommercialClean] = useStatePK(true);
  const [stripCommunityNotes, setStripCommunityNotes] = useStatePK(true);
  const [kaoyanSubFilter, setKaoyanSubFilter] = useStatePK('ALL');
  const [temSubFilter, setTemSubFilter] = useStatePK('ALL');
  const [ieltsSubFilter, setIeltsSubFilter] = useStatePK('ALL');
  const [toeflSubFilter, setToeflSubFilter] = useStatePK('ALL');
  const [onlyListening, setOnlyListening] = useStatePK(false);
  const [cetPracticeFilter, setCetPracticeFilter] = useStatePK('ALL');
  const [importingCetPractice, setImportingCetPractice] = useStatePK(false);
  const [searchKw, setSearchKw] = useStatePK('');
  const [catalogMap, setCatalogMap] = useStatePK({}); // sourceId -> { loading, error, items, mode }
  const [downloadingIds, setDownloadingIds] = useStatePK({});
  const [batchProgress, setBatchProgress] = useStatePK(null);
  const [batchFailures, setBatchFailures] = useStatePK([]);
  const [sourceConfigs, setSourceConfigs] = useStatePK(() => ({
    cet6_official_api: readSourceConfig('cet6_official_api'),
    custom_manifest: readSourceConfig('custom_manifest')
  }));
  const [showSchemaDoc, setShowSchemaDoc] = useStatePK(false);
  const [exportPreview, setExportPreview] = useStatePK(null);
  const fileInputRef = React.useRef(null);

  const curEndpointCfg = sourceConfigs[sourceTab] || { url: '', token: '' };
  const updateEndpointField = (sid, field, val) => {
    setSourceConfigs((prev) => ({
      ...prev,
      [sid]: { ...(prev[sid] || { url: '', token: '' }), [field]: val }
    }));
  };

  const modeForSource = sourceTab === 'cet6_official_api' ? cet6Mode : 'remote';
  const catalogKey = (id, mode) => id + ':' + mode;
  const requests = React.useRef(new Map());
  const batchController = React.useRef(null);
  const downloadController = React.useRef(null);
  useEffectPK(() => {
    if (sourceTab === 'custom_manifest') return;
    const key = catalogKey(sourceTab, modeForSource);
    if (!catalogMap[key] && !requests.current.has(key)) loadSourceCatalog(sourceTab, modeForSource);
  }, [sourceTab, modeForSource]);

  useEffectPK(() => () => {
    for (const controller of requests.current.values()) controller.abort();
    batchController.current?.abort();
    downloadController.current?.abort();
  }, []);

  useEffectPK(() => {
    const back = (event) => {
      if (exportPreview) { setExportPreview(null); event.preventDefault(); }
      else if (showSchemaDoc) { setShowSchemaDoc(false); event.preventDefault(); }
    };
    const exportResult = (event) => onShowToast?.(event.detail ? '已保存 JSON 文件' : '未保存 JSON 文件');
    const localImport = (event) => {
      setImportingCetPractice(false);
      onShowToast?.(event.detail ? '英语研习室题源已载入，可按试卷入库' : '未载入题源，请选择官方 ZIP 或 seed/cet6.db');
      if (event.detail) loadSourceCatalog(CET_PRACTICE_SOURCE, 'remote');
    };
    window.addEventListener('sparkread-cet-practice', localImport);
    window.addEventListener('sparkread-back', back);
    window.addEventListener('sparkread-export', exportResult);
    return () => {
      window.removeEventListener('sparkread-cet-practice', localImport);
      window.removeEventListener('sparkread-back', back);
      window.removeEventListener('sparkread-export', exportResult);
    };
  }, [exportPreview, showSchemaDoc, onShowToast]);

  const loadSourceCatalog = async (sid, mode = sid === 'cet6_official_api' ? cet6Mode : 'remote') => {
    const key = catalogKey(sid, mode);
    requests.current.get(key)?.abort();
    const controller = new AbortController();
    requests.current.set(key, controller);
    setCatalogMap((prev) => ({ ...prev, [key]: { ...(prev[key] || {}), loading: true, error: '', mode } }));
    try {
      const opts = { mode, signal: controller.signal };
      if (sid === 'custom_manifest' || (sid === 'cet6_official_api' && mode === 'remote')) {
        const cfg = sourceConfigs[sid] || { url: '', token: '' };
        writeSourceConfig(sid, cfg.url, cfg.token);
        opts.manifestUrl = cfg.url;
        opts.bearerToken = '';
        setSourceConfigs((prev) => ({ ...prev, [sid]: { ...prev[sid], token: '', savedToken: hasSourceToken(sid, cfg.url) } }));
      }
      const items = await window.SparkReadExamAPI.fetchCatalog(sid, opts);
      if (!controller.signal.aborted) {
        setCatalogMap((prev) => ({ ...prev, [key]: { loading: false, error: '', items, mode } }));
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setCatalogMap((prev) => ({ ...prev, [key]: { loading: false, error: error.message || '加载失败', items: prev[key]?.items || [], mode } }));
      }
    } finally {
      if (requests.current.get(key) === controller) requests.current.delete(key);
    }
  };

  const getActiveStripFlag = (entrySourceId) => (
    (entrySourceId || sourceTab) === 'kaoyan_liziak' ? commercialClean : stripCommunityNotes
  );

  const handleDownloadItem = async (entry) => {
    if (downloadController.current || batchController.current) return;
    const controller = new AbortController();
    downloadController.current = controller;
    setDownloadingIds((prev) => ({ ...prev, [entry.id]: true }));
    try {
      const api = window.SparkReadExamAPI;
      const pack = await api.downloadCatalogEntry(entry, { commercialClean: getActiveStripFlag(entry.sourceId), signal: controller.signal });
      const msg = builtInCet6Ids.has(pack.id)
        ? `已更新内置「${pack.title}」`
        : `已清洗并入库「${pack.title}」`;
      if (onShowToast) onShowToast(pack.ignored?.length ? msg + ' · 已跳过 ' + pack.ignored.length + ' 项缺少材料的内容' : msg);
    } catch (e) {
      if (!controller.signal.aborted) onShowToast?.(`下载失败：${e.message || '网络异常'}`);
    } finally {
      downloadController.current = null;
      setDownloadingIds((prev) => {
        const n = { ...prev };
        delete n[entry.id];
        return n;
      });
    }
  };

  const handleBatchDownload = async (pendingList) => {
    if (batchController.current) {
      batchController.current.abort();
      return;
    }
    if (!pendingList.length || downloadController.current) return;
    const controller = new AbortController();
    batchController.current = controller;
    setBatchFailures([]);
    setBatchProgress({ done: 0, total: pendingList.length });
    try {
      const res = await window.SparkReadExamAPI.batchDownloadEntries(
        pendingList,
        { commercialClean: getActiveStripFlag(pendingList[0]?.sourceId), signal: controller.signal },
        (prog) => setBatchProgress({ done: prog.done, total: prog.total })
      );
      setBatchFailures(res.failures || []);
      if (onShowToast) {
        onShowToast(
          controller.signal.aborted
            ? `已停止批量下载：完成 ${res.okCount}/${res.total} 套`
            : `批量入库完成：成功 ${res.okCount} 套${res.failCount ? `，失败 ${res.failCount} 套` : ''}`
        );
      }
    } finally {
      batchController.current = null;
      setBatchProgress(null);
    }
  };

  const handleLocalFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('JSON 文件超过 16 MB');
      const txt = await file.text();
      const pack = await window.SparkReadExamAPI.installPackObject(JSON.parse(txt), { commercialClean });
      const msg = builtInCet6Ids.has(pack.id)
        ? `已用本地 JSON 更新「${pack.title}」`
        : `已从本地导入「${pack.title}」`;
      if (onShowToast) onShowToast(msg);
    } catch (err) {
      if (onShowToast) onShowToast(`导入失败：${err.message}`);
    }
  };

  const handleExportJson = (title, filename, dataObj) => {
    const res = triggerJsonExport(filename, dataObj);
    setExportPreview({ title, filename, jsonText: res.jsonText, sizeKB: res.sizeKB });
    if (!window.AndroidApp?.saveDocument) {
      onShowToast?.(res.downloaded ? '已请求浏览器下载 JSON' : '请从预览复制 JSON');
    }
  };

  const builtInCet6Ids = getBuiltInCet6IdSet();
  const installedPackById = new Map((installedPacks || []).map((p) => [p.id, p]));
  const curSrc = BUILTIN_PACK_SOURCES.find((s) => s.id === sourceTab) || BUILTIN_PACK_SOURCES[0];
  const curCat = catalogMap[catalogKey(sourceTab, modeForSource)] || { loading: false, error: '', items: [], mode: 'archive' };
  const kw = searchKw.trim().toLowerCase();
  const visibleItems = (curCat.items || []).filter((item) => {
    if (sourceTab === CET_PRACTICE_SOURCE && cetPracticeFilter !== 'ALL' && item.examType !== cetPracticeFilter) return false;
    if (sourceTab === 'kaoyan_liziak' && kaoyanSubFilter !== 'ALL' && item.examType !== kaoyanSubFilter) return false;
    if (sourceTab === 'tem_market' && temSubFilter !== 'ALL' && item.examType !== temSubFilter) return false;
    if (sourceTab === 'ielts_salloway') {
      if (ieltsSubFilter === 'LISTENING' && !item.hasListening && item.category !== 'LISTENING') return false;
      if (ieltsSubFilter === 'HIGH' && item.frequency !== '高频') return false;
      if (['P1', 'P2', 'P3'].includes(ieltsSubFilter) && item.category !== ieltsSubFilter) return false;
    }
    if (sourceTab === 'toefl_open' && toeflSubFilter !== 'ALL' && item.subKind !== toeflSubFilter) return false;
    if (onlyListening && ['tem_market', 'gaokao_bench', 'cet4_gongyining', 'cet6_official_api'].includes(sourceTab) && !item.hasListening) return false;
    if (sourceTab === 'cet6_official_api' && curCat.mode === 'archive') {
      if (cet6EraFilter === 'GAP' && !item.isHistoricalGap) return false;
      if (cet6EraFilter === 'RECENT' && item.isHistoricalGap) return false;
    }
    if (kw) {
      return `${item.id} ${item.title} ${item.subtitle || ''} ${item.year} ${item.examLabel}`.toLowerCase().includes(kw);
    }
    return true;
  });
  const pendingDownloadItems = visibleItems.filter((item) => !installedPackById.has(item.storageId || item.id) && !item.isBuiltinBaseline);

  const { sampleManifest } = buildSampleManifestAndPack();
  const pillStyle = (active) => ({
    minHeight: '32px',
    padding: '4px 11px',
    borderRadius: '999px',
    fontSize: '12px',
    fontWeight: active ? 600 : 500,
    border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
    background: active ? 'var(--accent-bg)' : 'var(--surface)',
    color: active ? 'var(--accent)' : 'var(--muted)',
    whiteSpace: 'nowrap'
  });

  const isStudyRoom = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-ywd-preview');
  const sourceControlPanel = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{
        marginLeft: isStudyRoom ? '48px' : undefined,
        padding: '10px 12px', borderRadius: '14px', background: 'var(--soft)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'
      }}>
        <div style={{ fontSize: '12.5px', color: 'var(--muted)', whiteSpace: 'nowrap' }}>
          已下载 <strong style={{ color: 'var(--text)' }}>{installedPacks.length}</strong> 套
        </div>
        {onBackLibrary && (
          <button
            type="button"
            className="btn-soft"
            data-testid="hub-back-library-btn"
            style={{ minHeight: '32px', padding: '4px 10px', fontSize: '12px', whiteSpace: 'nowrap', flexShrink: 0 }}
            onClick={onBackLibrary}
          >
            回真题库 →
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)' }}>按考试分类选购真题（下载前自动清洗）</div>
        <div style={{
          display: deviceMode === 'tablet' ? 'flex' : 'grid',
          flexDirection: 'column',
          gridTemplateColumns: deviceMode === 'tablet' ? undefined : 'repeat(2, minmax(0, 1fr))',
          gap: '7px'
        }}>
          {BUILTIN_PACK_SOURCES.map((src) => {
            const active = sourceTab === src.id;
            return (
              <button
                key={src.id}
                type="button"
                data-testid={`source-tab-${src.id}`}
                onClick={() => { setSourceTab(src.id); setOnlyListening(false); }}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '13px',
                  textAlign: 'left',
                  border: `1.5px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                  background: active ? 'var(--accent-bg)' : 'var(--surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  transition: 'border-color 0.14s ease, background 0.14s ease'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <strong style={{ fontSize: '13.5px', color: active ? 'var(--accent)' : 'var(--text)' }}>{src.shortLabel}</strong>
                  <span style={{
                    fontSize: '10.5px', fontWeight: 600, padding: '2px 7px', borderRadius: '999px',
                    background: active ? 'var(--surface)' : 'var(--soft)', color: active ? 'var(--accent)' : 'var(--muted)',
                    whiteSpace: 'nowrap'
                  }}>
                    {src.badgeText}
                  </span>
                </div>
                {deviceMode === 'tablet' && (
                  <div style={{ fontSize: '11.5px', color: 'var(--muted)', lineHeight: 1.4 }}>{src.name}</div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 仅在「导入与自定义」Tab 展示本地导入与 Manifest 配置，避免主市场杂乱 */}
      {sourceTab === 'custom_manifest' && (
        <div style={{
          padding: '12px 14px', borderRadius: '14px', border: '1px solid var(--line)', background: 'var(--surface)',
          display: 'flex', flexDirection: 'column', gap: '9px'
        }}>
          <div style={{ fontSize: '13px', fontWeight: 600 }}>本地导入 & 外部清单扩展</div>
          <input
            type="text"
            className="inp"
            aria-label="题源 Manifest URL"
            data-testid="custom_manifest-manifest-url"
            placeholder="输入标准 Manifest JSON URL (https://...)"
            value={curEndpointCfg.url}
            onChange={(e) => updateEndpointField('custom_manifest', 'url', e.target.value)}
          />
          <input
            type="password"
            className="inp"
            data-testid="custom_manifest-manifest-token"
            aria-label="题源 Bearer Token"
            placeholder={curEndpointCfg.savedToken ? '已保存 Token · 填写可替换' : 'Bearer Token（可选）'}
            value={curEndpointCfg.token}
            onChange={(e) => updateEndpointField('custom_manifest', 'token', e.target.value)}
          />
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn-ink" data-testid="custom_manifest-fetch-btn"
              style={{ flex: 1, minHeight: '36px', fontSize: '12px' }}
              onClick={() => loadSourceCatalog('custom_manifest')}>拉取清单</button>
            <button type="button" className="btn-ink" data-testid="pdf-import-open-btn"
              style={{ flex: 1, minHeight: '36px', fontSize: '12px' }}
              onClick={() => window.dispatchEvent(new CustomEvent('sparkread-open-import'))}>PDF 导入</button>
            <button type="button" className="btn-warm"
              style={{ flex: 1, minHeight: '36px', fontSize: '12px' }}
              onClick={() => fileInputRef.current?.click()}>本地 JSON</button>
            <input ref={fileInputRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleLocalFileChange} />
          </div>
          {window.AndroidApp?.openCetPracticeRelease && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" className="btn-soft" style={{ flex: 1, minHeight: '34px', fontSize: '12px' }}
                disabled={importingCetPractice}
                onClick={() => { setImportingCetPractice(true); window.AndroidApp.openCetPracticeRelease(false); }}>
                {importingCetPractice ? '载入中…' : '载入官方 ZIP / DB'}
              </button>
            </div>
          )}
          <button type="button" className="btn-soft" style={{ minHeight: '32px', fontSize: '11.5px' }} onClick={() => setShowSchemaDoc((v) => !v)}>
            {showSchemaDoc ? '收起接入格式示例' : '查看自定义清单格式示例 (Manifest v1)'}
          </button>
          {showSchemaDoc && (
            <pre style={{ margin: 0, padding: '10px', borderRadius: '10px', background: 'var(--soft)', fontSize: '11px', lineHeight: 1.45, overflowX: 'auto', maxHeight: '160px', color: 'var(--text)' }}>
              {JSON.stringify(sampleManifest, null, 2)}
            </pre>
          )}
          {exportPreview && (
            <div style={{ padding: '10px', borderRadius: '10px', background: 'var(--soft)', fontSize: '11.5px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>已生成：{exportPreview.filename}</strong>
                <button type="button" className="btn-soft" style={{ minHeight: '24px', padding: '2px 8px', fontSize: '11px' }} onClick={() => setExportPreview(null)}>关闭</button>
              </div>
              <pre style={{ margin: 0, maxHeight: '100px', overflow: 'auto', fontSize: '10.5px', color: 'var(--muted)' }}>{exportPreview.jsonText.slice(0, 1200)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const quarantinedPacks = SparkReadPackDB.getQuarantine();
  const catalogBrowserPanel = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '11px', height: '100%' }}>
      {batchFailures.length > 0 && (
        <details className="err-box">
          <summary>查看 {batchFailures.length} 套下载失败原因</summary>
          <ul>{batchFailures.map((item) => <li key={item.id}>{item.title} · {item.error}</li>)}</ul>
        </details>
      )}
      {quarantinedPacks.length > 0 && (
        <div className="err-box" role="status">
          已跳过 {quarantinedPacks.length} 个格式旧包：{quarantinedPacks[0].reason}
        </div>
      )}

      {/* 顶部检索与分类筛选条 */}
      <div style={{
        display: 'flex', flexDirection: 'column', gap: '8px',
        padding: '10px 12px', borderRadius: '14px', background: 'var(--surface)', border: '1px solid var(--line)', flexShrink: 0
      }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          {sourceTab === 'cet6_official_api' && [
            { id: 'archive', label: '2015–2026 历年', tid: 'cet6-mode-archive' },
            { id: 'baseline', label: '内置 18 套基准', tid: 'cet6-mode-baseline' }
          ].map((m) => (
            <button key={m.id} type="button" data-testid={m.tid} onClick={() => setCet6Mode(m.id)} style={pillStyle(cet6Mode === m.id)}>{m.label}</button>
          ))}

          {sourceTab === 'cet6_official_api' && curCat.mode === 'archive' && [
            { id: 'ALL', l: `全部 (${(curCat.items || []).length})`, tid: 'cet6-filter-all' },
            { id: 'GAP', l: '2015–2023 补齐', tid: 'cet6-filter-gap' },
            { id: 'RECENT', l: '2023.12–2026', tid: 'cet6-filter-recent' }
          ].map((k) => (
            <button key={k.id} type="button" data-testid={k.tid} onClick={() => setCet6EraFilter(k.id)} style={pillStyle(cet6EraFilter === k.id)}>{k.l}</button>
          ))}

          {sourceTab === 'kaoyan_liziak' && [
            { id: 'ALL', l: '全部 (44)' }, { id: 'kaoyan1', l: '考研英语一' }, { id: 'kaoyan2', l: '考研英语二' }
          ].map((k) => (
            <button key={k.id} type="button" onClick={() => setKaoyanSubFilter(k.id)} style={pillStyle(kaoyanSubFilter === k.id)}>{k.l}</button>
          ))}

          {sourceTab === 'tem_market' && [
            { id: 'ALL', l: '全部专四/专八' }, { id: 'tem4', l: '专四 TEM-4' }, { id: 'tem8', l: '专八 TEM-8' }
          ].map((k) => (
            <button key={k.id} type="button" onClick={() => setTemSubFilter(k.id)} style={pillStyle(temSubFilter === k.id)}>{k.l}</button>
          ))}

          {sourceTab === 'ielts_salloway' && [
            { id: 'ALL', l: '全部' }, { id: 'LISTENING', l: '🎧 原声听力' }, { id: 'HIGH', l: '高频真题' },
            { id: 'P1', l: 'Passage 1' }, { id: 'P2', l: 'Passage 2' }, { id: 'P3', l: 'Passage 3' }
          ].map((k) => (
            <button key={k.id} type="button" onClick={() => setIeltsSubFilter(k.id)} style={pillStyle(ieltsSubFilter === k.id)}>{k.l}</button>
          ))}

          {sourceTab === 'toefl_open' && [
            { id: 'ALL', l: '全部' }, { id: 'listening', l: '🎧 原声听力' }, { id: 'reading', l: '学术阅读' }, { id: 'tpo', l: 'TPO 讲座/对话' }
          ].map((k) => (
            <button key={k.id} type="button" onClick={() => setToeflSubFilter(k.id)} style={pillStyle(toeflSubFilter === k.id)}>{k.l}</button>
          ))}

          {['tem_market', 'gaokao_bench', 'cet4_gongyining', 'cet6_official_api'].includes(sourceTab) && (
            <button
              type="button"
              data-testid={`filter-listening-${sourceTab}`}
              onClick={() => setOnlyListening((v) => !v)}
              style={pillStyle(onlyListening)}
            >
              🎧 仅看含听力
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="text"
            className="inp"
            style={{ flex: 1, minWidth: '150px', minHeight: '36px', fontSize: '13px' }}
            placeholder="搜索年份、文章标题或题型..."
            value={searchKw}
            onChange={(e) => setSearchKw(e.target.value)}
          />
          {curCat.mode !== 'baseline' && (batchProgress || pendingDownloadItems.length > 0) && (
            <button
              type="button"
              className="btn-warm"
              data-testid="hub-batch-download-btn"
              style={{ minHeight: '36px', fontSize: '12px', padding: '4px 11px', whiteSpace: 'nowrap' }}
              onClick={() => handleBatchDownload(pendingDownloadItems.slice(0, 20))}
            >
              {batchProgress
                ? `停止 (${batchProgress.done}/${batchProgress.total})`
                : `批量下载 (${Math.min(20, pendingDownloadItems.length)} 套)`}
            </button>
          )}
          <button
            type="button"
            className="btn-soft"
            style={{ minHeight: '36px', fontSize: '12.5px', whiteSpace: 'nowrap' }}
            onClick={() => loadSourceCatalog(sourceTab)}
          >
            刷新
          </button>
        </div>
      </div>

      {/* 简洁状态说明栏 */}
      {!curCat.loading && !curCat.error && sourceTab !== 'custom_manifest' && (
        <div style={{
          padding: '8px 12px', borderRadius: '11px', background: 'var(--soft)', fontSize: '12px',
          color: 'var(--muted)', lineHeight: 1.5, flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap'
        }}>
          <span><strong style={{ color: 'var(--text)' }}>{curSrc.name}</strong> · 已过滤卷面指令与广告</span>
          <span>共 <strong style={{ color: 'var(--text)' }}>{visibleItems.length}</strong> 套可选</span>
        </div>
      )}

      {/* 试卷卡片网格 */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: '2px' }}>
        {curCat.loading && (
          <div style={{ padding: '42px 20px', textAlign: 'center', color: 'var(--muted)', fontSize: '13.5px' }}>
            正在连接题库市场加载「{curSrc.shortLabel}」目录…
          </div>
        )}
        {!curCat.loading && curCat.error && (
          <div style={{ padding: '16px', borderRadius: '12px', background: 'var(--err-bg)', color: 'var(--err)', fontSize: '13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <span>加载失败：{curCat.error}</span>
            <button type="button" className="btn-soft" style={{ minHeight: '30px', fontSize: '12px' }} onClick={() => loadSourceCatalog(sourceTab)}>重试</button>
          </div>
        )}
        {!curCat.loading && !curCat.error && visibleItems.length === 0 && (
          <div style={{ padding: '42px 20px', textAlign: 'center', color: 'var(--muted)', fontSize: '13.5px', lineHeight: 1.7 }}>
            {sourceTab === 'custom_manifest'
              ? '可在左侧输入自定义 Manifest JSON 地址，或直接导入本地 PDF / JSON 试卷包。'
              : '暂无匹配的试卷条目，试试清空搜索关键词或切换筛选条件。'}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: deviceMode === 'tablet' ? 'repeat(auto-fill, minmax(280px, 1fr))' : '1fr', gap: '10px' }}>
          {visibleItems.map((item) => {
            const storageId = item.storageId || item.id;
            const isInstalled = installedPackById.has(storageId);
            const isBuiltinOverrideTarget = builtInCet6Ids.has(storageId);
            const isBusy = Boolean(downloadingIds[item.id]);
            const installedPack = installedPackById.get(storageId) || null;
            const badgeText = isInstalled
              ? (isBuiltinOverrideTarget ? '已更新覆盖' : '已下载')
              : (item.frequency === '高频' ? `${item.examLabel} · 高频` : item.examLabel);
            return (
              <div
                key={item.id}
                data-testid={`hub-card-${item.id}`}
                style={{
                  display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '10px',
                  padding: '13px 14px', borderRadius: '14px',
                  background: 'var(--surface)', border: `1px solid ${isInstalled ? 'var(--accent)' : 'var(--line)'}`
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{
                        fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '999px',
                        background: isInstalled ? 'var(--ok-bg)' : 'var(--accent-bg)',
                        color: isInstalled ? 'var(--ok)' : 'var(--accent)'
                      }}>
                        {badgeText}
                      </span>
                      {item.hasListening && (
                        <span style={{
                          fontSize: '10.5px', fontWeight: 600, padding: '2px 7px', borderRadius: '999px',
                          background: 'var(--soft)', color: 'var(--text)', border: '1px solid var(--line)'
                        }}>
                          🎧 含听力
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                      {item.sizeKB > 0 ? `已清洗 · 约 ${item.sizeKB} KB` : '已清洗'}
                    </span>
                  </div>
                  <strong style={{ fontSize: '14.5px', lineHeight: 1.35 }}>{item.title}</strong>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', lineHeight: 1.45 }}>{item.subtitle}</div>
                </div>

                <div style={{ display: 'flex', gap: '8px', paddingTop: '6px', borderTop: '1px solid var(--line)' }}>
                  {isInstalled ? (
                    <>
                      <button
                        type="button"
                        className="btn-warm"
                        data-testid={`open-pack-${item.id}`}
                        style={{ flex: 1, minHeight: '34px', padding: '4px 10px', fontSize: '12.5px' }}
                        onClick={() => {
                          const preferListening = onlyListening
                            || (sourceTab === 'ielts_salloway' && ieltsSubFilter === 'LISTENING')
                            || (sourceTab === 'toefl_open' && toeflSubFilter === 'listening')
                            || !installedPack?.readingPaper;
                          const firstSecId = preferListening
                            ? (item.firstSecId || installedPack?.listeningPaper?.sections?.[0]?.id || installedPack?.readingPaper?.sections?.[0]?.id)
                            : (installedPack?.readingPaper?.sections?.[0]?.id || item.firstSecId || installedPack?.listeningPaper?.sections?.[0]?.id);
                          if (onEnterPaper && firstSecId) onEnterPaper(storageId, firstSecId);
                        }}
                      >
                        打开练题 →
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        data-testid={`remove-pack-${item.id}`}
                        style={{ minHeight: '34px', padding: '4px 11px', fontSize: '12px', color: 'var(--err)' }}
                        onClick={() => window.SparkReadExamAPI.removePack(storageId).catch((error) => onShowToast?.(error.message))}
                      >
                        {isBuiltinOverrideTarget ? '还原' : '卸载'}
                      </button>
                    </>
                  ) : item.isBuiltinBaseline ? (
                    <>
                      <button
                        type="button"
                        className="btn-warm"
                        style={{ flex: 1, minHeight: '34px', padding: '4px 10px', fontSize: '12.5px' }}
                        onClick={() => {
                          if (onEnterPaper && item.firstSecId) onEnterPaper(item.id, item.firstSecId);
                        }}
                      >
                        直接练题 →
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        data-testid={`export-pack-${item.id}`}
                        style={{ minHeight: '34px', padding: '4px 11px', fontSize: '12px' }}
                        onClick={() => {
                          const pack = buildSingleCet6Pack(item.id);
                          if (pack) handleExportJson(item.title, `sparkread-${item.id}.json`, pack);
                        }}
                      >
                        导出
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn-ink"
                      data-testid={`download-pack-${item.id}`}
                      disabled={isBusy || Boolean(batchProgress)}
                      style={{ width: '100%', minHeight: '34px', padding: '4px 12px', fontSize: '12.5px' }}
                      onClick={() => handleDownloadItem(item)}
                    >
                      {isBusy ? '正在下载并清洗入库…' : '下载并加入题库'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (deviceMode === 'tablet') {
    return (
      <div className="split" style={{ gridTemplateColumns: 'minmax(275px, 0.72fr) minmax(0, 1.55fr)' }}>
        <div className="pane">{sourceControlPanel}</div>
        <div className="pane" style={{ overflow: 'hidden' }}>{catalogBrowserPanel}</div>
      </div>
    );
  }

  return (
    <div className="scroller">
      {sourceControlPanel}
      {catalogBrowserPanel}
    </div>
  );
}

Object.assign(window, {
  BUILTIN_PACK_SOURCES,
  SparkReadPackDB,
  smartPackFetch,
  fetchTextWithMirrors,
  githubRawMirrors,
  fetchKaoyanCatalog,
  convertKaoyanJsonToPack,
  fetchGongyiningCatalog,
  fetchCet4Catalog,
  fetchCet6ArchiveCatalog,
  fetchTemCatalog,
  fetchIeltsCatalog,
  convertIeltsExamToPack,
  fetchToeflCatalog,
  fetchGaokaoCatalog,
  convertGongyiningBankToPack,
  convertCet4BankToPack,
  convertCet6BankToPack,
  fetchCustomManifestCatalog,
  normalizeCustomPack,
  validateExamPack,
  getBuiltInCet6BaselinePairs,
  buildBuiltInCet6BaselineCatalog,
  buildSingleCet6Pack,
  buildBuiltInCet6Bundle,
  createSparkReadExamAPI,
  ExamPackHubView
});
