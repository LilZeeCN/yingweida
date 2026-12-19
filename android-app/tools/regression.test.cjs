const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { buildSync, transformSync } = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// 题库已外置为 assets/*.json，data.jsx/reading-data.jsx 通过同步 XHR 读取。
// 测试环境没有浏览器，这里用只读文件桩复现同一条加载路径；缺失文件返回 404，
// 与页面里 catch 后返回空数组的行为一致。
class FileXmlHttpRequest {
  open(method, url) {
    this._url = String(url || '');
  }
  send() {
    try {
      this.responseText = readFileSync(join(__dirname, '..', 'assets', 'www', this._url), 'utf8');
      this.status = 200;
    } catch (error) {
      this.responseText = '';
      this.status = 404;
    }
  }
}

function projectContext(values = {}, extraScripts = []) {
  // 前端模块在顶层会调用 React.memo / Fragment 等 API，测试桩必须是「可调用」的，
  // 否则 ink-engine 一加载就抛 React.memo is not a function，整套用例连坐全红。
  const ReactStub = {
    Fragment: 'Fragment',
    memo: (component) => component,
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useLayoutEffect: () => {},
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (initial) => ({ current: initial }),
  };
  const ctx = vm.createContext({ window: {}, React: ReactStub, URL, Response, Blob, AbortController, setTimeout, clearTimeout, XMLHttpRequest: FileXmlHttpRequest, ...values });
  for (const name of ['data', 'reading-hygiene', 'reading-data', 'coach-engine', 'ink-engine', 'pack-engine', 'import-agent', 'cet-practice-source', ...extraScripts]) {
    const path = join(__dirname, '..', 'web-src', name + '.jsx');
    // 已下线的前端模块（如 chinese-reading.jsx）不再强制存在，否则整批用例会因为一次 ENOENT 全红
    if (!existsSync(path)) continue;
    const code = transformSync(readFileSync(path, 'utf8'), { loader: 'jsx', target: 'es2020' }).code;
    vm.runInContext(code, ctx, { filename: name, displayErrors: false });
  }
  return (source) => vm.runInContext(source, ctx, { displayErrors: false });
}

test('coach retries a missing stream route through the legacy endpoint only', async () => {
  const requests = [];
  let streamStatus = 404;
  const evaluate = projectContext({
    window: { AndroidApp: { getDeviceId: () => 'test-device', sessionToken: () => 'test-session' } },
    fetch: async (url, init) => {
      const req = JSON.parse(init.body);
      requests.push({ url, endpoint: req.endpoint, payload: req.payload });
      if (req.endpoint.endsWith('/stream')) {
        return Response.json({ error: streamStatus === 404 ? 'Not Found' : '积分不足' }, { status: streamStatus });
      }
      return Response.json({ reply: '继续对话', provider: 'deepseek:test', structured: { drills: [] } });
    },
  }, ['cloud-client']);
  const send = () => evaluate(`window.cloudAiCoachStream('你好', {}, {
    history: [{ role: 'user', content: '上一次提问' }], pinnedSkill: 'reading-seminar'
  })`);

  const result = await send();
  assert.equal(result.legacyResponse.reply, '继续对话');
  assert.equal(result.legacyResponse.provider, 'deepseek:test');
  assert.deepEqual(requests.map(({ endpoint }) => endpoint), ['/api/ai/coach/stream', '/api/ai/coach']);
  assert.ok(requests.every(({ url }) => url === '/proxy-ywd'));
  assert.equal(requests[1].payload.pinnedSkill, 'reading-seminar');
  assert.equal(requests[1].payload.history[0].content, '上一次提问');

  requests.length = 0;
  streamStatus = 429;
  await assert.rejects(send, /积分不足/);
  assert.deepEqual(requests.map(({ endpoint }) => endpoint), ['/api/ai/coach/stream']);
});

test('coach Markdown renders existing syntax and limits replies to passive, trusted elements', () => {
  const reactShim = join(__dirname, 'react-webview.mjs');
  const { outputFiles } = buildSync({
    entryPoints: [join(__dirname, '..', 'web-src', 'coach-markdown.jsx')],
    nodePaths: [join(__dirname, 'node_modules')],
    alias: { react: reactShim, 'react/jsx-runtime': reactShim },
    platform: 'node',
    format: 'iife',
    bundle: true,
    write: false,
  });
  const ctx = { window: { React }, URL, require, process };
  vm.runInNewContext(outputFiles[0].text, ctx);
  const text = [
    '## 错因定位', '', '保留 **关键词**。', '',
    '目前只能判断**“听力细节”**可能偏弱。**这是初步判断。**建议再练。', '',
    '1. 先看题干', '   - 找同义改写', '',
    '> 引用原句', '', '| 题号 | 证据 |', '| --- | --- |', '| Q47 | 对照原文 |', '',
    '- [x] 回看', '', '`compare` 和 ~~原猜测~~', '', '```text', '示例文本', '```', '',
    '[复习资料](https://example.com/study)', '[设备文件](file:///tmp/notes.txt)', '',
    '<div><p>外部 HTML 标记</p></div>', '', '![题目配图](https://example.com/study.png)',
  ].join('\n');
  const html = renderToStaticMarkup(React.createElement(ctx.window.CoachMarkdown, { text }));
  for (const expected of [
    '<h2>错因定位</h2>', '<strong>关键词</strong>',
    '目前只能判断<strong>“听力细节”</strong>可能偏弱。<strong>这是初步判断。</strong>建议再练。',
    '<ol>', '<ul>', '<blockquote>',
    '<table>', '<th>题号</th>', 'type="checkbox"', 'disabled=""', 'checked=""',
    '<code>compare</code>', '<del>原猜测</del>', 'class="language-text"',
    'href="https://example.com/study"', '<span>设备文件</span>', 'href="https://example.com/study.png"',
  ]) assert.ok(html.includes(expected), expected);
  assert.doesNotMatch(html, /外部 HTML 标记|<img|href="file:/);
});

test('missing pack sections are rejected before persistence', () => {
  const run = projectContext();
  assert.throws(() => run("validateExamPack(normalizeCustomPack({id:'broken', listeningPaper:{title:'Example'}}))"), /题包缺少题组/);
});

test('baseline bundle validates and versioned answers use a different identity', () => {
  const run = projectContext();
  assert.equal(run('buildBuiltInCet6Bundle().packs.map((p) => validateExamPack(p)).length'), 18);
  assert.equal(run(`(() => {
    const base = window.CET6_READING_PAPERS[0], section = base.sections[0];
    const pack = validateExamPack(buildSingleCet6Pack(base.id));
    const qid = section.questions[0].id;
    return coachOutcomeKey(base, section, qid) !== coachOutcomeKey(pack.readingPaper, section, qid);
  })()`), true);
});

test('relative manifest URLs resolve at the source and missing test targets abstain', async () => {
  const run = projectContext({
    fetch: async () => new Response(JSON.stringify({ schemaVersion: 1, papers: [{ id: 'test', packUrl: 'packs/a.json' }] })),
  });
  const [entry] = await run("fetchCustomManifestCatalog('https://example.com/course/manifest.json')");
  assert.equal(entry.packUrl, 'https://example.com/course/packs/a.json');
  assert.equal(run("resolveOnDemandQuestionContext('2024年6月四级卷一阅读Q47', [], '2026-06-set1', 'reading1', {}).matched"), false);
  assert.equal(run("resolveOnDemandQuestionContext('2031年6月卷一听力第12题', [], '2026-06-set1', 'conv1', {}).matched"), false);
  assert.equal(run("resolveOnDemandQuestionContext('2026年6月卷一听力第12题', [], '2026-06-set1', 'conv1', {}).questionNumber"), 12);
});

test('coach reads the answer with the same key the app writes it under', () => {
  // 作答写入用 coachSelectionKey（走 selectionRevision），教练定位也必须读同一个键。
  // 曾用 coachOutcomeKey（走 practiceRevision），在「保留选项重导入」后两者分叉，
  // 导致 AI 复盘里读不到用户选的选项。
  const run = projectContext();
  const paperJson = `{ id: 'p', revision: 'revNEW', title: '2026年06月六级真题 · 卷一', year: '2026.06',
    examType: 'cet6', sections: [{ id: 'reading1', label: 'Section C 阅读一', type: 'reading_choice',
      practiceRevision: 'revNEW', selectionRevision: 'revOLD',
      paragraphs: ['Some real passage text for evidence.'],
      questions: [{ id: 'q1', number: 1, answer: 'A', prompt: 'What does the author imply?', evidencePara: 1,
        options: [{ key: 'A', text: 'x' }, { key: 'B', text: 'y' }] }] }] }`;
  const keys = JSON.parse(run(`(() => {
    const paper = ${paperJson};
    const section = paper.sections[0];
    return JSON.stringify({
      sel: coachSelectionKey(paper, section, 'q1', 'en'),
      out: coachOutcomeKey(paper, section, 'q1'),
    });
  })()`));
  // 前提：revision 分叉时两个键确实不同，这正是当初踩坑的条件
  assert.notEqual(keys.sel, keys.out, 'selectionRevision 与 practiceRevision 分叉时两键必须不同');

  const chosen = run(`(() => {
    const paper = ${paperJson};
    const section = paper.sections[0];
    const answers = {};
    answers[coachSelectionKey(paper, section, 'q1', 'en')] = 'B';
    const ctx = resolveOnDemandQuestionContext('第1题', [], 'p', 'reading1', answers,
      { readingPapers: [paper], listeningPapers: [] });
    return JSON.stringify({ matched: ctx.matched, userChosen: ctx.userChosen == null ? null : ctx.userChosen });
  })()`);
  const parsed = JSON.parse(chosen);
  assert.equal(parsed.matched, true, '应当能定位到这道题');
  assert.equal(parsed.userChosen, 'B', '教练必须读到用户实际选择的选项');
});

test('only independent attempts inform the profile and targeted practice prefers a new section', () => {
  const run = projectContext();
  const result = run(`(() => {
    const papers = window.CET6_READING_PAPERS;
    const paper = papers[0], section = paper.sections[0];
    const now = Date.now();
    const first = coachAttempt(paper, section, 'reading', {}, false, now);
    const chinese = { ...first, language: 'zh', at: now + 1 };
    const preview = { ...first, exposed: true, at: now + 2 };
    const profile = createCoachProfile([first, chinese, preview], [], now + 2);
    const next = recommendCoachPractice(profile, 'reading', papers, 'cet6', now + 2);
    return [profile.assessed, profile.skills[0].id, next.hasAttempt, next.reason.includes('词义与词性')];
  })()`);
  assert.equal(JSON.stringify(result), JSON.stringify([10, 'read-vocab', false, true]));
});

test('practice questions report assisted submissions and kept drafts even with an empty skill profile', () => {
  const run = projectContext();
  const result = run(`(() => {
    const paper = CET6_PAPERS[0], section = paper.sections[0], next = paper.sections[1];
    const chosen = Object.fromEntries(section.questions.map(q => [q.id, q.answer]));
    const submission = coachAttempt(paper, section, 'listening', chosen, true);
    const answers = { ...chosen, [next.questions[0].id]: 'A' };
    const records = coachPracticeRecords([submission], { listening: [paper] }, answers, { [submission.key]: true });
    const profile = createCoachProfile([submission], []);
    const context = coachPracticeContext(records, '这套听力我是什么水平？');
    return JSON.stringify({
      assessed: profile.assessed,
      reply: coachPracticeReply(records, '2026.06六级卷一，我刚刚做了哪些听力题？'),
      submitted: context.submittedCount,
      drafts: context.draftCount,
      assisted: context.records[0].assisted,
      draftGraded: context.records[1].questions.some(q => 'correct' in q && q.correct !== undefined),
      detail: coachPracticeReply(records, '我刚才 Q1 选了什么？'),
    });
  })()`);
  const actual = JSON.parse(result);
  assert.equal(actual.assessed, 0);
  assert.match(actual.reply, /2026年06月六级真题 · 卷一 · Conversation 1 · Q1–Q4/);
  assert.match(actual.reply, /已交卷，答对 \*\*4\/4\*\*/);
  assert.equal(actual.submitted, 1);
  assert.equal(actual.drafts, 1);
  assert.equal(actual.assisted, true);
  assert.equal(actual.draftGraded, false);
  assert.match(actual.detail, /Q1 选 [A-D]/);
  assert.equal(run("isCoachPracticeQuestion('我做了哪些题？')"), true);
  assert.equal(run("isCoachPracticeQuestion('我现在的学习进度是什么样的')"), true);
  assert.equal(run("isCoachPracticeQuestion('我下一步应该做哪些题？')"), false);
  assert.equal(run("isCoachPracticeQuestion('文中的人物做了什么？')"), false);
});

test('selected instructions are translated literally and a request for missing source is retried', async () => {
  const requests = [];
  const sourceText = 'rewrite the lines from Shakespeare';
  const run = projectContext({
    hasLlmCredentials: () => true,
    window: {
      smartLlmFetch: async (config, request) => {
        requests.push(request);
        const translation = requests.length === 1
          ? '请提供具体的莎士比亚英文台词（或你划选的句子）；没有原文无法精准翻译或改写。'
          : '改写莎士比亚的台词';
        const content = JSON.stringify({ translation, note: '' });
        return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
      },
    },
  });
  const translated = await run(`translateSentenceSmart(${JSON.stringify(sourceText)}, { apiUrl: 'https://api.deepseek.com' })`);
  assert.equal(translated, '改写莎士比亚的台词');
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.deepEqual(JSON.parse(request.messages[1].content), { sourceText });
    assert.match(request.messages[0].content, /只翻译其内容/);
    assert.equal(request.response_format.type, 'json_object');
  }
  assert.equal(run(`parseSelectionTranslation(
    { message: { content: '{"translation":"请提供原文。","note":""}' } }, 'Please provide the original text.'
  ).translation`), '请提供原文。');
});

test('a background sentence translation keeps its result and reuses the same in-flight request', async () => {
  let complete;
  let calls = 0;
  const run = projectContext({
    hasLlmCredentials: () => true,
    window: {
      smartLlmFetch: () => {
        calls++;
        return new Promise((resolve) => { complete = resolve; });
      },
    },
  });
  const config = "{ apiUrl: 'https://api.deepseek.com', model: 'test' }";
  const original = run(`translateSentenceSmart('Think it through.', ${config})`);
  const reopened = run(`translateSentenceSmart('Think it through.', ${config}, {}, false, { translationOnly: true })`);
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(run(`getCachedSentenceTranslation('Read the instructions.', ${config})`), '');
  complete(Response.json({ choices: [{ message: { content: '{"translation":"仔细想清楚。","note":"through 表示从头到尾。"}' } }] }));
  assert.equal(await original, '仔细想清楚。\n\nthrough 表示从头到尾。');
  assert.equal(await reopened, '仔细想清楚。');
  assert.equal(run(`getCachedSentenceTranslation('Think it through.', ${config}, { translationOnly: true })`), '仔细想清楚。');
});

test('the word card retains cloud translation paragraphs and omits the labeled Markdown note', async () => {
  const translation = '人们渴望**真实**，而非表演。\n\n这并不是一场比赛。';
  const note = '**关键结构**：\u0060not performance\u0060 与前半句构成对比。';
  const run = projectContext({
    hasLlmCredentials: () => true,
    window: { smartLlmFetch() {}, useCloudProxyMode: () => true, cloudAiSentence: async () => translation + '\n\n' + note },
  });
  assert.equal(await run("translateSentenceSmart('People long for authenticity.', {}, {}, false, { translationOnly: true })"), translation);
  assert.equal(run("getCachedSentenceTranslation('People long for authenticity.', {})"), translation + '\n\n' + note);
});

test('word cards use the sentence containing the tapped token or a saved lemma', () => {
  const run = projectContext({}, ['components-vocabulary']);
  assert.equal(run(`vocabularyContext({ word:'disperse',
    sentence:'The disperser was tested. Members of the geographically dispersed subculture call themselves “digital nomads”. They are remote workers.' })`),
    'Members of the geographically dispersed subculture call themselves “digital nomads”.');
  assert.equal(run(`(() => {
    const text = 'The firms work remotely. During [[BLANK:28]], they work onsite. They will finish tomorrow.';
    const tap = tokenizeReadingParagraph(text).filter((token) => token.raw === 'work')[1];
    return wordContextSentence(text, tap.raw, tap.start);
  })()`), 'During [[BLANK:28]], they work onsite.');
  assert.equal(run("wordContextSentence('Wait! Run.', 'run', 6)"), 'Run.');
  const fallback = projectContext({ Intl: {} });
  assert.equal(fallback(`wordContextSentence('She writes. They call it “home”. They leave.', 'home')`),
    'They call it “home”.');
});

test('英译中只用有中文答案的词，避开刚看过的释义，保留指定词和原拼写题序', () => {
  const run = projectContext({}, ['components-vocabulary']);
  run(`
    const meanings = { sound: '声音', absent: '暂无离线释义', missing: '（暂未获取到释义，可在设置配置 AI 后自动直译）',
      none: '', test: 'a trial', 'answer 答案': '答案', embrace: '拥抱' };
    const words = [...Object.keys(meanings), 'SOUND'];
    const resolve = word => ({ meaning: meanings[word.toLowerCase()] });
  `);
  assert.deepEqual(Array.from(run("buildSpellingQueue(words, null, 'Sound', resolve)")), ['embrace', 'sound']);
  assert.deepEqual(Array.from(run("buildSpellingQueue(words, 'Sound', 'sound', resolve)")), ['Sound', 'embrace']);
  assert.deepEqual(Array.from(run("buildSpellingQueue(['missing', 'none', 'test'], null, null, resolve)")), []);
  assert.deepEqual(Array.from(run("buildSpellingQueue(['none', 'sound', 'SOUND'], 'test')")), ['test', 'none', 'sound']);
  assert.equal(run("buildSpellingQueue(Array.from({length: 25}, (_, i) => 'word' + i), 'first', null, () => ({meaning: '词'})).length"), 20);
});

test('英译中核对前仅展示英文题目，不泄露中文答案、例句或描红提示', () => {
  const run = projectContext({
    React: { ...React, useLayoutEffect: React.useEffect },
    document: { documentElement: { getAttribute: () => null } },
  }, ['icons', 'components-vocabulary']);
  const props = {
    poolWords: ['embrace'],
    resolveCardData: word => ({ word, meaning: '拥抱', phonetic: '拥抱', savedSentence: 'They embrace change.' }),
  };
  const render = direction => renderToStaticMarkup(React.createElement(run('SpellingAtelier'), { ...props, direction }));
  const chinese = render('en-zh');
  assert.match(chinese, />embrace<\/button>/);
  assert.match(chinese, /核对释义/);
  assert.match(chinese, /中文释义手写画板/);
  assert.doesNotMatch(chinese, /拥抱|They|参考释义|描红再写|译对了/);
  const english = render('zh-en');
  assert.match(english, /拥抱/);
  assert.match(english, /核对答案/);
  assert.doesNotMatch(english, /embrace/);
});

test('word cards separate saved and translated phonetics from the definition', () => {
  const run = projectContext({}, ['components-ai-memory']);
  const read = (word, pronunciation, definition) => JSON.parse(run(
    `JSON.stringify(splitWordDefinition(${JSON.stringify(word)}, ${JSON.stringify(pronunciation)}, ${JSON.stringify(definition)}))`
  ));
  assert.deepEqual(read('roaming', 'roaming', '/ˈrəʊmɪŋ/ v. 漫游\n指在各地游走。'),
    { phonetic: '/ˈrəʊmɪŋ/', meaning: 'v. 漫游\n指在各地游走。' });
  assert.deepEqual(read('elope', '', '**[ɪˈləʊp]** v. 私奔'),
    { phonetic: '[ɪˈləʊp]', meaning: 'v. 私奔' });
  assert.deepEqual(read('internet', 'ˈɪntənet', '[计] 互联网'),
    { phonetic: '/ˈɪntənet/', meaning: '[计] 互联网' });
  assert.deepEqual(read('nomads', 'nomads', '游牧民'), { phonetic: '', meaning: '游牧民' });
});

test('word lookup groups dictionary senses by part of speech and keeps distinct technical meanings', () => {
  const run = projectContext({}, ['components-ai-memory']);
  const read = (definition, pos = '') => JSON.parse(run(
    `JSON.stringify(wordLookupSenses(${JSON.stringify(definition)}, ${JSON.stringify(pos)}))`
  ));
  assert.deepEqual(read('(a) 国际的, 国际的；(n) 国际赛事；[计] 国际赛事, 区域设置', 'a/n'), {
    general: [
      { label: 'adj.', text: '国际的' },
      { label: 'n.', text: '国际赛事' },
    ],
    technical: [{ label: '计算机', text: '区域设置' }],
  });
  assert.deepEqual(read('(v&n) 拔出,抽出；摘录；(v) 摘取（花,叶）', 'v&n'), {
    general: [
      { label: 'v. n.', text: '拔出、抽出；摘录' },
      { label: 'v.', text: '摘取（花,叶）' },
    ],
    technical: [],
  });
  assert.deepEqual(read('[计] 互联网', 'n'), {
    general: [], technical: [{ label: '计算机', text: '互联网' }],
  });
});

test('AI lookup card extracts parenthesized pronunciation and formats meaning rows', () => {
  const run = projectContext({}, ['components-ai-memory']);
  const read = (word, content) => JSON.parse(run(
    `JSON.stringify(splitAiLookupDefinition(${JSON.stringify(word)}, ${JSON.stringify(content)}))`
  ));
  const current = read('insecure', '/ˌɪnsɪˈkjʊə(r)/ adj. 缺乏自信的；不安全的\n本句中指在小组讨论中感到极不自信。');
  assert.equal(current.phonetic, '/ˌɪnsɪˈkjʊə(r)/');
  assert.deepEqual(current.senses.general, [{ label: 'adj.', text: '缺乏自信的；不安全的' }]);
  assert.equal(current.note, '本句中指在小组讨论中感到极不自信。');
  const multi = read('think', '/θɪŋk/ **v.** **思考**\n名词：想法\n**语境说明**');
  assert.equal(multi.phonetic, '/θɪŋk/');
  assert.deepEqual(multi.senses.general, [{ label: 'v.', text: '**思考**' }, { label: 'n.', text: '想法' }]);
  assert.equal(multi.note, '**语境说明**');
  assert.deepEqual(read('claim', '**n. 陈述**').senses.general, [{ label: 'n.', text: '**陈述**' }]);
});

test('exam instructions never reach the reading screen or the imported pack', () => {
  const run = projectContext();
  const result = run(`(() => {
    const H = window.ReadingTextHygiene;
    const directions = [
      'Directions: In this section, you will hear two long conversations.',
      'Identify the paragraph from which the information is derived.',
      'You may choose a paragraph more than once.',
      'Each paragraph is marked with a letter.',
      'Answer the questions by marking the corresponding letter on Answer Sheet 2.',
      'statement contains information given in one of the paragraphs.',
      'You Tnay choose a paragraph more than once.',
      'Question 51 to 55 are based on the following passage.',
      '第Ⅰ卷 （选择题）',
      '本试卷共 8 页，满分 150 分',
    ];
    const prose = [
      'The light waves change direction as they pass through the water droplets.',
      'You may have heard that learning another language is one method for preventing dementia.',
      'And you will not be surprised to hear that the majority of them are women.',
      'There are more than ten different names for this basic principle.',
      'She answered the questions honestly in the interview.',
    ];
    const pollutedTitle = 'contains information given in one of the paragraphs. Identify the paragraph from which '
      + 'the information is derived. You may choose a paragraph more than once. Each paragraph is marked with a letter. '
      + 'Answer the questions by marking the corresponding letter on Answer Sheet 2. Meet the digital nomads who travel the world';
    const polluted = { type: 'reading_choice', label: 'Section C 阅读一', range: '46–50 题',
      title: pollutedTitle,
      paragraphs: ['Question 51 to 55 are based on the following passage.', 'Real body paragraph about variability.', 'Kept [[GAP]] tail.'] };
    const cleaned = H.sanitizeSection(polluted);
    // 段落结构必须原样保留：批注按「段落下标 + token 下标」存储，删段会让已画的线错位
    const tokenizer = window.tokenizeReadingParagraph;
    const before = tokenizer(polluted.paragraphs[2]);
    const after = tokenizer(cleaned.paragraphs[2]);
    return JSON.stringify({
      falseNegatives: directions.filter((text) => !H.isInstruction(text)),
      falsePositives: prose.filter((text) => H.isInstruction(text)),
      title: cleaned.title,
      titleHasInstruction: H.isInstruction(cleaned.title),
      hidden: polluted.paragraphs.map((text) => H.isHiddenParagraph(text)),
      paragraphCount: cleaned.paragraphs.length,
      paragraphsUntouched: JSON.stringify(cleaned.paragraphs) === JSON.stringify(polluted.paragraphs),
      tokenIdxSame: JSON.stringify(before.map((t) => t.idx)) === JSON.stringify(after.map((t) => t.idx)),
      tokenStartSame: JSON.stringify(before.map((t) => t.start)) === JSON.stringify(after.map((t) => t.start)),
      gapIsNotAWord: !after.some((t) => t.type === 'word' && t.raw === 'GAP'),
      gapFullyMasked: !after.some((t) => /GAP/.test(t.raw)),
      visibleHasNoGap: !after.map((t) => t.raw).join('').includes('GAP'),
      blankSurvives: H.neutralizePlaceholders('a [[BLANK:26]] b') === 'a [[BLANK:26]] b',
    });
  })()`);
  const parsed = JSON.parse(result);
  assert.deepEqual(parsed.falseNegatives, [], 'should have caught every instruction sentence');
  assert.deepEqual(parsed.falsePositives, [], 'should not flag ordinary prose');
  assert.equal(parsed.titleHasInstruction, false);
  assert.match(parsed.title, /Meet the digital nomads who travel the world/);
  assert.equal(parsed.hidden[0], true, 'bare instruction paragraph must be hidden');
  assert.deepEqual(parsed.hidden.slice(1), [false, false]);
  assert.equal(parsed.paragraphCount, 3, 'paragraphs must never be spliced out');
  assert.equal(parsed.paragraphsUntouched, true, 'paragraph payloads must stay byte-identical');
  assert.equal(parsed.tokenIdxSame, true, 'token indexes must not shift, or saved marks break');
  assert.equal(parsed.tokenStartSame, true, 'token offsets must not shift, or saved marks break');
  assert.equal(parsed.gapIsNotAWord, true, '[[GAP]] must not surface as a tappable word');
  assert.equal(parsed.gapFullyMasked, true, '[[GAP]] markers must be masked to spaces');
  assert.equal(parsed.visibleHasNoGap, true, 'the rendered text must not show GAP');
  assert.equal(parsed.blankSurvives, true, 'real blanks must never be touched');
});

test('the shipped reading bank carries no exam instructions in titles', () => {
  const run = projectContext();
  const result = run(`(() => {
    const H = window.ReadingTextHygiene;
    const papers = window.CET6_READING_PAPERS || [];
    const badTitles = [];
    const matchingTitles = [];
    let paragraphs = 0;
    papers.forEach((paper) => paper.sections.forEach((section) => {
      if (H.isInstruction(section.title)) badTitles.push(paper.id + '/' + section.id);
      if (section.type === 'reading_matching') matchingTitles.push(section.title);
      paragraphs += (section.paragraphs || []).length;
    }));
    return JSON.stringify({ papers: papers.length, paragraphs, badTitles,
      matchingCount: matchingTitles.length,
      longestMatchingTitle: matchingTitles.reduce((longest, title) => Math.max(longest, String(title).length), 0),
      sample: matchingTitles.slice(0, 3) });
  })()`);
  const parsed = JSON.parse(result);
  assert.equal(parsed.papers, 18, 'all 18 CET-6 sets should be loaded');
  assert.equal(parsed.matchingCount, 18, 'every set has a Section B paper');
  // 654 段是清洗前的原样：正文段落一段都没删，批注偏移才安全
  assert.equal(parsed.paragraphs, 654, 'paragraph structure must stay untouched');
  assert.deepEqual(parsed.badTitles, []);
  // 清洗前最长的 Section B 标题有 344 字符（一整段 Directions），现在只剩文章标题
  assert.ok(parsed.longestMatchingTitle <= 120, `matching title still too long: ${parsed.longestMatchingTitle}`);
  assert.ok(parsed.sample.every((title) => !/paragraph|answer sheet/i.test(title)));
});

test('reader overlays stay on the plain paper style (liquid glass was rejected)', () => {
  // 液态玻璃试过一版，视觉上不合适，已整套撤掉。这条测试防止它被无意加回来。
  const reader = readFileSync(join(__dirname, '..', 'web-src', 'components-reader.jsx'), 'utf8');
  const css = readFileSync(join(__dirname, '..', 'assets', 'www', 'reader.css'), 'utf8');
  const html = readFileSync(join(__dirname, '..', 'assets', 'www', 'index.html'), 'utf8');
  const build = readFileSync(join(__dirname, '..', 'build.sh'), 'utf8');

  assert.equal(/GlassUI|listGlisseBackdrop|data-glisse-backdrop/.test(reader), false, 'reader must not reach for glass');
  assert.equal(/lg-glass/.test(css), false, 'glass CSS overrides must stay removed');
  assert.equal(/js\/glass\.js/.test(html), false, 'glass bundle must not be loaded');
  assert.equal(/glass-entry\.jsx/.test(build), false, 'glass bundle must not be built');
  // 两种浮层仍然是普通 div
  assert.match(reader, /<div className="reader-overlay-top"/);
  assert.match(reader, /<div className="reader-overlay-bottom"/);
});

test('reading blanks hide imported underscores while keeping existing token positions', () => {
  const run = projectContext();
  const source = 'Before. __ [[BLANK:36]] ＿＿. After _that_. [[BLANK:37]]__ End.';
  const tokens = JSON.parse(run(`JSON.stringify(tokenizeReadingParagraph(${JSON.stringify(source)}))`));
  assert.equal(tokens.map((token) => token.raw).join(''), 'Before. [[BLANK:36]]. After _that_. [[BLANK:37]] End.');
  assert.deepEqual(tokens.filter((token) => token.type === 'blank').map((token) => [token.idx, token.qNum]), [[2, 36], [8, 37]]);
  for (const token of tokens.filter((token) => token.type !== 'sep')) {
    assert.equal(source.slice(token.start, token.start + token.raw.length), token.raw);
  }
});

test('stray placeholders are masked whole, brackets included, without shifting token coordinates', () => {
  const run = projectContext();
  // [[GAP]] 会被切成 "[[" + "GAP" + "]]" 三个 token；只遮完全落在区间内的 token 会把两个括号留下，
  // 用户看到的就是 "[[   ]]"。这里锁死：遮掉后不可见、长度不变、idx/start 连续。
  const cases = [
    'Many studies of [[BLANK:35]] [[GAP]] show that people live the longest in environments',
    'able spaces, better protected bike lanes and more [[GAP]] spaces are important steps.',
    'A place with a colorful background for great photographs [[GAP]]',
    'promotes [[GAP]], rather than allowing physical activity',
    '[[GAP]] at the very start.',
    'Ends with [[GAP]]',
    'A [[blank]] lowercase and [[ gap ]] spaced variant.',
  ];
  for (const source of cases) {
    const tokens = JSON.parse(run(`JSON.stringify(tokenizeReadingParagraph(${JSON.stringify(source)}))`));
    const rebuilt = tokens.map((token) => token.raw).join('');
    assert.equal(rebuilt.length, source.length, `length changed for: ${source}`);
    assert.equal(rebuilt, source.replace(/\[\[\s*(?!BLANK:)[^\[\]]{0,24}\]\]/g, (m) => ' '.repeat(m.length)),
      `placeholder not fully masked: ${source}`);
    // 合法空位仍然作为 blank token 保留
    for (const token of tokens) {
      if (token.type === 'blank') continue;
      assert.equal(/\[\[|\]\]|\bGAP\b/.test(token.raw), false, `leaked token ${JSON.stringify(token.raw)} in: ${source}`);
    }
    tokens.forEach((token, i) => {
      assert.equal(token.idx, i);
      if (i > 0) assert.equal(token.start, tokens[i - 1].start + tokens[i - 1].raw.length, 'offset drifted');
    });
  }
});

test('annotated-book detection is fail-safe: unreadable marks never mean "no marks"', () => {
  // 读不到批注时必须区分于「确认没有批注」：前者要保守跳过结构净化。
  const run = projectContext({}, ['book-engine']);

  // 1) 完全读不到（无 AndroidApp、localStorage 取值抛错）→ null
  const unreadable = run(`(() => {
    const realLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    try {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get() { throw new Error('denied'); },
      });
      return String(window.BookEngine.readAnnotatedBookIds());
    } finally { if (realLS) Object.defineProperty(globalThis, 'localStorage', realLS); }
  })()`);
  assert.equal(unreadable, 'null');

  // 2) 读到了、值损坏 → null（不能当成空集合）
  const corrupt = run(`(() => {
    const store = { sparkread_reading_marks_v1: '{not json' };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: { getItem: (k) => store[k] || '' },
    });
    return String(window.BookEngine.readAnnotatedBookIds());
  })()`);
  assert.equal(corrupt, 'null');

  // 3) 读到且确实没有书批注 → 空集合（不是 null）
  const empty = run(`(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: { getItem: () => '' },
    });
    const ids = window.BookEngine.readAnnotatedBookIds();
    return JSON.stringify({ isSet: ids instanceof Set, size: ids ? ids.size : -1 });
  })()`);
  assert.deepEqual(JSON.parse(empty), { isSet: true, size: 0 });

  // 4) 正常解析出有划线的书，空壳子不算
  const parsed = run(`(() => {
    const payload = {
      'book:b1': { '0:0': { 1: { style: 'highlight', color: 'red' } } },
      'book:b2': { '0:0': {} },
      'book:b3': {},
      'reading-notes': { word: true },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, value: { getItem: () => JSON.stringify(payload) },
    });
    return JSON.stringify([...window.BookEngine.readAnnotatedBookIds()]);
  })()`);
  assert.deepEqual(JSON.parse(parsed), ['b1']);
});

test('book hygiene never reshapes a chapter tree that already carries marks', () => {
  const run = projectContext({}, ['book-engine']);
  const result = run(`(() => {
    const book = {
      id: 'b1', format: 'epub',
      chapters: [
        { title: 'Chapter One', paragraphs: ['Hello world.', 'Second para.', 'Third para.'] },
        { title: '广告', paragraphs: ['扫一扫关注公众号', 'Real text here.'] },
      ],
    };
    const sanitized = window.BookEngine.sanitizeBook(book, { pureEnglish: true });
    const preserved = window.BookEngine.sanitizeBook(book, { pureEnglish: true, preserveCoordinates: true });
    return JSON.stringify({
      sanitizedShape: sanitized.chapters.map((c) => c.paragraphs.length),
      sanitizedVersion: sanitized.hygieneVersion,
      preservedShape: preserved.chapters.map((c) => c.paragraphs.length),
      preservedVersion: preserved.hygieneVersion,
      preservedFlag: Boolean(preserved.coordinatesPreserved),
      sameRefs: preserved.chapters[0].paragraphs[0] === 'Hello world.',
    });
  })()`);
  const parsed = JSON.parse(result);
  // 净化确实会删段（这正是危险之处）
  assert.deepEqual(parsed.sanitizedShape, [3]);
  // 有批注时必须一段不动
  assert.deepEqual(parsed.preservedShape, [3, 2]);
  assert.equal(parsed.preservedFlag, true);
  assert.equal(parsed.sameRefs, true);
  // 但版本号要打上，避免每次启动重复尝试
  assert.equal(parsed.preservedVersion, parsed.sanitizedVersion);
});

test('pen input is not blocked by isPrimary=false on real devices', () => {
  const files = ['ink-engine.jsx', 'components-exam.jsx'].map((name) => ({
    name,
    src: readFileSync(join(__dirname, '..', 'web-src', name), 'utf8'),
  }));
  // 真机手写笔恒上报 isPrimary=false，任何裸判断都会让笔点按钮/手柄/进度条完全失效
  for (const { name, src } of files) {
    const naked = src.match(/(^|[^'\w])if \(e\.isPrimary === false\) return;/g) || [];
    assert.equal(naked.length, 0, `${name} still blocks the pen with a bare isPrimary check`);
  }
  // 允许 pen 通过的两类正确写法
  const inkSrc = files.find((f) => f.name === 'ink-engine.jsx').src;
  assert.ok(/e\.isPrimary !== false \|\| e\.pointerType === 'pen'/.test(inkSrc));
  assert.ok(/e\.isPrimary === false && e\.pointerType !== 'pen'/.test(inkSrc));
});

test('reader progress uses the same pending write on debounce, shelf return and page exit', () => {
  const reader = readFileSync(join(__dirname, '..', 'web-src', 'components-reader.jsx'), 'utf8');
  // 防抖 cleanup 必须只是清定时器，不能顺带抛弃待写内容
  assert.match(reader, /pendingProgressRef\.current = \{ bookId, progress \}/);
  assert.match(reader, /progressTimerRef\.current = setTimeout\(flushBookProgress,/);
  assert.match(reader, /closeBookToShelf = \(\) => \{[^}]*flushBookProgress\(\)/);
  assert.match(reader, /addEventListener\('pagehide', flushBookProgress\)/);
  assert.match(reader, /removeEventListener\('pagehide', flushBookProgress\);\s*flushBookProgress\(\)/);
  // 同一写入多次触发时只提交一次。
  const flushSource = reader.match(/const flushBookProgress = React\.useCallback\((\(\) => \{[\s\S]*?\n  \}), \[\]\);/)[1];
  const writes = [];
  const pending = { current: { bookId: 'book-1', progress: { chapter: 2, paraIndex: 3 } } };
  const flush = vm.runInNewContext(flushSource, {
    progressTimerRef: { current: null }, pendingProgressRef: pending, clearTimeout,
    window: { SparkReadBookDB: { async updateProgress(...args) { writes.push(args); } } },
  });
  flush();
  flush();
  assert.deepEqual(writes, [['book-1', { chapter: 2, paraIndex: 3 }]]);
});

test('reader catalog search ignores out-of-order responses', () => {
  const reader = readFileSync(join(__dirname, '..', 'web-src', 'components-reader.jsx'), 'utf8');
  // 代际号必须存在并在每次搜索时递增
  assert.match(reader, /searchSeqRef\s*=\s*useRefBk\(0\)/);
  assert.match(reader, /const seq = \(searchSeqRef\.current \|\| 0\) \+ 1;/);
  assert.match(reader, /searchSeqRef\.current = seq;/);
  // 两个分支（成功 / 失败）都要校验代际号，否则晚到的错误也能盖掉新结果
  const guarded = reader.match(/if \(!mountedRef\.current \|\| searchSeqRef\.current !== seq\) return;/g) || [];
  assert.equal(guarded.length, 2, 'both success and error paths must check the search generation');
});

test('migration back-fills the preserve flag on books sanitized before the fix', () => {
  // 修复前已被净化、且带批注的书（hygieneVersion 已达标、coordinatesPreserved 缺失）
  // 必须被补上标记，否则将来提升 BOOK_HYGIENE_VERSION 时它会再被净化一次，批注漂移。
  const engine = readFileSync(join(__dirname, '..', 'web-src', 'book-engine.jsx'), 'utf8');
  assert.match(engine, /自愈：已经净化过（版本达标）但带着批注/);
  // 自愈必须发生在版本跳过之后、且只针对「有批注 + 没标记」的书
  assert.match(engine, /if \(!annotated\.has\(meta\.id\)\) continue;/);
  assert.match(engine, /if \(!stale \|\| stale\.coordinatesPreserved\) continue;/);
  assert.match(engine, /putBook\(\{ \.\.\.stale, coordinatesPreserved: true \}\)/);
});

test('word pronunciation ignores rapid repeats and discards a replaced player', async () => {
  const players = [];
  class TestAudio extends EventTarget {
    constructor() { super(); players.push(this); }
    play() { return new Promise((resolve, reject) => { this.reject = reject; }); }
    pause() { this.paused = true; }
    removeAttribute() { this.src = ''; }
    load() {}
  }
  const speech = [];
  const run = projectContext({
    Audio: TestAudio,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    window: { speechSynthesis: { speak: (utterance) => speech.push(utterance) } },
  }, ['components-ai-memory']);
  run("speakWordOrPhrase('rehearsal'); speakWordOrPhrase('Rehearsal')");
  assert.equal(players.length, 1);
  run("speakWordOrPhrase('rehearsal', 'UK')");
  assert.equal(players.length, 2);
  assert.equal(players[0].paused, true);
  assert.equal(players[0].src, '');
  players[0].reject(new Error('Cancelled audio'));
  await Promise.resolve();
  assert.equal(speech.length, 0);
  players[1].dispatchEvent(new Event('ended'));
  run("speakWordOrPhrase('rehearsal', 'UK')");
  assert.equal(players.length, 3);
  run('stopPronunciation()');
});

test('online pronunciation failure falls back once and audio already heard does not repeat', async () => {
  const players = [];
  class TestAudio extends EventTarget {
    constructor() { super(); this.currentTime = 0; players.push(this); }
    play() { return new Promise((resolve, reject) => { this.reject = reject; }); }
    pause() { this.paused = true; }
    removeAttribute() { this.src = ''; }
    load() {}
  }
  const speech = [];
  const run = projectContext({
    Audio: TestAudio,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    window: { speechSynthesis: { speak: (utterance) => speech.push(utterance) } },
  }, ['components-ai-memory']);
  run("speakWordOrPhrase('rehearsal', 'UK')");
  players[0].dispatchEvent(new Event('error'));
  players[0].reject(new Error('Unavailable audio'));
  await Promise.resolve();
  assert.equal(speech.length, 1);
  assert.equal(speech[0].lang, 'en-GB');
  assert.equal(players[0].paused, true);
  speech[0].onend();
  run("speakWordOrPhrase('rehearsal', 'UK')");
  players[1].currentTime = 0.2;
  players[1].dispatchEvent(new Event('error'));
  assert.equal(speech.length, 1);
});

test('isPronunciationSentence distinguishes words and abbreviations from full sentences', () => {
  const run = projectContext({}, ['components-ai-memory']);
  assert.equal(run("isPronunciationSentence('abandon')"), false);
  assert.equal(run("isPronunciationSentence('rehearsal')"), false);
  assert.equal(run("isPronunciationSentence('a.m.')"), false);
  assert.equal(run("isPronunciationSentence('break down')"), false);
  assert.equal(run("isPronunciationSentence('The harbor did not emerge from the mist.')"), true);
  assert.equal(run("isPronunciationSentence('How could she abandon her own child?')"), true);
  assert.equal(run("isPronunciationSentence(\"She left early, didn't she\")"), true);
});

test('pickNaturalSpeechVoice rejects macOS novelty voices like Albert and picks natural human voices', () => {
  const macVoices = [
    { name: 'Albert', lang: 'en-US', localService: true },
    { name: 'Bad News', lang: 'en-US', localService: true },
    { name: 'Bubbles', lang: 'en-US', localService: true },
    { name: 'Zarvox', lang: 'en-US', localService: true },
    { name: 'Samantha', lang: 'en-US', localService: true },
    { name: 'Daniel', lang: 'en-GB', localService: true },
  ];
  const run = projectContext({}, ['components-ai-memory']);
  const usName = run(`pickNaturalSpeechVoice('en-US', ${JSON.stringify(macVoices)})?.name`);
  const gbName = run(`pickNaturalSpeechVoice('en-GB', ${JSON.stringify(macVoices)})?.name`);
  const noveltyOnly = run(`pickNaturalSpeechVoice('en-US', ${JSON.stringify(macVoices.slice(0, 4))})`);
  assert.equal(usName, 'Samantha');
  assert.equal(gbName, 'Daniel');
  assert.equal(noveltyOnly, null);
});

test('pronunciation routes Android via /proxy-voice, Web sentences via Baidu, and handles NotAllowedError cleanly', async () => {
  const androidPlayers = [];
  class AndroidAudio extends EventTarget {
    constructor() { super(); this.urls = []; androidPlayers.push(this); }
    set src(v) { this._src = v; if (v) this.urls.push(v); }
    get src() { return this._src || ''; }
    play() { return Promise.resolve(); }
    pause() { this.paused = true; }
    removeAttribute() { this._src = ''; }
    load() {}
  }
  const runAndroid = projectContext({
    Audio: AndroidAudio,
    location: { origin: 'http://127.0.0.1:27182' },
    window: {
      AndroidApp: {
        isAndroidApp: () => true,
        sessionToken: () => 'tok_abc123',
        isMediaMutedOrZero: () => false,
      },
    },
  }, ['components-ai-memory']);
  runAndroid("speakWordOrPhrase('abandon', 'US')");
  androidPlayers[0].dispatchEvent(new Event('ended'));
  runAndroid("speakWordOrPhrase('The harbor did not emerge from the mist.', 'UK')");
  assert.equal(androidPlayers.length, 2);
  assert.ok(androidPlayers[0].urls[0].includes('/proxy-voice?'));
  assert.ok(androidPlayers[0].urls[0].includes('kind=word'));
  assert.ok(androidPlayers[0].urls[0].includes('t=tok_abc123'));
  assert.ok(androidPlayers[1].urls[0].includes('/proxy-voice?'));
  assert.ok(androidPlayers[1].urls[0].includes('kind=sentence'));
  assert.ok(androidPlayers[1].urls[0].includes('accent=UK'));
  runAndroid('stopPronunciation()');

  const webPlayers = [];
  let rejectNotAllowed = false;
  class WebAudio extends EventTarget {
    constructor() { super(); this.urls = []; webPlayers.push(this); }
    set src(v) { this._src = v; if (v) this.urls.push(v); }
    get src() { return this._src || ''; }
    play() {
      if (rejectNotAllowed) {
        const err = new Error('Autoplay blocked');
        err.name = 'NotAllowedError';
        return Promise.reject(err);
      }
      return Promise.resolve();
    }
    pause() { this.paused = true; }
    removeAttribute() { this._src = ''; }
    load() {}
  }
  const speech = [];
  const runWeb = projectContext({
    Audio: WebAudio,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    window: { speechSynthesis: { speak: (u) => speech.push(u), getVoices: () => [{ name: 'Samantha', lang: 'en-US' }] } },
  }, ['components-ai-memory']);
  runWeb("speakWordOrPhrase('abandon', 'US')");
  webPlayers[0].dispatchEvent(new Event('ended'));
  runWeb("speakWordOrPhrase('How could she abandon her own child?', 'UK')");
  webPlayers[1].dispatchEvent(new Event('ended'));
  assert.ok(webPlayers[0].urls[0].startsWith('https://dict.youdao.com/dictvoice?'));
  assert.ok(webPlayers[0].urls[0].includes('type=2'));
  assert.ok(webPlayers[1].urls[0].startsWith('https://fanyi.baidu.com/gettts?lan=uk&'));

  rejectNotAllowed = true;
  runWeb("speakWordOrPhrase('abandon', 'US', { auto: true })");
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(speech.length, 0);
  rejectNotAllowed = false;
  runWeb("speakWordOrPhrase('abandon', 'US')");
  assert.equal(webPlayers.length, 4);
  runWeb('stopPronunciation()');
});

test('CET Practice retains untimed listening questions with or without imported audio', () => {
  const run = projectContext();
  const result = run(`(() => {
    const source = {
      paper_key: '2026-06-1', exam_type: 'cet6', year: 2026, month: 6, set_no: 1,
      has_listening: 1, audioUrl: '',
      materials: [{section:'listening', content_json: JSON.stringify({groups:[{lines:[{en:'This is the test.', cn:'这是测试。'}]}]})}],
      questions: [{uid:'sample:q1', section:'listening', q_no:1, options_json:JSON.stringify([{key:'A',text:'A sample option'}]), answer:'A'}]
    };
    const pack = validateExamPack(convertCetPracticePaper(source, cetPracticeEntry(source)));
    const without = pack.listeningPaper.sections[0];
    source.audioUrl = 'imports/cet-practice/2026-06-1-1000.m4a';
    const withAudio = validateExamPack(convertCetPracticePaper(source, cetPracticeEntry(source))).listeningPaper.sections[0];
    return [without.transcriptOnly, without.sentences[0].start, withAudio.transcriptOnly, withAudio.questions[0].answer];
  })()`);
  assert.equal(JSON.stringify(result), JSON.stringify([true, null, false, 'A']));
});

// 合成的六级试卷：听力两节 + 选词 + 段落匹配 + 两篇仔细阅读 + 答案页。
// 只构造 PdfSource 输出的中间模型（页 → 行），不依赖真实 PDF 文件。
function pdfImportFixture() {
  const line = (text, y, height = 12) => ({ id: 'l' + y, text, x0: 40, x1: 520, y, height, column: 0, confidence: 1 });
  const page = (number, rows) => ({
    index: number - 1, number, width: 595, height: 842, mode: 'text',
    lines: rows.map(([text, y]) => line(text, y)), blocks: [],
  });
  const questionRows = (numbers, startY, step, prompt) => {
    const rows = [];
    let y = startY;
    for (const number of numbers) {
      rows.push([number + '. ' + (prompt || 'What can be inferred from the passage?'), y]);
      ['A', 'B', 'C', 'D'].forEach((key, index) => {
        rows.push([key + '. Option ' + key + ' for question ' + number + ' in this imported paper.', y + 13 + index * 12]);
      });
      y += step;
    }
    return rows;
  };
  const listening = [
    ['2026年6月英语六级真题', 20],
    ['Part II Listening Comprehension', 50],
    ['Section A', 70],
    ['Directions: In this section, you will hear two long conversations.', 90],
    ['Conversation 1', 110],
    ...questionRows([1, 2, 3, 4], 130, 72),
    ['Conversation 2', 438],
    ...questionRows([5, 6, 7, 8], 458, 72),
  ];
  const banked = [
    ['Part III Reading Comprehension', 30],
    ['Section A 选词填空', 50],
    ['Directions: In this section, there is a passage with ten blanks.', 70],
    ['Questions 26 to 35 are based on the following passage.', 90],
    ['A) anywhere B) asserts C) constituent D) diminishing E) draining', 110],
    ['F) emissions G) feasibility H) impose I) inflation J) likelihood', 125],
    ['K) migrate L) negligible M) offset N) prevalent O) sustain', 140],
    ['Two proposals before the state legislature look to put limits on ever-increasing rent prices.', 170],
    ['Some __26__ argue the caps will __27__ the housing crisis, while critics __28__ that they will', 185],
    ['__29__ new construction and __30__ investment. Supporters say the __31__ of rent control is', 200],
    ['__32__ in cities with __33__ supply, and the __34__ of new units will __35__ over time.', 215],
  ];
  const matching = [
    ['Section B 长篇阅读', 30],
    ['Directions: In this section, you are going to read a passage with ten statements.', 50],
    ['A. For those citizens of the world, the office can be anywhere from a beach hut to a cafe.', 75],
    ['They are remote workers who move between cities and rely on shared workspaces.', 90],
    ['B. The growing prevalence of remote work has made this lifestyle possible for many people.', 115],
    ['Companies now hire talent across borders and coordinate work through online tools.', 130],
    ['C. Pieter Levels created a chat system so digital nomads could exchange practical advice.', 155],
    ['The community helps members find housing, tax advice and trustworthy services.', 170],
    ['D. Information that tourists normally seek is quite different from what residents need.', 195],
    ['Members ask about visas, banking and health insurance rather than sightseeing.', 210],
    ['E. Critics say the lifestyle hides costs such as unstable income and weak social ties.', 235],
    ['Supporters answer that flexibility and autonomy outweigh those disadvantages.', 250],
    ['F. Some cities have started to regulate short-term rentals and remote-work visas.', 275],
    ['Local governments are experimenting with incentives to attract remote workers.', 290],
    ['G. The future of the movement depends on how these tensions are resolved.', 315],
    ['Observers expect more workers to adopt the lifestyle as tools improve.', 330],
    ...Array.from({ length: 10 }, (_, index) => [36 + index + '. Statement ' + (36 + index) + ' about digital nomads and their working life.', 360 + index * 22]),
  ];
  const choiceOne = [
    ['Section C 仔细阅读', 30],
    ['Directions: There are two passages in this section.', 50],
    ['Passage One', 70],
    ['Children use social media every day, and that does not mean it should be stopped entirely.', 90],
    ['Adults around teenagers use the same platforms to organise their lives and communicate.', 105],
    ['Research links heavy use to depression, but correlation is not the same as causation.', 120],
    ...questionRows([46, 47, 48, 49, 50], 145, 58, 'What does the author believe about social media?'),
    ['Passage Two', 480],
    ['Schools have an important role in teaching students how to judge online information.', 500],
    ['Parents and teachers both report confusion about how much screen time is healthy.', 515],
    ['Guidelines based only on hours may miss what children are actually doing online.', 530],
    ...questionRows([51, 52, 53, 54, 55], 555, 58, 'What can be learned about screen time guidance?'),
  ];
  return {
    id: 'fixture', name: '2026年6月英语六级真题.pdf', size: 12345, pageCount: 5,
    pages: [
      page(1, listening),
      page(2, banked),
      page(3, matching),
      page(4, choiceOne),
      page(5, [
        ['参考答案', 30],
        ['1-8 ABCDBACD', 50],
        ['26-35 ABCDEFGHIJ', 70],
        ['36-45 ABCDEFGABC', 90],
        ['46-55 ABCDABCDAB', 110],
      ]),
    ],
    warnings: [],
  };
}

test('PDF import agent segments, parses, aligns answers and compiles a valid pack', () => {
  const run = projectContext();
  const doc = pdfImportFixture();
  const result = run(`(() => {
    const doc = ${JSON.stringify(doc)};
    const draft = window.PdfImportAgent.analyze(doc, {});
    const compiled = window.PdfImportAgent.compile(draft);
    return JSON.stringify({
      types: draft.sections.map((section) => section.type),
      counts: draft.sections.map((section) => section.questions.length),
      missing: draft.missingAnswers,
      ok: compiled.validation.ok,
      error: compiled.validation.error,
      listeningIds: compiled.pack.listeningPaper.sections.map((section) => section.id),
      readingIds: compiled.pack.readingPaper.sections.map((section) => section.id),
      numbers: compiled.pack.readingPaper.sections.flatMap((section) => section.questions.map((q) => q.number)),
      bankedBlanks: compiled.pack.readingPaper.sections.find((section) => section.type === 'reading_banked').paragraphs.join(' ').match(/\\[\\[BLANK:\\d+\\]\\]/g).length,
      matchingLabels: compiled.pack.readingPaper.sections.find((section) => section.type === 'reading_matching').questions[0].answer,
    });
  })()`);
  const parsed = JSON.parse(result);
  assert.equal(parsed.ok, true, parsed.error);
  assert.equal(parsed.missing, 0);
  assert.deepEqual(parsed.types, ['listening', 'listening', 'reading_banked', 'reading_matching', 'reading_choice', 'reading_choice']);
  assert.deepEqual(parsed.counts, [4, 4, 10, 10, 5, 5]);
  assert.deepEqual(parsed.listeningIds, ['listening1', 'listening2']);
  assert.deepEqual(parsed.readingIds, ['banked', 'matching', 'reading1', 'reading2']);
  assert.deepEqual(parsed.numbers, [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55]);
  assert.equal(parsed.bankedBlanks, 10);
  assert.equal(parsed.matchingLabels, 'A');
});

test('PDF import answers support ranges, per-question letters and two-line sequences', () => {
  const run = projectContext();
  const result = run(`(() => {
    const map = window.PdfImportAgent.parseAnswerText('1-5 ABCDA\\n26.A 27.B\\n31 32 33\\nC D A');
    return JSON.stringify([map.get(1), map.get(5), map.get(26), map.get(27), map.get(31), map.get(33)]);
  })()`);
  assert.equal(result, JSON.stringify(['A', 'A', 'A', 'B', 'C', 'A']));
});

test('PDF import publishes usable questions before an answer key arrives', async () => {
  const run = projectContext({ structuredClone }, ['import-workflow']);
  const doc = pdfImportFixture();
  doc.pages = doc.pages.slice(0, 4);
  doc.pageCount = 4;
  const result = await run(`(async () => {
    const doc = ${JSON.stringify(doc)};
    const job = { id:'pdf-partial', materials:[{key:'paper', name:doc.name, doc}] };
    const partial = await pdfImportPreparePaper(job, null);
    const pack = validateExamPack(partial.pack);
    const counts = pdfImportAnswerCounts(pack);
    let strict = false;
    try { validateExamPack({ ...pack, sourceId:'download' }); } catch { strict = true; }
    return JSON.stringify({ state:partial.state, message:partial.message, ...counts, strict });
  })()`);
  const parsed = JSON.parse(result);
  assert.equal(parsed.state, 'ready');
  assert.ok(parsed.total > 0);
  assert.equal(parsed.missing, parsed.total);
  assert.ok(parsed.message.includes(`${parsed.missing} 题暂无参考答案`));
  assert.equal(parsed.strict, true);
});

test('a paper retains its identity when answers and audio arrive separately', async () => {
  const run = projectContext({ structuredClone }, ['import-workflow']);
  const doc = pdfImportFixture();
  const answerText = doc.pages.pop().lines.map((line) => line.text).join('\n');
  const result = JSON.parse(await run(`(async () => {
    const job = { id:'pdf-stable', title:'Pending', materials:[{key:'paper', name:'paper.pdf', doc:${JSON.stringify(doc)}}] };
    const pending = await pdfImportPreparePaper(job, null);
    job.materials.push({key:'answers', name:'答案.txt', text:${JSON.stringify(answerText)}});
    const partial = validateExamPack(pending.pack);
    preservePdfPracticeRevisions(partial, null);
    const complete = await pdfImportPreparePaper(job, partial);
    const before = validateExamPack(complete.pack);
    preservePdfPracticeRevisions(before, partial);
    job.materials.push({key:'recording', name:'听力.mp3', audio:{url:'imports/pdf/track.mp3', duration:540}});
    const withAudio = validateExamPack((await pdfImportPreparePaper(job, before)).pack);
    preservePdfPracticeRevisions(withAudio, before);
    const reading = withAudio.readingPaper.sections[0];
    return JSON.stringify({ pending:pending.state, id:withAudio.id,
      audio:withAudio.listeningPaper.sections.map(s=>[s.audioUrl,s.durationSec,s.sharedAudio]),
      revisions:withAudio.listeningPaper.sections.map(s=>s.practiceRevision),
      oldRevisions:before.listeningPaper.sections.map(s=>s.practiceRevision),
      preservedDraft:coachSectionKey(partial.readingPaper,partial.readingPaper.sections[0])===coachSectionKey(before.readingPaper,before.readingPaper.sections[0]),
      sameReadingKey:coachSectionKey(withAudio.readingPaper,reading)===coachSectionKey(before.readingPaper,before.readingPaper.sections[0]) });
  })()`));
  assert.equal(result.pending, 'ready');
  assert.equal(result.id, 'pdf-stable');
  assert.deepEqual(result.audio, Array(2).fill(['imports/pdf/track.mp3', 540, true]));
  assert.deepEqual(result.revisions, result.oldRevisions);
  assert.equal(result.preservedDraft, true);
  assert.equal(result.sameReadingKey, true);
});

test('AI can resolve a conflicting answer only by selecting an actual source candidate', async () => {
  const run = projectContext({ structuredClone }, ['import-workflow']);
  const result = JSON.parse(await run(`(async () => {
    const doc = ${JSON.stringify(pdfImportFixture())};
    const job = {id:'pdf-review', materials:[{key:'paper', name:doc.name, doc}, {key:'supplement', name:'补充答案.txt', text:'1.B'}]};
    const rejected = await pdfImportPreparePaper(job, null, {review:async()=>[{number:1, sourceId:'invented', answer:'D'}]});
    const accepted = await pdfImportPreparePaper(job, null, {review:async (title, rows)=>{
      const row = rows.find(entry=>entry.number===1);
      const candidate = row.candidates.find(entry=>entry.answer==='B');
      return [{number:1, sourceId:candidate.sourceId, answer:candidate.answer}];
    }});
    return JSON.stringify([rejected.state, rejected.pack.listeningPaper.sections[0].questions[0].answer,
      accepted.state, accepted.pack.listeningPaper.sections[0].questions[0].answer]);
  })()`));
  assert.deepEqual(result, ['ready', '', 'ready', 'B']);
});

test('AI answers fill blanks only, and an uploaded key takes precedence', async () => {
  const run = projectContext({ structuredClone }, ['import-workflow']);
  const doc = pdfImportFixture();
  doc.pageCount = doc.pages.slice(0, 4).length;
  doc.pages = doc.pages.slice(0, 4);
  const result = JSON.parse(await run(`(async () => {
    const doc = ${JSON.stringify(doc)};
    const job = {id:'pdf-ai', materials:[{key:'paper', name:doc.name, doc}]};
    const partial = await pdfImportPreparePaper(job, null);
    const matches = pdfImportAnswerBatches(partial.pack, 5200);
    const items = matches.flatMap((batch)=>batch.questions);
    const [first, second, third, extra] = items;
    const pick = (item, answer=item.options[0].key) => ({number:item.question.number, answer, reason:'原文依据'});
    third.question.answer = third.options[1].key;
    third.question.answerSource = 'source';
    const added = pdfImportApplyAnswers(items, [pick(first), pick(second, 'Z'), pick(third), pick(extra), pick(extra)]);
    const before = [first.question.answerSource, first.question.answerRationale, second.question.answer, third.question.answer, extra.question.answer];
    const official = first.options[1].key;
    job.materials.push({key:'answers', name:'答案.txt', text:first.question.number+'.'+official});
    const generated = validateExamPack(partial.pack);
    preservePdfPracticeRevisions(generated, null);
    const complete = await pdfImportPreparePaper(job, generated, {review:async()=>{throw Error('正常加传无需复核 AI') }});
    const updated = validateExamPack(complete.pack);
    preservePdfPracticeRevisions(updated, generated);
    const generatedSection = generated.readingPaper.sections.find((section)=>section.questions.some((question)=>question.id===first.question.id));
    const officialSection = updated.readingPaper.sections.find((section)=>section.id===generatedSection.id);
    const replaced = officialSection.questions.find((question)=>question.id===first.question.id);
    return JSON.stringify({added, before, expected:third.options[1].key, official, replaced:[replaced.answer,replaced.answerSource,replaced.answerRationale],
      sameSelection:coachSelectionKey(generated.readingPaper,generatedSection,replaced.id,'en')===coachSelectionKey(updated.readingPaper,officialSection,replaced.id,'en'),
      newScore:coachSectionKey(generated.readingPaper,generatedSection)!==coachSectionKey(updated.readingPaper,officialSection),
      readingOnly:matches.every((batch)=>batch.context.length<=5200 && JSON.parse(batch.context).sections.every((section)=>section.type!=='listening'))});
  })()`));
  assert.equal(result.added, 1);
  assert.deepEqual(result.before, ['ai', '原文依据', '', result.expected, '']);
  assert.deepEqual(result.replaced, [result.official, 'source', null]);
  assert.equal(result.sameSelection, true);
  assert.equal(result.newScore, true);
  assert.equal(result.readingOnly, true);
});

test('DeepSeek OCR pages reenter the document pipeline and truncated pages keep local text', () => {
  const run = projectContext({}, ['import-workflow']);
  const result = JSON.parse(run(`(() => {
    const page = (index, mode, text) => ({index, number:index+1, mode, width:600, height:800, lines:[{text}], images:[]});
    const doc = {pages:[page(0,'text','Original text'),page(1,'ocr','Poor scan'),page(2,'ocr','Unfinished page')]};
    const result = pdfImportCloudDocument(doc, [
      {index:0,text:'Cloud duplicate',finishReason:'stop'},
      {index:1,text:'<｜ref｜>36. Excellent question<｜/ref｜><｜box｜>[[50,100,700,140]]<｜/box｜>',finishReason:'stop'},
      {index:2,text:'Truncated',finishReason:'length'},
    ]);
    return JSON.stringify(result.pages.map(p=>[p.mode,p.lines[0].text,p.lines[0].y]));
  })()`));
  assert.deepEqual(result, [['text', 'Original text', null], ['cloud-ocr', '36. Excellent question', 80], ['ocr', 'Unfinished page', null]]);
});

test('an English-only excerpt falls back to the source filename for the exam type', () => {
  const run = projectContext();
  assert.equal(run("pdfInferMeta({name:'高考七选五.pdf',pages:[{lines:[{text:'Section A Gap Fill'}]}]}).examType"), 'gaokao');
  assert.equal(run("pdfInferMeta({name:'高考节选.pdf',pages:[{lines:[{text:'CET-6 Section A'}]}]}).examType"), 'cet6');
});

test('PDF promotion checks preserve surrounding text and withhold unverified lines', async () => {
  const run = projectContext({}, ['import-workflow']);
  const result = JSON.parse(await run(`(async () => {
    const lines = [
      'Prompting (提示词 VX 公众号某考试组 QQ 群 1050262314) Strategies',
      'The outdoor event ends at noon. 关注公众号资料站',
      'The article explains the Chinese label 公众号 in an interface.',
      '36. Choose the best answer. 扫码获取试题',
      'Ordinary English without a watermark.',
    ];
    const doc = { pages:[{ height:840, lines:lines.map((text,i)=>({text,y:100+i*30,height:12})) }] };
    const job = {};
    const without = await pdfImportCheckDocument(doc, job);
    const checked = await pdfImportCheckDocument(doc, job, async (rows) => rows.map(({id,text}) => ({
      id, remove:text.includes('outdoor') ? ['关注公众号资料站']
        : text.startsWith('36.') ? ['36.', '扫码获取试题'] : [],
    })));
    const cached = await pdfImportCheckDocument(doc, job);
    const publish = (draft) => pdfFlattenDocument(draft.doc, []).map(({text})=>text);
    return JSON.stringify({ without:publish(without), checked:publish(checked), held:checked.held, cached:publish(cached) });
  })()`));
  assert.deepEqual(result.without, ['Prompting (提示词) Strategies', 'Ordinary English without a watermark.']);
  assert.deepEqual(result.checked, ['Prompting (提示词) Strategies', 'The outdoor event ends at noon.',
    'The article explains the Chinese label 公众号 in an interface.', 'Ordinary English without a watermark.']);
  assert.equal(result.held, 1);
  assert.deepEqual(result.cached, result.checked);
});

test('PDF image extraction rejects overlapping screenshots and preserves isolated diagrams', () => {
  const run = projectContext({}, ['pdf-source']);
  const result = JSON.parse(run(`(() => {
    const page = {mode:'text', width:595, height:842, lines:Array.from({length:10}, (_,i)=>({
      text:'A long line of selectable English text drawn on top of the PDF background.', x0:45, x1:525, y:280+i*24,
    }))};
    const background = {x:100,y:248,width:403,height:409};
    const diagram = {x:100,y:50,width:403,height:190};
    return JSON.stringify([pdfPageImageIsUsable(background,page), pdfPageImageIsUsable(diagram,page),
      pdfPageImageIsUsable({x:0,y:0,width:595,height:842},{...page,mode:'ocr'})]);
  })()`));
  assert.deepEqual(result, [false, true, false]);
});

// 高考全国卷结构：中文“第X部分/第X节”+ 居中 A-D 文章标记 + 七选五 + 完形 +
// 语法填空/写作跳过 + 紧凑答案串 + 学科网水印。用合成行数据固定这套噪音模型。
function pdfImportGaokaoFixture() {
  const line = (text, y, height = 12) => ({ id: 'l' + y, text, x0: 40, x1: 520, y, height, column: 0, confidence: 1 });
  const watermark = (y) => line('学科网（北京）股份有限公司', y, 1);
  const page = (number, rows) => ({
    index: number - 1, number, width: 595, height: 842, mode: 'text',
    lines: rows.map((row) => Array.isArray(row) ? line(row[0], row[1], row[2]) : row), blocks: [],
  });
  return {
    id: 'gaokao-fixture', name: '2022年高考英语.pdf', size: 9999, pageCount: 7,
    pages: [
      page(1, [
        ['2022年普通高等学校招生全国统一考试（新高考全国Ⅰ卷）', 20],
        ['英语', 40],
        ['本试卷共10页，满分120分。考试用时120分钟。', 60],
        ['注意事项：1.答卷前，考生务必用黑色字迹钢笔或签字笔填写。', 80],
        ['第二部分 阅读（共两节，满分50分）', 100],
        ['第一节（共15小题；每小题2.5分，满分37.5分）', 120],
        ['阅读下列短文，从每题所给的A、B、C、D四个选项中选出最佳选项。', 140],
        ['A', 160],
        ['A Short Course Plan', 180],
        ['Grading Scale', 200],
        ['90-100, A; 80-89, B; 70-79, C.', 215],
        ['21. Where is this text probably taken from?', 235],
        ['A. A textbook. B. An exam paper. C. A course plan. D. An article.', 250],
        ['22. How many parts is the final grade made up of?', 275],
        ['A.Two.B.Three.C.Four.D.Five.', 290],
        ['23. What will happen if an essay is late?', 315],
        ['A. You will receive a zero.', 330],
        ['B. You will lose a letter grade.', 345],
        ['C. You will be given a test.', 360],
        ['D. You will have to rewrite it.', 375],
        watermark(800),
      ]),
      page(2, [
        ['B', 40],
        ['Food Waste', 60],
        ['Like most of us, I try to be mindful of food that goes to waste in daily life.', 80],
        ['24. What does the author want to show?', 100],
        ['A. We pay little attention. B. We waste food unintentionally.', 115],
        ['C. We waste more vegetables. D. We have good reasons.', 130],
        ['25. What is a consequence of food waste?', 155],
        ['A. Moral decline. B. Environmental harm.', 170],
        ['C. Energy shortage. D. Worldwide starvation.', 185],
        ['26. What does the company do?', 210],
        ['A. It produces kitchen equipment. B. It turns waste into fuel.', 225],
        ['C. It helps local farmers. D. It makes meals out of unwanted food.', 240],
        watermark(800),
      ]),
      page(3, [
        ['C', 40],
        ['Care Home Hens', 60],
        ['The elderly residents in care homes are being given hens to look after.', 80],
        ['27. What is the purpose of the project?', 100],
        ['A. To ensure harmony. B. To provide jobs. C. To raise money. D. To promote welfare.', 115],
        ['28. How has the project affected Ruth?', 140],
        ['A. She learned new skills. B. She gained a sense of achievement.', 155],
        ['C. She recovered her memory. D. She developed a personality.', 170],
        ['D', 195],
        ['Human Speech Sounds', 215],
        ['Human speech contains more than 2,000 different sounds.', 235],
        ['29. Which aspect does the research focus on?', 255],
        ['A. Its variety. B. Its distribution. C. Its quantity. D. Its development.', 270],
        watermark(800),
      ]),
      page(4, [
        ['第二节（共5小题；每小题2.5分，满分12.5分）', 40],
        ['根据短文内容，从 VX 公众号某考试组 QQ 群 1050262314 短文后的选项中选出可以填入空白处的最佳选项。选项中有两项为多余选', 60],
        ['项。', 75],
        ['Fitness Magazine recently ran an article titled "Five Reasons to Thank Your Workout', 95],
        ['Partner." One reason was: " __36__ " With a workout partner, you will increase your effort.', 110],
        ['So, how do you find a workout partner?', 130],
        ['First of all, decide what you want from that person. 37 Or do you just want to be fit?', 150],
        ['You might think about posting what you are looking for on social media. ＿ 38 ＿.', 170],
        ['A. Your first meeting may be a little awkward.', 195],
        ['This is an option continuation.', 207],
        ['B. A workout partner usually needs to live close by.', 210],
        ['C. You will work harder if you train with someone else.', 225],
        ['D. Do you want to be a better athlete?', 240],
        ['E. How can you write a good notice?', 255],
        ['F. Just accept your differences.', 270],
        ['G. Any notice should include such information.', 285],
        watermark(800),
      ]),
      page(5, [
        ['第三部分 语言运用（共两节，满分30分）', 40],
        ['第一节（共15小题；每小题1分，满分15分）', 60],
        ['阅读下面短文，从每题所给的A、B、C、D四个选项中选出可以填入空白处的最佳选项。', 80],
        ['My husband, our children and I have had wonderful camping experiences over the years.', 100],
        ['Some of our 41 are funny, especially from the early years.', 115],
        ['We 42 in a tent and cooked over a fire.', 130],
        ['41.A.ideasB.jokesC.memoriesD.discoveries', 145],
        ['42.A.campedB.droveC.walkedD.cycled', 158],
        ['第二节（共10小题；每小题1.5分，满分15分）', 175],
        ['阅读下面短文，在空白处填入1个适当的单词或括号内单词的正确形式。', 195],
        ['56. Covering', 215],
        ['57. the', 230],
        watermark(800),
      ]),
      page(6, [
        ['第四部分 写作（共两节，满分40分）', 40],
        ['第一节（满分15分）', 60],
        ['66. 假定你是李华，请写一封邮件。', 80],
        watermark(800),
      ]),
      page(7, [
        ['英语参考答案', 40],
        ['第一部分听力', 60],
        ['1.C2.B', 80],
        ['第二部分阅读', 100],
        ['21.C22.B23.A24.B25.B26.D27.A28.D29.B', 120],
        ['第二节', 140],
        ['36.C37.D38.B', 160],
        ['第三部分语言运用', 180],
        ['41.C42.A', 200],
        ['第二节', 220],
        ['56.Covering', 240],
        ['第四部分写作', 260],
        ['66.【答案】Dear Caroline,', 280],
        watermark(800),
      ]),
    ],
    warnings: [],
  };
}

test('gaokao-style PDF import drops watermarks/instructions and maps 七选五/完形', () => {
  const run = projectContext({}, ['components-reading']);
  const doc = pdfImportGaokaoFixture();
  const result = run(`(() => {
    const doc = ${JSON.stringify(doc)};
    const draft = window.PdfImportAgent.analyze(doc, {});
    const compiled = window.PdfImportAgent.compile(draft);
    const labels = draft.sections.map((section) => section.label);
    const allParagraphs = draft.sections.flatMap((section) => section.paragraphs || []);
    const gapFill = draft.sections.find((section) => section.subtype === 'gap_fill');
    const gapPack = compiled.pack.readingPaper.sections.find((section) => section.label === '七选五');
    const clozePack = compiled.pack.readingPaper.sections.find((section) => section.label === '完形填空');
    return JSON.stringify({
      examType: draft.meta.examType,
      title: draft.meta.title,
      types: draft.sections.map((section) => section.type),
      counts: draft.sections.map((section) => section.questions.length),
      answers: draft.sections.flatMap((section) => section.questions.map((q) => q.number + ':' + q.answer)),
      labels,
      gapFirst: String(gapFill.paragraphs[0]).slice(0, 20),
      gapBlanks: (gapFill.paragraphs.join(' ').match(/\\[\\[BLANK:\\d+\\]\\]/g) || []).length,
      gapSubtype: gapPack.subtype,
      sharedOptions: readingGapOptions(gapPack)?.map((option) => option.key).join(''),
      legacyOptions: readingGapOptions({ ...gapPack, subtype: undefined })?.length,
      clozeOptions: readingGapOptions(clozePack),
      gapDisplay: gapFill.paragraphs.map((p) => tokenizeReadingParagraph(p).map((token) => token.raw).join('')).join(' '),
      noise: allParagraphs.some((p) => /学科网|注意事项|答题卡|本试卷共|多余选|^项。|公众号|option continuation/.test(String(p))),
      missing: draft.missingAnswers,
      ok: compiled.validation.ok,
      error: compiled.validation.error,
    });
  })()`);
  const parsed = JSON.parse(result);
  assert.equal(parsed.examType, 'gaokao');
  assert.match(parsed.title, /普通高等学校招生/);
  assert.deepEqual(parsed.types, ['reading_choice', 'reading_choice', 'reading_choice', 'reading_choice', 'reading_cloze_mc', 'reading_cloze_mc']);
  assert.deepEqual(parsed.counts, [3, 3, 2, 1, 3, 2]);
  assert.deepEqual(parsed.answers, ['21:C', '22:B', '23:A', '24:B', '25:B', '26:D', '27:A', '28:D', '29:B', '36:C', '37:D', '38:B', '41:C', '42:A']);
  assert.equal(parsed.gapFirst.startsWith('Fitness Magazine'), true);
  assert.equal(parsed.gapBlanks, 3);
  assert.equal(parsed.gapSubtype, 'gap_fill');
  assert.equal(parsed.sharedOptions, 'ABCDEFG');
  assert.equal(parsed.legacyOptions, 7);
  assert.equal(parsed.clozeOptions, null);
  assert.doesNotMatch(parsed.gapDisplay, /[_＿]/);
  assert.equal(parsed.noise, false);
  assert.equal(parsed.missing, 0);
  assert.equal(parsed.ok, true, parsed.error);
});

test('coach workspace covers custom PDFs, grounds mistake texts, and hides unlocked transcripts', () => {
  const run = projectContext();
  const res = run(`(() => {
    const customPaper = {
      id: 'pdf-nanjing-1',
      title: '南京师大附中2026高三英语一模',
      year: '2026',
      examType: 'gaokao',
      sections: [{
        id: 'read1',
        label: '阅读理解 A',
        type: 'reading_choice',
        paragraphs: [
          'Urban vertical farms reduce water consumption by ninety percent compared with open-field agriculture.',
          'However, high initial electricity costs for LED lighting remain a major barrier for small growers.'
        ],
        questions: [
          { id: 'nj-q21', number: 21, prompt: 'What limits small growers from adopting vertical farming?', options: ['A. Water shortage', 'B. LED energy cost'], answer: 'B' }
        ]
      }]
    };
    const listeningPaper = {
      id: 'listen-draft-1',
      title: '2026年6月六级听力·草稿',
      year: '2026.06',
      examType: 'cet6',
      sections: [{
        id: 'conv1',
        label: 'Conversation 1',
        audioUrl: 'assets/audio/test.m4a',
        sentences: [{ id: 's1', start: 2, end: 8, en: 'Secret listening answer sentence.' }],
        questions: [{ id: 'lq1', number: 1, prompt: 'What happens?', answer: 'C', evidenceSentenceId: 's1' }]
      }]
    };
    const a1 = coachAttempt(customPaper, customPaper.sections[0], 'reading', { 'nj-q21': 'A' }, false, 1000);
    const records = coachPracticeRecords([a1], { reading: [customPaper], listening: [listeningPaper] }, { 'nj-q21': 'A', 'lq1': 'B' }, { [a1.key]: true });
    const profile = createCoachProfile([a1], []);
    const ws = buildCoachAgentWorkspace(records, { reading: [customPaper], listening: [listeningPaper] }, [], profile, '帮我复盘一下哪里出错了，顺便看下听力草稿', {
      allowEarlyTranscript: false,
      submittedSections: { [a1.key]: true }
    });
    return JSON.stringify({
      ledgerCount: ws.ledger.length,
      mistakesCount: ws.allMistakes.length,
      firstMistakeChosen: ws.allMistakes[0]?.userChosen,
      firstMistakeCorrect: ws.allMistakes[0]?.correctAnswer,
      groundedReadingParas: ws.groundedSections.find((s) => s.paperId === 'pdf-nanjing-1')?.paragraphs?.length || 0,
      lockedSec: ws.groundedSections.find((s) => s.paperId === 'listen-draft-1') || null,
    });
  })()`);
  const parsed = JSON.parse(res);
  assert.equal(parsed.ledgerCount, 2);
  assert.equal(parsed.mistakesCount, 1);
  assert.equal(parsed.firstMistakeChosen, 'A');
  assert.equal(parsed.firstMistakeCorrect, 'B');
  assert.equal(parsed.groundedReadingParas, 2);
  if (parsed.lockedSec) {
    assert.equal(parsed.lockedSec.transcriptLocked, true);
    assert.equal(parsed.lockedSec.sentences, undefined);
  }
});

test('verifyAndResolveCoachCitations fuzzy-matches quotes without evidencePara and drops fake papers', () => {
  const run = projectContext();
  const res = run(`(() => {
    const paper = {
      id: 'pdf-test-cite',
      title: '测试无证据段试卷',
      year: '2026',
      sections: [{
        id: 'reading1',
        label: 'Passage 1',
        type: 'reading_choice',
        paragraphs: [
          'First paragraph discusses historical railway networks in northern Europe.',
          'Nevertheless, independent researchers warn that excessive screen exposure disrupts adolescent sleep cycles.'
        ],
        questions: [{ id: 'q1', number: 26, prompt: 'What do researchers warn?', answer: 'B' }]
      }]
    };
    const out = verifyAndResolveCoachCitations([
      { paperId: 'pdf-test-cite', sectionId: 'reading1', questionNumber: 26, quote: 'excessive screen exposure disrupts adolescent sleep cycles', why: '直接点明研究人员警告内容' },
      { paperId: 'non-existent-paper', sectionId: 'reading1', questionNumber: 99, paraLabel: '1', quote: 'fake quote' }
    ], { reading: [paper], listening: [] });
    return JSON.stringify(out);
  })()`);
  const parsed = JSON.parse(res);
  assert.equal(parsed.readingRefs.length, 1);
  assert.equal(parsed.readingRefs[0].targetPara, '2');
  assert.equal(parsed.readingRefs[0].questionNumber, 26);
  assert.equal(parsed.readingRefs[0].preferPassage, true);
});

test('normalizeCoachDrills validates options/answers and strips invalid items', () => {
  const run = projectContext();
  const res = run(`(() => {
    const clean = normalizeCoachDrills([
      {
        skill: '逻辑信号词',
        prompt: '先抓转折词后态度',
        excerpt: 'While early trials seemed promising, subsequent studies revealed severe flaws.',
        question: '后续研究说明了什么？',
        options: ['A. 依然完美', 'B. 存在严重缺陷', 'C. 放弃试验', 'D. 资金充足'],
        answer: 'b',
        hint: '留意 While 引导的让步转折主句。',
        explanation: 'subsequent studies revealed severe flaws 对应 B。'
      },
      {
        question: '无效题目（答案越界）',
        options: ['A. one', 'B. two'],
        answer: 'D'
      },
      {
        question: '',
        options: ['A. one', 'B. two'],
        answer: 'A'
      }
    ]);
    return JSON.stringify(clean);
  })()`);
  const parsed = JSON.parse(res);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].answer, 'B');
  assert.equal(parsed[0].options.length, 4);
  assert.equal(parsed[0].options[1].key, 'B');
  assert.equal(parsed[0].options[1].text, '存在严重缺陷');
});

test('normalizeCoachSessions migrates legacy messages to main and builds cross-session memory excluding active', () => {
  const run = projectContext();
  const res = run(`(() => {
    const migrated = normalizeCoachSessions(null, [
      { id: 'm1', role: 'user', text: '旧主对话提问' },
      { id: 'm2', role: 'ai', text: '旧主对话解答' }
    ]);
    const sessions = [
      migrated[0],
      {
        id: 'sess-2',
        title: '长难句拆解',
        isMain: false,
        createdAt: 200,
        updatedAt: 200,
        messages: [
          {
            id: 's2-1',
            role: 'user',
            text: '这句倒装没看懂',
            visualImages: [{ url: 'data:image/png;base64,AAAA', prompt: 'x' }]
          },
          {
            id: 's2-2',
            role: 'ai',
            text: 'Not only did they fail...',
            streaming: true,
            toolSteps: [{ id: 't1', status: 'running', label: '正在绘制...' }],
            visualImageUrl: 'data:image/png;base64,BBBB',
            tutorAudios: [{ url: 'data:audio/wav;base64,CCCC', script: 'test' }]
          }
        ]
      }
    ];
    const normalized = normalizeCoachSessions(sessions, []);
    const mem = buildCrossSessionMemoryPayload(normalized, 'sess-2');
    return JSON.stringify({ normalized, mem });
  })()`);
  const parsed = JSON.parse(res);
  assert.equal(parsed.normalized[0].id, 'main');
  assert.equal(parsed.normalized[0].title, '主对话');
  assert.equal(parsed.normalized[0].isMain, true);
  assert.equal(parsed.normalized[0].messages.length, 2);
  const restoredAi = parsed.normalized[1].messages[1];
  assert.equal(restoredAi.streaming, false);
  assert.equal(restoredAi.toolSteps[0].status, 'error');
  assert.equal(parsed.mem.otherSessionsIndex.length, 1);
  assert.equal(parsed.mem.otherSessionsIndex[0].id, 'main');
  assert.equal(parsed.mem.sessionMemory.length, 1);
  assert.equal(parsed.mem.sessionMemory[0].id, 'main');
  const serializedMem = JSON.stringify(parsed.mem);
  assert.ok(!serializedMem.includes('data:image/'), 'cross-session memory must not embed base64 images');
  assert.ok(!serializedMem.includes('data:audio/'), 'cross-session memory must not embed base64 audio');
});

test('pruneSessionsForStorage caps global base64 media across sessions while keeping all text and citations', () => {
  const run = projectContext();
  const res = run(`(() => {
    const mkImgMsgs = (prefix, count, tsBase) => Array.from({ length: count }, (_, idx) => ({
      id: prefix + '-' + idx,
      role: 'ai',
      text: prefix + ' reply ' + idx,
      readingRefs: [{ paperId: 'p1', sectionId: 's1', targetPara: '1', quote: 'keep citation ' + idx }],
      visualImages: [{ url: 'data:image/png;base64,' + prefix + idx }],
      tutorAudios: [{ url: 'data:audio/wav;base64,' + prefix + idx, script: 's' }]
    }));
    const pruned = pruneSessionsForStorage([
      { id: 'main', title: '主对话', isMain: true, updatedAt: 100, messages: mkImgMsgs('main', 4, 100) },
      { id: 's-new', title: '较新会话', isMain: false, updatedAt: 300, messages: mkImgMsgs('new', 4, 300) },
    ]);
    let keptImages = 0;
    let keptAudios = 0;
    let totalTexts = 0;
    let totalCites = 0;
    for (const s of pruned) {
      for (const m of s.messages) {
        if (m.text) totalTexts += 1;
        if (m.readingRefs?.length) totalCites += 1;
        if (m.visualImages?.length) keptImages += 1;
        if (m.tutorAudios?.some((a) => a.url)) keptAudios += 1;
      }
    }
    return JSON.stringify({ keptImages, keptAudios, totalTexts, totalCites, newSessionKeptImgs: pruned[1].messages.filter((m) => m.visualImages?.length).length });
  })()`);
  const parsed = JSON.parse(res);
  assert.equal(parsed.totalTexts, 8);
  assert.equal(parsed.totalCites, 8);
  assert.equal(parsed.keptImages, 6);
  assert.equal(parsed.keptAudios, 2);
  assert.equal(parsed.newSessionKeptImgs, 4);
});

test('SRS scheduling, migration, session building, 4am streak and spelling verdict', () => {
  const run = projectContext({ DecompressionStream, TextDecoder, TextEncoder }, ['srs-engine', 'book-engine']);
  const res = JSON.parse(run(`(() => {
    const S = window.SrsEngine;
    const now = new Date(2026, 10, 25, 10, 0, 0).getTime();

    // 新卡评 3 -> learning +10min；再评 3 -> review 1 天；新卡评 4 -> 4 天
    const c1 = S.scheduleCard(S.newCard(), 3, now);
    const c2 = S.scheduleCard(c1, 3, now + 10 * S.MIN);
    const cEasy = S.scheduleCard(S.newCard(), 4, now);

    // review interval=10, ease=2.5 评 3 -> 25 天；评 1 -> relearning, lapses=1, ease=2.3
    const baseRev = { ...S.newCard(), state: 'review', interval: 10, ease: 2.5, reps: 3, due: now };
    const revGood = S.scheduleCard(baseRev, 3, now);
    const revAgain = S.scheduleCard(baseRev, 1, now);

    // deriveStatus
    const statuses = [
      S.deriveStatus(S.newCard()),
      S.deriveStatus({ state: 'learning', interval: 0 }),
      S.deriveStatus({ state: 'relearning', interval: 5 }),
      S.deriveStatus({ state: 'review', interval: 10 }),
      S.deriveStatus({ state: 'review', interval: 21 }),
    ];

    // migrateEntry 三种映射
    const mLearn = S.migrateEntry({ word: 'a', status: 'learning' }, now);
    const mFam = S.migrateEntry({ word: 'b', status: 'familiar' }, now);
    const mMast = S.migrateEntry({ word: 'c', status: 'mastered' }, now);
    const existingSrs = { state: 'review', interval: 7, ease: 2.4, reps: 2, lapses: 0, step: 0, due: now + 999, lastReview: now };
    const mKeep = S.migrateEntry({ word: 'd', status: 'learning', srs: existingSrs }, now);

    // buildSession: learning 排最前、遵守新词上限减去今日已学
    const list = [
      { word: 'new1', addedAtMs: 100, srs: S.newCard() },
      { word: 'new2', addedAtMs: 200, srs: S.newCard() },
      { word: 'new3', addedAtMs: 300, srs: S.newCard() },
      { word: 'learn1', addedAtMs: 50, srs: { ...S.newCard(), state: 'learning', due: now + 60000 } },
      { word: 'rev1', addedAtMs: 60, srs: { ...S.newCard(), state: 'review', interval: 2, due: now - 1000 } },
    ];
    const logToday = [{ w: 'already_new', t: now - 1000, g: 3, m: 'card', n: 1, r: 0 }];
    const sess = S.buildSession(list, { newPerDay: 2, reviewPerDay: 50, newOrder: 'oldest' }, logToday, now);

    // 跨凌晨 4 点日界线 streak
    const dTodayMorning = new Date(2026, 10, 25, 10, 0, 0).getTime();
    const dEarly2am = new Date(2026, 10, 25, 2, 0, 0).getTime(); // 属于 11/24 学习日
    const dPrevDay = new Date(2026, 10, 23, 18, 0, 0).getTime(); // 11/23 学习日
    const st = S.streak([{ t: dTodayMorning }, { t: dEarly2am }, { t: dPrevDay }], dTodayMorning);

    // spellingVerdict
    const sp = [
      S.spellingVerdict('Apple', 'apple'),
      S.spellingVerdict('aple', 'apple'),
      S.spellingVerdict('cat', 'cot'),
      S.spellingVerdict('xyz', 'apple'),
    ];

    return JSON.stringify({
      c1State: c1.state, c1Delta: c1.due - now,
      c2State: c2.state, c2Interval: c2.interval,
      cEasyState: cEasy.state, cEasyInterval: cEasy.interval,
      revGoodInterval: revGood.interval,
      revAgainState: revAgain.state, revAgainLapses: revAgain.lapses, revAgainEase: revAgain.ease,
      statuses,
      mLearnState: mLearn.state, mFamInterval: mFam.interval, mMastInterval: mMast.interval, mKeepInterval: mKeep.interval,
      sessQueue: sess.queue, sessCounts: sess.counts,
      streak: st,
      sp,
    });
  })()`));

  assert.equal(res.c1State, 'learning');
  assert.equal(res.c1Delta, 10 * 60000);
  assert.equal(res.c2State, 'review');
  assert.equal(res.c2Interval, 1);
  assert.equal(res.cEasyState, 'review');
  assert.equal(res.cEasyInterval, 4);
  assert.equal(res.revGoodInterval, 25);
  assert.equal(res.revAgainState, 'relearning');
  assert.equal(res.revAgainLapses, 1);
  assert.equal(res.revAgainEase, 2.3);
  assert.deepEqual(res.statuses, ['learning', 'learning', 'learning', 'familiar', 'mastered']);
  assert.equal(res.mLearnState, 'new');
  assert.equal(res.mFamInterval, 3);
  assert.equal(res.mMastInterval, 21);
  assert.equal(res.mKeepInterval, 7);
  assert.equal(res.sessQueue[0], 'learn1');
  assert.deepEqual(res.sessCounts, { learning: 1, review: 1, new: 1 });
  assert.deepEqual(res.sessQueue, ['learn1', 'rev1', 'new1']);
  assert.equal(res.streak, 3);
  assert.deepEqual(res.sp, ['exact', 'close', 'wrong', 'wrong']);
});

test('BookEngine parses TXT chapters/hyphenation, splits untitled chunks, paginates safely and reads stored+deflated ZIP', async () => {
  const zlib = require('node:zlib');
  function buildZip(files) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const f of files) {
      const nameBuf = Buffer.from(f.name, 'utf8');
      const dataBuf = Buffer.from(f.data);
      const compBuf = f.deflate ? zlib.deflateRawSync(dataBuf) : dataBuf;
      const method = f.deflate ? 8 : 0;
      const local = Buffer.alloc(30 + nameBuf.length);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(method, 8);
      local.writeUInt32LE(compBuf.length, 18);
      local.writeUInt32LE(dataBuf.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      nameBuf.copy(local, 30);
      locals.push(local, compBuf);

      const central = Buffer.alloc(46 + nameBuf.length);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt16LE(method, 10);
      central.writeUInt32LE(compBuf.length, 20);
      central.writeUInt32LE(dataBuf.length, 24);
      central.writeUInt16LE(nameBuf.length, 28);
      central.writeUInt32LE(offset, 42);
      nameBuf.copy(central, 46);
      centrals.push(central);
      offset += local.length + compBuf.length;
    }
    const cdBuf = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cdBuf, eocd]);
  }

  const zipBuf = buildZip([
    { name: 'mimetype', data: 'application/epub+zip', deflate: false },
    { name: 'OEBPS/ch1.txt', data: 'Hello deflated epub chapter!', deflate: true },
  ]);

  const run = projectContext({ DecompressionStream, TextDecoder, TextEncoder }, ['srs-engine', 'book-engine']);
  const syncRes = JSON.parse(run(`(() => {
    const B = window.BookEngine;
    const sample = [
      'Chapter 1 The Beginning',
      '',
      'It was a bright cold day in hy-',
      'phenated April and the clocks',
      'were striking thirteen.',
      '',
      'CHAPTER II',
      '',
      'Winston went back to his flat.',
    ].join('\\n');
    const parsed = B.parseTxtBook(sample, '1984.txt');

    const untitledLines = Array.from({ length: 85 }, (_, i) => 'Paragraph line ' + (i + 1) + '.').join('\\n');
    const untitled = B.parseTxtBook(untitledLines, 'notes.txt');

    const paras = ['Short para.', 'A'.repeat(500), 'Tail one.', 'Tail two.'];
    const pages = B.paginateChapter(paras, 220);

    const starters = B.STARTER_BOOKS.map((book) => ({
      id: book.id,
      title: book.title,
      author: book.author,
      chapterCount: book.chapters.length,
      wordCount: book.wordCount,
      firstPageCount: B.paginateChapter(book.chapters[0].paragraphs, 1600).length,
    }));

    return JSON.stringify({
      title: parsed.title,
      chTitles: parsed.chapters.map((c) => c.title),
      ch1Para0: parsed.chapters[0].paragraphs[0],
      untitledTitles: untitled.chapters.map((c) => c.title),
      untitledCounts: untitled.chapters.map((c) => c.paragraphs.length),
      pages,
      starters,
    });
  })()`));

  assert.equal(syncRes.title, '1984');
  assert.deepEqual(syncRes.chTitles, ['Chapter 1 The Beginning', 'CHAPTER II']);
  assert.equal(syncRes.ch1Para0, 'It was a bright cold day in hyphenated April and the clocks were striking thirteen.');
  assert.deepEqual(syncRes.untitledTitles, ['第 1 部分', '第 2 部分', '第 3 部分']);
  assert.deepEqual(syncRes.untitledCounts, [40, 40, 5]);
  assert.deepEqual(syncRes.pages, [
    { start: 0, end: 1 },
    { start: 1, end: 2 },
    { start: 2, end: 4 },
  ]);
  assert.equal(syncRes.starters.length, 4);
  const novella = syncRes.starters.find((s) => s.id === 'starter-fog-harbor');
  assert.ok(novella, 'starter-fog-harbor novella must be present');
  assert.equal(novella.chapterCount, 6);
  assert.ok(novella.wordCount >= 2200, 'novella wordCount must be >= 2200, got ' + novella.wordCount);
  for (const s of syncRes.starters) {
    assert.ok(s.title && s.author, 'starter book must have title and author');
    assert.ok(s.chapterCount >= 2, 'starter book must have at least 2 chapters');
    assert.ok(s.wordCount > 150, 'starter book wordCount must exceed 150');
    assert.ok(s.firstPageCount >= 1, 'starter book first chapter must paginate');
  }

  const zipOut = await run(`(async () => {
    const buf = new Uint8Array(${JSON.stringify([...zipBuf])}).buffer;
    const entries = window.BookEngine.readZipEntries(buf);
    const mime = window.BookEngine.decodeText(await entries.get('mimetype').read());
    const text = window.BookEngine.decodeText(await entries.get('OEBPS/ch1.txt').read());
    return JSON.stringify({ mime, text });
  })()`);
  assert.deepEqual(JSON.parse(zipOut), {
    mime: 'application/epub+zip',
    text: 'Hello deflated epub chapter!',
  });
});

test('SrsEngine cleans dict text, analyzes morphemes, finds related words and computes weekActivity/longestStreak', () => {
  const run = projectContext({ DecompressionStream, TextDecoder, TextEncoder }, ['srs-engine', 'book-engine']);
  const res = JSON.parse(run(`(() => {
    const S = window.SrsEngine;
    const cleaned = S.cleanDictText('(adj.) 普通的\\uE172；一般的  ');
    const m1 = S.analyzeMorphemes('unpredictable');
    const m2 = S.analyzeMorphemes('transportation');

    const miniDict = {
      transport: { pos: 'v', meaning: '(v) 运输' },
      transportation: { pos: 'n', meaning: '(n) 交通运输' },
      transporter: { pos: 'n', meaning: '(n) 运输机' },
      adapt: { pos: 'v', meaning: '(v) 适应' },
      adopt: { pos: 'v', meaning: '(v) 收养；采用' },
      adept: { pos: 'adj', meaning: '(adj) 熟练的' },
      banana: { pos: 'n', meaning: '(n) 香蕉' },
    };
    const relTrans = S.findRelatedWords('transport', miniDict);
    const relAdapt = S.findRelatedWords('adapt', miniDict);

    // 2026-11-25 周三 10:00
    const wed = new Date(2026, 10, 25, 10, 0, 0).getTime();
    const mon = new Date(2026, 10, 23, 9, 0, 0).getTime();
    const tue = new Date(2026, 10, 24, 9, 0, 0).getTime();
    const old1 = new Date(2026, 10, 10, 9, 0, 0).getTime();
    const old2 = new Date(2026, 10, 11, 9, 0, 0).getTime();
    const old3 = new Date(2026, 10, 12, 9, 0, 0).getTime();
    const old4 = new Date(2026, 10, 13, 9, 0, 0).getTime();
    const log = [{ t: old1 }, { t: old2 }, { t: old3 }, { t: old4 }, { t: mon }, { t: tue }, { t: wed }];

    return JSON.stringify({
      cleaned,
      m1,
      m2,
      relTransDerivs: relTrans.derivatives.map((x) => x.word),
      relAdaptConf: relAdapt.confusables.map((x) => x.word),
      week: S.weekActivity(log, wed),
      bestStreak: S.longestStreak(log),
    });
  })()`));

  assert.equal(res.cleaned, '(adj.) 普通的；一般的');
  assert.equal(res.m1.prefix.text, 'un-');
  assert.equal(res.m1.stem, 'predict');
  assert.equal(res.m1.suffix.text, '-able');
  assert.equal(res.m2.prefix.text, 'trans-');
  assert.equal(res.m2.stem, 'port');
  assert.equal(res.m2.suffix.text, '-ation');
  assert.ok(res.relTransDerivs.includes('transportation') && res.relTransDerivs.includes('transporter'));
  assert.ok(res.relAdaptConf.includes('adopt') && res.relAdaptConf.includes('adept'));
  assert.ok(!res.relAdaptConf.includes('banana'));
  assert.equal(res.week.length, 7);
  assert.deepEqual(res.week.map((d) => d.label), ['一', '二', '三', '四', '五', '六', '日']);
  assert.equal(res.week[2].isToday, true);
  assert.equal(res.week[0].active, true);
  assert.equal(res.week[3].active, false);
  assert.equal(res.bestStreak, 4);
});

test('Offline wordbooks catalog, etymology roots DB, WordbookEngine, new quizzes and CoachSkills work end-to-end', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const assetsRoot = path.resolve(__dirname, '../assets/www/assets');

  // 1. Validate etymology-roots.json & catalog + core exam wordbooks
  const etymology = JSON.parse(fs.readFileSync(path.join(assetsRoot, 'etymology-roots.json'), 'utf8'));
  assert.ok(Array.isArray(etymology.roots) && etymology.roots.length >= 260, 'Expected >= 260 roots');
  assert.ok(Array.isArray(etymology.prefixes) && etymology.prefixes.length >= 70, 'Expected >= 70 prefixes');
  assert.ok(Array.isArray(etymology.suffixes) && etymology.suffixes.length >= 70, 'Expected >= 70 suffixes');

  const catalog = JSON.parse(fs.readFileSync(path.join(assetsRoot, 'wordbooks/catalog.json'), 'utf8'));
  assert.ok(Array.isArray(catalog.books) && catalog.books.length >= 5, 'Expected >= 5 wordbooks');
  for (const b of catalog.books) {
    const rows = JSON.parse(fs.readFileSync(path.join(assetsRoot, 'wordbooks', b.file), 'utf8'));
    assert.ok(rows.length >= 3000, `${b.id} must have >= 3000 entries, got ${rows.length}`);
    assert.ok(!/[\uE000-\uF8FF]/.test(JSON.stringify(rows.slice(0, 20))), `${b.id} must not contain private-use chars`);
  }

  // 2. Test deep etymology breakdown, quiz cloze/match, WordbookEngine, and CoachSkills
  const run = projectContext({}, ['srs-engine', 'wordbook-engine', 'coach-skills']);
  const out = JSON.parse(run(`(() => {
    const S = window.SrsEngine;
    const W = window.WordbookEngine;
    const C = window.CoachSkills;
    S.setEtymologyDb(${JSON.stringify(etymology)});

    const persp = S.analyzeMorphemes('perspective');
    const inspect = S.analyzeMorphemes('inspect');

    const legacyEntry = { word: 'resilient', meaning: '有弹性的', sentence: 'Humans are remarkably resilient creatures.' };
    const kaoyanEntry = { word: 'ubiquitous', meaning: '无所不在的', wordbooks: ['kaoyan'] };
    const merged = W.mergeEntriesIntoVocab([legacyEntry], [
      { word: 'resilient', meaning: '有弹性的' },
      { word: 'ephemeral', meaning: '短暂的' },
    ], 'cet6');

    const pool = [
      { word: 'resilient', meaning: '有弹性的', sentence: 'Humans are remarkably resilient creatures.' },
      { word: 'ephemeral', meaning: '短暂的', sentence: 'Fame is often ephemeral.' },
      { word: 'lucid', meaning: '清晰的' },
      { word: 'candid', meaning: '坦率的' },
      { word: 'pragmatic', meaning: '务实的' },
    ];
    const cloze = S.makeClozeQuestion(pool[0], pool, {});
    const pairs = S.makeMatchPairs(pool, 5);

    const sMind = C.detectSkillsForPrompt('最近有点焦虑内耗睡不着', '');
    const sRead = C.detectSkillsForPrompt('聊聊我刚读的 Fog Harbor 第一章', '');
    const sCog = C.detectSkillsForPrompt('请用第一性原理分析这个问题', '');
    const isExamHijack = isCoachPracticeQuestion('聊聊我书架里最近看的小说和文章');

    const falsePositives = ['bacterium', 'bathroom', 'batch', 'bat', 'sister', 'water', 'letter'].map((w) => {
      const m = S.analyzeMorphemes(w);
      return { word: w, prefix: m.prefix, root: m.root, suffix: m.suffix };
    });
    const agitate = S.analyzeMorphemes('agitate');
    const combat = S.analyzeMorphemes('combat');
    const transportation = S.analyzeMorphemes('transportation');

    return JSON.stringify({
      perspRoot: persp.root?.text || null,
      perspFamilyLen: persp.family?.length || 0,
      inspectRoot: inspect.root?.text || null,
      falsePositives,
      agitate: { prefix: agitate.prefix, root: agitate.root?.text || null },
      combat: { prefix: combat.prefix?.text || null, root: combat.root?.text || null },
      transportation: {
        prefix: transportation.prefix?.text || null,
        root: transportation.root?.text || null,
        suffix: transportation.suffix?.text || null,
      },
      legacyBooks: W.normalizeEntryWordbooks(legacyEntry),
      matchKaoyan: W.matchEntryInDeck(kaoyanEntry, 'book:kaoyan'),
      matchReadingFalse: W.matchEntryInDeck(kaoyanEntry, 'reading-notes'),
      mergedAdded: merged.addedCount,
      mergedTagged: merged.taggedCount,
      resilientBooksAfterMerge: merged.nextList.find((x) => x.word === 'resilient').wordbooks,
      clozeValid: Boolean(cloze && cloze.sentence.includes('________') && cloze.options.length === 4),
      pairsCount: pairs?.pairs?.length || 0,
      mindSkill: sMind[0]?.id,
      readSkill: sRead[0]?.id,
      cogSkill: sCog[0]?.id,
      isExamHijack,
    });
  })()`));

  assert.ok(['spect', 'spec', 'spic'].includes(out.perspRoot), 'perspective must match spect root');
  assert.ok(out.perspFamilyLen >= 3, 'perspective must expose family words');
  assert.ok(['spect', 'spec', 'spic'].includes(out.inspectRoot), 'inspect must match spect root');
  for (const fp of out.falsePositives) {
    assert.equal(fp.root, null, `${fp.word} must not false-match root`);
    assert.equal(fp.prefix, null, `${fp.word} must not false-match prefix`);
    assert.equal(fp.suffix, null, `${fp.word} must not false-match suffix`);
  }
  assert.equal(out.agitate.root, 'ag');
  assert.equal(out.agitate.prefix, null);
  assert.equal(out.combat.prefix, 'com-');
  assert.equal(out.combat.root, 'bat');
  assert.equal(out.transportation.prefix, 'trans-');
  assert.equal(out.transportation.root, 'port');
  assert.equal(out.transportation.suffix, '-ation');
  assert.deepEqual(out.legacyBooks, ['reading-notes']);
  assert.equal(out.matchKaoyan, true);
  assert.equal(out.matchReadingFalse, false);
  assert.equal(out.mergedAdded, 1);
  assert.equal(out.mergedTagged, 1);
  assert.deepEqual(out.resilientBooksAfterMerge, ['reading-notes', 'cet6']);
  assert.equal(out.clozeValid, true);
  assert.equal(out.pairsCount, 5);
  assert.equal(out.mindSkill, 'mind-companion');
  assert.equal(out.readSkill, 'reading-seminar');
  assert.equal(out.cogSkill, 'cognitive-explorer');
  assert.equal(out.isExamHijack, false);
});

test('buildMnemonicPrompt builds concise JSON prompts and cloudAiMnemonic falls back on 404 or 403', async () => {
  const requests = [];
  let mnemonicStatus = 404;
  const evaluate = projectContext({
    window: { AndroidApp: { getDeviceId: () => 'test-device', sessionToken: () => 'test-session' } },
    fetch: async (url, init) => {
      const req = JSON.parse(init.body);
      requests.push(req);
      if (req.endpoint === '/api/ai/mnemonic') {
        return Response.json({ error: mnemonicStatus === 403 ? '不允许访问该云端接口' : 'Not Found' }, { status: mnemonicStatus });
      }
      return Response.json({
        reply: JSON.stringify({
          mode: 'boost',
          angle: '熟词语感',
          prototype: '相比日常的 fit/hold（装得下），accommodate 带有主动腾出空间去贴合对方需求的意味。',
          bridge: '≈ adapt（适应）, hold（容纳） | accommodate to（顺应）',
          sceneEn: 'Our small mountain inn can accommodate up to twelve guests comfortably.',
          sceneZh: '我们这家山间小客栈足够舒舒服服地住下十二位客人。',
        }),
      });
    },
  }, ['cloud-client']);

  const stdPrompt = evaluate(`window.buildMnemonicPrompt({
    word: 'agitate',
    phonetic: '/ˈædʒɪteɪt/',
    meaning: 'v. 使焦虑；鼓动',
    morphHint: 'ag(做/驱动)',
    mode: 'standard',
  })`);
  const boostPrompt = evaluate(`window.buildMnemonicPrompt({
    word: 'accommodate',
    phonetic: '/əˈkɒmədeɪt/',
    meaning: 'v. 容纳；适应',
    mode: 'boost',
    angle: 'nuance',
    prevNote: 'com(共同) + mod(尺度)',
  })`);

  assert.ok(stdPrompt.system.includes('"hook"') && stdPrompt.system.includes('"collocation"') && stdPrompt.system.includes('"link"'));
  assert.ok(stdPrompt.user.includes('agitate') && stdPrompt.user.includes('ag(做/驱动)'));
  assert.ok(boostPrompt.system.includes('"prototype"') && boostPrompt.system.includes('"bridge"') && boostPrompt.system.includes('"sceneEn"') && boostPrompt.system.includes('"sceneZh"'));
  assert.ok(boostPrompt.system.includes('严禁自我矛盾') && boostPrompt.system.includes('绝不允许把 character 拆成 car+act+er'));
  assert.ok(!boostPrompt.user.includes('旧速记已失效'));
  assert.ok(boostPrompt.user.includes('熟词语感') && boostPrompt.user.includes('此前已生成过互补内容'));

  const reply = await evaluate(`window.cloudAiMnemonic({
    word: 'accommodate',
    meaning: 'v. 容纳；适应',
    mode: 'boost',
    angle: 'nuance',
    prevNote: '互补内容',
  })`);
  const parsed = JSON.parse(reply);
  assert.equal(parsed.mode, 'boost');
  assert.equal(requests[0].endpoint, '/api/ai/mnemonic');
  assert.equal(requests[1].endpoint, '/api/ai/coach');
  assert.equal(requests[1].payload.mode, 'mnemonic');
  assert.equal(JSON.parse(requests[1].payload.context).angle, 'nuance');

  mnemonicStatus = 403;
  const reply403 = await evaluate(`window.cloudAiMnemonic({ word: 'agitate', meaning: 'v. 焦虑', mode: 'standard' })`);
  assert.equal(JSON.parse(reply403).mode, 'boost');
  assert.equal(requests[3].endpoint, '/api/ai/coach');
});

test('legacy chats survive a second startup and stay in the main state if migration cannot be saved', () => {
  const main = 'sparkread_cet6_app_v2';
  const chat = 'sparkread_chat_sessions_v1';
  const oldState = JSON.stringify({ answers: { q1: 'A' }, chatMessages: [{ id: 'old', role: 'user', text: 'saved question' }] });
  const native = new Map([[main, oldState]]);
  const backup = new Map();
  let full = false;
  const start = () => projectContext({
    document: { getElementById: () => ({}) }, ReactDOM: { createRoot: () => ({ render() {} }) },
    // The application entry point is loaded, but this test only exercises its storage functions.
    React: { memo: (fn) => fn, createElement() {} },
    window: { dispatchEvent() {}, AndroidApp: {
      loadKv: (k) => native.get(k) || '',
      saveKv: (k, v) => { if (full) return false; native.set(k, v); return true; }
    } },
    Event,
    localStorage: { getItem: (k) => backup.get(k), removeItem: (k) => backup.delete(k),
      setItem: (k, v) => { if (full) throw Error('full'); backup.set(k, v); } }
  }, ['app']);
  const first = start();
  const cleaned = first('loadSavedState()');
  assert.deepEqual(Object.keys(cleaned), ['answers']);
  assert.equal(JSON.parse(native.get(chat))[0].messages[0].id, 'old');
  first('writeKvRaw(STORAGE_KEY,' + JSON.stringify(JSON.stringify(cleaned)) + ')');
  assert.equal(start()('loadJsonKey(CHAT_STORAGE_KEY, [])[0].messages[0].text'), 'saved question');
  native.set(main, oldState);
  native.delete(chat);
  full = true;
  assert.equal(start()('loadSavedState().chatMessages[0].id'), 'old');
});

test('a native write rejection followed by an undo restores the last choice on restart', () => {
  const backup = new Map();
  let reject = true;
  const run = projectContext({
    document: { getElementById: () => ({}) }, ReactDOM: { createRoot: () => ({ render() {} }) },
    React: { memo: (fn) => fn, createElement() {} },
    window: { AndroidApp: { loadKv: () => 'A', saveKv: () => !reject } },
    localStorage: { getItem: (k) => backup.get(k), setItem: (k, v) => backup.set(k, v), removeItem: (k) => backup.delete(k) }
  }, ['app']);
  assert.equal(run("readKvRaw('q')"), 'A');
  assert.equal(run("writeKvRaw('q', 'B')"), true);
  assert.equal(backup.get('q'), 'B');
  reject = false;
  assert.equal(run("writeKvRaw('q', 'A')"), true);
  assert.equal(backup.has('q'), false);
  assert.equal(run("readKvRaw('q')"), 'A');
});
