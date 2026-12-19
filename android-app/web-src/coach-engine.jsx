/* Learning evidence is derived from completed practice, independently of chat or a model provider. */
const COACH_DAY = 86400000;
const COACH_SKILLS = {
  'listen-detail': ['listening', '事实与细节'],
  'listen-inference': ['listening', '推断与隐含态度'],
  'listen-main': ['listening', '主旨与听力结构'],
  'listen-purpose': ['listening', '说话目的与意图'],
  'read-vocab': ['reading', '词义与词性'],
  'read-cohesion': ['reading', '篇章衔接与段落定位'],
  'read-inference': ['reading', '阅读推断与态度'],
  'read-main': ['reading', '主旨与文章结构'],
  'read-detail': ['reading', '阅读细节与同义替换'],
  'read-cloze': ['reading', '完形语境与搭配'],
};
const COACH_STRATEGIES = {
  'listen-detail': '第一遍抓人名、数字和动作，第二遍只核对决定答案的那个细节。',
  'listen-inference': '先预测说话人态度，再听语气、否定和转折，区分原话与推论。',
  'listen-main': '听完先用一句话概括主题，再核对每段是否支撑这个概括。',
  'listen-purpose': '记下讲话对象和试图解决的问题，再判断说这句话的目的。',
  'read-vocab': '先标空格所需词性，再根据搭配和上下文排除近义干扰项。',
  'read-cohesion': '先圈定位词，再核对代词指代和相邻句之间的逻辑。',
  'read-inference': '用一句原文支持推论，剔除越过原文范围的选项。',
  'read-main': '给每段写一个短标签，再选择能够覆盖全文的概括。',
  'read-detail': '标出题干与原文的同义改写，并解释一个干扰项与原文矛盾的地方。',
  'read-cloze': '先读完整句，把语法和搭配候选缩小后，再用上下段验证语义。',
};
const COACH_REASON_TAGS = [
  ['语流与连读', /连读|弱读|吞音|辨音|声音没|没听清|语速/],
  ['词义与词性', /词义|词性|生词|不认识|词汇/],
  ['同义替换', /同义|替换|改写|近义/],
  ['逻辑信号', /转折|因果|否定|逻辑|让步|条件/],
  ['原文定位', /定位|漏看|看错段|找不到|漏听/],
  ['干扰项', /干扰|以偏概全|过度推断|偷换|误选/],
];

const CAUSE_PRACTICE = {
  '语流与连读': '挑一句没辨清的原声，先不看稿写下听到的词，再打开稿核对连读和弱读，然后关稿复听。',
  '词义与词性': '先根据上下文猜意思或词性，再查词或比对答案，记下支持判断的上下文。',
  '同义替换': '找出题干或选项与原文的两处同义表达，写成一组对照后再做下一题。',
  '逻辑信号': '标出转折、因果或否定词，复述信号前后两句的关系，再决定答案。',
  '原文定位': '先从题干选两个定位词，回到原文确认对应句，再核对上下句是否改变了句意。',
  '干扰项': '先说出最像正确答案的干扰项错在哪里，再找一句证据支持正确选项。',
};

function coachSkill(domain, section, question) {
  const text = String(question.stem || question.prompt || '').toLowerCase();
  const hint = String(question.topicTag || '');
  if (domain === 'reading' && section.type === 'reading_banked') return 'read-vocab';
  if (domain === 'reading' && section.type === 'reading_cloze_mc') return 'read-cloze';
  if (domain === 'reading' && section.type === 'reading_matching') return 'read-cohesion';
  const prefix = domain === 'listening' ? 'listen' : 'read';
  if (/主旨|结构|大意/.test(hint) || /main (?:idea|topic|purpose)|best title|primarily (?:about|concerned)|mainly (?:about|discuss)|main concern/.test(text)) return prefix + '-main';
  if (/推断|态度|语气|情绪/.test(hint) || /infer|imply|suggest|attitude|feel about|most likely|learn about/.test(text)) return prefix + '-inference';
  if (domain === 'listening' && (/意图|目的/.test(hint) || /why (?:does|did|is)|purpose|intend/.test(text))) return 'listen-purpose';
  if (domain === 'reading' && /(?:word|phrase|expression).*mean|closest in meaning|refer to/.test(text)) return 'read-vocab';
  return prefix + '-detail';
}

function coachReasonTags(reason) {
  return COACH_REASON_TAGS.filter(([, pattern]) => pattern.test(String(reason || ''))).map(([label]) => label);
}

function coachRevision(paper, section) {
  return section.usesBaselineState ? '' : (section.practiceRevision ?? paper.revision ?? '');
}

function coachSectionKey(paper, section) {
  const version = coachRevision(paper, section);
  return version ? JSON.stringify([paper.id, section.id, version]) : paper.id + '::' + section.id;
}

function coachOutcomeKey(paper, section, id) {
  const version = coachRevision(paper, section);
  return version ? JSON.stringify([paper.id, section.id, version, id]) : id;
}

function coachPracticeKey(key, language) {
  return language === 'zh' ? 'zh:' + key : key;
}

function coachAnswerKey(paper, section, id, language) {
  return language === 'zh'
    ? JSON.stringify(['zh', coachSectionKey(paper, section), id])
    : coachOutcomeKey(paper, section, id);
}

function coachSelectionKey(paper, section, id, language) {
  const selectionSection = section.selectionRevision == null ? section : { ...section, practiceRevision: section.selectionRevision };
  return coachAnswerKey(paper, selectionSection, id, language);
}

function coachPracticeIdentity(paper, section, domain) {
  return {
    key: coachSectionKey(paper, section),
    paperId: paper.id,
    sectionId: section.id,
    revision: coachRevision(paper, section),
    paperTitle: paper.title,
    sectionLabel: section.label,
    paperMeta: examPaperMetadata(paper),
    domain,
    total: section.questions.length,
  };
}

function coachAttempt(paper, section, domain, answers, exposed, at = Date.now()) {
  return {
    ...coachPracticeIdentity(paper, section, domain),
    exposed,
    at,
    results: section.questions.map((q) => ({
      id: String(q.id), number: q.number, skill: coachSkill(domain, section, q),
      selected: answers[q.id],
      correct: answers[q.id] === q.answer
    }))
  };
}

// 只给内置卷附加逐题讲解。按原文精确定位，保留段落和批注偏移。
function tabletReadingPapers(papers) {
  const notes = window.YWD_READING_NOTES;
  if (!notes) return papers;
  return papers.map((paper) => ({
    ...paper,
    sections: paper.sections.map((section) => ({
      ...section,
      questions: section.questions.map((q) => {
        const note = notes[q.id];
        if (!note || note.answer !== q.answer) return q;
        const paragraphs = section.paragraphs || [];
        const index = paragraphs.findIndex((p) => (p.text || p).includes(note.quote));
        if (index < 0) return q;
        const para = paragraphs[index];
        return { ...q, answer: note.correctedAnswer || q.answer,
          previousAnswer: note.correctedAnswer ? q.answer : undefined, evidencePara: para.label || index + 1,
          evidenceQuote: note.quote, officialAnalysis: note.why, distractors: note.traps };
      }),
    })),
  }));
}

function coachMistake(paper, section, domain, q, chosen, at, reason = '') {
  const cue = section.sentences?.find((s) => s.id === q.evidenceSentenceId);
  return {
    id: JSON.stringify([coachSectionKey(paper, section), q.id]), type: domain, paperId: paper.id,
    revision: coachRevision(paper, section), paperTitle: paper.title, sectionId: section.id,
    sectionLabel: section.label, questionId: q.id, qId: q.id, qNumber: q.number,
    chosen, correct: q.answer, userReason: reason, errorTags: coachReasonTags(reason),
    evidencePara: q.evidencePara, evidenceSentenceId: cue?.id ?? null,
    evidenceText: q.evidenceQuote || cue?.en || '', audioRange: cue ? [cue.start, cue.end] : null,
    weaknessDimension: COACH_SKILLS[coachSkill(domain, section, q)]?.[1],
    language: 'en', createdAt: new Date(at).toLocaleString('zh-CN'),
  };
}

// 老记录可能只有题号。版本和语言不同的笔记不能合并。
function coachMistakeKey(item) {
  return JSON.stringify([item.paperId, item.sectionId, item.revision || '', item.language || 'en', Number(item.qNumber)]);
}

function mergeMistakes(previous, incoming, mode) {
  const notes = new Map(previous.map((m) => [coachMistakeKey(m), m]));
  const updated = new Map();
  for (const entry of incoming) {
    const key = coachMistakeKey(entry);
    const old = notes.get(key);
    if (updated.has(key) || (old && mode === 'recover')) continue;
    const next = { ...old, ...entry };
    if (old && mode === 'submit') {
      next.userReason = old.userReason;
      next.errorTags = old.errorTags;
      next.masteredAt = null;
    }
    updated.set(key, next);
  }
  if (!updated.size) return previous;
  return [...updated.values(), ...previous.filter((m) => !updated.has(coachMistakeKey(m)))];
}

function collectMistakes(paper, section, domain, selections, at) {
  return section.questions.filter((q) => q.answer && selections[q.id] && selections[q.id] !== q.answer)
    .map((q) => coachMistake(paper, section, domain, q, selections[q.id], at));
}

function recoverMistakes(previous, papersByDomain, attempts, answers, submitted) {
  const sections = new Map();
  const known = new Set(previous.map((entry) => entry.id));
  const missing = [];
  function capture({ paper, section, domain }, selected, at) {
    for (const q of section.questions) {
      const chosen = selected(q.id);
      if (!chosen || !q.answer || chosen === q.answer) continue;
      const id = JSON.stringify([coachSectionKey(paper, section), q.id]);
      if (known.has(id)) continue;
      known.add(id);
      missing.push(coachMistake(paper, section, domain, q, chosen, at));
    }
  }
  for (const [domain, papers] of Object.entries(papersByDomain)) {
    for (const paper of papers) {
      for (const section of paper.sections) {
        const key = coachSectionKey(paper, section);
        sections.set(key, { paper, section, domain });
      }
    }
  }
  for (const attempt of attempts.slice().reverse()) {
    const target = sections.get(attempt.key);
    if (!target || attempt.language === 'zh') continue;
    if (attempt.domain && attempt.domain !== target.domain) continue;
    const selections = new Map(attempt.results.map((r) => [String(r.id), r.selected]));
    capture(target, (id) => selections.get(String(id)), attempt.at || Date.now());
  }
  for (const [key, target] of sections) {
    if (!submitted[key]) continue;
    capture(target, (id) => answers[coachSelectionKey(target.paper, target.section, id, 'en')], Date.now());
  }
  return mergeMistakes(previous, missing, 'recover');
}

function coachPracticeRecords(attempts, papersByDomain, answers, submittedSections) {
  const sections = new Map();
  const current = new Map();
  for (const [domain, papers] of Object.entries(papersByDomain)) {
    for (const paper of papers) {
      for (const section of paper.sections) {
        const key = coachSectionKey(paper, section);
        if (!section.questions.length || sections.has(key)) continue;
        const identity = coachPracticeIdentity(paper, section, domain);
        sections.set(key, identity);
        for (const language of ['en']) {
          const practiceKey = coachPracticeKey(key, language);
          const submitted = Boolean(submittedSections[practiceKey]);
          const results = section.questions.flatMap((q) => {
            const selected = answers[coachSelectionKey(paper, section, q.id, language)];
            return selected ? [{ id: String(q.id), number: q.number, selected,
              ...(submitted ? { correct: selected === q.answer } : {}) }] : [];
          });
          if (submitted || results.length) current.set(practiceKey, {
            ...identity, language, submitted, results,
          });
        }
      }
    }
  }

  const recorded = new Set();
  const history = attempts.slice().reverse().map((attempt) => {
    const language = attempt.language || 'en';
    const practiceKey = coachPracticeKey(attempt.key, language);
    const snapshot = !recorded.has(practiceKey) ? current.get(practiceKey) : null;
    recorded.add(practiceKey);
    // Recover old answer letters only from the corresponding submitted state.
    const savedResults = new Map(snapshot?.submitted ? snapshot.results.map((q) => [q.id, q]) : []);
    const canRecover = savedResults.size === attempt.results.length && attempt.results.every((q) => {
      const saved = savedResults.get(String(q.id));
      return saved && saved.correct === q.correct && (!q.selected || saved.selected === q.selected);
    });
    const results = attempt.results.map(({ id, number, selected, correct }) => ({
      number, selected: selected || (canRecover ? savedResults.get(String(id))?.selected : undefined), correct,
    }));
    const { paperTitle, sectionLabel, paperMeta, total, domain } = { ...sections.get(attempt.key), ...attempt };
    return {
      key: attempt.key, paperId: attempt.paperId, sectionId: attempt.sectionId, domain, language,
      paperTitle: paperTitle || attempt.paperId, sectionLabel: sectionLabel || attempt.sectionId,
      paperMeta: paperMeta || examPaperMetadata({ id: attempt.paperId }), total: total || results.length,
      submitted: true, at: attempt.at, exposed: Boolean(attempt.exposed), results,
    };
  });
  for (const [key, record] of current) {
    if (!record.submitted || !recorded.has(key)) history.push(record);
  }
  return history;
}

function scopeCoachPractice(records, prompt, now = Date.now()) {
  const text = prompt.normalize('NFKC');
  const exam = /四级|cet[ -]?4/i.test(text) ? 'cet4'
    : /六级|cet[ -]?6/i.test(text) ? 'cet6'
      : /考研|英语[一二]/.test(text) ? 'kaoyan' : '';
  const mentionsListening = /听力|精听|listening|conversation|recording/i.test(text);
  const mentionsReading = /阅读|完形|选词|段落匹配|reading/i.test(text);
  const domain = mentionsListening !== mentionsReading ? (mentionsListening ? 'listening' : 'reading') : '';
  const date = /((?:19|20)\d{2})(?:\s*(?:年|[.\-/])?\s*(12|0?6)(?!\d))?/.exec(text);
  const set = /卷\s*([一二三123])|(?:第\s*)?([一二三123])\s*(?:套|卷)/.exec(text);
  const sets = { 一: '1', 二: '2', 三: '3' };
  const setNumber = set && (sets[set[1] || set[2]] || set[1] || set[2]);
  const question = /(?:\bq|第)\s*(\d{1,3})(?=\D|$)/i.exec(text);
  const day = /今天|今日|today/i.test(text) ? 0 : /昨天|昨日|yesterday/i.test(text) ? 1 : null;
  const expectedDay = day === null ? null : new Date(now);
  expectedDay?.setDate(expectedDay.getDate() - day);
  return records.flatMap((record) => {
    const meta = record.paperMeta;
    if ((exam && !meta.exam.startsWith(exam)) || (domain && record.domain !== domain)
        || (date && (meta.year !== date[1] || (date[2] && meta.month !== date[2].padStart(2, '0'))))
        || (setNumber && meta.set !== setNumber)
        || (expectedDay && (!record.at || new Date(record.at).toDateString() !== expectedDay.toDateString()))) return [];
    if (!question || /Q\s*\d+\s*[–—~-]\s*Q?\d+/i.test(text)) return [record];
    const results = record.results.filter((entry) => Number(entry.number) === Number(question[1]));
    return results.length ? [{ ...record, results, total: 1 }] : [];
  });
}

function isCoachPracticeQuestion(prompt) {
  if (/为什么|怎么(?:做|练|改|提高)|分析|复盘|弱点|薄弱|建议|安排|错因|解释|接下来|下一步|书架|小说|读的书|看过的书|文章|探讨|聊聊|how to|why/i.test(prompt)) return false;
  if (/(?:作答|做题|交卷|练习)(?:的)?(?:记录|历史)|(?:学习|刷题|练习|作答)(?:的)?进度|我的进度|(?:practice|answer) (?:history|record)/i.test(prompt)) return true;
  if (/(?:what (?:questions|exercises)|how many .{0,22}) (?:did i|have i)|what did i (?:answer|complete|do|choose)/i.test(prompt)) return true;
  if (!/我|刚刚|刚才|最近|昨天|今天/.test(prompt)) return false;
  return /(?:做|练|答|刷|完成|交)(?:过|了|完).{0,12}(?:哪[些几一]|什么|多少|几(?:题|次|道|节)|吗)|(?:哪[些几一]|有哪些).{0,10}(?:做过|已完成|已交卷)|(?:选|填|答对|答错|错)(?:了|过|的).{0,8}(?:什么|哪[些个几道一]|多少|几(?:题|道))/.test(prompt);
}

function coachPracticeReply(records, prompt) {
  const recentOnly = /刚才|刚刚|最近一次|上一次|最后一次|last (?:time|attempt)/i.test(prompt);
  const onlySubmitted = /交卷记录|完成了|做完了|(?:已|已经|哪些|多少).{0,8}(?:完成|交卷)/.test(prompt);
  const onlyDraft = /未交卷|没交卷|未提交/.test(prompt);
  const matches = scopeCoachPractice(records, prompt).filter((row) =>
    (!onlySubmitted || row.submitted) && (!onlyDraft || !row.submitted));
  const relevant = recentOnly ? matches.slice(0, 1) : matches;
  if (!relevant.length) {
    return records.length ? '这次指定的范围里没有作答记录。' : '本机还没有保存作答记录。';
  }
  const limit = 10;
  const submitted = relevant.filter((row) => row.submitted).length;
  const lines = relevant.slice(0, limit).map((row) => {
    const numbers = row.results.map((q) => 'Q' + q.number).join('、');
    const correct = row.results.filter((q) => q.correct === true).length;
    const graded = row.results.filter((q) => typeof q.correct === 'boolean').length;
    const score = graded ? '，答对 **' + correct + '/' + graded + '**' : '';
    const detail = /选了|选项|答错|错了|哪道错|q\s*\d/i.test(prompt)
      ? row.results.filter((q) => !/答错|错了|哪道错/.test(prompt) || q.correct === false)
        .map((q) => 'Q' + q.number + (q.selected ? ' 选 ' + q.selected : '')
          + (q.correct === true ? '（对）' : q.correct === false ? '（错）' : '')).join('、')
      : '';
    return '- **' + row.paperTitle + ' · ' + row.sectionLabel + '**'
      + ' · ' + (row.submitted ? '已交卷' + score : '未交卷，已答 ' + row.results.length + '/' + row.total)
      + (detail ? '。' + detail : numbers && !/\bQ\d+/i.test(row.sectionLabel) ? '。作答 ' + numbers : '');
  });
  const answered = relevant.reduce((count, row) => count + row.results.length, 0);
  const summary = '作答记录共 ' + relevant.length + ' 条'
    + (submitted ? '，其中 ' + submitted + ' 条已交卷' : '')
    + (answered ? '，共保存了 ' + answered + ' 道题的作答' : '')
    + (relevant.length > limit ? '。以下是前 ' + limit + ' 条。' : '。');
  return summary + '\n\n' + lines.join('\n');
}

function coachPracticeContext(records, prompt) {
  const relevant = scopeCoachPractice(records, prompt);
  const recent = (relevant.length ? relevant : records).slice(0, 8);
  return {
    submittedCount: records.filter((row) => row.submitted).length,
    draftCount: records.filter((row) => !row.submitted).length,
    relevantCount: relevant.length,
    records: recent.map(({ paperTitle, sectionLabel, domain, language, submitted, exposed, at, total, results }) =>
      ({ paperTitle, sectionLabel, domain, language, submitted, assisted: exposed, at, total,
        questions: results.map(({ number, selected, correct }) => ({ number, selected, correct })) })),
  };
}

function createCoachProfile(attempts, memories, now = Date.now()) {
  const skillData = {};
  const lastBySection = new Map();
  const assessedQuestions = new Set();
  const errorCauses = new Map();
  const sorted = [...attempts].sort((a, b) => b.at - a.at);
  for (const attempt of sorted) {
    if (attempt.language === 'zh') continue;
    if (!lastBySection.has(attempt.key)) lastBySection.set(attempt.key, attempt);
    if (attempt.exposed) continue;
    for (const result of attempt.results) {
      const key = JSON.stringify([attempt.key, result.id]);
      if (assessedQuestions.has(key) || !COACH_SKILLS[result.skill]) continue;
      assessedQuestions.add(key);
      const item = skillData[result.skill] ||= { id: result.skill, tested: 0, misses: 0, totalWeight: 0, missWeight: 0, examples: [] };
      const weight = Math.pow(0.5, Math.max(0, now - attempt.at) / (30 * COACH_DAY));
      item.tested += 1;
      item.totalWeight += weight;
      if (!result.correct) {
        item.misses += 1;
        item.missWeight += weight;
        if (item.examples.length < 2) item.examples.push({ paperId: attempt.paperId, sectionId: attempt.sectionId, number: result.number });
      }
    }
  }
  for (const m of memories) {
    const domain = m.type === 'reading' ? 'reading' : 'listening';
    if (m.masteredAt) continue;
    for (const label of coachReasonTags(m.userReason)) {
      const key = domain + ':' + label;
      const current = errorCauses.get(key) || { label, domain, count: 0 };
      current.count += 1;
      errorCauses.set(key, current);
    }
  }
  const skills = Object.values(skillData).map((s) => ({
    ...s, domain: COACH_SKILLS[s.id][0], label: COACH_SKILLS[s.id][1],
    confidence: s.tested >= 5 ? '较充分' : s.tested >= 3 ? '初步' : '样本少',
    priority: (s.missWeight + 0.45) / (s.totalWeight + 1.8),
  })).sort((a, b) => b.priority - a.priority || b.tested - a.tested);
  return {
    skills, lastBySection,
    errorCauses: [...errorCauses.values()].sort((a, b) => b.count - a.count),
    attempts: attempts.length, assessed: assessedQuestions.size,
  };
}

function recommendCoachPractice(profile, domain, papers, currentExam, now = Date.now()) {
  const weak = profile.skills.find((s) => s.domain === domain && s.misses > 0);
  const cause = profile.errorCauses.find((item) => item.domain === domain);
  const choices = [];
  for (const paper of papers) {
    for (const section of paper.sections) {
      if (!section.questions.length || (domain === 'listening' && !section.audioUrl)) continue;
      const last = profile.lastBySection.get(coachSectionKey(paper, section));
      if (last) {
        const misses = last.results.filter((r) => !r.correct).length;
        const delay = (last.exposed ? 2 : misses ? 1 : 7) * COACH_DAY;
        if (now < last.at + delay) continue;
      }
      const skillCount = weak ? section.questions.filter((q) => coachSkill(domain, section, q) === weak.id).length : 0;
      const variety = new Set(section.questions.map((q) => coachSkill(domain, section, q))).size;
      const examMatches = (paper.examType || 'cet6') === currentExam;
      const local = domain !== 'listening' || !/^https?:/i.test(section.audioUrl);
      const score = (examMatches ? 2 : 0) + (local ? 1 : 0)
        + (weak ? (skillCount ? 6 + skillCount / section.questions.length * 3 : 0) : variety * 0.75)
        + (last ? (last.results.some((r) => !r.correct) ? 2 : -2) : 3);
      choices.push({ paper, section, last, skillCount, score });
    }
  }
  choices.sort((a, b) => b.score - a.score || b.paper.year.localeCompare(a.paper.year));
  const selected = choices[0];
  if (!selected) return null;
  const { paper, section, last, skillCount } = selected;
  const matched = Boolean(weak && skillCount);
  const skill = matched ? weak.id : coachSkill(domain, section, section.questions[0]);
  return {
    domain, paperId: paper.id, sectionId: section.id, revision: coachRevision(paper, section),
    title: paper.title + ' · ' + section.label,
    reason: matched
      ? `${weak.label}近期错 ${weak.misses}/${weak.tested} 题，此节有 ${skillCount} 道同类题（${weak.confidence}）。`
      : last ? '已到复测时间，重新做题检验保留情况。' : '先完成这节建立基线，交卷后会更新学习画像。',
    strategy: cause ? '你记录过「' + cause.label + '」：' + CAUSE_PRACTICE[cause.label] : COACH_STRATEGIES[skill],
    hasAttempt: Boolean(last),
    audioSnippet: domain === 'listening' && last ? section.sentences.find((s) => {
      const question = section.questions.find((q) => q.evidenceSentenceId === s.id);
      return question && last.results.some((r) => !r.correct && r.id === String(question.id));
    }) : null,
  };
}

function normalizeCoachQuote(text) {
  return String(text || '')
    .replace(/\[\[BLANK:(\d+)\]\]/gi, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9'\u4e00-\u9fff]+/g, ' ')
    .trim();
}

function cleanCoachBlankText(text) {
  return String(text || '').replace(/\[\[BLANK:(\d+)\]\]/gi, '(__$1__)').trim();
}

function readingParagraphEntry(paragraphs, idx, isMatching) {
  const item = paragraphs[idx];
  const raw = typeof item === 'string' ? item : (item?.text || '');
  const label = isMatching && item && typeof item === 'object' && item.label != null
    ? String(item.label)
    : String(idx + 1);
  return { label, text: cleanCoachBlankText(raw) };
}

function findBestParagraphMatch(paragraphs, quote, isMatching = false) {
  const list = Array.isArray(paragraphs) ? paragraphs : [];
  const normQuote = normalizeCoachQuote(quote);
  if (!normQuote || !list.length) return null;
  const quoteTokens = [...new Set(normQuote.split(/\s+/).filter((t) => t.length >= 2 || /^\d+$/.test(t)))];
  let best = null;
  for (let idx = 0; idx < list.length; idx += 1) {
    const entry = readingParagraphEntry(list, idx, isMatching);
    if (!entry.text) continue;
    const normPara = normalizeCoachQuote(entry.text);
    if (!normPara) continue;
    if (normQuote.length >= 14 && normPara.includes(normQuote)) {
      return { label: entry.label, text: entry.text, score: 1 };
    }
    if (!quoteTokens.length) continue;
    const paraSet = new Set(normPara.split(/\s+/).filter(Boolean));
    let matched = 0;
    for (const tok of quoteTokens) {
      if (paraSet.has(tok)) matched += 1;
    }
    const minNeeded = Math.min(4, quoteTokens.length);
    const score = matched / quoteTokens.length;
    if (matched >= minNeeded && score >= 0.45 && (!best || score > best.score)) {
      best = { label: entry.label, text: entry.text, score };
    }
  }
  return best;
}

function findBestSentenceMatch(sentences, quote) {
  const list = Array.isArray(sentences) ? sentences : [];
  const normQuote = normalizeCoachQuote(quote);
  if (!normQuote || !list.length) return null;
  const quoteTokens = [...new Set(normQuote.split(/\s+/).filter((t) => t.length >= 2 || /^\d+$/.test(t)))];
  let best = null;
  for (const s of list) {
    const normSent = normalizeCoachQuote(s?.en);
    if (!normSent) continue;
    if (normQuote.length >= 12 && (normSent.includes(normQuote) || normQuote.includes(normSent))) {
      return s;
    }
    if (!quoteTokens.length) continue;
    const sentSet = new Set(normSent.split(/\s+/).filter(Boolean));
    let matched = 0;
    for (const tok of quoteTokens) {
      if (sentSet.has(tok)) matched += 1;
    }
    const minNeeded = Math.min(4, quoteTokens.length);
    const score = matched / quoteTokens.length;
    if (matched >= minNeeded && score >= 0.45 && (!best || score > best.score)) {
      best = { sentence: s, score };
    }
  }
  return best ? best.sentence : null;
}

function buildSectionCatalogLookup(papersByDomain) {
  const byKey = new Map();
  const byPaperSection = new Map();
  const all = [];
  for (const [domain, papers] of Object.entries(papersByDomain || {})) {
    for (const paper of papers || []) {
      for (const section of paper.sections || []) {
        const key = coachSectionKey(paper, section);
        const item = { domain, paper, section, key, revision: coachRevision(paper, section) };
        if (!byKey.has(key)) byKey.set(key, item);
        const simple = paper.id + '::' + section.id;
        if (!byPaperSection.has(simple)) byPaperSection.set(simple, item);
        all.push(item);
      }
    }
  }
  return { byKey, byPaperSection, all };
}

function findMatchedCustomPaperItems(catalog, prompt) {
  const cleanPrompt = String(prompt || '').normalize('NFKC').toLowerCase().trim();
  if (!cleanPrompt) return [];
  const hits = [];
  for (const item of catalog.all) {
    const title = String(item.paper.title || '').normalize('NFKC').toLowerCase().trim();
    const id = String(item.paper.id || '').toLowerCase();
    const secLabel = String(item.section.label || '').normalize('NFKC').toLowerCase().trim();
    const titleWords = title.split(/[\s·\-_/()（）]+/).filter((w) => w.length >= 2);
    const matchedTitle = (id.length >= 4 && cleanPrompt.includes(id))
      || (title.length >= 3 && cleanPrompt.includes(title))
      || titleWords.some((w) => !/^(真题|试卷|英语|四级|六级|考研|202\d|卷[一二三]|第[一二三]套)$/.test(w) && cleanPrompt.includes(w));
    if (matchedTitle) {
      const secScore = secLabel && cleanPrompt.includes(secLabel) ? 2 : 1;
      hits.push({ item, secScore });
    }
  }
  hits.sort((a, b) => b.secScore - a.secScore);
  return hits.map((h) => h.item);
}

function buildCoachAgentWorkspace(practiceRecords, papersByDomain, memories, profile, prompt, opts = {}) {
  const records = Array.isArray(practiceRecords) ? practiceRecords : [];
  const catalog = buildSectionCatalogLookup(papersByDomain);
  const submittedMap = opts.submittedSections || {};
  const allowEarly = Boolean(opts.allowEarlyTranscript);
  const maxChars = Math.max(4000, Number(opts.maxChars || 18000));

  const memByTriple = new Map();
  for (const m of memories || []) {
    if (m.language === 'zh') continue;
    const tk = `${m.paperId}::${m.sectionId}::${Number(m.qNumber)}`;
    if (!memByTriple.has(tk)) memByTriple.set(tk, m);
  }

  const ledger = records.slice(0, 30).map((r) => {
    const answeredCount = (r.results || []).length;
    const correctCount = (r.results || []).filter((q) => q.correct === true).length;
    const wrongNumbers = (r.results || []).filter((q) => q.correct === false).map((q) => q.number);
    return {
      key: r.key,
      paperId: r.paperId,
      sectionId: r.sectionId,
      paperTitle: r.paperTitle,
      sectionLabel: r.sectionLabel,
      domain: r.domain,
      language: r.language || 'en',
      submitted: Boolean(r.submitted),
      assisted: Boolean(r.exposed),
      total: r.total || answeredCount,
      answeredCount,
      correctCount,
      wrongNumbers,
      at: r.at || 0,
    };
  });

  const allMistakes = [];
  const seenMistakeKeys = new Set();
  for (const r of records) {
    if (!r.submitted || r.language === 'zh') continue;
    const entry = catalog.byKey.get(r.key) || catalog.byPaperSection.get(r.paperId + '::' + r.sectionId);
    const qMap = new Map((entry?.section.questions || []).map((q) => [Number(q.number), q]));
    for (const qRes of r.results || []) {
      if (qRes.correct !== false) continue;
      const mKey = `${r.paperId}::${r.sectionId}::${qRes.number}`;
      if (seenMistakeKeys.has(mKey)) continue;
      seenMistakeKeys.add(mKey);
      const qObj = qMap.get(Number(qRes.number));
      const mem = memByTriple.get(mKey);
      const skillId = qObj ? coachSkill(r.domain, entry.section, qObj) : '';
      allMistakes.push({
        paperId: r.paperId,
        sectionId: r.sectionId,
        paperTitle: r.paperTitle,
        sectionLabel: r.sectionLabel,
        domain: r.domain,
        number: qRes.number,
        stem: qObj ? String(qObj.prompt || qObj.stem || '').slice(0, 220) : '',
        userChosen: qRes.selected || mem?.chosen || '',
        correctAnswer: qObj?.answer || mem?.correct || '',
        skillLabel: COACH_SKILLS[skillId]?.[1] || mem?.weaknessDimension || '',
        userReason: String(mem?.userReason || '').slice(0, 240),
      });
      if (allMistakes.length >= 25) break;
    }
    if (allMistakes.length >= 25) break;
  }

  for (const m of memories || []) {
    if (allMistakes.length >= 25) break;
    if (m.masteredAt || m.language === 'zh') continue;
    const mKey = `${m.paperId}::${m.sectionId}::${Number(m.qNumber)}`;
    if (seenMistakeKeys.has(mKey)) continue;
    seenMistakeKeys.add(mKey);
    const entry = catalog.byPaperSection.get(m.paperId + '::' + m.sectionId);
    const qObj = (entry?.section.questions || []).find((q) => Number(q.number) === Number(m.qNumber));
    allMistakes.push({
      paperId: m.paperId,
      sectionId: m.sectionId,
      paperTitle: m.paperTitle || entry?.paper.title || m.paperId,
      sectionLabel: entry?.section.label || m.sectionId,
      domain: m.type === 'reading' ? 'reading' : 'listening',
      number: Number(m.qNumber),
      stem: qObj ? String(qObj.prompt || qObj.stem || '').slice(0, 220) : '',
      userChosen: m.chosen || '',
      correctAnswer: m.correct || qObj?.answer || '',
      skillLabel: m.weaknessDimension || '',
      userReason: String(m.userReason || '').slice(0, 240),
    });
  }

  // Prioritize which sections get full paragraph/transcript grounding
  const chosenQueue = [];
  const queuedKeys = new Set();
  const pushItem = (item) => {
    if (!item) return;
    const k = item.key || (item.paper.id + '::' + item.section.id);
    if (queuedKeys.has(k)) return;
    queuedKeys.add(k);
    chosenQueue.push(item);
  };

  // Priority 1: Explicit mention in prompt (scoped records or custom PDF titles)
  const scoped = scopeCoachPractice(records, String(prompt || ''));
  const scopedIsNarrow = scoped.length > 0 && scoped.length < records.length;
  if (scopedIsNarrow) {
    for (const r of scoped) {
      pushItem(catalog.byKey.get(r.key) || catalog.byPaperSection.get(r.paperId + '::' + r.sectionId));
    }
  }
  for (const item of findMatchedCustomPaperItems(catalog, prompt)) {
    pushItem(item);
    if (chosenQueue.length >= 3) break;
  }

  // Priority 2: Recent sections containing mistakes when reviewing/analyzing
  const asksReview = /复盘|错|哪里|分析|讲解|弱点|薄弱|总结|出题|训练|帮我|怎么|why|how/i.test(String(prompt || ''));
  if (asksReview) {
    if (opts.recentTarget?.paperId && opts.recentTarget?.sectionId) {
      pushItem(catalog.byPaperSection.get(opts.recentTarget.paperId + '::' + opts.recentTarget.sectionId));
    }
    for (const r of records) {
      if (chosenQueue.length >= 3) break;
      if ((r.results || []).some((q) => q.correct === false)) {
        pushItem(catalog.byKey.get(r.key) || catalog.byPaperSection.get(r.paperId + '::' + r.sectionId));
      }
    }
  }

  // Priority 3: Active section or most recent attempted section
  if (!chosenQueue.length && opts.activePaperId && opts.activeSectionId) {
    pushItem(catalog.byPaperSection.get(opts.activePaperId + '::' + opts.activeSectionId));
  }
  if (!chosenQueue.length && records.length) {
    for (const r of records) {
      pushItem(catalog.byKey.get(r.key) || catalog.byPaperSection.get(r.paperId + '::' + r.sectionId));
      if (chosenQueue.length >= 2) break;
    }
  }

  const recordBySecKey = new Map();
  for (const r of records) {
    if (r.language !== 'zh' && !recordBySecKey.has(r.key)) recordBySecKey.set(r.key, r);
  }

  const groundedSections = [];
  let remainingBudget = maxChars;
  for (const entry of chosenQueue.slice(0, 3)) {
    if (remainingBudget < 800) break;
    const { domain, paper, section, key } = entry;
    const rec = recordBySecKey.get(key) || records.find((r) => r.paperId === paper.id && r.sectionId === section.id && r.language !== 'zh');
    const recByNum = new Map((rec?.results || []).map((q) => [Number(q.number), q]));
    const isSubmitted = Boolean(submittedMap[key] || rec?.submitted);
    const isMatching = section.type === 'reading_matching';

    const secQuestions = [];
    const rawQuestions = section.questions || [];
    const prioritized = [
      ...rawQuestions.filter((q) => recByNum.get(Number(q.number))?.correct === false),
      ...rawQuestions.filter((q) => recByNum.has(Number(q.number)) && recByNum.get(Number(q.number))?.correct !== false),
    ];
    const selectedQs = (prioritized.length ? prioritized : rawQuestions.slice(0, 8)).slice(0, 14);
    for (const q of selectedQs) {
      const qr = recByNum.get(Number(q.number));
      const mem = memByTriple.get(`${paper.id}::${section.id}::${Number(q.number)}`);
      const userChosen = qr?.selected || mem?.chosen || '';
      const isWrong = qr ? qr.correct === false : Boolean(mem && !mem.masteredAt);
      const item = {
        number: q.number,
        stem: String(q.prompt || q.stem || `Q${q.number}`).slice(0, 260),
        options: Array.isArray(q.options) ? q.options.slice(0, 6) : undefined,
        userChosen,
        isWrong,
        userReason: String(mem?.userReason || '').slice(0, 220),
      };
      if (domain === 'reading' || isSubmitted || allowEarly) {
        item.correctAnswer = q.answer || '';
        if (domain === 'reading' && q.evidencePara != null) item.evidencePara = String(q.evidencePara);
        if (domain === 'listening' && q.evidenceSentenceId) item.evidenceSentenceId = q.evidenceSentenceId;
      }
      secQuestions.push(item);
    }

    const sectionPayload = {
      paperId: paper.id,
      sectionId: section.id,
      paperTitle: paper.title,
      sectionLabel: section.label,
      domain,
      sectionType: section.type || '',
      submitted: isSubmitted,
      questions: secQuestions,
    };

    if (domain === 'reading') {
      const paras = section.paragraphs || [];
      const allParas = [];
      let paraBudget = Math.max(1200, Math.floor(remainingBudget * 0.68));
      for (let i = 0; i < paras.length; i += 1) {
        const entryPara = readingParagraphEntry(paras, i, isMatching);
        if (!entryPara.text) continue;
        const sliceLen = Math.min(entryPara.text.length, paraBudget);
        if (sliceLen <= 0) break;
        allParas.push({
          label: entryPara.label,
          text: sliceLen < entryPara.text.length ? entryPara.text.slice(0, sliceLen) + '…' : entryPara.text,
        });
        paraBudget -= sliceLen + 24;
        if (paraBudget <= 80) break;
      }
      sectionPayload.paragraphs = allParas;
      if (Array.isArray(section.wordBank) && section.wordBank.length) {
        sectionPayload.wordBank = section.wordBank.slice(0, 15).map((w) => `${w.key}.${w.word}`);
      }
    } else {
      const canShowTranscript = Boolean(isSubmitted || allowEarly);
      if (canShowTranscript) {
        const sents = [];
        let sentBudget = Math.max(1000, Math.floor(remainingBudget * 0.65));
        for (const s of section.sentences || []) {
          const line = String(s.en || '').trim();
          if (!line) continue;
          if (sentBudget - line.length < 0 && sents.length > 0) break;
          sents.push({
            id: s.id,
            time: typeof formatTimeSec === 'function' ? formatTimeSec(s.start) : String(Math.floor(s.start || 0)),
            en: line.slice(0, sentBudget),
          });
          sentBudget -= line.length + 28;
        }
        sectionPayload.sentences = sents;
      } else {
        sectionPayload.transcriptLocked = true;
      }
    }

    const usedChars = JSON.stringify(sectionPayload).length;
    remainingBudget -= usedChars;
    groundedSections.push(sectionPayload);
  }

  return {
    ledger,
    allMistakes,
    groundedSections,
    learnerSummary: {
      totalAttempts: records.length,
      submittedCount: records.filter((r) => r.submitted).length,
      totalMistakes: allMistakes.length,
      weakSkills: (profile?.skills || []).filter((s) => s.misses > 0).slice(0, 6).map((s) => ({
        id: s.id, label: s.label, domain: s.domain, tested: s.tested, misses: s.misses, confidence: s.confidence,
      })),
      errorCauses: (profile?.errorCauses || []).slice(0, 6),
    },
  };
}

function verifyAndResolveCoachCitations(rawCitations, papersByDomain, opts = {}) {
  const readingRefs = [];
  const clips = [];
  if (!Array.isArray(rawCitations) || !rawCitations.length) return { readingRefs, clips };

  const catalog = buildSectionCatalogLookup(papersByDomain);
  const submittedMap = opts.submittedSections || {};
  const allowEarly = Boolean(opts.allowEarlyTranscript);
  const seenReadingKeys = new Set();
  const seenClipKeys = new Set();

  for (const cit of rawCitations) {
    if (!cit || typeof cit !== 'object') continue;
    const pid = String(cit.paperId || '').trim();
    const sid = String(cit.sectionId || '').trim();
    const qNum = cit.questionNumber != null && cit.questionNumber !== '' ? Number(cit.questionNumber) : null;

    let entry = pid && sid ? catalog.byPaperSection.get(pid + '::' + sid) : null;
    if (!entry && pid && qNum != null) {
      entry = catalog.all.find((item) => item.paper.id === pid && (item.section.questions || []).some((q) => Number(q.number) === qNum)) || null;
    }
    if (!entry) continue;

    const { domain, paper, section, key, revision } = entry;
    const qObj = qNum != null ? (section.questions || []).find((q) => Number(q.number) === qNum) : null;

    if (domain === 'reading') {
      const paras = section.paragraphs || [];
      if (!paras.length) continue;
      const isMatching = section.type === 'reading_matching';
      const rawLabel = String(cit.paraLabel ?? '').trim();
      const strippedLabel = rawLabel.replace(/^P(?=\d+$|[A-Z]$)/i, '');

      let targetPara = null;
      let paragraphText = '';
      for (let i = 0; i < paras.length; i += 1) {
        const pEntry = readingParagraphEntry(paras, i, isMatching);
        if (rawLabel && (pEntry.label === rawLabel || pEntry.label === strippedLabel)) {
          targetPara = pEntry.label;
          paragraphText = pEntry.text;
          break;
        }
      }

      if (!targetPara && cit.quote) {
        const fuzzy = findBestParagraphMatch(paras, cit.quote, isMatching);
        if (fuzzy) {
          targetPara = fuzzy.label;
          paragraphText = fuzzy.text;
        }
      }

      if (!targetPara && qObj?.evidencePara != null) {
        const ev = String(qObj.evidencePara).trim();
        for (let i = 0; i < paras.length; i += 1) {
          const pEntry = readingParagraphEntry(paras, i, isMatching);
          if (pEntry.label === ev) {
            targetPara = pEntry.label;
            paragraphText = pEntry.text;
            break;
          }
        }
      }

      if (!targetPara) continue;
      const refKey = `reading-${paper.id}-${section.id}-p${targetPara}-q${qObj ? qObj.number : (qNum || '0')}`;
      if (seenReadingKeys.has(refKey)) continue;
      seenReadingKeys.add(refKey);

      const rawQuote = String(cit.quote || '').trim();
      const verifiedMatch = rawQuote && findBestParagraphMatch([paragraphText], rawQuote, false);
      const quote = verifiedMatch ? rawQuote.slice(0, 220) : paragraphText.slice(0, 160);
      const why = String(cit.why || '').trim();

      readingRefs.push({
        key: refKey,
        paperId: paper.id,
        sectionId: section.id,
        revision,
        questionNumber: qObj ? qObj.number : qNum,
        targetPara: String(targetPara),
        quote,
        why,
        title: `${paper.title} · P${targetPara}` + (qObj || qNum ? ` · Q${qObj ? qObj.number : qNum}` : ''),
        note: why || '点击定位并高亮原文段落',
        preferPassage: true,
      });
    } else if (domain === 'listening') {
      const canShow = Boolean(submittedMap[key] || allowEarly);
      if (!canShow) continue;
      const sentences = section.sentences || [];
      let cue = cit.sentenceId ? sentences.find((s) => s.id === cit.sentenceId) : null;
      if (!cue && cit.quote) cue = findBestSentenceMatch(sentences, cit.quote);
      if (!cue && qObj?.evidenceSentenceId) cue = sentences.find((s) => s.id === qObj.evidenceSentenceId) || null;
      if (!cue || !section.audioUrl || !(cue.end > cue.start)) continue;

      const clipKey = `listening-${paper.id}-${section.id}-${cue.id}`;
      if (seenClipKeys.has(clipKey)) continue;
      seenClipKeys.add(clipKey);

      clips.push({
        key: clipKey,
        paperId: paper.id,
        sectionId: section.id,
        revision,
        sentenceId: cue.id,
        start: cue.start,
        end: cue.end,
        quote: cue.en,
        title: `${paper.title} · Q${qObj?.number || qNum || ''} 原声证据`,
        note: String(cit.why || section.label || '原声证据句').trim(),
      });
    }
  }

  return { readingRefs, clips };
}

function normalizeCoachDrills(rawDrills) {
  if (!Array.isArray(rawDrills)) return [];
  const normalized = [];
  for (let idx = 0; idx < rawDrills.length; idx += 1) {
    const item = rawDrills[idx];
    if (!item || typeof item !== 'object') continue;
    const question = String(item.question || item.stem || '').trim();
    if (!question) continue;

    let options = [];
    if (Array.isArray(item.options)) {
      options = item.options.map((opt, optIdx) => {
        const fallbackKey = String.fromCharCode(65 + optIdx);
        if (typeof opt === 'string') {
          const m = /^\s*([A-D])\s*[.)、:：\s]\s*(.+)$/i.exec(opt);
          return m
            ? { key: m[1].toUpperCase(), text: m[2].trim() }
            : { key: fallbackKey, text: opt.trim() };
        }
        if (opt && typeof opt === 'object') {
          const key = String(opt.key || opt.label || fallbackKey).trim().slice(0, 1).toUpperCase() || fallbackKey;
          const text = String(opt.text || opt.labelText || opt.value || '').trim();
          return { key, text };
        }
        return null;
      }).filter((o) => o && o.text).slice(0, 4);
    } else if (item.options && typeof item.options === 'object') {
      options = Object.entries(item.options)
        .map(([k, v]) => ({ key: String(k).trim().slice(0, 1).toUpperCase(), text: String(v || '').trim() }))
        .filter((o) => /^[A-D]$/.test(o.key) && o.text)
        .slice(0, 4);
    }

    if (options.length < 2) continue;
    const ansMatch = /^[A-D]/.exec(String(item.answer || '').trim().toUpperCase());
    const answer = ansMatch ? ansMatch[0] : '';
    if (!answer || !options.some((o) => o.key === answer)) continue;

    normalized.push({
      id: String(item.id || ('drill-' + (normalized.length + 1) + '-' + idx)),
      skill: String(item.skill || '弱点专项').trim(),
      prompt: String(item.prompt || '').trim(),
      excerpt: String(item.excerpt || '').trim(),
      question,
      options,
      answer,
      hint: String(item.hint || '先定位转折/因果信号词与核心修饰语，排除偷换主语或过度推断项。').trim(),
      explanation: String(item.explanation || '').trim(),
      ttsText: String(item.ttsText || item.excerpt || '').trim(),
    });
    if (normalized.length >= 4) break;
  }
  return normalized;
}

function normalizeCoachMessagesArray(rawMsgs) {
  if (!Array.isArray(rawMsgs)) return [];
  return rawMsgs
    .filter((m) => m && typeof m === 'object' && m.id && m.id !== 'welcome-ai' && (m.role === 'user' || m.role === 'ai'))
    .slice(-80)
    .map((m) => {
      const hasStaleSteps = Array.isArray(m.toolSteps) && m.toolSteps.some((s) => s && s.status === 'running');
      const next = { ...m, streaming: false };
      if (hasStaleSteps) {
        next.toolSteps = m.toolSteps.map((s) => (
          s && s.status === 'running'
            ? { ...s, status: 'error', label: window.useCloudProxyMode?.() ? '上次生成被中断（未扣积分），请重试' : '上次生成被中断，请重试' }
            : s
        ));
      }
      return next;
    });
}

function normalizeCoachSessions(savedSessions, legacyMessages = []) {
  const now = Date.now();
  const byId = new Map();
  if (Array.isArray(savedSessions)) {
    for (const raw of savedSessions) {
      if (!raw || typeof raw !== 'object') continue;
      const id = String(raw.id || '').trim();
      if (!id) continue;
      const isMain = id === 'main' || Boolean(raw.isMain);
      const cleanId = isMain ? 'main' : id;
      const existing = byId.get(cleanId);
      const msgs = normalizeCoachMessagesArray(raw.messages);
      const entry = {
        id: cleanId,
        title: isMain ? '主对话' : (String(raw.title || '新会话').trim().slice(0, 24) || '新会话'),
        isMain,
        createdAt: Number(raw.createdAt || now),
        updatedAt: Number(raw.updatedAt || now),
        messages: existing ? normalizeCoachMessagesArray([...existing.messages, ...msgs]) : msgs,
      };
      byId.set(cleanId, entry);
    }
  }
  if (!byId.has('main')) {
    byId.set('main', {
      id: 'main',
      title: '主对话',
      isMain: true,
      createdAt: now,
      updatedAt: now,
      messages: normalizeCoachMessagesArray(legacyMessages),
    });
  } else if (Array.isArray(legacyMessages) && legacyMessages.length && byId.get('main').messages.length === 0) {
    byId.get('main').messages = normalizeCoachMessagesArray(legacyMessages);
  }
  const main = byId.get('main');
  const others = [...byId.values()]
    .filter((s) => s.id !== 'main')
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 19);
  return [main, ...others];
}

function pruneSessionsForStorage(sessions) {
  const list = (Array.isArray(sessions) ? sessions.slice(0, 20) : []).map((s) => ({
    ...s,
    messages: normalizeCoachMessagesArray(s?.messages),
  }));
  // 统计全局图像和音频按时间排位，防止超出 Android SharedPreferences 8MB 限额
  const allAiWithMedia = [];
  for (let si = 0; si < list.length; si += 1) {
    const s = list[si];
    const msgs = s.messages;
    for (let i = 0; i < msgs.length; i += 1) {
      const m = msgs[i];
      if (!m || m.role !== 'ai') continue;
      const hasImg = (Array.isArray(m.visualImages) && m.visualImages.length > 0) || Boolean(m.visualImageUrl);
      const hasAud = Array.isArray(m.tutorAudios) && m.tutorAudios.length > 0;
      if (hasImg || hasAud) {
        allAiWithMedia.push({ key: `${si}:${i}`, msg: m, ts: Number(s.updatedAt || 0) * 1000 + i });
      }
    }
  }
  allAiWithMedia.sort((a, b) => b.ts - a.ts);
  const keepImages = new Set(
    allAiWithMedia.filter((x) => (x.msg.visualImages?.length || x.msg.visualImageUrl)).slice(0, 6).map((x) => x.key)
  );
  const keepAudios = new Set(
    allAiWithMedia.filter((x) => x.msg.tutorAudios?.length).slice(0, 2).map((x) => x.key)
  );

  return list.map((s, si) => {
    const msgs = s.messages.map((m, i) => {
      const key = `${si}:${i}`;
      const next = { ...m };
      if (!keepImages.has(key)) {
        if (next.visualImages) next.visualImages = [];
        if (next.visualImageUrl) next.visualImageUrl = '';
      }
      if (!keepAudios.has(key) && Array.isArray(next.tutorAudios)) {
        next.tutorAudios = next.tutorAudios.map((a) => ({ ...a, url: '' }));
      }
      return next;
    });
    return { ...s, messages: msgs };
  });
}

function buildCrossSessionMemoryPayload(sessions, activeSessionId) {
  const list = Array.isArray(sessions) ? sessions : [];
  const others = list
    .filter((s) => s && s.id !== activeSessionId && Array.isArray(s.messages) && s.messages.length > 0)
    .slice(0, 12);
  const otherSessionsIndex = others.map((s) => ({
    id: s.id,
    title: s.title,
    isMain: Boolean(s.isMain),
    messageCount: s.messages.length,
    updatedAt: s.updatedAt,
  }));
  const sessionMemory = others.map((s) => ({
    id: s.id,
    title: s.title,
    isMain: Boolean(s.isMain),
    updatedAt: s.updatedAt,
    messages: s.messages
      .filter((m) => m && typeof m.text === 'string' && m.text.trim())
      .slice(-12)
      .map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        text: m.text.replace(/\s+/g, ' ').trim().slice(0, 320),
      })),
  })).filter((s) => s.messages.length > 0);
  return { otherSessionsIndex, sessionMemory };
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    normalizeCoachQuote,
    findBestParagraphMatch,
    findBestSentenceMatch,
    buildCoachAgentWorkspace,
    verifyAndResolveCoachCitations,
    normalizeCoachDrills,
    normalizeCoachSessions,
    pruneSessionsForStorage,
    buildCrossSessionMemoryPayload,
  });
}
