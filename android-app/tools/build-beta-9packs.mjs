#!/usr/bin/env node
/**
 * 构建「英味达内测版」9 套全真题数据包：
 * - 四级 CET-4 × 3 套（2026.06 第2套、2026.06 第1套、2025.12 第1套）：每套含 8 节逐句时间轴精听 + 完整阅读
 * - 六级 CET-6 × 3 套（2026.06 卷一、2026.06 卷二、2025.12 卷一）：每套含 7 节逐句时间轴精听 + 完整阅读
 * - 考研英语 × 3 套（2025 英一、2024 英一、2025 英二）：每套含完形 + Part A 四篇精读 + Part B 新题型（商用纯净层）
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ANDROID_DIR = '/Users/lilzee/Desktop/英味达/android-app';
const SCRATCH = '/Users/lilzee/.gemini/antigravity/brain/7935ee24-4653-4dbb-93dd-8caa6254f2d5/scratch/beta9';
const ASSETS_DIR = path.join(ANDROID_DIR, 'assets/www/assets');
const BETA_AUDIO_DIR = path.join(ANDROID_DIR, 'beta-assets/audio');
const OUT_FILE = path.join(ANDROID_DIR, 'web-src/beta-demo-data.jsx');

function runJsFile(filePath) {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(filePath, 'utf8'), ctx);
  return ctx.window;
}

function splitParagraphBlocks(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s || '').trim()).filter(Boolean);
  return String(raw || '')
    .split(/\n{2,}|\r\n\r\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function normalizeOptionsArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((item, idx) => {
      if (typeof item === 'string') {
        const m = /^\s*\[?\(?([A-O])\)?\]?[\s.:：、)\]-]+([\s\S]+)$/.exec(item.trim());
        if (m) return { key: m[1].toUpperCase(), text: m[2].trim() };
        return { key: String.fromCharCode(65 + idx), text: item.trim() };
      }
      if (item && typeof item === 'object') {
        const k = String(item.key || item.label || item.option || String.fromCharCode(65 + idx)).trim().toUpperCase();
        const t = String(item.text || item.content || item.value || item.word || '').trim();
        return { key: k, text: t };
      }
      return null;
    }).filter((o) => o && o.key && o.text);
  }
  if (typeof raw === 'object') {
    return Object.entries(raw).map(([k, v]) => ({ key: String(k).trim().toUpperCase(), text: String(v || '').trim() }))
      .filter((o) => o.key && o.text);
  }
  return [];
}

function parseListeningEvidence(analysis) {
  const raw = String(analysis || '').trim();
  const locM = /【定位】([\s\S]*?)(?=\n【|$)/.exec(raw);
  let evEn = '';
  if (locM) {
    const lines = locM[1].split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    evEn = lines.filter((l) => /[A-Za-z]{3,}/.test(l) && !/^[\u4e00-\u9fff]/.test(l)).join(' ').trim();
  }
  return evEn;
}

function tokenizeWords(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9'\s]+/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
}

function overlapScore(a, b) {
  const wa = new Set(tokenizeWords(a));
  const wb = new Set(tokenizeWords(b));
  if (!wa.size || !wb.size) return 0;
  let hit = 0;
  for (const w of wa) if (wb.has(w)) hit++;
  return hit / Math.sqrt(wa.size * wb.size);
}

/**
 * 将 Whisper segments 按句拆分（利用 word_timestamps 在句末标点 . ? ! 处精确切分）
 */
function extractWhisperSentences(whisperJson) {
  const out = [];
  for (const seg of whisperJson.segments || []) {
    const words = Array.isArray(seg.words) && seg.words.length ? seg.words : null;
    if (!words) {
      const txt = String(seg.text || '').trim();
      if (txt) out.push({ start: Number(seg.start), end: Number(seg.end), text: txt });
      continue;
    }
    let curWords = [];
    const flush = () => {
      if (!curWords.length) return;
      const text = curWords.map((w) => w.word).join('').replace(/\s+/g, ' ').trim();
      const start = Number(curWords[0].start);
      const end = Number(curWords[curWords.length - 1].end);
      if (text && Number.isFinite(start) && Number.isFinite(end)) {
        out.push({ start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, text });
      }
      curWords = [];
    };
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      curWords.push(w);
      const token = String(w.word || '').trim();
      const next = words[i + 1];
      const gap = next ? Number(next.start) - Number(w.end) : 0;
      const endsSent = /[.?!]["'”’)]*$/.test(token) && !/^(Mr|Mrs|Ms|Dr|St|U\.S|U\.K|p\.m|a\.m|No)\.?$/i.test(token);
      if (endsSent || gap >= 1.15) {
        flush();
      }
    }
    flush();
  }
  return out.filter((s) => s.text && s.end > s.start - 0.05);
}

function buildCet4PaperFromRaw(pid, rawJsPath, piecesWhisperPath, listeningMeta, localAudioName, fallbackAudioId) {
  const rawTxt = fs.readFileSync(rawJsPath, 'utf8');
  const mPush = /window\.CET4_BANKS\.push\s*\(/.exec(rawTxt);
  if (!mPush) throw new Error('Invalid CET4 js: ' + rawJsPath);
  const startPos = mPush.index + mPush[0].length;
  const trimmed = rawTxt.trimEnd();
  const endPos = trimmed.endsWith(');') ? trimmed.length - 2 : (trimmed.endsWith(')') ? trimmed.length - 1 : trimmed.length);
  const raw = JSON.parse(rawTxt.slice(startPos, endPos));
  const pieceWhisperList = JSON.parse(fs.readFileSync(piecesWhisperPath, 'utf8').replace(/\bNaN\b/g, 'null').replace(/\bInfinity\b/g, 'null'));

  const ym = pid.slice(0, 7).replace('-', '.');
  const setNum = pid.split('-')[2] || '1';
  const paperId = `cet4-${pid}`;
  const title = `${ym} 四级真题 · ${raw.source || `${ym} 第${setNum}套`}`;
  const qs = raw.questions || [];

  // 1) Listening (8 granular pieces: News 1-3, Conv 1-2, Pass 1-3)
  const listeningQs = qs.filter((q) => q.type === 'listening');
  const pieces = listeningMeta.pieces || [];
  const pieceDefs = [
    { id: 'news1', labelPrefix: 'News Report 1', cnTopic: 'Section A 新闻报道一' },
    { id: 'news2', labelPrefix: 'News Report 2', cnTopic: 'Section A 新闻报道二' },
    { id: 'news3', labelPrefix: 'News Report 3', cnTopic: 'Section A 新闻报道三' },
    { id: 'conv1', labelPrefix: 'Conversation 1', cnTopic: 'Section B 长对话一' },
    { id: 'conv2', labelPrefix: 'Conversation 2', cnTopic: 'Section B 长对话二' },
    { id: 'pass1', labelPrefix: 'Passage 1', cnTopic: 'Section C 听力篇章一' },
    { id: 'pass2', labelPrefix: 'Passage 2', cnTopic: 'Section C 听力篇章二' },
    { id: 'pass3', labelPrefix: 'Passage 3', cnTopic: 'Section C 听力篇章三' }
  ];

  const listeningSections = [];
  pieces.forEach((piece, idx) => {
    const def = pieceDefs[idx] || { id: `sec${idx + 1}`, labelPrefix: `Section ${idx + 1}`, cnTopic: piece.label };
    const mRange = /(\d+)\s*[–-]\s*(\d+)\s*题/.exec(String(piece.label || ''));
    const qStart = mRange ? Number(mRange[1]) : 1;
    const qEnd = mRange ? Number(mRange[2]) : 25;
    const secQs = listeningQs
      .filter((q) => Number(q.qno) >= qStart && Number(q.qno) <= qEnd)
      .sort((a, b) => Number(a.qno) - Number(b.qno));

    const pw = pieceWhisperList[idx] || { clipStart: Math.max(0, Number(piece.start) - 1.5), clipEnd: Number(piece.end) + 2.5, segments: [] };
    const secSentsRaw = extractWhisperSentences({ segments: pw.segments || [] })
      .filter((s, sIdx) => {
        const t = s.text.trim();
        if (/^(News\s+Report\s+\d|Conversation\s+\d|Passage\s+\d)\.?$/i.test(t)) return false;
        if (sIdx === 0 && /^(?:\d+|One|Two|Three|Stage\s*\d+)\.?$/i.test(t)) return false;
        return s.start <= Number(piece.end) + 0.8;
      });

    const clipStart = secSentsRaw.length
      ? Math.max(0, Math.round((Math.min(Number(piece.start), secSentsRaw[0].start) - 0.8) * 10) / 10)
      : Math.max(0, Math.floor(Number(piece.start) - 1));
    const clipEnd = secSentsRaw.length
      ? Math.round((Math.max(Number(piece.end), secSentsRaw[secSentsRaw.length - 1].end) + 1.5) * 10) / 10
      : Math.ceil(Number(piece.end) + 1.5);

    const sentences = secSentsRaw.map((s, si) => ({
      id: `${def.id}-s${si + 1}`,
      start: Math.round(s.start * 100) / 100,
      end: Math.round(Math.max(s.start + 0.3, s.end) * 100) / 100,
      en: s.text,
      zh: ''
    }));

    const mappedQuestions = secQs.map((q) => {
      const n = Number(q.qno);
      const optsArr = normalizeOptionsArray(q.options);
      const optsObj = {};
      optsArr.forEach((o) => { optsObj[o.key] = o.text; });
      const ansText = optsObj[String(q.answer || '').trim()] || '';
      const evQuote = parseListeningEvidence(q.analysis);

      // 优先用原题【定位】英文句匹配，无定位则用正确答案文本匹配（排除 Question N. 提示句）
      const matchTarget = evQuote || `${q.stem || ''} ${ansText}`;
      let bestIdx = -1;
      let bestScore = 0;
      sentences.forEach((sent, si) => {
        if (/^(Questions?\s+\d|Now\s+listen)/i.test(sent.en)) return;
        const sc = overlapScore(matchTarget, sent.en);
        if (sc > bestScore) {
          bestScore = sc;
          bestIdx = si;
        }
      });
      const evSent = bestIdx >= 0 && bestScore >= 0.14 ? sentences[bestIdx] : null;
      if (evSent && !evSent.qRef) evSent.qRef = n;

      return {
        id: `${paperId}-l-${n}`,
        number: n,
        stem: String(q.stem || '').trim(),
        options: optsObj,
        answer: String(q.answer || '').trim(),
        evidenceSentenceId: evSent ? evSent.id : (sentences[0]?.id || null),
        evidenceQuote: evSent ? evSent.en : evQuote,
        reasonHint: '结合音频定位句子与题干关键词排查错因',
        officialAnalysis: '（已隐藏第三方题解文本；可点击右侧逐句音轨精听定位，或点左下角 AI 讲师深入剖析）'
      };
    });

    listeningSections.push({
      id: def.id,
      label: `${def.labelPrefix} · Q${qStart}–Q${qEnd}`,
      topic: `${def.cnTopic}（${mappedQuestions.length} 题）`,
      durationSec: Math.max(10, clipEnd - clipStart),
      clipStart,
      clipEnd,
      audioUrl: `assets/audio/${localAudioName}`,
      audioFallbackUrl: `https://cdn.jsdelivr.net/gh/gongyining0601/cet-audio@v1.0/cet4/${fallbackAudioId}.m4a`,
      timingAccuracy: 'sentence',
      questions: mappedQuestions,
      sentences
    });
  });

  // 2) Reading (Banked Cloze + Paragraph Matching + 2 Careful Readings)
  const readingSections = [];
  const getReadAnalysis = () => '（已隐藏第三方题解文本；交卷后可一键呼出 AI 讲师结合原文精准拆解）';

  const clozeQs = qs.filter((q) => q.type === 'cloze');
  if (raw.clozePassage && clozeQs.length) {
    const paragraphs = splitParagraphBlocks(
      String(raw.clozePassage).replace(/__(?:\((\d+)\)|(\d+))__/g, (tag, w, p) => '[[BLANK:' + (w || p) + ']]')
    );
    const wordBank = normalizeOptionsArray(clozeQs[0].options).map((o) => ({ key: o.key, word: o.text }));
    readingSections.push({
      id: 'banked',
      type: 'reading_banked',
      label: 'Section A 选词填空',
      title: '选词填空 (Q26–Q35)',
      range: '26–35 题',
      paragraphs,
      wordBank,
      questions: clozeQs.map((q) => {
        const tag = `[[BLANK:${q.qno}]]`;
        const pIdx = paragraphs.findIndex((p) => p.includes(tag));
        return {
          id: `${paperId}-q${q.qno}`,
          number: Number(q.qno),
          answer: String(q.answer || '').trim(),
          evidencePara: pIdx >= 0 ? pIdx + 1 : 1,
          officialAnalysis: getReadAnalysis()
        };
      })
    });
  }

  const matchQs = qs.filter((q) => q.type === 'match');
  if (Array.isArray(raw.matchParagraphs) && raw.matchParagraphs.length && matchQs.length) {
    readingSections.push({
      id: 'matching',
      type: 'reading_matching',
      label: 'Section B 段落匹配',
      title: raw.matchTitle || '长篇阅读信息匹配 (Q36–Q45)',
      range: '36–45 题',
      paragraphs: raw.matchParagraphs.map((p) => ({ label: String(p.label), text: String(p.text || '') })),
      questions: matchQs.map((q) => ({
        id: `${paperId}-q${q.qno}`,
        number: Number(q.qno),
        prompt: String(q.stem || '').trim(),
        answer: String(q.answer || '').trim(),
        evidencePara: String(q.answer || 'A').trim(),
        officialAnalysis: getReadAnalysis()
      }))
    });
  }

  const readPassages = raw.readingPassages || {};
  const readQs = qs.filter((q) => q.type === 'reading').sort((a, b) => Number(a.qno) - Number(b.qno));
  const passageGroups = [];
  if (Array.isArray(readPassages)) {
    readPassages.forEach((p, idx) => {
      passageGroups.push({
        text: p?.text || p?.passage || p,
        qs: readQs.slice(idx * 5, idx * 5 + 5)
      });
    });
  } else {
    // 某些套卷把每个题号（46..50, 51..55）都映射到了同一篇正文，按正文去重合并题组
    const byText = new Map();
    for (const [qnoStr, text] of Object.entries(readPassages).sort((a, b) => Number(a[0]) - Number(b[0]))) {
      const cleanTxt = String(text || '').trim();
      if (!cleanTxt) continue;
      if (!byText.has(cleanTxt)) {
        const grp = { text: cleanTxt, qnos: [] };
        byText.set(cleanTxt, grp);
        passageGroups.push(grp);
      }
      byText.get(cleanTxt).qnos.push(Number(qnoStr));
    }
    passageGroups.forEach((grp, idx) => {
      if (grp.qnos.length > 1) {
        const qSet = new Set(grp.qnos);
        grp.qs = readQs.filter((q) => qSet.has(Number(q.qno)));
      } else {
        const startQ = grp.qnos[0];
        const nextStart = passageGroups[idx + 1] ? passageGroups[idx + 1].qnos[0] : 999;
        grp.qs = readQs.filter((q) => Number(q.qno) >= startQ && Number(q.qno) < nextStart);
      }
    });
  }
  passageGroups.forEach((grp, pi) => {
    const pQs = grp.qs;
    const paragraphs = splitParagraphBlocks(grp.text);
    if (!paragraphs.length || !pQs.length) return;
    const firstQ = pQs[0].qno;
    const lastQ = pQs[pQs.length - 1].qno;
    readingSections.push({
      id: `careful_${pi + 1}`,
      type: 'reading_choice',
      label: `Section C 阅读${pi === 0 ? '一' : '二'}`,
      title: `仔细阅读 · Passage ${pi === 0 ? 'One' : 'Two'} (Q${firstQ}–Q${lastQ})`,
      range: `${firstQ}–${lastQ} 题`,
      paragraphs,
      questions: pQs.map((q) => ({
        id: `${paperId}-q${q.qno}`,
        number: Number(q.qno),
        prompt: String(q.stem || '').trim(),
        options: normalizeOptionsArray(q.options),
        answer: String(q.answer || '').trim(),
        evidencePara: 1,
        officialAnalysis: getReadAnalysis()
      }))
    });
  });

  return {
    listeningPaper: {
      id: paperId,
      examType: 'cet4',
      examLabel: '英语四级 CET-4',
      year: ym,
      title,
      isCustomPack: false,
      sections: listeningSections
    },
    readingPaper: {
      id: paperId,
      examType: 'cet4',
      examLabel: '英语四级 CET-4',
      year: ym,
      title,
      isCustomPack: false,
      sections: readingSections
    }
  };
}

function buildKaoyanPaper(jsonPath, examType, code) {
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const year = String(raw.year || code.slice(0, 4));
  const isEng2 = examType === 'kaoyan2';
  const examLabel = isEng2 ? '考研英语二' : '考研英语一';
  const id = `${examType}-${code}`;
  const title = `${year}年考研${isEng2 ? '英语（二）' : '英语（一）'}真题`;
  const cleanNote = '（商用纯净模式：仅加载真题结构与标准答案；错题后可一键呼叫 AI 讲师结合原文深度解析）';
  const sections = [];

  for (const sec of raw.sections || []) {
    const sTitle = sec.title || '';
    const groups = sec.groups || [];

    if (/Use of English|Cloze/i.test(sTitle) && groups[0]) {
      const g = groups[0];
      const paragraphs = splitParagraphBlocks(g.passage).map((p) => p.replace(/\{\{(\d+)\}\}/g, '[[BLANK:$1]]'));
      const questions = (g.questions || []).map((q) => {
        const blankTag = `[[BLANK:${q.number}]]`;
        const pIdx = paragraphs.findIndex((p) => p.includes(blankTag));
        return {
          id: `${id}-uoe-q${q.number}`,
          number: Number(q.number),
          options: normalizeOptionsArray(q.options),
          answer: String(q.answer || '').trim(),
          evidencePara: pIdx >= 0 ? pIdx + 1 : 1,
          officialAnalysis: cleanNote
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
      continue;
    }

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
            id: `${id}-pa${gi + 1}-q${q.number}`,
            number: Number(q.number),
            prompt: String(q.stem || '').trim(),
            options: normalizeOptionsArray(q.options),
            answer: String(q.answer || '').trim(),
            evidencePara: Math.min(paragraphs.length || 1, Math.max(1, evPara)),
            officialAnalysis: cleanNote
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
      continue;
    }

    if (/Part B/i.test(sTitle) && /Reading/i.test(sTitle) && groups[0]) {
      const g = groups[0];
      const optEntries = normalizeOptionsArray(g.options);
      const passageBlocks = g.passage
        ? splitParagraphBlocks(g.passage).map((txt, idx) => ({
            label: `P${idx + 1}`,
            text: txt.replace(/\{\{(\d+)\}\}/g, '[ __$1__ ]')
          }))
        : [];
      const optBlocks = optEntries.map((o) => ({ label: o.key, text: o.text }));
      const paragraphs = [...passageBlocks, ...optBlocks];
      const matchChoices = optEntries.map((o) => o.key);
      if (matchChoices.length) {
        const questions = (g.questions || []).map((q) => ({
          id: `${id}-pb-q${q.number}`,
          number: Number(q.number),
          prompt: String(q.stem || '').trim() || `请为第 ${q.number} 题选择最恰当的选项 (${matchChoices.join('–')})`,
          answer: String(q.answer || '').trim(),
          evidencePara: String(q.answer || 'A').trim(),
          officialAnalysis: cleanNote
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
    }
  }

  return {
    id,
    examType,
    examLabel,
    year,
    title,
    isCustomPack: false,
    sections
  };
}

// ============================================================
// 组装全部 9 套真题（3 四级 + 3 六级 + 3 考研）
// ============================================================
const oldBeta = runJsFile(OUT_FILE);
const oldCet4Listen = oldBeta.BETA_LISTENING_PAPERS.find((p) => p.id === 'cet4-2026-06-2');
const oldCet4Read = oldBeta.BETA_READING_PAPERS.find((p) => p.id === 'cet4-2026-06-2');
if (!oldCet4Listen || !oldCet4Read) throw new Error('Missing existing verified cet4-2026-06-2');

// 统一标题风格（去掉旧的「内测示范卷」冗余字样，干净清爽）
oldCet4Listen.title = '2026.06 四级真题 · 2026年06月真题·第2套';
oldCet4Read.title = '2026.06 四级真题 · 2026年06月真题·第2套';

const cet4Lm = Object.values(runJsFile(path.join(SCRATCH, 'cet4-listeningMeta.js')))[0];
const cet4Set1 = buildCet4PaperFromRaw(
  '2026-06-1',
  path.join(SCRATCH, 'cet4-2026-06-1.js'),
  path.join(SCRATCH, 'cet4-2026-06-1-pieces-whisper.json'),
  cet4Lm['2026-06-1'],
  'cet4-demo-2026-06-1.m4a',
  '231'
);
const cet4Dec1 = buildCet4PaperFromRaw(
  '2025-12-1',
  path.join(SCRATCH, 'cet4-2025-12-1.js'),
  path.join(SCRATCH, 'cet4-2025-12-1-pieces-whisper.json'),
  cet4Lm['2025-12-1'],
  'cet4-demo-2025-12-1.m4a',
  '222'
);

// 六级 × 3 套（从已精准对齐的 cet6-papers.json & reading-papers.json 提取，音轨指向 beta 40k/24k m4a）
const allCet6Listen = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'cet6-papers.json'), 'utf8'));
const allCet6Read = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'reading-papers.json'), 'utf8'));
const cet6Ids = ['2026-06-set1', '2026-06-set2', '2025-12-set1'];

const betaCet6Listen = cet6Ids.map((pid) => {
  const src = allCet6Listen.find((p) => p.id === pid);
  if (!src) throw new Error('Missing CET6 listening paper: ' + pid);
  const clone = JSON.parse(JSON.stringify(src));
  clone.examType = 'cet6';
  clone.examLabel = '英语六级 CET-6';
  clone.isCustomPack = false;
  clone.sections = clone.sections.map((sec) => {
    const m4aName = `cet6-${pid}-${sec.id}.m4a`;
    const m4aPath = path.join(BETA_AUDIO_DIR, m4aName);
    if (!fs.existsSync(m4aPath)) throw new Error('Missing beta audio file: ' + m4aPath);
    return {
      ...sec,
      audioUrl: `assets/audio/${m4aName}`,
      timingAccuracy: 'sentence'
    };
  });
  return clone;
});

const betaCet6Read = cet6Ids.map((pid) => {
  const src = allCet6Read.find((p) => p.id === pid);
  if (!src) throw new Error('Missing CET6 reading paper: ' + pid);
  const clone = JSON.parse(JSON.stringify(src));
  clone.examType = 'cet6';
  clone.examLabel = '英语六级 CET-6';
  clone.isCustomPack = false;
  return clone;
});

// 考研 × 3 套（2 套英一 + 1 套英二）
const ky2025_1 = buildKaoyanPaper(path.join(SCRATCH, 'ky-2025-1.json'), 'kaoyan1', '2025-1');
const ky2024_1 = buildKaoyanPaper(path.join(SCRATCH, 'ky-2024-1.json'), 'kaoyan1', '2024-1');
const ky2025_2 = buildKaoyanPaper(path.join(SCRATCH, 'ky-2025-2.json'), 'kaoyan2', '2025-2');

const BETA_LISTENING_PAPERS = [
  oldCet4Listen,
  cet4Set1.listeningPaper,
  cet4Dec1.listeningPaper,
  ...betaCet6Listen
];

const BETA_READING_PAPERS = [
  oldCet4Read,
  cet4Set1.readingPaper,
  cet4Dec1.readingPaper,
  ...betaCet6Read,
  ky2025_1,
  ky2024_1,
  ky2025_2
];

// 完整性校验
console.log('=== 听力真题库校验（应为 6 套：3 四级 + 3 六级）===');
for (const p of BETA_LISTENING_PAPERS) {
  const qCnt = p.sections.reduce((a, s) => a + s.questions.length, 0);
  const sCnt = p.sections.reduce((a, s) => a + s.sentences.length, 0);
  const evCnt = p.sections.reduce((a, s) => a + s.questions.filter((q) => q.evidenceSentenceId).length, 0);
  for (const s of p.sections) {
    const rel = s.audioUrl.replace(/^assets\/audio\//, '');
    if (!fs.existsSync(path.join(BETA_AUDIO_DIR, rel))) {
      throw new Error(`Missing audio for ${p.id}/${s.id}: ${rel}`);
    }
  }
  console.log(`  ✅ [${p.examType}] ${p.id} | ${p.sections.length} sections | ${qCnt} Qs | ${sCnt} timed sentences | ${evCnt}/${qCnt} evidence mapped`);
}

console.log('\n=== 阅读真题库校验（应为 9 套：3 四级 + 3 六级 + 3 考研）===');
for (const p of BETA_READING_PAPERS) {
  const qCnt = p.sections.reduce((a, s) => a + s.questions.length, 0);
  console.log(`  ✅ [${p.examType}] ${p.id} | ${p.sections.length} sections | ${qCnt} Qs | ${p.sections.map((s) => s.type).join(', ')}`);
}

const banner = `/* 英味达内测版内置 9 套精选全真题（3 套四级 + 3 套六级 + 3 套考研；含 6 套全逐句对齐本地精听音轨） */\n`;
const outCode =
  banner +
  `window.BETA_LISTENING_PAPERS = ${JSON.stringify(BETA_LISTENING_PAPERS)};\n` +
  `window.BETA_READING_PAPERS = ${JSON.stringify(BETA_READING_PAPERS)};\n`;

fs.writeFileSync(OUT_FILE, outCode, 'utf8');
console.log(`\n🎉 已生成 ${OUT_FILE} (${(Buffer.byteLength(outCode) / 1024).toFixed(1)} KB)`);
