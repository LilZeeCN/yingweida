const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function moduleContext(name, globals = {}) {
  const context = vm.createContext({ window: {}, ...globals });
  const source = fs.readFileSync(path.join(__dirname, '../web-src', name + '.jsx'), 'utf8');
  vm.runInContext(source, context);
  return context;
}

test('CSV answer files support quoted cells, lowercase answers and Chinese commas', () => {
  const ctx = moduleContext('import-agent');
  const answers = ctx.window.PdfImportAgent.parseAnswerText('题号,答案\n"1","b"\n2，C\n3,D\n4,description\n5,E,extra');
  assert.deepEqual(Object.fromEntries(answers), {1: 'B', 2: 'C', 3: 'D'});
});

test('supplemental audio attaches only to its indicated question group', () => {
  const ctx = moduleContext('import-workflow');
  const sections = [1, 5].map((start) => ({
    type: 'listening', questions: [start, start + 3].map((number) => ({ number })),
  }));
  const files = [];
  const attach = (name) => {
    files.push({ key: name, name, audio: { url: name } });
    return ctx.pdfImportAudioAssignments(sections, files);
  };
  assert.equal(attach('track2.mp3'), 0);
  assert.deepEqual(sections.map((s) => s.audio?.url), [undefined, 'track2.mp3']);
  assert.equal(attach('2026-06 Q1–Q4.m4a'), 0);
  assert.deepEqual(sections.map((s) => s.audio?.url), ['2026-06 Q1–Q4.m4a', 'track2.mp3']);
});

test('a date in the filename does not disqualify whole-paper listening audio', () => {
  const ctx = moduleContext('import-workflow');
  const sections = [1, 5].map((number) => ({ type: 'listening', questions: [{ number }] }));
  const file = { key: 'all', name: 'CET6-2026-06.mp3', audio: { url: 'all' } };
  assert.equal(ctx.pdfImportAudioAssignments(sections, [file]), 0);
  assert.ok(sections.every((s) => s.audio?.url === 'all' && s.audio.shared));
});

test('OCR line bounds are in the same units as the PDF page', async () => {
  const ctx = moduleContext('pdf-source');
  vm.runInContext(`
    renderPageCanvas = async () => ({ canvas: {} });
    preprocessCanvas = () => {};
    ocrCanvasPage = async () => [{text:'Q1', x0:500, x1:1250, y:750, height:30, confidence:90}];
  `, ctx);
  const [line] = await ctx.ocrPdfPage({});
  assert.deepEqual([line.x0, line.x1, line.y, line.height], [200, 500, 300, 12]);
});

test('aligned two-column questions retain column order and a single header stays intact', () => {
  const ctx = moduleContext('pdf-source');
  const { buildLines, detectGutter, orderLines } = ctx.window.PdfSource;
  const item = (str, x, y) => ({ str, x, y, width: 110, height: 12 });
  const items = ['one', 'two', 'three', 'four'].flatMap((n, i) =>
    [item('Left question ' + n, 40, 40 + i * 20), item('Right question ' + n, 330, 40 + i * 20)]);
  const lines = buildLines(items, 600);
  const ordered = orderLines(lines, detectGutter(lines, 600));
  assert.equal(ordered.length, 8);
  assert.deepEqual(Array.from(ordered, (line) => line.column), [0, 0, 0, 0, 1, 1, 1, 1]);
  assert.equal(buildLines(items.slice(0, 2), 600).length, 1);
});

test('a short text answer survives local OCR failure and the PDF worker is released', async () => {
  const ctx = moduleContext('pdf-source');
  vm.runInContext(`
    let destroyed = false;
    const page = {
      getViewport: () => ({ width: 600, height: 800 }),
      getTextContent: async () => ({items: [{ str: '1.A', transform: [12,0,0,12,20,600], width: 20 }]}),
    };
    openPdfFile = async () => ({numPages: 1, getPage: async () => page, destroy: async () => { destroyed = true; }});
    ocrPdfPage = async () => { throw Error('OCR not available'); };
  `, ctx);
  const doc = await ctx.readPdfDocument({name:'answers.pdf', size:1500}, {thumbnails:false});
  assert.equal(doc.pages[0].lines[0].text, '1.A');
  assert.match(doc.warnings[0], /OCR/);
  assert.equal(vm.runInContext('destroyed', ctx), true);
});

test('similarly worded questions and options on three pages survive header cleanup', () => {
  const ctx = moduleContext('import-agent');
  const makeLine = (text, y) => ({text, y, x0:20, x1:500, height:12, column:0});
  const pages = [1,2,3].map((number) => ({
    number, height:800, lines:[
      makeLine('Practice copy - page ' + number, 12),
      makeLine(number + '. What does the speaker suggest?', 80),
      makeLine('A. At home.', 110),
    ],
  }));
  const lines = ctx.pdfFlattenDocument({pages}, []);
  assert.equal(lines.length, 6);
  assert.ok(lines.every((line) => !line.text.startsWith('Practice copy')));
});

test('a recording named for a specific passage is not shared with conversations', () => {
  const ctx = moduleContext('import-workflow');
  const sections = ['Conversation 1','Passage 1'].map((label, index) => ({
    type: 'listening', label, questions:[{number:index + 1}],
  }));
  const file = { key:'p1', name:'paper-passage1.mp3', audio:{url:'p1'} };
  assert.equal(ctx.pdfImportAudioAssignments(sections, [file]), 0);
  assert.deepEqual(sections.map((s) => s.audio?.url), [undefined, 'p1']);
});
