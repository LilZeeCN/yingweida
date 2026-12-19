const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

function studyContext() {
  const context = vm.createContext({ window: {} });
  for (const name of ['beta-demo-data', 'reading-hygiene', 'reading-notes', 'coach-engine']) {
    const path = join(__dirname, '..', 'web-src', name + '.jsx');
    vm.runInContext(readFileSync(path, 'utf8'), context, { filename: name });
  }
  return context;
}

test('内置阅读的证据句逐字定位到可见原文，阅读选择题逐项辨析', () => {
  const ctx = studyContext();
  const { ReadingTextHygiene, BETA_READING_PAPERS, YWD_READING_NOTES } = ctx.window;
  const original = ReadingTextHygiene.sanitizePapers(BETA_READING_PAPERS);
  const papers = ctx.tabletReadingPapers(original);
  const corrections = {};
  let choices = 0;
  const ids = new Set();
  for (const [pi, paper] of papers.entries()) {
    for (const [si, section] of paper.sections.entries()) {
      const source = original[pi].sections[si];
      assert.equal(section.paragraphs, source.paragraphs);
      for (const [qi, q] of section.questions.entries()) {
        ids.add(q.id);
        const note = YWD_READING_NOTES[q.id];
        assert.equal(note.answer, source.questions[qi].answer, q.id);
        assert.equal(q.officialAnalysis, note.why, q.id);
        assert.ok(q.officialAnalysis.length > 35 && q.evidenceQuote.length > 5, q.id);
        const matches = section.paragraphs.filter((p) => (p.text || p).includes(q.evidenceQuote));
        assert.equal(matches.length, 1, q.id);
        const para = matches[0];
        assert.equal(q.evidencePara, para.label || section.paragraphs.indexOf(para) + 1, q.id);
        if (!para.label) assert.ok(!ReadingTextHygiene.isHiddenParagraph(para), q.id);
        if (q.answer !== source.questions[qi].answer) {
          corrections[q.id] = q.answer;
          assert.equal(para.label, q.answer);
        }
        if (section.type !== 'reading_choice') continue;
        choices++;
        for (const option of q.options) {
          if (option.key !== q.answer) assert.ok(q.distractors[option.key]?.length > 5, q.id);
        }
      }
    }
  }
  assert.equal(ids.size, 315);
  assert.equal(choices, 120);
  assert.deepEqual(corrections, {
    '2026-06-set1-q42': 'L', '2026-06-set2-q41': 'L',
    '2025-12-set1-q38': 'D', '2025-12-set1-q39': 'L',
    '2025-12-set1-q42': 'M', '2025-12-set1-q44': 'O',
  });
});

test('补录只认同版英文已交卷记录，兼容独立 selectionRevision，反复装入不覆盖笔记和掌握状态', () => {
  const ctx = studyContext();
  const questions = [{ id: 'a', number: 46, answer: 'A' }, { id: 'b', number: 47, answer: 'B' }];
  const section = { id: 'reading', practiceRevision: 'r2', selectionRevision: 'r1', questions };
  const paper = { id: 'test', sections: [section] };
  const key = ctx.coachSectionKey(paper, section);
  const answers = { [ctx.coachSelectionKey(paper, section, 'a', 'en')]: 'B' };
  const attempt = { key, at: 1, results: [{ id: 'a', selected: 'A' }, { id: 'b', selected: 'D' }] };
  const recover = (previous, attempts, submitted) => ctx.recoverMistakes(previous, { reading: [paper] }, attempts, answers, { [key]: submitted });
  assert.equal(recover([], [{ ...attempt, language: 'zh' }, { ...attempt, key: 'test::reading' }], false).length, 0);
  const first = recover([], [attempt, attempt], true);
  assert.equal(first.length, 2);
  assert.equal(first.find((m) => m.qNumber === 46).chosen, 'B');
  const note = ctx.coachMistake(paper, section, 'reading', questions[0], 'B', 2, '忽略转折');
  const edited = ctx.mergeMistakes(first, [note], 'note');
  assert.equal(edited.length, 2);
  edited[0].masteredAt = 123;
  assert.equal(recover(edited, [attempt], true), edited);
  assert.equal(edited[0].masteredAt, 123);
  const retry = ctx.collectMistakes(paper, section, 'reading', { a: 'C', b: 'B' }, 3);
  const repeated = ctx.mergeMistakes(edited, retry, 'submit');
  assert.equal(repeated.length, 2);
  assert.equal(repeated[0].masteredAt, null);
  assert.equal(repeated[0].chosen, 'C');
  assert.equal(repeated[0].userReason, '忽略转折');
});

test('听力错题复用原声句编号与起止时间，未答和正确项不入本', () => {
  const ctx = studyContext();
  const section = {
    id: 'listen', sentences: [{ id: 'S2', start: 2, end: 8, en: 'Example.' }],
    questions: [1, 2, 3].map((number) => ({ number, id: String(number), answer: 'A', evidenceSentenceId: 'S2' })),
  };
  const notes = ctx.collectMistakes({ id: 'p' }, section, 'listening', { 1: 'D', 2: 'A' }, 1);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].evidenceSentenceId, 'S2');
  assert.deepEqual([...notes[0].audioRange], [2, 8]);
});

function renderStudyUI() {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { transformSync } = require('esbuild');
  const ctx = vm.createContext({
    React: { ...React, useLayoutEffect: React.useEffect },
    window: {},
    document: { documentElement: { hasAttribute: (name) => name === 'data-ywd-preview' } },
  });
  for (const name of ['icons', 'coach-engine', 'preview-paper-cabinet', 'components-shell']) {
    const filename = join(__dirname, '..', 'web-src', name + '.jsx');
    vm.runInContext(transformSync(readFileSync(filename, 'utf8'), { loader: 'jsx' }).code, ctx, { filename });
  }
  return (name, props) => renderToStaticMarkup(React.createElement(ctx.window[name], props));
}

test('平板切换到空分类或搜索无结果时保留首页插画，不显示其他分类的续练入口', () => {
  const ui = renderStudyUI();
  const render = (folder, search = '') => ui('PreviewPaperCabinet', {
    deviceMode: 'tablet', libraryState: { current: { folder, search } },
    papers: [], readingPapers: [{ id: 'p', title: '英语六级', examType: 'cet6', sections: [
      { id: 'reading1', label: '阅读一', questions: [{ id: 'q1', number: 46 }, { id: 'q2', number: 47 }] },
    ] }],
    activePaperId: 'p', activeSectionId: 'reading1', submittedSections: {}, answers: { q1: 'A' },
    memories: [], audioPositions: {},
  });
  assert.match(render('f-cet6'), /data-testid="library-resume"/);
  for (const html of [render('f-ielts'), render('f-import'), render(null, 'abcxyz')]) {
    assert.match(html, /class="study-scene"/);
    assert.doesNotMatch(html, /data-testid="library-resume"/);
    assert.equal(html.match(/data-testid="library-pdf-import"/g)?.length, 1);
  }
  assert.match(render('f-ielts'), /<h1>雅思阅读<\/h1>/);
  assert.match(render(null, 'abcxyz'), /清除搜索/);
});


test('首页只留一个展开键，跨页入口都在收起的索引里，沉浸阅读不显示索引', () => {
  const ui = renderStudyUI();
  for (const deviceMode of ['phone', 'tablet']) {
    const props = { isNativeApp: true, deviceMode, theme: 'light', activeTab: 'library' };
    const home = ui('AndroidShell', props);
    assert.equal(home.match(/data-testid="nav-seal"/g)?.length, 1);
    const drawer = home.match(/<aside[^>]*id="study-navigation"[^>]*>[\s\S]*?<\/aside>/)?.[0];
    assert.match(drawer, /aria-hidden="true"/);
    for (const label of ['真题库', '书架', '生词本', '错题本', 'AI 伙伴']) {
      assert.ok(drawer.includes(label));
      assert.ok(!home.replace(drawer, '').includes(label));
    }
    assert.doesNotMatch(ui('AndroidShell', { ...props, activeTab: 'books', hideChrome: true }), /nav-seal|study-navigation/);
  }
});

test('已交卷首页只统计当前题组的待复盘项，保留导入长卷名，手机和平板共用同一工具组', () => {
  const ui = renderStudyUI();
  const title = 'IELTS Band 8 完整原声模考（听力 Q11–Q30 可判分 + S1/S4 精听）';
  const questions = [11, 12, 13].map((number) => ({ id: `q${number}`, number, answer: 'A' }));
  const memory = { paperId: 'p', sectionId: 's', qNumber: 11 };
  for (const deviceMode of ['phone', 'tablet']) {
    const html = ui('PreviewPaperCabinet', {
      deviceMode, readingPapers: [], papers: [{ id: 'p', title, isCustomPack: true, examType: 'ielts',
        sections: [{ id: 's', label: 'Section 2', questions }] }],
      activePaperId: 'p', activeSectionId: 's', submittedSections: { 'p::s': true },
      answers: { q11: 'B', q12: 'C', q13: 'D' }, audioPositions: {},
      memories: [memory, { ...memory, qNumber: 12, masteredAt: 1 }, { ...memory, qNumber: 13, sectionId: 'old' }],
    });
    assert.match(html, /<em>1<\/em> 道错题待复盘/);
    assert.ok(html.includes(`<p>${title}</p>`));
    assert.equal(html.match(/aria-label="试卷工具"/g)?.length, 1);
    assert.equal(html.match(/data-testid="library-pdf-import"/g)?.length, 1);
    assert.match(html, /aria-label="搜索试卷"[^>]*tabindex="-1"/i);
  }
});
