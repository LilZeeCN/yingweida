/* PDF 导入 Agent：把 PdfSource 的"页 → 行"中间模型收敛成 Pack v1。
 *
 * 架构是固定 DAG，不是自由漫游的 agent：
 *   flatten → segment → parse → answers → compile → validate
 * 规则优先，模型只作为可选工具（Phase 2 接入），所有输出都必须通过题号
 * 连续性与 validateExamPack 校验。每个阶段写 trace，复核页据此显示置信度。 */

const PDF_SECTION_LABELS = {
  reading_banked: '选词填空',
  reading_matching: '长篇阅读',
  reading_choice: '仔细阅读',
  reading_cloze_mc: '完形填空',
  reading_gap_fill: '七选五',
  listening: '听力',
};

const PDF_EXAM_LABELS = {
  cet4: '英语四级 CET-4', cet6: '英语六级 CET-6',
  kaoyan1: '考研英语一', kaoyan2: '考研英语二', gaokao: '高考英语',
};

// 各考种的题号先验区间，用作分节、答案对齐和拆题的最后一道锚
const PDF_EXAM_PRIORS = {
  cet4: [[1, 25, 'listening'], [26, 35, 'reading_banked'], [36, 45, 'reading_matching'], [46, 55, 'reading_choice']],
  cet6: [[1, 25, 'listening'], [26, 35, 'reading_banked'], [36, 45, 'reading_matching'], [46, 55, 'reading_choice']],
  kaoyan1: [[1, 20, 'reading_cloze_mc'], [21, 40, 'reading_choice'], [41, 45, 'reading_matching']],
  kaoyan2: [[1, 20, 'reading_cloze_mc'], [21, 40, 'reading_choice'], [41, 45, 'reading_matching']],
  // 新高考全国卷：阅读 21–35，七选五 36–40，完形 41–55，语法填空 56–65（无选项，跳过）
  gaokao: [[21, 35, 'reading_choice'], [36, 40, 'reading_gap_fill'], [41, 55, 'reading_cloze_mc'], [56, 65, 'grammar_fill']],
};

const PDF_SKIP_TYPES = new Set(['writing', 'translation', 'grammar_fill']);
const PDF_QA_RE = /^\s*(\d{1,3})\s*[.、)．:：]\s*(?=\S)/;
const PDF_QA_SPACE_RE = /^\s*(\d{1,3})\s+(?=[A-Z“"(\u4e00-\u9fff])/;
const PDF_OPTION_RE = /^\s*([A-H])\s*[.、)．:：]\s*(.*)$/;
const PDF_BANK_RE = /^\s*([A-O])\s*[.、)．:：]\s*(.*)$/;
const PDF_INLINE_OPTION_RE = /(^|\s)([A-H])\s*[.、)．:：]\s*/g;

function pdfNormalize(value) {
  return String(value || '')
    .replace(/[\u00a0\u3000]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function pdfStripKnownPromotion(value) {
  return pdfNormalize(value)
    .replace(/(?:本试卷|本套试题)\s*由\s*(?:微信\s*)?公众号[^，。；]{1,45}(?:排版整理|整理发布)(?:[，,]\s*欢迎)?/g, '')
    .replace(/(?:加入|添加|欢迎加入)\s*[^。；!?]{0,24}?QQ\s*群\s*[:：]?\s*\d{5,13}[。.]?/gi, '')
    .replace(/(?:[vw]\s*x|v\s*信|微信)?\s*公\s*众\s*号\s*[\p{L}\p{N}_-]{1,24}\s*(?:[，,、]\s*)?QQ\s*群\s*[:：]?\s*\d{5,13}\b/giu, '')
    .replace(/[ \t]+([)）。，、；])/g, '$1')
    .trim();
}

function pdfNeedsPromotionReview(text) {
  return /公\s*众\s*号|微\s*信\s*号|(?:QQ|Q\s*Q)\s*群|扫码\s*(?:关注|获取|进群)|(?:关注|加群).{0,24}(?:领|下载|资料)|(?:教辅|试卷|英语资料).{0,20}(?:排版整理|获取方式)/i.test(text);
}

function pdfPublishableLine(line) {
  const clean = pdfStripKnownPromotion(line.text);
  return line.qualityReviewed || !pdfNeedsPromotionReview(clean) ? clean : '';
}

function pdfJoinWrapped(left, right) {
  const a = pdfNormalize(left);
  const b = pdfNormalize(right);
  if (!a) return b;
  if (!b) return a;
  if (/-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  return a + ' ' + b;
}

function pdfJoinLines(values) {
  return values.reduce((text, value) => pdfJoinWrapped(text, value), '').replace(/\s+/g, ' ').trim();
}

function pdfQnumOf(line) {
  const text = pdfNormalize(typeof line === 'string' ? line : line?.text);
  const match = PDF_QA_RE.exec(text) || PDF_QA_SPACE_RE.exec(text);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isInteger(number) && number >= 1 && number <= 200 ? number : null;
}

function pdfStripQnum(text) {
  return pdfNormalize(text).replace(/^\d{1,3}\s*[.、)．:：]?\s*/, '');
}

function pdfOptionOf(text) {
  const match = PDF_OPTION_RE.exec(pdfNormalize(text));
  return match ? { key: match[1], text: pdfNormalize(match[2]) } : null;
}

function pdfSplitInlineOptions(text) {
  const source = pdfNormalize(text);
  const collect = (regex) => {
    const marks = [];
    for (const match of source.matchAll(regex)) {
      marks.push({
        key: match[2] || match[1],
        start: match.index + match[0].length,
        markStart: match.index,
      });
    }
    return marks;
  };
  let marks = collect(/(^|\s)([A-H])\s*[.、)．:：]\s*/g);
  if (marks.length < 2) {
    // 紧凑排版：A.ideasB.jokesC.memoriesD.discoveries，选项之间没有空格
    marks = collect(/([A-H])\s*[.、)．:：]\s*/g);
    if (marks.length < 3) return null;
  }
  for (let i = 1; i < marks.length; i += 1) {
    if (marks[i].key <= marks[i - 1].key) return null;
  }
  return marks.map((mark, index) => {
    const end = index + 1 < marks.length ? marks[index + 1].markStart : source.length;
    return { key: mark.key, text: pdfNormalize(source.slice(mark.start, end)) };
  });
}

// 把 `__26__`、`(26)`、`26. ____` 等写法统一成 [[BLANK:26]]
function pdfNormalizeBlanks(text) {
  return String(text || '')
    .replace(/[_＿]{2,}\s*[\(（]\s*(\d{1,3})\s*[\)）]\s*[_＿]*/g, (_, n) => `[[BLANK:${n}]]`)
    .replace(/[\(（]\s*(\d{1,3})\s*[\)）]\s*[_＿]{2,}/g, (_, n) => `[[BLANK:${n}]]`)
    .replace(/[_＿]{2,}\s*(\d{1,3})\s*[_＿]{2,}/g, (_, n) => `[[BLANK:${n}]]`)
    .replace(/[_＿]{3,}/g, '____');
}

function pdfIsDirections(text) {
  const value = pdfNormalize(text);
  // 与题库净化共用同一套判定：覆盖 "contains information given in one of the paragraphs"、
  // "Answer Sheet 2"、OCR 拆字等此前只在教育考试卷里出现的变体
  if (window.ReadingTextHygiene?.isInstruction(value)) return true;
  return /^(?:directions?|说明|注意事项|答题说明|考试说明)\s*[:：]?/i.test(value)
    || /^in this section[,，]/i.test(value)
    || /^you (?:will|are going to) hear/i.test(value)
    || /^there (?:are|is) .{0,40}(?:questions?|passages?)/i.test(value)
    // 国内卷常见指令
    || /^阅读(?:下列|下面|下面短文|下面材料)/.test(value)
    || /^从每题所给的/.test(value)
    || /^从短文后的选项中/.test(value)
    || /^根据(?:短文|文章|材料)内容\s*[，,]?\s*(?:从|选择|选出)/.test(value)
    || /^在空白处填入/.test(value)
    || /^将答案写在/.test(value)
    || /^选项中有/.test(value)
    || /^第[一二]节\s*[（(]/.test(value)
    || /^注意\s*[:：]/.test(value)
    || /^\d+\s*[.、]\s*(?:答题前|作答|非选择题|考生必须|把答案|写作词数|续写词数)/.test(value)
    || /^本试卷共|^满分\s*\d|^考试用时/.test(value);
}

function pdfIsProtectedHeading(text) {
  const value = pdfNormalize(text);
  return /^(?:part|section|directions|conversation|news report|recording|lecture|interview|passage|text|listening|writing|translation)\b/i.test(value)
    || /选词填空|长篇阅读|段落匹配|仔细阅读|完形填空|听力|写作|翻译|参考答案|答案/.test(value)
    || /^第[一二三四五六]部分|^第[一二]节|注意事项|考试说明/.test(value);
}

function pdfDetectHeading(text) {
  const value = pdfNormalize(text);
  if (!value || value.length > 160) return null;
  // 很多学校卷答案页只写「答案」两个字；只有整行就是答案标题才算，避免正文里的“答案”误判
  if (value.length <= 60 && (/参考答案|答案与解析|answer\s*key|key\s+to/i.test(value)
      || /^答案(?:$|[：:（(与和\s])/.test(value))) {
    return { kind: 'answer', label: value };
  }
  if (/^(?:注意事项|考试说明|答题说明|本试卷共|满分\s*\d|考试用时)/.test(value)) {
    return { kind: 'front', label: value };
  }
  const cnPart = /^第([一二三四五六])部分\s*(.*)$/.exec(value);
  if (cnPart) {
    const body = cnPart[2] || '';
    if (/写作|writing/i.test(body)) return { kind: 'part', part: 'writing', label: value };
    if (/听力|listening/i.test(body)) return { kind: 'part', part: 'listening', label: value };
    if (/语言(?:知识)?运用|language/i.test(body)) return { kind: 'part', part: 'language', label: value };
    if (/阅读|reading/i.test(body)) return { kind: 'part', part: 'reading', label: value };
    return { kind: 'part', part: 'other', label: value };
  }
  const cnSub = /^第([一二])节/.exec(value);
  if (cnSub) return { kind: 'subsection', index: cnSub[1] === '一' ? 1 : 2, label: value };
  const isPart = /^(?:part|section)\b/i.test(value);
  // 题型必须出现在行首才算标题；正文里出现 "writings"/"listening to music" 不能误判成新题型
  const typeAtStart = /^(?:选词填空|长篇阅读|段落匹配|仔细阅读|完形填空|七选五|语法填空|听力|写作|翻译)/.test(value)
    || /^(?:banked\s*cloze|matching|careful\s*reading|reading\s+comprehension|use\s+of\s+english|cloze)\b/i.test(value)
    || /^(?:writing|translation)\s*(?:$|[（(]|section\b|part\b|task\b)/i.test(value)
    || /^listening\s*(?:$|[（(]|comprehension|section\b|part\b|test\b)/i.test(value);
  if (!isPart && !typeAtStart) return null;
  if (/写作|writing/i.test(value)) return { kind: 'skip', type: 'writing', label: value };
  if (/翻译|translation/i.test(value)) return { kind: 'skip', type: 'translation', label: value };
  if (/语法填空|grammar\s*fill/i.test(value)) return { kind: 'skip', type: 'grammar_fill', label: value };
  let type = null;
  if (/听力|listening/i.test(value)) type = 'listening';
  else if (/七选五|gap\s*fill/i.test(value)) type = 'reading_gap_fill';
  else if (/选词填空|banked\s*cloze/i.test(value)) type = 'reading_banked';
  else if (/长篇阅读|段落匹配|matching/i.test(value)) type = 'reading_matching';
  else if (/完形填空|use\s+of\s+english|cloze/i.test(value)) type = 'reading_cloze_mc';
  else if (/仔细阅读|reading\s+comprehension|careful\s*reading/i.test(value)) type = 'reading_choice';
  return { kind: 'section', type, label: value };
}

function pdfInferSectionType(section) {
  const text = section.lines.map((line) => line.text).join('\n');
  const numbers = section.lines.map((line) => pdfQnumOf(line)).filter((n) => n != null);
  const hasBlank = /\[\[BLANK:\d+\]\]|[_＿]{2,}\s*[\(（]?\d{1,2}[\)）]?\s*[_＿]*/.test(text);
  if (/短文后的选项|七选五|选项中有两项为多余/.test(text)) return 'reading_gap_fill';
  if (/语法填空|在空白处填入/.test(text)) return 'grammar_fill';
  if (/conversation|news report|recording|lecture|interview|questions?\s+\d+\s*(?:to|-|–)\s*\d+/i.test(text)
      && numbers.length && numbers.every((n) => n <= 25)) return 'listening';
  if (hasBlank && numbers.some((n) => n >= 26 && n <= 35)) return 'reading_banked';
  if (hasBlank && numbers.length && numbers.every((n) => n <= 20)) return 'reading_cloze_mc';
  if (/^[A-G]\s*[.、)]/m.test(text) && numbers.some((n) => n >= 36 && n <= 45)) return 'reading_matching';
  if (numbers.some((n) => n >= 41 && n <= 55) && /完形|cloze|选项/.test(text)) return 'reading_cloze_mc';
  if (numbers.length) return 'reading_choice';
  return null;
}

function pdfFlattenDocument(doc, trace) {
  const pageCount = doc.pages.length;
  const counts = new Map();
  for (const page of doc.pages) {
    const seen = new Set();
    for (const line of page.lines) {
      const key = pdfPublishableLine(line).replace(/\d+/g, '#').toLowerCase();
      if (!key || key.length > 90 || seen.has(key)) continue;
      seen.add(key);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const repeated = new Set([...counts].filter(([, count]) => count >= Math.max(3, Math.ceil(pageCount * 0.5)))
    .map(([key]) => key));
  const lines = [];
  let dropped = 0;
  for (const page of doc.pages) {
    for (const line of page.lines) {
      const text = pdfPublishableLine(line);
      if (!text) continue;
      // 叠印水印/极小字号：正文最小也在 8pt 左右，h<4 基本不是题目内容
      if ((line.height || 0) < 4) { dropped += 1; continue; }
      if (text.length < 60 && /学科网|菁优网|版权所有|侵权必究|www\.|https?:\/\//i.test(text)) { dropped += 1; continue; }
      if (/^\d{1,3}$/.test(text)) { dropped += 1; continue; }
      if (/^.{0,24}第\s*\d+\s*页\s*(?:[（(]\s*)?共\s*\d+\s*页\s*[）)]?$/.test(text)) { dropped += 1; continue; }
      const key = text.replace(/\d+/g, '#').toLowerCase();
      const questionOrOption = pdfQnumOf(text) != null || PDF_BANK_RE.test(text);
      if (repeated.has(key) && !questionOrOption && !pdfIsProtectedHeading(text)) { dropped += 1; continue; }
      const atEdge = line.y < page.height * 0.045 || line.y > page.height * 0.955;
      if (atEdge && text.length <= 40 && repeated.has(key) && !questionOrOption) { dropped += 1; continue; }
      lines.push({
        text,
        page: page.number,
        y: line.y,
        height: Math.max(8, line.height || 10),
        column: line.column,
        x0: line.x0,
        x1: line.x1,
        confidence: typeof line.confidence === 'number' ? line.confidence
          : (page.mode === 'ocr' ? 0.5 : 1),
      });
    }
  }
  trace.push({ stage: 'flatten', lines: lines.length, dropped });
  return lines;
}

function pdfInferSectionsByNumbers(lines, examType) {
  const priors = PDF_EXAM_PRIORS[examType] || PDF_EXAM_PRIORS.cet6;
  const indexed = [];
  lines.forEach((line, index) => {
    const number = pdfQnumOf(line);
    if (number != null && number <= 60) indexed.push({ index, number });
  });
  if (!indexed.length) return [{ kind: 'section', type: null, label: '试卷', lines }];
  const sections = [];
  let cursor = 0;
  for (let p = 0; p < priors.length; p += 1) {
    const [lo, hi, type] = priors[p];
    const first = indexed.find((row) => row.number >= lo && row.number <= hi && row.index >= cursor);
    if (!first) continue;
    let end = lines.length;
    for (let next = p + 1; next < priors.length; next += 1) {
      const row = indexed.find((item) => item.number >= priors[next][0] && item.number <= priors[next][1] && item.index > first.index);
      if (row) { end = row.index; break; }
    }
    sections.push({
      kind: 'section', type, label: PDF_SECTION_LABELS[type] || type,
      lines: lines.slice(cursor, end), confidence: 'range',
    });
    cursor = end;
  }
  if (!sections.length) return [{ kind: 'section', type: null, label: '试卷', lines }];
  return sections;
}

function pdfSegmentDocument(lines, examType, trace, images = []) {
  const headingCount = lines.reduce((count, line) => count + (pdfDetectHeading(line.text) ? 1 : 0), 0);
  let sections = [];
  if (headingCount < 2) {
    sections = pdfInferSectionsByNumbers(lines, examType);
  } else {
    let current = { kind: 'section', type: null, label: '卷头', lines: [], confidence: 'low' };
    let part = null;
    let inAnswer = false;
    const flush = () => {
      if (!current) return;
      if (current.lines.length || current.kind !== 'section') sections.push(current);
      current = null;
    };
    const start = (patch) => {
      flush();
      current = { kind: 'section', type: null, label: '', lines: [], confidence: 'low', ...patch };
    };
    for (const line of lines) {
      if (inAnswer) {
        // 答案区一直收集到写作部分；后面的范文/广告不再参与答案解析
        if (/^第[一二三四五六]部分\s*写作/.test(line.text) || /^第四部分/.test(line.text)) break;
        current.lines.push(line);
        continue;
      }
      const head = pdfDetectHeading(line.text);
      if (!head) { if (current) current.lines.push(line); continue; }
      if (head.kind === 'answer') {
        start({ kind: 'answer', label: head.label });
        inAnswer = true;
        continue;
      }
      if (head.kind === 'front') {
        start({ kind: 'skip', type: 'front', label: head.label });
        continue;
      }
      if (head.kind === 'part') {
        part = head.part;
        if (part === 'writing') start({ kind: 'skip', type: 'writing', label: head.label });
        else if (part === 'other') start({ kind: 'skip', type: 'front', label: head.label });
        else { flush(); current = null; }
        continue;
      }
      if (head.kind === 'subsection') {
        if (part === 'writing' || part === 'other') {
          start({ kind: 'skip', type: part === 'writing' ? 'writing' : 'front', label: head.label });
          continue;
        }
        let type = null;
        let label = head.label;
        if (part === 'reading') {
          if (head.index === 1) { type = 'reading_choice'; label = '阅读理解'; }
          else { type = 'reading_gap_fill'; label = '七选五'; }
        } else if (part === 'language') {
          if (head.index === 1) { type = 'reading_cloze_mc'; label = '完形填空'; }
          else { type = 'grammar_fill'; label = '语法填空'; }
        } else if (part === 'listening') {
          type = 'listening'; label = '听力';
        }
        if (type === 'grammar_fill' || PDF_SKIP_TYPES.has(type)) {
          start({ kind: 'skip', type: type || 'grammar_fill', label });
        } else {
          start({ kind: 'section', type, label, confidence: type ? 'heading' : 'low' });
        }
        continue;
      }
      if (head.kind === 'skip') {
        start({ kind: 'skip', type: head.type, label: head.label });
        continue;
      }
      // 显式题型标题（Section A / 选词填空 / 完形填空 ...）
      start({ kind: 'section', type: head.type || null, label: head.label, confidence: head.type ? 'heading' : 'low' });
    }
    flush();
  }
  const kept = [];
  const answerSections = [];
  const ignored = [];
  for (const section of sections) {
    if (section.kind === 'answer') { answerSections.push(section); continue; }
    if (section.kind === 'skip' || PDF_SKIP_TYPES.has(section.type)) {
      ignored.push({ type: section.type, label: section.label });
      continue;
    }
    if (!section.type) {
      section.type = pdfInferSectionType(section);
      if (section.type) section.confidence = 'content';
    }
    if (!section.type) {
      section.type = 'reading_choice';
      section.confidence = 'low';
    }
    if (PDF_SKIP_TYPES.has(section.type)) {
      ignored.push({ type: section.type, label: section.label });
      continue;
    }
    if (section.lines.length < 2) continue;
    kept.push(section);
  }
  trace.push({
    stage: 'segment', sections: kept.length,
    types: kept.map((section) => section.type),
    ignored: ignored.map((item) => item.type),
  });
  // 图片按文档顺序挂到最近的题组；答案页/写作页的图不参与
  if (Array.isArray(images) && images.length) {
    const lineSection = new Map();
    for (const section of kept) {
      for (const line of section.lines) lineSection.set(line, section);
    }
    for (const image of images) {
      let target = null;
      let previous = null;
      for (const line of lines) {
        const row = lineSection.get(line) || null;
        if (row) previous = row;
        const after = line.page > image.page || (line.page === image.page && line.y > image.y);
        if (after) {
          target = row || previous;
          break;
        }
      }
      if (!target) target = previous;
      if (!target) continue;
      if (!target.images) target.images = [];
      target.images.push(image);
    }
  }
  return { sections: kept, answerSections, ignored };
}

function pdfExpectedNumbers(section, type, examType) {
  const priors = PDF_EXAM_PRIORS[examType] || PDF_EXAM_PRIORS.cet6;
  const range = priors.find((row) => row[2] === type);
  const set = new Set();
  if (range) for (let n = range[0]; n <= range[1]; n += 1) set.add(n);
  for (const line of section.lines) {
    const number = pdfQnumOf(line);
    if (number != null && (!range || (number >= range[0] && number <= range[1]))) set.add(number);
  }
  return set;
}

function pdfFindQuestionStarts(lines, expected) {
  const starts = [];
  for (let index = 0; index < lines.length; index += 1) {
    const number = pdfQnumOf(lines[index]);
    if (number == null) continue;
    if (expected && !expected.has(number)) {
      const previous = starts.length ? starts[starts.length - 1].number : null;
      if (previous == null || number !== previous + 1) continue;
    }
    if (starts.length && number <= starts[starts.length - 1].number) continue;
    starts.push({ index, number });
  }
  return starts;
}

function pdfParseQuestionBlock(lines, number) {
  const raw = lines.map((line) => line.text);
  const stemParts = [];
  const options = [];
  let lastOption = null;
  let seenOption = false;
  for (let index = 0; index < raw.length; index += 1) {
    let text = index === 0 ? pdfStripQnum(raw[0]) : raw[index];
    if (!text) continue;
    const inline = pdfSplitInlineOptions(text);
    if (inline) {
      if (index === 0 && !seenOption) {
        const cut = text.search(/(?:^|\s)[A-H]\s*[.、)．:：]/);
        if (cut > 0) stemParts.push(text.slice(0, cut).trim());
      }
      if (lastOption) { options.push(lastOption); lastOption = null; }
      options.push(...inline);
      seenOption = true;
      continue;
    }
    const option = pdfOptionOf(text);
    if (option) {
      if (lastOption) options.push(lastOption);
      lastOption = { key: option.key, text: option.text };
      seenOption = true;
      continue;
    }
    if (lastOption) lastOption.text = pdfJoinWrapped(lastOption.text, text);
    else if (!seenOption) stemParts.push(text);
  }
  if (lastOption) options.push(lastOption);
  options.sort((a, b) => a.key.localeCompare(b.key));
  return { number, stem: pdfJoinLines(stemParts), options, rawText: raw.join(' ') };
}

function pdfParagraphsFromLines(lines) {
  const paragraphs = [];
  let current = [];
  let last = null;
  let skipDirectionContinuation = false;
  const flush = () => {
    const text = pdfJoinLines(current);
    if (text && !pdfIsDirections(text)) paragraphs.push(text);
    current = [];
  };
  for (const line of lines) {
    if (pdfIsDirections(line.text)) {
      flush();
      last = null;
      // 指令被排版拆成多行（如“选项中有两项为多余选 / 项。”），后续短续行一并丢掉
      skipDirectionContinuation = !/[。！？.!?]$/.test(line.text);
      continue;
    }
    if (skipDirectionContinuation) {
      if (pdfQnumOf(line.text) != null || /^[A-D]$/.test(line.text.trim())) {
        skipDirectionContinuation = false;
      } else if (line.text.length <= 40) {
        skipDirectionContinuation = false;
        continue;
      } else {
        skipDirectionContinuation = false;
      }
    }
    // 国内卷用居中的单个 A/B/C/D 标记文章起点，不是正文
    if (/^[A-D]$/.test(line.text.trim())) { flush(); last = null; continue; }
    // 文章标题（Passage One / Text 1）单独成段会污染段落数组，直接跳过并由调用方取作 title
    if (/^(?:passage|text)\s+(?:one|two|three|four|[1-4])\b/i.test(line.text)) {
      flush();
      last = null;
      continue;
    }
    const gap = last ? line.y - last.y : Infinity;
    // 国内试卷常用首行缩进区分段落，行距反而完全一致；x0 突然右移就开新段
    const indentBreak = Boolean(last && line.x0 - last.x0 > Math.max(8, (line.height || 10) * 0.7)
      && last.text.length > 40 && line.text.length > 20 && line.column === last.column);
    const breakParagraph = !last || indentBreak || gap > Math.max(18, (line.height || 10) * 1.9) || line.column !== last.column;
    if (breakParagraph) flush();
    current.push(line.text);
    last = line;
  }
  flush();
  return paragraphs;
}

function pdfGuessEvidencePara(stem, paragraphs) {
  const stop = new Set(['about', 'after', 'again', 'also', 'because', 'before', 'being', 'between', 'could', 'does', 'from', 'have', 'into', 'more', 'most', 'other', 'should', 'some', 'such', 'than', 'that', 'their', 'there', 'these', 'they', 'this', 'those', 'through', 'under', 'what', 'when', 'where', 'which', 'while', 'with', 'would']);
  const tokens = (String(stem || '').toLowerCase().match(/[a-z]{4,}/g) || []).filter((token) => !stop.has(token));
  if (!tokens.length) return 1;
  let best = 1;
  let bestScore = 0;
  paragraphs.forEach((paragraph, index) => {
    const haystack = String(paragraph).toLowerCase();
    let score = 0;
    for (const token of tokens) if (haystack.includes(token)) score += 1;
    if (score > bestScore) { bestScore = score; best = index + 1; }
  });
  return bestScore >= 2 ? best : 1;
}

function pdfSplitBankLine(text) {
  const source = pdfNormalize(text);
  const marks = [];
  const re = /(^|\s)([A-O])\s*[.、)．:：]\s*/g;
  for (let match; (match = re.exec(source)); ) {
    marks.push({ key: match[2], start: match.index + match[0].length, markStart: match.index });
  }
  if (marks.length < 2) return null;
  for (let i = 1; i < marks.length; i += 1) if (marks[i].key <= marks[i - 1].key) return null;
  return marks.map((mark, index) => {
    const end = index + 1 < marks.length ? marks[index + 1].markStart : source.length;
    return { key: mark.key, text: pdfNormalize(source.slice(mark.start, end)) };
  });
}

function pdfExtractWordBank(lines) {
  const bank = [];
  let current = null;
  for (const line of lines) {
    const parts = pdfSplitBankLine(line.text);
    if (parts) {
      if (current) { bank.push(current); current = null; }
      bank.push(...parts);
      continue;
    }
    if (current) {
      current.text = pdfJoinWrapped(current.text, line.text);
      if (current.text.length > 40) { bank.push(current); current = null; }
    }
  }
  if (current) bank.push(current);
  if (bank.length < 5) return [];
  return bank.filter((entry) => entry.text).map((entry) => ({ key: entry.key, word: entry.text }));
}

function pdfImageFollowsLine(image, line) {
  return image.page > line.page || (image.page === line.page && image.y >= line.y);
}

function pdfFigureOf(image, passageLines) {
  const before = passageLines.filter((line) => line.page < image.page
    || (line.page === image.page && line.y < image.y));
  const paragraphs = pdfParagraphsFromLines(before);
  return {
    src: image.src,
    width: image.width,
    height: image.height,
    afterParagraph: paragraphs.length ? paragraphs.length - 1 : -1,
  };
}

function pdfParseChoiceSection(section, examType) {
  const lines = section.lines;
  const markers = [];
  lines.forEach((line, index) => {
    if (/^[A-D]$/.test(line.text.trim())) markers.push(index);
  });
  // 国内卷：A/B/C/D 居中字母标记文章起点，比按题号跳跃猜边界可靠得多
  if (markers.length >= 2) {
    const output = [];
    for (let k = 0; k < markers.length; k += 1) {
      const start = markers[k];
      const end = k + 1 < markers.length ? markers[k + 1] : lines.length;
      const marker = lines[start].text.trim();
      let bodyStart = start + 1;
      let title = '';
      const next = lines[bodyStart];
      // 文章标题通常很短；长句是正文第一行，不能当标题吞掉
      if (next && next.text.length <= 64 && pdfQnumOf(next) == null && !pdfOptionOf(next.text)) {
        title = next.text;
        bodyStart += 1;
      }
      const body = lines.slice(bodyStart, end);
      const expected = pdfExpectedNumbers({ lines: body }, 'reading_choice', examType);
      const starts = pdfFindQuestionStarts(body, expected);
      if (!starts.length) continue;
      const firstQuestion = starts[0].index;
      const questions = starts.map((start2, index) => {
        const qEnd = index + 1 < starts.length ? starts[index + 1].index : body.length;
        const block = pdfParseQuestionBlock(body.slice(start2.index, qEnd), start2.number);
        return {
          number: block.number, stem: block.stem, prompt: block.stem,
          options: block.options, evidencePara: 1, rawText: block.rawText,
        };
      });
      const spanStart = lines[start];
      const spanEnd = end > start + 1 ? lines[end - 1] : spanStart;
      const figures = (section.images || []).filter((image) => {
        const afterStart = image.page > spanStart.page || (image.page === spanStart.page && image.y >= spanStart.y);
        const beforeEnd = image.page < spanEnd.page || (image.page === spanEnd.page && image.y <= spanEnd.y);
        return afterStart && beforeEnd;
      }).map((image) => pdfFigureOf(image, body));
      output.push({
        type: 'reading_choice',
        label: title || ('Passage ' + marker),
        title: title || ('Passage ' + marker),
        paragraphs: pdfParagraphsFromLines(body.slice(0, firstQuestion)),
        figures,
        questions,
        confidence: 'high',
      });
    }
    if (output.length) return output;
  }
  return pdfParseChoiceClusters(section, examType);
}

function pdfParseChoiceClusters(section, examType) {
  const expected = pdfExpectedNumbers(section, 'reading_choice', examType);
  const starts = pdfFindQuestionStarts(section.lines, expected);
  if (!starts.length) return [];
  const parsed = starts.map((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].index : section.lines.length;
    return { ...pdfParseQuestionBlock(section.lines.slice(start.index, end), start.number), start: start.index, endIndex: end };
  });
  const clusters = [];
  let cluster = null;
  for (let index = 0; index < parsed.length; index += 1) {
    const question = parsed[index];
    const previous = parsed[index - 1];
    const gap = previous ? section.lines.slice(previous.start + 1 + pdfQuestionConsumed(section.lines.slice(previous.start, previous.endIndex)), question.start) : [];
    const gapText = gap.filter((line) => line.text.length > 40 && !pdfOptionOf(line.text)).length;
    const newCluster = !cluster || question.number !== previous.number + 1 || gapText >= 2;
    if (newCluster) {
      const passageLines = previous
        ? section.lines.slice(previous.start + 1 + pdfQuestionConsumed(section.lines.slice(previous.start, previous.endIndex)), question.start)
        : section.lines.slice(0, question.start);
      const heading = passageLines.find((line) => /^(?:passage|text)\s+(?:one|two|three|four|[1-4])\b/i.test(line.text));
      cluster = {
        type: 'reading_choice', label: section.label,
        title: heading ? pdfNormalize(heading.text) : (section.label || '仔细阅读'),
        paragraphs: pdfParagraphsFromLines(passageLines), questions: [], start: question.number,
      };
      clusters.push(cluster);
    }
    cluster.questions.push(question);
  }
  const figures = (section.images || []).map((image) => pdfFigureOf(image, section.lines));
  if (figures.length && clusters.length) clusters[0].figures = figures;
  return clusters.filter((item) => item.questions.length);
}

// 返回题目块里"最后一行选项/题干"的相对下标，用来把下一篇正文从上一题里剥出来
function pdfQuestionConsumed(blockLines) {
  let consumed = 0;
  for (let index = 0; index < blockLines.length; index += 1) {
    const text = blockLines[index].text;
    if (pdfOptionOf(text) || pdfSplitInlineOptions(text) || pdfIsDirections(text)) consumed = index;
    else if (index < 3) consumed = index;
  }
  return consumed;
}

function pdfParseBankedSection(section, examType) {
  const bank = pdfExtractWordBank(section.lines);
  const bankKeys = new Set(bank.map((entry) => entry.key));
  const isBankLine = (text) => {
    const parts = pdfSplitBankLine(text);
    return Boolean(parts && parts.length >= 2 && (parts.some((part) => part.key > 'D') || parts.length >= 3));
  };
  const passageLines = section.lines.filter((line) => {
    if (isBankLine(line.text)) return false;
    const bare = pdfNormalize(line.text);
    if (/^\d{1,3}\s*[.、)．:：]?\s*$/.test(bare)) return false;
    if (pdfOptionOf(bare) && bankKeys.has(pdfOptionOf(bare).key)) return false;
    return true;
  });
  const paragraphLines = pdfParagraphsFromLines(passageLines);
  const paragraphs = paragraphLines.map((paragraph) => pdfNormalizeBlanks(paragraph));
  let blankNumbers = [];
  for (const paragraph of paragraphs) {
    for (const match of paragraph.matchAll(/\[\[BLANK:(\d+)\]\]/g)) blankNumbers.push(Number(match[1]));
  }
  blankNumbers = [...new Set(blankNumbers)].sort((a, b) => a - b);
  if (!blankNumbers.length) {
    // 有些 PDF 用纯下划线，按先验区间顺序补号
    const range = (PDF_EXAM_PRIORS[examType] || PDF_EXAM_PRIORS.cet6).find((row) => row[2] === 'reading_banked');
    const raw = paragraphs.join('\n');
    if (/_{3,}/.test(raw) && range) {
      let next = range[0];
      const rewritten = paragraphs.map((paragraph) => paragraph.replace(/_{3,}/g, () => `[[BLANK:${next++}]]`));
      return [{
        type: 'reading_banked', label: section.label, paragraphs: rewritten, wordBank: bank,
        questions: rewritten.flatMap((paragraph, paraIndex) => [...paragraph.matchAll(/\[\[BLANK:(\d+)\]\]/g)]
          .map((match) => ({ number: Number(match[1]), evidencePara: paraIndex + 1, options: [] }))),
        confidence: 'low',
      }];
    }
  }
  const questions = blankNumbers.map((number) => {
    const paraIndex = paragraphs.findIndex((paragraph) => paragraph.includes(`[[BLANK:${number}]]`));
    return { number, evidencePara: paraIndex >= 0 ? paraIndex + 1 : 1, options: [] };
  });
  return [{
    type: 'reading_banked', label: section.label, paragraphs, wordBank: bank, questions,
    confidence: bank.length >= 5 ? 'high' : 'low',
  }];
}

function pdfParseMatchingSection(section, examType) {
  const expected = pdfExpectedNumbers(section, 'reading_matching', examType);
  const starts = pdfFindQuestionStarts(section.lines, expected);
  if (!starts.length) return [];
  const firstQuestion = starts[0].index;
  const passageLines = section.lines.slice(0, firstQuestion);
  const paragraphs = [];
  let current = null;
  for (const line of passageLines) {
    if (pdfIsDirections(line.text)) continue;
    const bracket = /^\[([A-G])\]\s*(.*)$/.exec(line.text);
    const dotted = /^([A-G])[.、)．]\s*(.*)$/.exec(line.text);
    const bare = /^([A-G])$/.exec(line.text);
    const label = bracket ? bracket[1] : dotted ? dotted[1] : bare ? bare[1] : null;
    const rest = bracket ? bracket[2] : dotted ? dotted[2] : '';
    if (label) {
      if (current) paragraphs.push(current);
      current = { label, text: rest };
      continue;
    }
    if (current) current.text = pdfJoinWrapped(current.text, line.text);
    else if (line.text.length > 30) {
      current = { label: String.fromCharCode(65 + paragraphs.length), text: line.text };
    }
  }
  if (current) paragraphs.push(current);
  const questions = starts.map((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].index : section.lines.length;
    const block = pdfParseQuestionBlock(section.lines.slice(start.index, end), start.number);
    return { number: block.number, stem: block.stem, prompt: block.stem, options: [], evidencePara: '', rawText: block.rawText };
  });
  return [{
    type: 'reading_matching', label: section.label,
    paragraphs: paragraphs.length ? paragraphs : [{ label: 'A', text: pdfJoinLines(passageLines.map((line) => line.text)) }],
    questions, confidence: paragraphs.length >= 5 ? 'high' : 'low',
  }];
}

// 把正文里裸露的题号（如 36、4 1）替换成 [[BLANK:n]]，供七选五/完形使用
function pdfInsertBlanks(paragraphs, numbers) {
  const inserted = new Set(paragraphs.flatMap((paragraph) =>
    [...paragraph.matchAll(/\[\[BLANK:(\d+)\]\]/g)].map((match) => Number(match[1]))));
  return paragraphs.map((paragraph) => {
    let text = paragraph;
    for (const number of numbers) {
      if (inserted.has(number)) continue;
      const pattern = new RegExp('(?<!\\d)' + String(number).split('').join('\\s*') + '(?!\\d)');
      if (pattern.test(text)) {
        text = text.replace(pattern, `[[BLANK:${number}]]`);
        inserted.add(number);
      }
    }
    return text;
  });
}

// 七选五的 A-G 选项通常一行一个；完形的选项则跟着题号，不在这里收集
function pdfCollectOptionLines(lines) {
  const bank = [];
  let current = null;
  for (const line of lines) {
    const match = /^([A-H])[.、)．]\s*(.*)$/.exec(line.text);
    if (match) {
      if (current) bank.push(current);
      current = { key: match[1], word: match[2] };
      continue;
    }
    if (current) {
      current.word = pdfJoinWrapped(current.word, line.text);
      if (current.word.length > 80) { bank.push(current); current = null; }
    }
  }
  if (current) bank.push(current);
  return bank;
}

function pdfParseClozeSection(section, examType, options = {}) {
  const gapFill = options.gapFill || section.type === 'reading_gap_fill';
  const type = gapFill ? 'reading_gap_fill' : 'reading_cloze_mc';
  const expected = pdfExpectedNumbers(section, type, examType);
  const numbers = [...expected].filter((n) => n >= (gapFill ? 36 : 41) && n <= (gapFill ? 40 : 55));
  const starts = pdfFindQuestionStarts(section.lines, expected);

  // 七选五：题干就是正文里的空位，A-G 选项共用一份词库
  if (gapFill || (!starts.length && numbers.length)) {
    const optionStart = section.lines.findIndex((line) => /^([A-H])[.、)．]/.test(line.text));
    const optionLines = optionStart < 0 ? [] : section.lines.slice(optionStart);
    const bank = pdfCollectOptionLines(optionLines.filter((line) => !pdfIsDirections(line.text)));
    // 指令行交给 pdfParagraphsFromLines 处理，这样被拆行的指令续行（“项。”）也会一起丢掉
    const passageLines = (optionStart < 0 ? section.lines : section.lines.slice(0, optionStart))
      .filter((line) => !/^([A-H])$/.test(line.text.trim()));
    const paragraphs = pdfInsertBlanks(pdfParagraphsFromLines(passageLines).map(pdfNormalizeBlanks), numbers);
    // 只收录正文里真正找到空位的题号；缺失的空位不生成无法定位的题目
    const found = numbers.filter((number) => paragraphs.some((paragraph) => paragraph.includes(`[[BLANK:${number}]]`)));
    const questionNumbers = found.length ? found : numbers;
    const questions = questionNumbers.map((number) => {
      const paraIndex = paragraphs.findIndex((paragraph) => paragraph.includes(`[[BLANK:${number}]]`));
      return {
        number,
        stem: '',
        options: bank.map((entry) => ({ key: entry.key, text: entry.word })),
        evidencePara: paraIndex >= 0 ? paraIndex + 1 : 1,
      };
    });
    return [{
      type: 'reading_cloze_mc', subtype: gapFill ? 'gap_fill' : '',
      label: gapFill ? '七选五' : (section.label || '完形填空'),
      paragraphs, questions,
      confidence: bank.length >= 5 ? 'high' : 'low',
    }];
  }

  const firstQuestion = starts[0].index;
  const passageLines = section.lines.slice(0, firstQuestion);
  const paragraphs = pdfInsertBlanks(
    passageLines.length ? pdfParagraphsFromLines(passageLines).map((paragraph) => pdfNormalizeBlanks(paragraph)) : [],
    numbers,
  );
  const questions = starts.map((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].index : section.lines.length;
    const block = pdfParseQuestionBlock(section.lines.slice(start.index, end), start.number);
    const paraIndex = paragraphs.findIndex((paragraph) => paragraph.includes(`[[BLANK:${block.number}]]`));
    return {
      number: block.number, stem: '', options: block.options,
      evidencePara: paraIndex >= 0 ? paraIndex + 1 : 1,
      rawText: block.rawText,
    };
  });
  return [{
    type: 'reading_cloze_mc', label: section.label || '完形填空', paragraphs, questions,
    confidence: questions.every((question) => question.options.length >= 2) ? 'high' : 'low',
  }];
}

function pdfListeningHeadings(section) {
  const headings = [];
  section.lines.forEach((line, index) => {
    if (/^(?:conversation|news report|recording|lecture|interview|passage)\s*\d*\b/i.test(line.text)
        || /^section\s*[abc]\b/i.test(line.text)) {
      headings.push({ index, text: line.text });
    }
  });
  return headings;
}

function pdfParseListeningSection(section, examType) {
  const headings = pdfListeningHeadings(section);
  const groups = [];
  if (headings.length >= 2) {
    const intro = section.lines.slice(0, headings[0].index);
    for (let index = 0; index < headings.length; index += 1) {
      const end = index + 1 < headings.length ? headings[index + 1].index : section.lines.length;
      groups.push({ label: headings[index].text, lines: section.lines.slice(headings[index].index + 1, end), intro });
    }
  } else {
    groups.push({ label: section.label, lines: section.lines, intro: [] });
  }
  const output = [];
  for (const group of groups) {
    const expected = pdfExpectedNumbers({ lines: group.lines }, 'listening', examType);
    const starts = pdfFindQuestionStarts(group.lines, expected);
    if (!starts.length) continue;
    const questions = starts.map((start, index) => {
      const end = index + 1 < starts.length ? starts[index + 1].index : group.lines.length;
      const block = pdfParseQuestionBlock(group.lines.slice(start.index, end), start.number);
      return { number: block.number, stem: block.stem, options: block.options, evidencePara: 1, rawText: block.rawText };
    });
    output.push({
      type: 'listening', label: group.label, questions,
      confidence: questions.every((question) => question.options.length >= 2) ? 'high' : 'low',
    });
  }
  return output;
}

function pdfParseAnswerSection(answerSections) {
  const text = answerSections.map((section) => section.lines.map((line) => line.text).join('\n')).join('\n');
  if (!text.trim()) return new Map();
  return parseAnswerText(text);
}

function parseAnswerText(raw) {
  const map = new Map();
  const source = String(raw || '').replace(/[—–~～]/g, '-');
  for (const match of source.matchAll(/(\d{1,3})[ \t]*-[ \t]*(\d{1,3})[ \t]*[:：]?[ \t]*([A-O]{2,})/g)) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    const letters = match[3];
    for (let index = 0; index <= end - start && index < letters.length; index += 1) {
      if (!map.has(start + index)) map.set(start + index, letters[index]);
    }
  }
  // 紧凑答案串（21.C22.B23.A）没有分隔符，只要求题号前不是数字即可
  for (const match of source.matchAll(/(?<!\d)(\d{1,3})[ \t]*[.、)．:：]?[ \t]*([A-O])(?![A-Za-z])/g)) {
    const number = Number(match[1]);
    if (!map.has(number)) map.set(number, match[2]);
  }
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const line of lines) {
    const cells = /^"?([0-9]{1,3})"?\s*[,，]\s*"?([A-O])"?$/i.exec(line);
    if (cells && !map.has(Number(cells[1]))) map.set(Number(cells[1]), cells[2].toUpperCase());
  }
  for (let index = 0; index + 1 < lines.length; index += 1) {
    const numbers = lines[index].match(/\b\d{1,3}\b/g);
    const letters = lines[index + 1].replace(/[^A-O]/g, '');
    if (numbers && numbers.length >= 3 && letters.length === numbers.length && /^[A-O\s]+$/.test(lines[index + 1])) {
      numbers.forEach((number, position) => {
        if (!map.has(Number(number))) map.set(Number(number), letters[position]);
      });
    }
  }
  return map;
}

function pdfInlineAnswer(blockText) {
  // 英文答案必须带冒号；否则选项里的 "B. answer C. wonder" 会被误当成答案 C
  const match = /(?:答案|参考答案)\s*[:：]?\s*([A-O])(?![A-Za-z])/.exec(blockText)
    || /\banswer\s*[:：]\s*([A-O])(?![A-Za-z])/i.exec(blockText);
  return match ? match[1] : '';
}

function pdfAlignAnswers(draft, answerMap) {
  let missing = 0;
  const conflicts = [];
  for (const section of draft.sections) {
    for (const question of section.questions) {
      const fromInline = question.answer || '';
      const fromMap = answerMap.get(question.number) || '';
      if (fromInline && fromMap && fromInline !== fromMap) {
        conflicts.push({ number: question.number, inline: fromInline, answer: fromMap });
        question.answer = fromMap;
        question.answerSource = 'answer-key';
      } else if (fromMap) {
        question.answer = fromMap;
        question.answerSource = 'answer-key';
      } else if (fromInline) {
        question.answerSource = 'inline';
      } else {
        missing += 1;
        question.answerSource = '';
      }
      const keys = section.type === 'reading_banked'
        ? (section.wordBank || []).map((entry) => entry.key)
        : section.type === 'reading_matching'
          ? (section.paragraphs || []).map((paragraph) => paragraph.label)
          : (question.options || []).map((option) => option.key);
      if (question.answer && keys.length && !keys.includes(question.answer)) {
        conflicts.push({ number: question.number, answer: question.answer, reason: '答案不在选项中' });
        question.answer = '';
        question.answerSource = '';
        missing += 1;
      }
    }
  }
  return { missing, conflicts };
}

function pdfInferMeta(doc, override = {}) {
  const sample = doc.pages.slice(0, 3).flatMap((page) => page.lines.map(pdfPublishableLine)).join(' ');
  const inferExamType = (text) => {
    // 国内高中卷通常不写“高考”二字，靠“高三/期中/期末/联考/模拟”识别
    if (/普通高等学校招生|高考|全国[ⅠⅡⅢ]卷|新高考|高三年级|高三|期中考试|期末考试|模拟考试|联考|学业质量|月考/.test(text)) return 'gaokao';
    if (/考研|研究生入学|英语[（(]?[一二]/.test(text)) return /英语[（(]?二|英语二/.test(text) ? 'kaoyan2' : 'kaoyan1';
    if (/四级|cet[-\s]?4/i.test(text)) return 'cet4';
    if (/六级|cet[-\s]?6/i.test(text)) return 'cet6';
    return '';
  };
  const examType = override.examType || inferExamType(sample) || inferExamType(doc.name || '') || 'cet6';
  const yearSpan = sample.match(/(20\d{2})\s*[-—–~至]\s*(20\d{2})/);
  const yearMatch = sample.match(/(20\d{2})\s*(?:年|[./-])\s*(0?6|12)\s*月?/) || sample.match(/(20\d{2})\s*年/);
  const firstLines = (doc.pages[0]?.lines || []).slice(0, 10).map(pdfPublishableLine).filter(Boolean);
  const titleLine = firstLines.find((text) => text.length <= 90
    && /(?:20\d{2}).{0,40}(?:四级|六级|考研|普通高等学校招生|全国[ⅠⅡⅢ]卷|高考|期中|期末|高三)/.test(text));
  // 校名与“高三年级期中考试英语试卷”常分两行，拼成完整标题更利于后续同一套试卷合并
  const titleHead = firstLines.slice(0, 2).filter((text) => text.length <= 70 && !/^(?:命题人|注意事项|考试时间|本试卷)/.test(text));
  const joinedTitle = titleHead.length === 2 && /20\d{2}/.test(titleHead[0]) && /英语|试卷/.test(titleHead[1])
    ? titleHead[0] + ' ' + titleHead[1] : '';
  const fallbackTitle = String(doc.name || '自定义试卷').replace(/\.pdf$/i, '');
  const title = override.title || (joinedTitle
    || (titleLine ? (/英语/.test(titleLine) ? titleLine : titleLine + ' 英语') : fallbackTitle));
  return {
    id: override.id || '',
    examType,
    examLabel: PDF_EXAM_LABELS[examType] || PDF_EXAM_LABELS.cet6,
    year: override.year || (yearSpan ? `${yearSpan[1]}-${yearSpan[2]}` : (yearMatch ? (yearMatch[2] ? `${yearMatch[1]}.${yearMatch[2].padStart(2, '0')}` : yearMatch[1]) : '')),
    title: override.title || title,
    sourceName: doc.name,
  };
}

function pdfHash(value) {
  let hash = 2166136261;
  const text = String(value || '');
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function pdfAnalyze(doc, options = {}) {
  const trace = [];
  const warnings = [];
  const meta = pdfInferMeta(doc, options.meta || {});
  const lines = pdfFlattenDocument(doc, trace);
  const images = (doc.pages || []).flatMap((page) => (page.images || [])
    .filter((image) => window.PdfSource?.isPageImageUsable?.(image, page) !== false)
    .map((image) => ({ ...image, page: page.number })));
  const segmented = pdfSegmentDocument(lines, meta.examType, trace, images);
  const answerMap = pdfParseAnswerSection(segmented.answerSections);
  if (options.answersText) {
    for (const [number, letter] of parseAnswerText(options.answersText)) answerMap.set(number, letter);
  }
  const sections = [];
  let keyIndex = 0;
  for (let segIndex = 0; segIndex < segmented.sections.length; segIndex += 1) {
    const section = segmented.sections[segIndex];
    const sourceKey = 'seg' + segIndex;
    const overrideType = options.typeOverrides && options.typeOverrides[sourceKey];
    if (overrideType && PDF_SECTION_LABELS[overrideType]) section.type = overrideType;
    const hasQuestionNumber = section.lines.some((line) => pdfQnumOf(line) != null);
    const hasBlankMarker = section.lines.some((line) => /[_＿]{2,}|\[\[BLANK:/.test(line.text));
    const typedSection = Boolean(PDF_SECTION_LABELS[section.type]);
    if (!hasQuestionNumber && !hasBlankMarker && !typedSection) continue;
    let parsed = [];
    try {
      if (section.type === 'reading_banked') parsed = pdfParseBankedSection(section, meta.examType);
      else if (section.type === 'reading_matching') parsed = pdfParseMatchingSection(section, meta.examType);
      else if (section.type === 'reading_gap_fill') parsed = pdfParseClozeSection(section, meta.examType, { gapFill: true });
      else if (section.type === 'reading_cloze_mc') parsed = pdfParseClozeSection(section, meta.examType);
      else if (section.type === 'listening') parsed = pdfParseListeningSection(section, meta.examType);
      else parsed = pdfParseChoiceSection(section, meta.examType);
    } catch (error) {
      warnings.push(`${section.label} 解析失败：${error.message}`);
      continue;
    }
    for (const item of parsed) {
      keyIndex += 1;
      const type = item.type || section.type;
      const questions = (item.questions || []).map((question) => {
        const stemText = question.stem || question.prompt || '';
        const blockText = question.rawText || stemText;
        return {
          number: question.number,
          stem: stemText,
          prompt: stemText,
          options: question.options || [],
          answer: pdfInlineAnswer(blockText),
          evidencePara: question.evidencePara || 1,
          confidence: item.confidence || section.confidence || 'low',
        };
      });
      if (!questions.length) {
        warnings.push(`${section.label} 没有解析出题目，已跳过`);
        continue;
      }
      const fallbackFigures = type === 'reading_choice' ? []
        : (section.images || []).map((image) => pdfFigureOf(image, section.lines));
      // 卷面指令常常粘在 Passage/Text 标题行上，落库前统一净化，避免二次污染题库
      const rawTitle = item.title || item.label || section.label || PDF_SECTION_LABELS[type] || type;
      sections.push({
        key: 's' + keyIndex,
        sourceKey,
        type,
        subtype: item.subtype || section.subtype || '',
        // 听力用 Conversation/News Report 小节名，仔细阅读用 Passage 标题；其余用章节标题
        label: item.label || (type === 'reading_choice' ? item.title : '')
          || section.label || PDF_SECTION_LABELS[type] || type,
        title: window.ReadingTextHygiene?.cleanTitle(rawTitle, { type }) || rawTitle,
        confidence: item.confidence || section.confidence || 'low',
        paragraphs: item.paragraphs || [],
        figures: item.figures || (item === parsed[0] ? fallbackFigures : []),
        wordBank: item.wordBank || [],
        questions,
        audio: null,
      });
    }
  }
  if (!sections.length) {
    if (!options.allowEmpty) throw new Error('没有识别到可用的题目。请确认 PDF 含文字层，或在复核页手动指定题型');
  }
  // 补 evidencePara：阅读选择题按题干关键词对齐段落
  for (const section of sections) {
    if (section.type === 'reading_choice' && Array.isArray(section.paragraphs) && typeof section.paragraphs[0] === 'string') {
      for (const question of section.questions) {
        if (!question.evidencePara || question.evidencePara === 1) {
          question.evidencePara = pdfGuessEvidencePara(question.stem, section.paragraphs);
        }
      }
    }
    if (section.type === 'reading_matching') {
      for (const question of section.questions) {
        question.evidencePara = question.answer || '';
      }
    }
    if (section.type === 'reading_banked') {
      for (const question of section.questions) {
        question.prompt = '';
        question.stem = '';
      }
    }
  }
  const alignment = pdfAlignAnswers({ sections }, answerMap);
  if (alignment.conflicts.length) {
    for (const conflict of alignment.conflicts) {
      warnings.push(conflict.reason || `Q${conflict.number} 的内联答案 ${conflict.inline} 与答案表 ${conflict.answer} 不一致`);
    }
  }
  if (alignment.missing) warnings.push(`还有 ${alignment.missing} 道题暂无参考答案`);
  const questionCount = sections.reduce((total, section) => total + section.questions.length, 0);
  trace.push({
    stage: 'parse', sections: sections.length, questions: questionCount,
    answered: questionCount - alignment.missing, conflicts: alignment.conflicts.length,
  });
  return {
    meta: { ...meta, id: meta.id || ('pdf-' + pdfHash((doc.name || '') + ':' + (doc.size || 0) + ':' + Date.now().toString(36))) },
    sections,
    ignored: segmented.ignored,
    answerMap: Object.fromEntries(answerMap),
    answerConflicts: alignment.conflicts,
    missingAnswers: alignment.missing,
    warnings,
    trace,
    stats: {
      pages: doc.pages.length,
      lines: lines.length,
      sections: sections.length,
      questions: questionCount,
      answered: questionCount - alignment.missing,
      ocrPages: doc.pages.filter((page) => page.mode === 'ocr').length,
    },
  };
}

function pdfBuildSection(section, packId, index, usedIds) {
  const type = section.type;
  const labels = { reading_banked: 'banked', reading_matching: 'matching', reading_cloze_mc: 'cloze', listening: 'listening' };
  const preferred = labels[type] ? (type === 'listening' ? `listening${index}` : labels[type]) : `reading${index}`;
  let id = preferred;
  let suffix = 2;
  while (usedIds && usedIds.has(id)) { id = preferred + '_' + suffix; suffix += 1; }
  if (usedIds) usedIds.add(id);
  const numbers = section.questions.map((question) => question.number).sort((a, b) => a - b);
  const range = numbers.length ? `Q${numbers[0]}–Q${numbers[numbers.length - 1]}` : '';
  // 导入的章节标题也可能是卷面指令拼出来的（例如 Passage 标题行里带着答题说明），编译时再净化一次
  const base = {
    id,
    type,
    label: section.label || PDF_SECTION_LABELS[type] || type,
    title: (window.ReadingTextHygiene?.cleanTitle(section.title, { ...section, range }))
      || section.title || section.label || PDF_SECTION_LABELS[type] || type,
    range,
    confidence: section.confidence,
  };
  if (section.subtype) base.subtype = section.subtype;
  if (Array.isArray(section.figures) && section.figures.length) base.figures = section.figures;
  const answerFields = (question) => ({
    answer: question.answer || '',
    ...(question.answerSource ? { answerSource: question.answerSource } : {}),
    ...(question.answerRationale ? { answerRationale: question.answerRationale } : {}),
  });
  if (type === 'reading_banked') {
    base.paragraphs = section.paragraphs;
    base.wordBank = section.wordBank;
    base.questions = section.questions.map((question) => ({
      id: `${packId}-q${question.number}`,
      number: question.number,
      ...answerFields(question),
      evidencePara: question.evidencePara || 1,
      officialAnalysis: '',
    }));
    return base;
  }
  if (type === 'reading_matching') {
    base.paragraphs = section.paragraphs;
    base.questions = section.questions.map((question) => ({
      id: `${packId}-q${question.number}`,
      number: question.number,
      prompt: question.prompt,
      ...answerFields(question),
      evidencePara: question.answer || '',
      officialAnalysis: '',
    }));
    return base;
  }
  if (type === 'reading_cloze_mc') {
    base.paragraphs = section.paragraphs;
    base.questions = section.questions.map((question) => ({
      id: `${packId}-q${question.number}`,
      number: question.number,
      prompt: question.prompt || '',
      options: question.options,
      ...answerFields(question),
      evidencePara: question.evidencePara || 1,
      officialAnalysis: '',
    }));
    return base;
  }
  if (type === 'listening') {
    const audio = section.audio || null;
    base.topic = section.label || '听力';
    base.timingAccuracy = audio && audio.duration ? 'section' : 'untimed';
    base.audioUrl = audio && audio.url ? audio.url : '';
    if (audio?.shared) base.sharedAudio = true;
    base.durationSec = audio && audio.duration ? audio.duration : 0;
    if (audio && audio.duration) {
      base.clipStart = 0;
      base.clipEnd = audio.duration;
    }
    if (!base.audioUrl) base.audioMissing = true;
    base.sentences = section.sentences || [];
    base.questions = section.questions.map((question) => ({
      id: `${packId}-q${question.number}`,
      number: question.number,
      stem: question.stem,
      options: Object.fromEntries((question.options || []).map((option) => [option.key, option.text])),
      ...answerFields(question),
      evidenceSentenceId: question.evidenceSentenceId || null,
      officialAnalysis: '',
    }));
    return base;
  }
  base.paragraphs = section.paragraphs;
  base.questions = section.questions.map((question) => ({
    id: `${packId}-q${question.number}`,
    number: question.number,
    prompt: question.prompt,
    options: question.options,
    ...answerFields(question),
    evidencePara: question.evidencePara || 1,
    officialAnalysis: '',
  }));
  return base;
}

function pdfValidationDetail(pack, error) {
  const papers = [['readingPaper', '阅读', pack.readingPaper], ['listeningPaper', '听力', pack.listeningPaper]];
  for (const [key, domain, paper] of papers) {
    if (!paper) continue;
    for (const section of paper.sections) {
      const probe = {
        ...pack,
        readingPaper: key === 'readingPaper' ? { ...paper, sections: [section] } : null,
        listeningPaper: key === 'listeningPaper' ? { ...paper, sections: [section] } : null,
      };
      try { window.validateExamPack(probe); }
      catch (sectionError) {
        return `${domain}「${section.label || section.id}」：${sectionError.message}`;
      }
    }
  }
  return error.message || '题包校验失败';
}

function pdfCompileDraft(draft) {
  const meta = draft.meta;
  const packId = meta.id;
  const readingSections = [];
  const listeningSections = [];
  const usedIds = new Set();
  let readingIndex = 0;
  let listeningIndex = 0;
  for (const section of draft.sections) {
    if (section.type === 'listening') {
      listeningIndex += 1;
      listeningSections.push(pdfBuildSection(section, packId, listeningIndex, usedIds));
    } else {
      // 只有仔细阅读用递增编号；选词/匹配/完形用固定语义 id
      if (section.type === 'reading_choice') readingIndex += 1;
      readingSections.push(pdfBuildSection(section, packId, readingIndex, usedIds));
    }
  }
  const paperBase = { id: packId, examType: meta.examType, examLabel: meta.examLabel, year: meta.year, title: meta.title };
  const pack = {
    schemaVersion: 1,
    id: packId,
    examType: meta.examType,
    examLabel: meta.examLabel,
    year: meta.year,
    title: meta.title,
    sourceId: 'pdf_import',
    sourceTag: 'PDF 导入',
    updatedAt: new Date().toISOString().slice(0, 10),
    readingPaper: readingSections.length ? { ...paperBase, sections: readingSections } : null,
    listeningPaper: listeningSections.length ? { ...paperBase, sections: listeningSections } : null,
  };
  let validation = { ok: false, error: '' };
  try {
    window.validateExamPack(pack);
    validation = { ok: true, error: '' };
  } catch (error) {
    validation = { ok: false, error: pdfValidationDetail(pack, error) };
  }
  return { pack, validation };
}

function pdfBuildDraftFromPack(pack) {
  const sections = [];
  const mapSection = (section, index) => {
    const questions = (section.questions || []).map((question) => ({
      number: question.number,
      stem: question.stem || question.prompt || '',
      prompt: question.prompt || question.stem || '',
      options: Array.isArray(question.options) ? question.options
        : Object.entries(question.options || {}).map(([key, text]) => ({ key, text })),
      answer: question.answer || '',
      answerSource: question.answerSource,
      answerRationale: question.answerRationale,
      evidencePara: question.evidencePara || 1,
      evidenceSentenceId: question.evidenceSentenceId,
      confidence: section.confidence || 'high',
    }));
    return {
      key: 's' + (index + 1),
      type: section.type,
      subtype: section.subtype,
      label: section.label,
      title: section.title || section.label,
      confidence: section.confidence || 'high',
      paragraphs: section.paragraphs || [],
      figures: Array.isArray(section.figures) ? section.figures : [],
      wordBank: section.wordBank || [],
      sentences: section.sentences,
      questions,
      audio: section.audioUrl ? { url: section.audioUrl, duration: section.durationSec || 0, shared: section.sharedAudio } : null,
    };
  };
  if (pack.readingPaper) for (const section of pack.readingPaper.sections) sections.push(mapSection(section, sections.length));
  if (pack.listeningPaper) for (const section of pack.listeningPaper.sections) sections.push(mapSection(section, sections.length));
  return {
    meta: {
      id: pack.id, examType: pack.examType, examLabel: pack.examLabel,
      year: pack.year, title: pack.title, sourceName: pack.title,
    },
    sections,
    ignored: [],
    answerMap: {},
    missingAnswers: 0,
    warnings: [],
    trace: [],
    stats: {
      pages: 0, lines: 0, sections: sections.length,
      questions: sections.reduce((total, section) => total + section.questions.length, 0),
      answered: 0, ocrPages: 0,
    },
  };
}

function pdfDocText(doc) {
  return (doc.pages || []).flatMap((page) => (page.lines || []).map((line) => line.text)).join('\n');
}

function pdfDocNumbers(doc) {
  const numbers = new Set();
  for (const page of doc.pages || []) {
    for (const line of page.lines || []) {
      const number = pdfQnumOf(line);
      if (number != null && number <= 80) numbers.add(number);
    }
  }
  return [...numbers];
}

function pdfLooksLikeAnswerDoc(doc) {
  const text = pdfDocText(doc);
  const pairs = (text.match(/(?<!\d)(\d{1,3})\s*[.、)．:：]?\s*([A-O])(?![A-Za-z])/g) || []).length;
  const stems = (doc.pages || []).flatMap((page) => (page.lines || []))
    .filter((line) => /^\d{1,3}\s*[.、)．]\s*[A-Z][a-z]/.test(line.text)).length;
  return pairs >= 5 && stems < 2;
}

function pdfTitleKey(title) {
  return String(title || '')
    .replace(/20\d{2}\s*[-—–~至]\s*20\d{2}/g, ' ')
    .replace(/(?:英语|试卷|答案|参考答案|解析|听力|原文|真题|考试|学年度|学期|高三年级|高三|\d+)/g, ' ')
    .replace(/[^\u4e00-\u9fa5A-Za-z]/g, '')
    .toLowerCase();
}

function pdfTitleSimilarity(a, b) {
  const left = pdfTitleKey(a);
  const right = pdfTitleKey(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 0.86;
  const grams = (value) => {
    const set = new Set();
    for (let index = 0; index < value.length - 1; index += 1) set.add(value.slice(index, index + 2));
    return set;
  };
  const ga = grams(left);
  const gb = grams(right);
  let shared = 0;
  for (const gram of ga) if (gb.has(gram)) shared += 1;
  return shared / Math.max(1, Math.min(ga.size, gb.size));
}

function pdfGroupDocuments(docs) {
  const rows = (docs || []).map((doc) => ({
    doc,
    meta: pdfInferMeta(doc, {}),
    nums: pdfDocNumbers(doc),
    answerNums: [...parseAnswerText(pdfDocText(doc)).keys()],
    isAnswer: pdfLooksLikeAnswerDoc(doc),
  }));
  const groups = [];
  const samePaper = (group, row) => {
    const years = group.rows.map((item) => item.meta.year).filter(Boolean);
    if (row.meta.year && years.length && !years.includes(row.meta.year) && !row.isAnswer) return false;
    const similarity = Math.max(0, ...group.rows.map((item) => pdfTitleSimilarity(item.meta.title, row.meta.title)));
    if (similarity >= 0.55) return true;
    if (row.nums.length && group.nums.size) {
      const overlap = row.nums.filter((number) => group.nums.has(number)).length;
      // 题号重合只能作为“标题也相似”时的补充证据，不能单独判同一套
      if (similarity >= 0.3 && overlap >= 8
        && overlap / Math.min(row.nums.length, group.nums.size) >= 0.45) return true;
    }
    if (row.isAnswer && group.nums.size) {
      const overlap = row.answerNums.filter((number) => group.nums.has(number)).length;
      if (overlap >= 5) return true;
    }
    return group.rows.every((item) => item.isAnswer) && row.isAnswer;
  };
  for (const row of rows) {
    let group = groups.find((item) => samePaper(item, row));
    if (!group) {
      group = { rows: [], nums: new Set(), answerNums: new Set() };
      groups.push(group);
    }
    group.rows.push(row);
    row.nums.forEach((number) => group.nums.add(number));
    row.answerNums.forEach((number) => group.answerNums.add(number));
  }
  return groups.map((group) => ({
    docs: group.rows.map((row) => row.doc),
    meta: group.rows[0].meta,
    isAnswerOnly: group.rows.every((row) => row.isAnswer),
  }));
}

function pdfMergeDocs(docs) {
  const ordered = [...docs].sort((a, b) => (pdfLooksLikeAnswerDoc(a) ? 1 : 0)
    - (pdfLooksLikeAnswerDoc(b) ? 1 : 0) || b.pageCount - a.pageCount);
  const pages = [];
  for (const doc of ordered) {
    for (const page of doc.pages || []) {
      pages.push({ ...page, index: pages.length, number: pages.length + 1 });
    }
  }
  return {
    ...ordered[0],
    id: 'pdf-combined-' + pdfHash(ordered.map((doc) => doc.name + ':' + doc.pageCount).join('|')),
    name: ordered.map((doc) => doc.name).join(' + '),
    size: ordered.reduce((total, doc) => total + (doc.size || 0), 0),
    pageCount: pages.length,
    pages,
    warnings: ordered.flatMap((doc) => doc.warnings || []),
  };
}

function pdfDedupeSections(draft) {
  const seen = new Map();
  const sections = [];
  for (const section of draft.sections) {
    const questions = [];
    for (const question of section.questions) {
      const previous = seen.get(question.number);
      if (previous) {
        if (!previous.answer && question.answer) previous.answer = question.answer;
        continue;
      }
      seen.set(question.number, question);
      questions.push(question);
    }
    if (!questions.length) {
      if (section.figures?.length) {
        const target = sections.find((row) => row.questions.some((question) => section.questions.some((other) => other.number === question.number)));
        if (target && !target.figures?.length) target.figures = section.figures;
      }
      continue;
    }
    sections.push({ ...section, questions });
  }
  draft.sections = sections;
  draft.missingAnswers = sections.reduce((total, section) => total
    + section.questions.filter((question) => !question.answer).length, 0);
  return draft;
}

function pdfAnalyzeDocuments(docs, options = {}) {
  return pdfGroupDocuments(docs).map((group) => {
    const paperDocs = group.docs.filter((doc) => !pdfLooksLikeAnswerDoc(doc));
    const answerDocs = group.docs.filter((doc) => pdfLooksLikeAnswerDoc(doc));
    const answersText = [options.answersText, ...answerDocs.map(pdfDocText)].filter(Boolean).join('\n');
    if (!paperDocs.length) {
      const answerMap = parseAnswerText(answersText);
      return {
        meta: group.meta,
        sections: [],
        ignored: [],
        documents: group.docs.map((doc) => ({ name: doc.name, pages: doc.pageCount })),
        answerMap: Object.fromEntries(answerMap),
        missingAnswers: 0,
        warnings: [],
        trace: [],
        stats: { pages: group.docs.reduce((total, doc) => total + doc.pageCount, 0), lines: 0, sections: 0, questions: 0, answered: 0, ocrPages: 0 },
      };
    }
    const draft = pdfAnalyze(pdfMergeDocs(paperDocs), { ...options, answersText, allowEmpty: true });
    draft.documents = group.docs.map((doc) => ({ name: doc.name, pages: doc.pageCount }));
    return pdfDedupeSections(draft);
  });
}

function pdfMergeIntoPack(pack, draft) {
  const base = pdfBuildDraftFromPack(pack);
  base.meta = {
    id: pack.id,
    examType: pack.examType,
    examLabel: pack.examLabel,
    year: pack.year,
    title: pack.title,
    sourceName: pack.title,
  };
  const answerMap = new Map(Object.entries(draft.answerMap || {}).map(([key, value]) => [Number(key), value]));
  const existing = new Set();
  for (const section of base.sections) {
    for (const question of section.questions) {
      existing.add(question.number);
      if (!question.answer && answerMap.has(question.number)) question.answer = answerMap.get(question.number);
    }
  }
  for (const section of draft.sections) {
    const fresh = section.questions.filter((question) => !existing.has(question.number));
    if (!fresh.length) {
      if (section.figures?.length) {
        const target = base.sections.find((row) => row.title === section.title || row.label === section.label);
        if (target && !target.figures?.length) target.figures = section.figures;
      }
      for (const question of section.questions) {
        const target = base.sections.flatMap((row) => row.questions).find((row) => row.number === question.number);
        if (target && !target.answer && question.answer) target.answer = question.answer;
        if (target && !target.answer && answerMap.has(question.number)) target.answer = answerMap.get(question.number);
      }
      continue;
    }
    const target = base.sections.find((row) => row.type === section.type && (
      row.questions.some((question) => section.questions.some((item) => item.number === question.number))
      || (row.label === section.label && (section.type === 'listening' || section.type === 'reading_cloze_mc'))
    ));
    if (target) {
      const paragraphMap = section.paragraphs.map((paragraph) => {
        const index = target.paragraphs.findIndex((item) => JSON.stringify(item) === JSON.stringify(paragraph));
        if (index >= 0) return index + 1;
        target.paragraphs.push(paragraph);
        return target.paragraphs.length;
      });
      target.questions.push(...fresh.map((question) => ({ ...question,
        evidencePara: paragraphMap[question.evidencePara - 1] || question.evidencePara,
      })));
      if (section.figures?.length && !target.figures?.length) target.figures = section.figures;
    } else {
      base.sections.push({ ...section, key: 's' + (base.sections.length + 1), questions: fresh });
    }
    fresh.forEach((question) => existing.add(question.number));
  }
  base.sections.forEach((section) => section.questions.sort((a, b) => a.number - b.number));
  base.missingAnswers = base.sections.reduce((total, section) => total
    + section.questions.filter((question) => !question.answer).length, 0);
  return base;
}

function pdfAutoReview(draft) {
  const compiled = pdfCompileDraft(draft);
  const covered = new Set(draft.sections.flatMap((section) => section.questions.map((question) => question.number)));
  const expected = new Set();
  const priors = PDF_EXAM_PRIORS[draft.meta.examType] || PDF_EXAM_PRIORS.cet6;
  for (const [low, high, type] of priors) {
    if (PDF_SKIP_TYPES.has(type)) continue;
    for (let number = low; number <= high; number += 1) expected.add(number);
  }
  const uncovered = Object.keys(draft.answerMap || {})
    .map(Number)
    .filter((number) => expected.has(number) && !covered.has(number))
    .sort((a, b) => a - b);
  const blockingWarnings = (draft.warnings || []).filter((warning) => /没有解析出题目|解析失败/.test(warning));
  return {
    draft,
    pack: compiled.pack,
    validation: compiled.validation,
    missing: draft.missingAnswers,
    uncovered,
    blockingWarnings,
    ready: compiled.validation.ok && draft.missingAnswers === 0
      && uncovered.length === 0 && blockingWarnings.length === 0,
  };
}

function pdfFindExistingPack(packs, draft) {
  const numbers = new Set(draft.sections.flatMap((section) => section.questions.map((question) => question.number)));
  const answers = new Set(Object.keys(draft.answerMap || {}).map(Number));
  let best = null;
  let bestScore = 0;
  for (const pack of packs || []) {
    if (pack.sourceId !== 'pdf_import') continue;
    const packNumbers = new Set();
    for (const paper of [pack.readingPaper, pack.listeningPaper]) {
      for (const section of paper?.sections || []) {
        for (const question of section.questions || []) packNumbers.add(question.number);
      }
    }
    const similarity = pdfTitleSimilarity(pack.title, draft.meta.title);
    const yearMatch = !draft.meta.year || !pack.year || draft.meta.year === pack.year;
    const overlap = [...numbers].filter((number) => packNumbers.has(number)).length;
    const answerOverlap = [...answers].filter((number) => packNumbers.has(number)).length;
    // 试卷文件绝不能只因为题号都是 1–55 就合并；必须标题/年份对得上。
    // 只有纯答案文件（没有题目、只有答案映射）才允许按答案题号认领旧卷。
    if (numbers.size) {
      if (!yearMatch || similarity < 0.55) continue;
    } else {
      if (!yearMatch || answerOverlap < 5) continue;
    }
    const score = similarity * 2
      + overlap / Math.max(1, Math.min(numbers.size, packNumbers.size))
      + answerOverlap / Math.max(1, packNumbers.size);
    if (score <= bestScore) continue;
    best = pack;
    bestScore = score;
  }
  return best;
}

Object.assign(window, {
  PDF_SECTION_LABELS,
  PDF_EXAM_PRIORS,
  PdfImportAgent: {
    analyze: pdfAnalyze,
    analyzeDocuments: pdfAnalyzeDocuments,
    groupDocuments: pdfGroupDocuments,
    mergeIntoPack: pdfMergeIntoPack,
    mergeDocuments: pdfMergeDocs,
    autoReview: pdfAutoReview,
    findExistingPack: pdfFindExistingPack,
    titleSimilarity: pdfTitleSimilarity,
    looksLikeAnswerDoc: pdfLooksLikeAnswerDoc,
    compile: pdfCompileDraft,
    draftFromPack: pdfBuildDraftFromPack,
    parseAnswerText,
    normalizeBlanks: pdfNormalizeBlanks,
    detectHeading: pdfDetectHeading,
    inferMeta: pdfInferMeta,
    // 测试与调试入口
    _internals: {
      flattenDocument: pdfFlattenDocument,
      segmentDocument: pdfSegmentDocument,
      parseQuestionBlock: pdfParseQuestionBlock,
      parseChoiceSection: pdfParseChoiceSection,
      parseBankedSection: pdfParseBankedSection,
      parseMatchingSection: pdfParseMatchingSection,
      parseClozeSection: pdfParseClozeSection,
      parseListeningSection: pdfParseListeningSection,
      alignAnswers: pdfAlignAnswers,
      inferSectionsByNumbers: pdfInferSectionsByNumbers,
      paragraphsFromLines: pdfParagraphsFromLines,
    },
  },
});
