const CET_PRACTICE_SOURCE = 'cet_practice_local';

function cetPracticeEntry(paper) {
  const examType = paper.exam_type === 'kaoyan' ? (paper.category === 'two' ? 'kaoyan2' : 'kaoyan1') : paper.exam_type;
  const examLabel = paper.exam_type === 'kaoyan'
    ? (paper.category === 'two' ? '考研英语二' : paper.category === 'historical' ? '早年考研统考' : '考研英语一')
    : examType === 'cet4' ? '英语四级 CET-4' : '英语六级 CET-6';
  const year = String(paper.year) + (paper.month ? '.' + String(paper.month).padStart(2, '0') : '');
  const title = year + ' ' + examLabel + (paper.month ? ' · 第 ' + paper.set_no + ' 套' : '');
  const listening = paper.has_listening ? (paper.audioAvailable ? '含本地听力音频' : '有听力题与听力稿 · 无音频') : '';
  return {
    id: 'cetpractice-' + paper.paper_key, rawId: paper.paper_key, sourceId: CET_PRACTICE_SOURCE,
    examType, examLabel, year, title, hasListening: Boolean(paper.has_listening),
    subtitle: ['阅读 / 完形', listening].filter(Boolean).join(' · '),
  };
}

function parseUpstreamJson(value, fallback) {
  try { return JSON.parse(value) ?? fallback; }
  catch (error) { return fallback; }
}

function convertCetPracticePaper(raw, entry) {
  if (!raw || raw.paper_key !== entry.rawId) throw new Error('未找到此试卷，请重新选择官方发布包');
  const data = raw.materials.map((m) => ({ ...m, content: parseUpstreamJson(m.content_json, {}) }));
  const book = raw.questions.filter((q) => q.uid && Number.isInteger(q.q_no) && q.answer);
  const sections = [];
  const ignored = [];
  const isKaoyan = raw.exam_type === 'kaoyan';
  const opts = (q) => normalizeOptionsArray(parseUpstreamJson(q.options_json, []));
  const blanks = (text) => String(text || '').replace(/__(?:\((\d+)\)|(\d+))__/g,
    (tag, wrapped, plain) => '[[BLANK:' + (wrapped || plain) + ']]');
  for (const name of [...new Set(book.map((q) => q.section))]) {
    if (name === 'listening' || name === 'writing' || name === 'translation') continue;
    const matches = data.filter((row) => row.section === name);
    const items = book.filter((q) => q.section === name);
    const groupKeys = [...new Set(items.map((q) => q.group_key || ''))];
    for (let index = 0; index < groupKeys.length; index += 1) {
      const group = groupKeys[index];
      const material = (matches.find((m) => m.group_key === group) || matches[0])?.content || {};
      const originals = items.filter((q) => (q.group_key || '') === group);
      const kind = name === 'cloze' ? (isKaoyan ? 'reading_cloze_mc' : 'reading_banked')
        : name === 'matching' && !isKaoyan ? 'reading_matching' : 'reading_choice';
      const sourceParas = material.source_paragraphs?.map((p) => p.text);
      const matchingParas = (material.paragraphs || []).map((p, i) => typeof p === 'string'
        ? { label: String.fromCharCode(65 + i), text: p } : { label: p.label, text: p.text });
      const paragraphs = kind === 'reading_matching' ? matchingParas
        : splitParagraphBlocks(sourceParas?.length ? sourceParas : material.passage || matchingParas.map((p) => p.text)).map(blanks);
      const bank = normalizeOptionsArray(material.word_bank || parseUpstreamJson(originals[0]?.options_json, []))
        .map((o) => ({ key: o.key, word: o.text }));
      if (!paragraphs.length || material.source_images?.length) {
        ignored.push(name + ' 缺少可显示的文字材料或含图片');
        continue;
      }
      const questions = [];
      for (const original of originals) {
        const options = opts(original);
        const answer = String(original.answer).trim();
        const optionKeys = kind === 'reading_banked' ? bank.map((word) => word.key)
          : kind === 'reading_matching' ? paragraphs.map((para) => para.label) : options.map((o) => o.key);
        if (!optionKeys.includes(answer) || (kind === 'reading_banked'
            && !paragraphs.some((para) => para.includes('[[BLANK:' + original.q_no + ']]')))) {
          ignored.push('Q' + original.q_no + ' 缺少可校验的选项或空位');
          continue;
        }
        questions.push({
          id: entry.id + ':' + original.uid, number: original.q_no, prompt: original.stem || '',
          options, answer, officialAnalysis: original.analysis_text || '',
          evidencePara: kind === 'reading_matching' ? answer : evidenceParagraph(original.analysis_text, paragraphs.length),
        });
      }
      if (!questions.length) continue;
      const id = name === 'cloze' ? (isKaoyan ? 'cloze_uoe' : 'banked')
        : name === 'matching' && isKaoyan ? 'matching_pb'
          : isKaoyan && /^reading[1-4]$/.test(name) ? 'reading_pa' + name.slice(-1) : name;
      const label = ({ cloze: isKaoyan ? '完形填空' : '选词填空', matching: isKaoyan ? '阅读新题型' : '段落匹配' })[name]
        || '仔细阅读' + (name.match(/\d+$/)?.[0] || '');
      sections.push({
        id: groupKeys.length === 1 ? id : id + '_' + (index + 1), type: kind, label, title: material.title || label,
        range: 'Q' + questions[0].number + '–Q' + questions[questions.length - 1].number,
        paragraphs, questions, ...(kind === 'reading_banked' ? { wordBank: bank } : {})
      });
    }
  }
  const paper = { id: entry.id, year: entry.year, title: entry.title, examType: entry.examType, examLabel: entry.examLabel };
  const transcript = data.find((row) => row.section === 'listening')?.content?.groups || [];
  const sentences = transcript.flatMap((group) => (group.lines || []).map((line) => ({
    en: String(line.en || '').trim(), zh: String(line.cn || '').trim(), speaker: String(line.speaker || ''),
  }))).filter((line) => line.en).map((line, i) => ({ ...line, id: 'line-' + (i + 1), start: null, end: null }));
  const listeningQuestions = book.filter((q) => q.section === 'listening').map((q) => ({
    id: entry.id + ':' + q.uid, number: q.q_no,
    stem: q.stem || /【题目】([^\n]+)/.exec(q.analysis_text || '')?.[1]?.trim() || '',
    options: Object.fromEntries(opts(q).map((o) => [o.key, o.text])),
    answer: q.answer, officialAnalysis: q.analysis_text || '',
  })).filter((q) => Object.prototype.hasOwnProperty.call(q.options, q.answer));
  if (!sections.length && !listeningQuestions.length) throw new Error('此卷没有可导入的客观题');
  return {
    ...paper, schemaVersion: PACK_SCHEMA_VERSION, sourceId: CET_PRACTICE_SOURCE,
    sourceTag: '英语研习室 · 官方发布包', ignored,
    readingPaper: sections.length ? { ...paper, sections } : null,
    listeningPaper: listeningQuestions.length ? { ...paper, sections: [{
      id: 'listening_all', label: '听力全节',
      topic: raw.audioUrl ? '全节音频 · 听力稿无逐句时间' : '听力题与稿 · 无音频',
      timingAccuracy: 'untimed', transcriptOnly: !raw.audioUrl,
      audioUrl: raw.audioUrl || '', durationSec: 0, questions: listeningQuestions, sentences,
    }] } : null,
  };
}

function fetchCetPracticeCatalog() {
  if (!window.AndroidApp?.cetPracticeCatalog) return [];
  const papers = JSON.parse(window.AndroidApp.cetPracticeCatalog() || '[]');
  return papers.filter((paper) => paper.has_listening || paper.has_cloze || paper.has_matching
    || paper.has_reading1 || paper.has_reading2).map(cetPracticeEntry);
}
