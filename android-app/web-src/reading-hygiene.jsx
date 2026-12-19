/* 阅读卷面净化：统一切除「Directions / Answer Sheet / 答题说明」等考试指令文本。
 *
 * 问题来源：OCR 与第三方题库把卷面指令当成正文段落和章节标题一起抓了进来，
 * 例如 Section B 标题 = "contains information given in one of the paragraphs...
 * Answer Sheet 2. <真正的文章标题>"，渲染层原样照印，用户会读到一大段废话。
 *
 * 三层防线，共用本模块的判定规则：
 * 1. 数据层：装载题库时净化标题（标题不参与批注寻址，改动零风险）；
 * 2. 渲染层：段落/标题再过一遍，已安装的旧题包（存着旧标题）也能被拦下；
 * 3. 导入层：PDF 解析与题包编译时直接丢弃，新导入的试卷从源头就不带。
 *
 * 铁律：正文段落只「隐藏」不「删除」。删段会让 [[BLANK:n]] 的字符偏移与
 * token 下标整体前移，已有手写批注会错位；占位符残留则用等长空格原位中和。
 */
window.ReadingTextHygiene = (function createReadingTextHygiene() {
  const SECTION_TYPE_LABELS = {
    reading_banked: '选词填空',
    reading_matching: '长篇阅读',
    reading_choice: '仔细阅读',
    reading_cloze_mc: '完形填空',
    reading_gap_fill: '七选五',
    listening: '听力',
  };

  // 指令句的强特征：命中任意一条即判定为卷面说明
  const STRONG_PATTERNS = [
    // 必须带冒号/分号：正文里的 "a different direction." 不能命中
    /\bdirections?\s*[;:：]/,
    /^directions?\b/i,
    /\bin this section\b/i,
    // "you will hear/read/choose" 只认祈使语气；"you will not be surprised to hear" 是正常行文
    /\byou (?:will|are going to|are required to|are advised to)\b(?![^.]{0,20}\bnot\b)[^.]{0,40}\b(?:hear|read|choose|select|mark|answer|write|fill)\b/i,
    /\byou (?:should|must)\b[^.]{0,30}\b(?:hear|read|choose|select|mark)\b[^.]{0,30}\b(?:the|each|one|only|answer sheet|paragraph)\b/i,
    /\banswer(?:ing)? the questions? by marking\b/i,
    /\bmark(?:ing)? the corresponding letter\b/i,
    /\bcorresponding letter on answer sheet\b/i,
    /\bparagraph from which the information is derived\b/i,
    /\bcontains? information given in one of the paragraphs\b/i,
    /^(?:each\s+)?(?:statement|sentence)s?\s+contains\b/i,
    /\beach paragraph is marked with a letter\b/i,
    // OCR 常把 may 认成 Tnay/Hay：用通配兜住词形错误
    /\byou \w{1,6} (?:choose|use|select)\b[^.]{0,60}\bmore than once\b/i,
    /\bparagraph more than once\b/i,
    /\byou \w{1,6} (?:choose|use|select)\b[^.]{0,60}\bin the bank\b/i,
    /\beach choice in the bank is identified\b/i,
    /\bread the passage through carefully\b/i,
    /\bpassage through carefully\b/i,
    /\bbefore making your choices\b/i,
    /\bin the bank is identified\b/i,
    /\bquestions? \d+\s*(?:to|through|–|-|—)\s*\d+\s+are based on\b/i,
    /\bselect one word for each blank\b/i,
    /\bchoose the best answer (?:from|to) each question\b/i,
    /\bthere (?:are|is) \d+ (?:questions|statements|passages|blank)\b/i,
    /\b(?:word bank|bank) following the passage\b/i,
    /\bwords? in the bank\b/i,
    /\bwith a single line through\b/i,
    /\bfor each (?:item|blank|question)\b/i,
    /\b(?:five|ten|\d+) (?:blanks|statements|paragraphs)\b/i,
    /第[一二三ⅠⅡⅢIV]卷\s*[（(]/,
    /第[一二]节\s*[（(]/,
    /^(?:注意事项|考试说明|答题说明|答题要求)/,
    /^本试卷共|^满分\s*\d|^考试用时/,
    /^阅读(?:下列|下面)(?:短文|材料|文章)/,
    /根据(?:短文|文章|材料)内容/,
    /在空白处填入/,
    /将答案写在/,
    /回答(?:下列)?问题/,
    /you should spend about \d+ minutes on questions/i,
    /^reading passage\s*\d+\s*$/i,
    /do the following statements agree with/i,
    /in boxes \d+\s*[-–—]\s*\d+\s+on your answer sheet/i,
    /choose the correct (?:letter|heading)/i,
    /drag a heading from the list/i,
    /burningvocabulary|睡着过|关注.{0,8}公众号|扫码|优质\s*app|下载本文档|继续免费阅读|回忆版整理|来源[：:].{0,24}归档/i,
  ];

  // 弱特征词：只在同时出现考试专用锚点时才作为佐证，避免误伤正常行文
  const WEAK_TOKENS = [
    /\bparagraphs?\b/i,
    /\bletters?\b/i,
    /\bblanks?\b/i,
    /\banswer sheet\b/i,
    /\bquestions?\b/i,
    /\bmark(?:ed|ing)?\b/i,
    /\bchoose\b/i,
    /\bselect\b/i,
    /\bstatements?\b/i,
    /\bword bank\b/i,
    /\bcorresponding\b/i,
    /\bchoices?\b/i,
    /\bdirections?\b/i,
    /\bsection\b/i,
  ];

  // 考试专用锚点：只有答题卡、词库、段落字母这类卷面词才可能出现在指令里
  const EXAM_ANCHORS = [
    /\banswer sheet\b/i,
    /\bword bank\b/i,
    /\bcorresponding letter\b/i,
    /\beach paragraph\b/i,
    /\bthe blanks?\b/i,
    /\bmark(?:ing)?\b[^.]{0,40}\bletters?\b/i,
  ];

  const compact = (value) => String(value || '').toLowerCase().replace(/[\s\u00a0]+/g, '');

  function weakScore(sentence) {
    let score = 0;
    for (const pattern of WEAK_TOKENS) if (pattern.test(sentence)) score += 1;
    return score;
  }

  /** 整句是否为卷面指令（Directions / 答题要求 / 答案表说明） */
  function isInstruction(sentence) {
    const text = String(sentence || '').trim();
    if (!text) return false;
    // 空位标记 [[BLANK:26]] 里的 blank 是数据不是说明，先摘掉再判词
    const plain = text.replace(/\[\[[^\]]*\]\]/g, ' ');
    for (const pattern of STRONG_PATTERNS) if (pattern.test(plain)) return true;
    // OCR 常在字母之间插入空格："A nsw er S h eet 2"
    if (/answersheet/.test(compact(plain))) return true;
    if (/directions/.test(compact(plain)) && weakScore(plain) >= 2) return true;
    // 必须命中考试专用锚点才可能是指令；正常文章里出现 direction/answer 等词不算
    if (!EXAM_ANCHORS.some((pattern) => pattern.test(plain))) return false;
    return weakScore(plain) >= 3;
  }

  function splitSentences(text) {
    return String(text || '')
      .split(/(?<=[.!?。！？])\s+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  /** 去掉一段文字里的指令句，保留真正内容 */
  function stripInstructions(text) {
    const sentences = splitSentences(text);
    if (!sentences.length) return '';
    return sentences
      .filter((sentence) => !isInstruction(sentence))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** 整段是不是纯指令（除指令外没有任何内容） */
  function isInstructionOnly(text) {
    const value = String(text || '').trim();
    if (!value) return false;
    if (!isInstruction(value)) return false;
    return stripInstructions(value).length === 0;
  }

  /**
   * 原位中和 OCR 残留的裸占位符（[[GAP]]、[[blank]] 等）。
   * 真空位是 [[BLANK:26]]，其它方括号标记都是抓取残留。
   * 用等长空格替换而不删除，保证字符偏移与 token 下标不变，已有批注不会错位。
   */
  function neutralizePlaceholders(text) {
    return String(text || '').replace(/\[\[\s*(?!BLANK:)[^\[\]]{0,24}\]\]/g, (match) => ' '.repeat(match.length));
  }

  function fallbackTitle(section) {
    const label = SECTION_TYPE_LABELS[section?.type] || '';
    const range = String(section?.range || '').trim();
    if (label && range) return `${label} · ${range}`;
    return label || range || '阅读';
  }

  /**
   * 净化章节标题：切掉指令句，只留真正的文章标题。
   * 标题只剩指令时退回「题型 · 题号范围」，绝不把废话糊到屏幕上。
   */
  function cleanTitle(title, section) {
    const raw = String(title || '').trim();
    const cleaned = stripInstructions(raw);
    if (!cleaned) return isInstruction(raw) || !raw ? fallbackTitle(section) : raw;
    // 切完仍然过长，说明这条"标题"其实是整段说明，退回题型名
    if (cleaned.length > 120) return fallbackTitle(section);
    // 抓取时常把页码水印粘在标题前（"6 ・5 The Curious Case..."），开头的裸数字一律切掉
    const trimmed = cleaned.replace(/^[\s\d·・•.,;:\-–—_]+/, '').trim();
    return trimmed || cleaned;
  }

  /** 段落是否该在界面上隐藏（纯指令段） */
  function isHiddenParagraph(paragraph) {
    const text = paragraph && typeof paragraph === 'object' ? paragraph.text : paragraph;
    return isInstructionOnly(text);
  }

  /**
   * 把 OCR 残留的裸占位符（[[GAP]]、[[blank]] 等）换成等长空格，只用于显示。
   * 真空位 [[BLANK:26]] 不动；长度不变所以字符偏移不受影响。
   */
  function neutralizePlaceholders(text) {
    return String(text || '').replace(/\[\[\s*(?!BLANK:)[^\[\]]{0,24}\]\]/g, (match) => ' '.repeat(match.length));
  }

  /** 章节净化：只清洗标题。段落一律不动，保住批注按下标寻址的既有数据 */
  function sanitizeSection(section) {
    if (!section || typeof section !== 'object') return section;
    const title = cleanTitle(section.title, section);
    return { ...section, title: title || section.label || fallbackTitle(section) };
  }

  function sanitizePaper(paper) {
    if (!paper || !Array.isArray(paper.sections)) return paper;
    return { ...paper, sections: paper.sections.map(sanitizeSection) };
  }

  function sanitizePapers(papers) {
    return Array.isArray(papers) ? papers.map(sanitizePaper) : papers;
  }

  const AD_WATERMARK_RE = /burningvocabulary|睡着过|关注.{0,8}公众号|扫码.{0,8}(?:识别|获取)|优质\s*app|下载本文档|继续免费阅读|回忆版整理|来源[：:].{0,24}归档|^已阅读\d+页/i;

  function cleanProseText(raw) {
    let s = neutralizePlaceholders(String(raw || ''))
      .replace(/https?:\/\/\S*burningvocabulary\S*/gi, ' ')
      .replace(/[（(][\u4e00-\u9fff][^()（）]{0,24}[）)]/g, '')
      .replace(/[◆㊣⊙●■□▲△▼▽★☆]/g, ' ')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/([(\[“])\s+/g, '$1')
      .replace(/\s+([)\]”])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    return s;
  }

  /**
   * 题库下载入库前深度清洗：彻底剔除卷面指令、水印广告、中文词义旁注、孤立脏符号及残缺题目。
   * 仅作用于新下载/新组装且尚未绑定批注坐标的题包，不影响已存在卷柜的数据偏移。
   */
  function deepCleanExamPack(pack) {
    if (!pack || typeof pack !== 'object' || pack.sourceId === 'pdf_import') return pack;
    const cleanPackTitle = String(pack.title || '')
      .replace(/【[^】]{1,8}】/g, '')
      .replace(/\s*睡着过\S*/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const out = { ...pack, title: cleanPackTitle || pack.id };
    if (out.readingPaper && Array.isArray(out.readingPaper.sections)) {
      const cleanedSections = [];
      for (const sec of out.readingPaper.sections) {
        if (!sec || typeof sec !== 'object') continue;
        const type = sec.type;
        const cleanSecTitle = cleanTitle(sec.title, sec);
        let paragraphs = Array.isArray(sec.paragraphs) ? sec.paragraphs : [];
        if (type === 'reading_matching') {
          paragraphs = paragraphs
            .map((p) => ({ ...p, text: cleanProseText(p?.text) }))
            .filter((p) => p.label && p.text && !AD_WATERMARK_RE.test(p.text) && !isInstructionOnly(p.text));
        } else if (type === 'reading_banked' || type === 'reading_cloze_mc') {
          paragraphs = paragraphs
            .map((p) => cleanProseText(p))
            .filter((p) => {
              if (!p) return false;
              if (/\[\[BLANK:\d+\]\]/.test(p)) return true;
              return !AD_WATERMARK_RE.test(p) && !isInstructionOnly(p);
            });
        } else {
          paragraphs = paragraphs
            .map((p) => cleanProseText(p))
            .filter((p) => p && !AD_WATERMARK_RE.test(p) && !isInstructionOnly(p));
        }
        if (!paragraphs.length && !(Array.isArray(sec.figures) && sec.figures.length)) continue;

        let validOptionKeys = null;
        if (type === 'reading_banked' && Array.isArray(sec.wordBank)) {
          validOptionKeys = new Set(sec.wordBank.map((w) => String(w?.key || '').trim()).filter(Boolean));
        } else if (type === 'reading_matching') {
          validOptionKeys = new Set((sec.matchChoices || paragraphs.map((p) => p.label)).map((k) => String(k || '').trim()).filter(Boolean));
        }

        const questions = (sec.questions || [])
          .map((q) => {
            if (!q || typeof q !== 'object') return null;
            const nq = { ...q };
            if (nq.prompt) nq.prompt = cleanProseText(nq.prompt);
            if (nq.stem) nq.stem = cleanProseText(nq.stem);
            if (Array.isArray(nq.options)) {
              nq.options = nq.options
                .map((o) => ({ key: String(o?.key || '').trim(), text: cleanProseText(o?.text) }))
                .filter((o) => o.key && o.text);
              if (nq.options.length < 2) return null;
              const keys = new Set(nq.options.map((o) => o.key));
              if (!keys.has(String(nq.answer || '').trim())) return null;
            } else if (validOptionKeys && !validOptionKeys.has(String(nq.answer || '').trim())) {
              return null;
            }
            if (type === 'reading_banked' || type === 'reading_cloze_mc') {
              const tag = `[[BLANK:${Number(nq.number)}]]`;
              if (!paragraphs.some((p) => p.includes(tag))) return null;
            }
            return nq;
          })
          .filter(Boolean);

        if (!questions.length) continue;
        cleanedSections.push({
          ...sec,
          title: cleanSecTitle || sec.label || fallbackTitle(sec),
          paragraphs,
          questions,
        });
      }
      out.readingPaper = cleanedSections.length
        ? { ...out.readingPaper, title: out.title, sections: cleanedSections }
        : null;
    }

    if (out.listeningPaper && Array.isArray(out.listeningPaper.sections)) {
      const INDONESIAN_RE = /\b(?:Jawaban|karena|percakapan|wanita|pria|tersebut|mengatakan|yang benar)\b/i;
      const PROMO_LINK_RE = /lazynote\.cn|burningvocabulary|微信公众号?|扫码|关注.{0,8}公众号/i;
      const cleanListenLine = (val) => String(val || '').replace(/[▶]/g, '').replace(/[ \t]{2,}/g, ' ').trim();
      const cleanedLSecs = [];
      for (const sec of out.listeningPaper.sections) {
        if (!sec || typeof sec !== 'object') continue;
        const isListenOnly = Boolean(sec.listenOnly);
        const rawTopic = cleanListenLine(sec.topic || sec.title || sec.label);
        const cleanTopic = AD_WATERMARK_RE.test(rawTopic) ? cleanListenLine(sec.label) : rawTopic;

        const sentences = (sec.sentences || [])
          .map((cue) => {
            if (!cue || typeof cue !== 'object') return null;
            const en = cleanProseText(cleanListenLine(cue.en));
            if (!en || AD_WATERMARK_RE.test(en) || INDONESIAN_RE.test(en)) return null;
            let zh = cleanListenLine(cue.zh);
            if (AD_WATERMARK_RE.test(zh) || PROMO_LINK_RE.test(zh) || INDONESIAN_RE.test(zh)) zh = '';
            return { ...cue, en, zh };
          })
          .filter(Boolean);
        if (!sentences.length) continue;

        const questions = (sec.questions || [])
          .map((q) => {
            if (!q || typeof q !== 'object') return null;
            const nq = { ...q };
            if (nq.stem) nq.stem = cleanProseText(nq.stem).replace(/\bconverastion\b/gi, 'conversation');
            if (nq.prompt) nq.prompt = cleanProseText(nq.prompt);
            if (nq.evidenceQuote) nq.evidenceQuote = cleanProseText(cleanListenLine(nq.evidenceQuote));
            if (nq.reasonHint) nq.reasonHint = INDONESIAN_RE.test(nq.reasonHint) ? '' : cleanListenLine(nq.reasonHint);
            let analysis = String(nq.officialAnalysis || '').trim();
            if (INDONESIAN_RE.test(analysis) || PROMO_LINK_RE.test(analysis) || AD_WATERMARK_RE.test(analysis)) {
              analysis = '';
            }
            nq.officialAnalysis = analysis;
            if (!nq.options || typeof nq.options !== 'object' || Array.isArray(nq.options)) return null;
            const cleanOpts = {};
            for (const [k, v] of Object.entries(nq.options)) {
              const key = String(k || '').trim();
              const val = cleanProseText(cleanListenLine(v));
              if (key && val) cleanOpts[key] = val;
            }
            if (Object.keys(cleanOpts).length < 2) return null;
            if (!Object.prototype.hasOwnProperty.call(cleanOpts, String(nq.answer || '').trim())) return null;
            nq.options = cleanOpts;
            if (nq.evidenceSentenceId && !sentences.some((s) => s.id === nq.evidenceSentenceId)) {
              nq.evidenceSentenceId = sentences[0].id;
            }
            return nq;
          })
          .filter(Boolean);

        if (!isListenOnly && !questions.length) continue;
        cleanedLSecs.push({
          ...sec,
          topic: cleanTopic,
          title: cleanTitle(sec.title || cleanTopic, sec) || cleanTopic,
          sentences,
          questions: isListenOnly ? [] : questions,
        });
      }
      out.listeningPaper = cleanedLSecs.length
        ? { ...out.listeningPaper, title: out.title, sections: cleanedLSecs }
        : null;
    }

    return out;
  }

  return {
    SECTION_TYPE_LABELS,
    isInstruction,
    isInstructionOnly,
    stripInstructions,
    neutralizePlaceholders,
    isHiddenParagraph,
    cleanTitle,
    sanitizeSection,
    sanitizePaper,
    sanitizePapers,
    deepCleanExamPack,
  };
})();
