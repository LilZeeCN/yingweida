const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function listeningPage() {
  const ctx = vm.createContext({
    React: { ...React, useLayoutEffect: React.useEffect },
    document: { documentElement: { hasAttribute: (name) => name === 'data-ywd-preview' } },
    window: { useInkSurface: () => ({ renderTokens: (key) => key }) },
    formatTimeSec: (time) => `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`,
    GestureHelp: () => null,
  });
  for (const name of ['icons', 'practice-canvas', 'components-exam']) {
    const filename = join(__dirname, '..', 'web-src', name + '.jsx');
    const { code } = transformSync(readFileSync(filename, 'utf8'), { loader: 'jsx' });
    vm.runInContext(code, ctx, { filename });
  }
  return (deviceMode, stage, enabled, canShowTranscript = true, overrides = {}) => renderToStaticMarkup(
    React.createElement(ctx.window.PracticeWorkspace, {
      section: { id: 'section', sentences: [{ id: 's1', en: 'Hello' }], questions: [
        { id: 'q1', number: 1, options: { A: 'Hello' }, answer: 'A' },
      ] },
      deviceMode, stage, canShowTranscript, savedReasonIds: [], reasonDrafts: {}, answers: {},
      canvasSettings: { enabled, zooms: {}, strokes: {}, tool: 'browse' },
      ...overrides,
    }),
  );
}

test('listening keeps pen tools available on each layout and mounts the original stroke anchors', () => {
  const render = listeningPage();
  const tablet = render('tablet', 'exam', true);
  const questions = render('phone', 'exam', true);
  const transcript = render('phone', 'intensive', true);
  for (const html of [tablet, questions, transcript]) {
    assert.equal(html.match(/aria-label="练习画布"/g)?.length, 1);
    assert.match(html, /aria-label="手写"/);
    assert.match(html, /aria-label="橡皮"/);
  }
  for (const html of [tablet, questions]) {
    assert.match(html, /data-canvas-surface="questions"/);
    assert.match(html, /data-canvas-anchor="q:q1"/);
    assert.match(html, /data-canvas-anchor="opt_q1_A"/);
    assert.match(html, /data-reading-mark-layer="opt_q1_A"/);
  }
  for (const html of [tablet, transcript]) {
    assert.match(html, /data-canvas-surface="transcript"/);
    assert.match(html, /data-canvas-anchor="sentence:s1"/);
  }
  assert.doesNotMatch(render('tablet', 'exam', true, false), /data-canvas-surface="transcript"/);
  assert.doesNotMatch(render('tablet', 'exam', false), /aria-label="练习画布"|data-canvas-surface=/);
});

test('听力从盲听切换到精听时沿用片段时间；复盘显示题号正误', () => {
  const render = listeningPage();
  const section = {
    id: 'clip', label: 'Conversation', audioUrl: 'paper.m4a', clipStart: 460, clipEnd: 631,
    sentences: [{ id: 's1', start: 490, end: 495, en: 'Hello' }],
    questions: [1, 2].map((number) => ({ id: `q${number}`, number, options: { A: 'Hello', B: 'Hi' }, answer: 'A' })),
  };
  const props = { section, playbackRate: 1.15, currentTime: 490, duration: 1100, answers: { q1: 'B', q2: 'A' } };
  const blind = render('tablet', 'exam', true, false, props);
  assert.match(blind, /data-expanded="true"/);
  assert.match(blind, /data-compact="false"/);
  assert.match(blind, /aria-label="第 1 题，已答"/);
  assert.doesNotMatch(blind, /transcript-feed|单句循环|第 1 题，错误/);
  const review = render('tablet', 'intensive', true, true, { ...props, submitted: true, isGateCleared: true });
  assert.match(review, /data-expanded="false"/);
  assert.match(review, /data-compact="true"/);
  assert.match(review, /aria-label="跳到 0:30，第 1 句/);
  assert.match(review, /class="t-mask"/);
  assert.doesNotMatch(review, /tr_s1/);
  assert.match(review, /aria-label="单句循环"/);
  assert.match(review, /data-testid="transcript-feed"/);
  assert.match(review, /aria-label="第 1 题，错误"/);
  assert.match(review, /aria-label="第 2 题，正确"/);
  for (const html of [blind, review]) {
    assert.match(html, /aria-valuemax="171"/);
    assert.match(html, /aria-valuenow="30"/);
    assert.match(html, /aria-label="播放速度 1.15 倍"/);
  }
  const missing = render('tablet', 'exam', true, false, { onSupplement() {} });
  assert.match(missing, /补传听力音频/);
  assert.doesNotMatch(missing, /aria-label="播放听力"/);
});

test('touch tablets cannot light an answer through sticky hover and mouse hover still has a visual cue', () => {
  const css = readFileSync(join(__dirname, '../assets/www/ink-pages.css'), 'utf8');
  // esbuild writes the closing brace of each top-level rule at column zero.
  const rules = transformSync(css, { loader: 'css' }).code.split(/^}/m);
  const hoverRules = rules.filter(rule => /\.opt\b[^{}]*:hover[^{}]*\{/.test(rule));
  assert.ok(hoverRules.length, 'answer rows should still respond to a hovering mouse');
  for (const rule of hoverRules) {
    assert.match(rule.trim(), /^@media \(hover: hover\) and \(pointer: fine\) \{/, 'use primary input capabilities even when a stylus supports hover');
  }
  assert.ok(hoverRules.some(rule => /:hover\s*\{[^}]*\b(?:background|border-color|box-shadow):/.test(rule)));
});

test('clearing practice marks removes only that section and repeated empty erases preserve state', () => {
  const filename = join(__dirname, '..', 'web-src', 'app.jsx');
  const { code } = transformSync(readFileSync(filename, 'utf8'), { loader: 'jsx' });
  const update = vm.runInNewContext(code + '\nupdatePracticeSectionMarks', {
    React, ReactDOM: { createRoot: () => ({ render() {} }) }, document: { getElementById() {} },
  }, { filename });
  const other = { p0: { 0: { style: 'highlight', color: 'amber', ranges: [[0, 3]] } } };
  const original = { other };
  const key = '2026-06-set1::conv1';
  assert.equal(update(original, key, {}), original);
  assert.equal(update(original, key, (current) => current), original);
  const section = { opt_q1_A: { 1: { style: 'underline', color: 'black' } } };
  const marked = update(original, key, section);
  assert.equal(marked[key], section);
  assert.equal(update(marked, key, (current) => current), marked);
  for (const state of [marked, { ...original, [key]: {} }]) {
    const cleared = update(state, key, () => ({}));
    assert.deepEqual(Object.keys(cleared), ['other']);
    assert.equal(cleared.other, other);
    assert.equal(update(cleared, key, {}), cleared);
    assert.ok(Object.hasOwn(state, key));
  }
});
