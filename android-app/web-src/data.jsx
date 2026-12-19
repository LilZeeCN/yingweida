const ERROR_DIAG_TAGS = [
  "连读/弱读吞音",
  "核心词未识别",
  "同义替换反应慢",
  "干扰项陷阱",
  "走神漏听主旨",
  "否定/转折信号漏掉"
];

const CET6_PAPERS = (function loadCet6Papers() {
  try {
    // 内测版先注入 window.BETA_LISTENING_PAPERS 并短路，不抓取完整题库 JSON（beta 包不携带大题库资源）
    if (Array.isArray(window.BETA_LISTENING_PAPERS)) return window.BETA_LISTENING_PAPERS;
    const request = new XMLHttpRequest();
    request.open('GET', 'assets/cet6-papers.json', false);
    request.send(null);
    if (request.status === 200) {
      const parsed = JSON.parse(request.responseText);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (error) { if (window.console) console.error("听力题库加载失败: assets/cet6-papers.json"); }
  return [];
})();

const INITIAL_ERROR_MEMORIES = [
  {
    "id": "mem-2025-06-s1-q3",
    "paperId": "2025-06-set1",
    "paperTitle": "2025年06月六级真题 · 卷一",
    "sectionId": "conv1",
    "qId": "2025-06-s1-q3",
    "qNumber": 3,
    "chosen": "A",
    "correct": "D",
    "errorTags": [
      "同义替换反应慢",
      "核心词未识别"
    ],
    "userReason": "听到经理语气很生气但没反应过来 indignant 就是愤怒（indignation），结果错选成了 A 选项 Frustration。",
    "evidenceSentenceId": "s15",
    "evidenceText": "Well, I'll have you know, my manager is rather indignant that it's taken you this long to come.I understand it might not be your fault, but nevertheless, you should know what the feeling is around here.",
    "audioRange": [
      39.09,
      51.08
    ],
    "weaknessDimension": "态度情绪高阶形容词同义替换",
    "createdAt": "2026-11-16 21:14"
  }
];

const INITIAL_VOCAB = [
  {
    "word": "delegate",
    "pos": "v",
    "phonetic": "'dɛləgɪt",
    "meaning": "(v) 委派…为代表；授权，把（工作、权力等）委托给",
    "status": "learning",
    "source": "2023.12 第一套 Conv 1",
    "sentence": "I recommend you think about delegating some responsibilities to someone else.",
    "addedAt": "今天 17:10"
  },
  {
    "word": "alleviate",
    "pos": "v",
    "phonetic": "ə'livɪet",
    "meaning": "(v) 减轻，缓和，缓解（痛苦、困难等）",
    "status": "familiar",
    "source": "2023.12 第一套 Conv 2",
    "sentence": "I've spent the last two decades trying to alleviate the problem.",
    "addedAt": "今天 17:12"
  }
];

const IRREGULAR_LEMMAS = {
  took: 'take', taken: 'take', went: 'go', gone: 'go',
  saw: 'see', seen: 'see', knew: 'know', known: 'know',
  came: 'come', ran: 'run', made: 'make', said: 'say',
  found: 'find', gave: 'give', given: 'give', told: 'tell',
  felt: 'feel', left: 'leave', meant: 'mean', held: 'hold',
  wrote: 'write', written: 'write', began: 'begin', begun: 'begin',
  responsibilities: 'responsibility', consequences: 'consequence',
  ingredients: 'ingredient', issues: 'issue', advisers: 'adviser'
};

function lemmatizeWord(raw, dict) {
  if (!raw || !dict) return '';
  const w = raw.toLowerCase().replace(/[^a-z'-]/g, '').trim();
  if (!w) return '';
  if (Object.prototype.hasOwnProperty.call(dict, w)) return w;
  if (IRREGULAR_LEMMAS[w] && dict[IRREGULAR_LEMMAS[w]]) return IRREGULAR_LEMMAS[w];

  const candidates = [];
  if (w.endsWith('ies') && w.length > 4) candidates.push(w.slice(0, -3) + 'y');
  if (w.endsWith('ied') && w.length > 4) candidates.push(w.slice(0, -3) + 'y');
  if (w.endsWith('ing') && w.length > 5) {
    candidates.push(w.slice(0, -3), w.slice(0, -3) + 'e', w.slice(0, -4));
  }
  if (w.endsWith('ed') && w.length > 4) {
    candidates.push(w.slice(0, -2), w.slice(0, -1), w.slice(0, -3));
  }
  if (w.endsWith('es') && w.length > 3) candidates.push(w.slice(0, -2), w.slice(0, -1));
  if (w.endsWith('s') && w.length > 3) candidates.push(w.slice(0, -1));
  if (w.endsWith('ly') && w.length > 4) candidates.push(w.slice(0, -2));

  for (const c of candidates) {
    if (dict[c]) return c;
  }
  return w;
}

// 查词结果缓存：token 渲染每帧重复查询同一批词，模块级缓存避免反复词形还原与新建结果对象
const _dictLookupCache = new Map();
let _dictLookupCacheKey = null;
function lookupOfflineDict(raw, dict) {
  if (!dict) return null;
  if (_dictLookupCacheKey !== dict) {
    _dictLookupCache.clear();
    _dictLookupCacheKey = dict;
  }
  if (_dictLookupCache.has(raw)) return _dictLookupCache.get(raw);
  const lemma = lemmatizeWord(raw, dict);
  const entry = dict[lemma] || dict[raw.toLowerCase()];
  const result = (!entry || typeof entry !== 'object') ? null : {
    word: lemma,
    matchedFrom: raw,
    pos: entry.pos || '',
    pronunciation: entry.phonetic || '',
    meaning: entry.meaning || '',
    examples: entry.examples || []
  };
  _dictLookupCache.set(raw, result);
  return result;
}

const wordSentenceSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('en', { granularity: 'sentence' })
  : null;

function wordContextSentence(text, word, offset) {
  const source = String(text || '');
  const sentences = wordSentenceSegmenter
    ? wordSentenceSegmenter.segment(source)
    : Array.from(source.matchAll(/.+?(?:[.!?。！？]+["'”’)\]]*(?=\s|$)|$)/gs),
      (match) => ({ segment: match[0], index: match.index }));
  const target = word.toLowerCase();
  const lemma = { [target]: true };
  let first = '';
  let matching = '';
  for (const { segment, index } of sentences) {
    const sentence = segment.trim();
    if (!sentence) continue;
    if (offset >= index && offset < index + segment.length) return sentence;
    if (!first && /[a-z]/i.test(sentence)) first = sentence;
    if (!matching && sentence.match(/[a-z]+(?:['’][a-z]+)?/gi)?.some((token) => lemmatizeWord(token, lemma) === target)) {
      matching = sentence;
    }
  }
  return matching || first;
}

function formatTimeSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function examPaperMetadata(paper) {
  const id = String(paper.id || '');
  const year = /(?:19|20)\d{2}/.exec(String(paper.year || paper.title || id))?.[0] || '';
  const month = /(?:19|20)\d{2}\s*(?:年|[.\-/])\s*(12|0?6)(?!\d)/.exec(String(paper.year || paper.title || id))?.[1];
  const set = /(?:set|\d{4}-(?:06|12)-)([123])(?:$|\D)/i.exec(id)?.[1]
    || /卷([一二三])|第([一二三])套/.exec(paper.title || '')?.slice(1).find(Boolean);
  return { year, month: month ? month.padStart(2, '0') : '', set: ({ 一: '1', 二: '2', 三: '3' })[set] || set, exam: paper.examType || 'cet6' };
}

function resolveOnDemandQuestionContext(query, memories, activePaperId, activeSectionId, answers, opts = {}) {
  const text = String(query || '').normalize('NFKC').trim();
  const rPapers = opts.readingPapers || window.ALL_READING_PAPERS || window.CET6_READING_PAPERS || [];
  const lPapers = opts.listeningPapers || window.ALL_LISTENING_PAPERS || window.CET6_PAPERS || [];
  const yearMatch = /((?:19|20)\d{2})(?:\s*(?:年|[.\-/])?\s*(12|0?6)(?!\d)\s*月?)?/.exec(text);
  const setMatch = /卷\s*([一二三123])|set\s*([123])\b|(?:第\s*)?([一二三123])\s*(?:套|卷)/i.exec(text);
  const examHint = /考研.{0,5}(?:英语)?[（(]?(?:二|2)|英语二/.test(text) ? 'kaoyan2'
    : /考研.{0,5}(?:英语)?[（(]?(?:一|1)|英语一/.test(text) ? 'kaoyan1'
      : /四级|cet[ -]?4/i.test(text) ? 'cet4' : /六级|cet[ -]?6/i.test(text) ? 'cet6'
        : /考研/.test(text) ? 'kaoyan' : null;
  const domainHint = /听力|精听|conversation|recording/i.test(text) ? 'listening'
    : /阅读|精读|完形|选词|长篇|段落匹配|新题型|text\s*[1-4]/i.test(text) ? 'reading' : null;
  const sectionHint = /完形|use of english/i.test(text) ? ['cloze_uoe']
    : /选词|banked/i.test(text) ? ['banked']
      : /长篇|段落匹配/i.test(text) ? ['matching']
        : /新题型|part\s*b/i.test(text) ? ['matching_pb'] : null;
  const readingPart = /(?:第|阅读|text\s*)([一二三四1234])(?:篇|\b)|第([一二三四1234])篇/i.exec(text);
  const digits = { 一: '1', 二: '2', 三: '3', 四: '4' };
  const partRaw = readingPart?.[1] || readingPart?.[2];
  const wantedPart = partRaw && (digits[partRaw] || partRaw);
  const setValue = setMatch && (setMatch[1] || setMatch[2] || setMatch[3]);
  const set = digits[setValue] || setValue;
  const qMatch = /(?:\bq|第)\s*(\d{1,3})(?=\D|$)|(?<!\d)(\d{1,2})\s*(?:题|空)/i.exec(text);
  const sameQuestion = /这[一道题]+|上[一道题]+|刚才|继续|为什么|再讲/.test(text);
  const recent = opts.recentTarget;
  const explicitPaper = Boolean(yearMatch || set || examHint);
  const canContinue = recent && !explicitPaper && !domainHint && !sectionHint && !wantedPart && !/本节|当前|现在这套/.test(text);
  const questionNumber = qMatch ? Number(qMatch[1] || qMatch[2]) : canContinue && sameQuestion ? recent.questionNumber : null;
  const targetPaperId = canContinue && (sameQuestion || qMatch) ? recent.paperId : activePaperId;
  const targetSectionId = canContinue && sameQuestion && !qMatch ? recent.sectionId : activeSectionId;
  const target = (rPapers.find((p) => p.id === targetPaperId) || lPapers.find((p) => p.id === targetPaperId));
  const activeMeta = target ? examPaperMetadata(target) : {};
  if (!questionNumber) return { matched: false, requested: Boolean(qMatch) };

  const requestedExam = examHint || activeMeta.exam;
  const candidates = [];
  for (const [domain, papers] of [['reading', rPapers], ['listening', lPapers]]) {
    if (domainHint && domainHint !== domain) continue;
    for (const paper of papers) {
      if (!explicitPaper && paper.id !== targetPaperId) continue;
      const meta = examPaperMetadata(paper);
      if (requestedExam && requestedExam !== meta.exam && !(requestedExam === 'kaoyan' && meta.exam.startsWith('kaoyan'))) continue;
      if (yearMatch && meta.year !== yearMatch[1]) continue;
      if (yearMatch?.[2] && meta.month !== yearMatch[2].padStart(2, '0')) continue;
      if (!yearMatch && explicitPaper && activeMeta.year && meta.year !== activeMeta.year) continue;
      if (!yearMatch && !examHint && activeMeta.month && meta.month !== activeMeta.month) continue;
      if (set && set !== meta.set) continue;
      for (const section of paper.sections) {
        if (sectionHint && !sectionHint.includes(section.id)) continue;
        if (wantedPart && domain === 'reading' && !['reading' + wantedPart, 'reading_pa' + wantedPart].includes(section.id)) continue;
        const question = section.questions.find((q) => q.number === questionNumber);
        if (!question) continue;
        candidates.push({ domain, paper, section, question, meta });
      }
    }
  }
  const prefer = (filter) => {
    const filtered = candidates.filter(filter);
    if (filtered.length) candidates.splice(0, candidates.length, ...filtered);
  };
  if (!explicitPaper) prefer((c) => c.section.id === targetSectionId);
  if (/英语研习室|cet.practice/i.test(text)) prefer((c) => c.paper.id.startsWith('cetpractice-'));
  if (explicitPaper && candidates.some((c) => c.paper.id === targetPaperId)) prefer((c) => c.paper.id === targetPaperId);
  if (explicitPaper && !set && !examHint) prefer((c) => c.meta.set && c.meta.set === activeMeta.set);
  if (candidates.length !== 1) return { matched: false, requested: true, ambiguous: candidates.length > 1 };

  const { domain, paper, section, question: q } = candidates[0];
  const version = coachRevision(paper, section);
  const mem = memories.find((m) => m.paperId === paper.id && m.sectionId === section.id
    && (m.revision || '') === version && m.language !== 'zh' && Number(m.qNumber) === q.number);
  // 作答是用 coachSelectionKey 写入的（见 app.jsx 的 setAnswers），这里必须用同一个键读。
  // 若用 coachOutcomeKey，只要 practiceRevision ≠ selectionRevision（保留选项重导入后即如此），
  // 就读不到用户选项，AI 复盘里的「你选了 X」会凭空消失。
  const userChosen = answers[coachSelectionKey(paper, section, q.id, 'en')] || mem?.chosen || '';
  const result = {
    matched: true, domain, paperId: paper.id, revision: version, paperTitle: paper.title,
    sectionId: section.id, sectionLabel: section.label, questionNumber: q.number, questionId: q.id,
    questionStem: q.prompt || q.stem || ('第 ' + q.number + ' 题'),
    options: q.options || section.wordBank || section.matchChoices || [],
    correctAnswer: q.answer, userChosen, userReason: mem?.userReason || '',
    officialAnalysis: q.officialAnalysis || q.analysis || '',
  };
  if (domain === 'reading') {
    // paragraphs 缺失时不能直接下标访问：下面第 262 行本来就有 Array.isArray 检查，
    // 说明这一层允许没有原文（例如只有图片的题图卷），这两行漏了守卫会直接崩。
    const paragraphs = Array.isArray(section.paragraphs) ? section.paragraphs : [];
    const para = section.type === 'reading_matching'
      ? paragraphs.find((p) => p && p.label === String(q.evidencePara))?.text
      : paragraphs[Number(q.evidencePara) - 1];
    result.evidenceQuote = (q.evidenceQuote || para || '').replace(/\[\[BLANK:(\d+)\]\]/g, '(__$1__)');
    if (!result.evidenceQuote && Array.isArray(section.paragraphs) && section.paragraphs.length) {
      result.fullPassagePreview = section.paragraphs.map((p, idx) => {
        const label = section.type === 'reading_matching' && p?.label ? p.label : String(idx + 1);
        const text = typeof p === 'string' ? p : (p?.text || '');
        return `[P${label}] ${text.replace(/\[\[BLANK:(\d+)\]\]/g, '(__$1__)')}`;
      }).join('\n').slice(0, 2500);
    }
    result.readingJump = {
      key: 'reading-' + paper.id + '-' + q.id, paperId: paper.id, sectionId: section.id, revision: version,
      questionNumber: q.number, targetPara: para ? q.evidencePara : null,
      title: paper.title + ' · Q' + q.number, note: para ? '打开题目与证据段' : '打开题目 · 题源未提供证据段',
    };
    if (section.type === 'reading_banked') {
      const word = section.wordBank.find((entry) => entry.key === q.answer)?.word;
      if (word) result.wordBankHint = '正解 ' + q.answer + ') ' + word;
    }
  } else {
    const cue = section.sentences.find((s) => s.id === q.evidenceSentenceId);
    const coarse = section.timingAccuracy === 'section';
    result.evidenceQuote = q.evidenceQuote || (!coarse ? cue?.en : '') || '';
    if (cue && section.audioUrl && cue.end > cue.start) {
      result.listeningClip = {
        key: 'listening-' + paper.id + '-' + q.id, paperId: paper.id, sectionId: section.id, revision: version,
        sentenceId: cue.id, start: cue.start, end: cue.end,
        title: paper.title + ' · Q' + q.number + (coarse ? ' 整段音频' : ' 证据句'),
        note: coarse ? '题源只提供段级定位' : section.label,
      };
    }
  }
  return result;
}

Object.assign(window, {
  ERROR_DIAG_TAGS,
  CET6_PAPERS,
  INITIAL_ERROR_MEMORIES,
  INITIAL_VOCAB,
  lookupOfflineDict,
  formatTimeSec,
  resolveOnDemandQuestionContext
});
