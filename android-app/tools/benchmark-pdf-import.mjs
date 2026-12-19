#!/usr/bin/env node
/* 用真实 PDF 跑一遍导入 Agent，输出分节/拆题/答案对齐/校验报告。
 *
 * 用法:
 *   node tools/benchmark-pdf-import.mjs /path/to/paper.pdf
 *   node tools/benchmark-pdf-import.mjs /path/to/paper.pdf --json /tmp/draft.json
 *
 * 抽取、行重建、分节、拆题、答案对齐、Pack 校验都与 App 内运行时同源。
 * 不做 OCR：没有文字层的页面会以空行进入报告，便于先打磨文字版试卷。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';

const require = createRequire(import.meta.url);
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
const React = require('react');
const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_SRC = join(HERE, '..', 'web-src');
const ASSETS = join(HERE, '..', 'assets', 'www');

function makeContext(scripts) {
  class FileXmlHttpRequest {
    open(method, url) { this._url = String(url || ''); }
    send() {
      try {
        this.responseText = readFileSync(join(ASSETS, this._url), 'utf8');
        this.status = 200;
      } catch {
        this.responseText = '';
        this.status = 404;
      }
    }
  }
  const ctx = vm.createContext({
    window: {}, React, URL, Response, Blob, AbortController,
    setTimeout, clearTimeout, XMLHttpRequest: FileXmlHttpRequest, console,
  });
  for (const name of scripts) {
    const code = transformSync(readFileSync(join(WEB_SRC, name + '.jsx'), 'utf8'), {
      loader: 'jsx', target: 'es2020',
    }).code;
    vm.runInContext(code, ctx, { filename: name, displayErrors: false });
  }
  return ctx;
}

function textItems(content, viewport) {
  return content.items
    .filter((item) => item && typeof item.str === 'string' && item.str.trim())
    .map((item) => {
      const transform = item.transform || [];
      const height = Math.abs(Number(transform[3]) || Number(item.height) || 10) || 10;
      return {
        str: item.str,
        x: Number(transform[4]) || 0,
        y: viewport.height - (Number(transform[5]) || 0),
        width: Math.max(0, Number(item.width) || 0),
        height,
      };
    });
}

async function readPdf(path) {
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(readFileSync(path)),
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
  const pdfCtx = makeContext(['pdf-source']);
  const pages = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = textItems(content, viewport);
    const lines = pdfCtx.window.PdfSource.buildLines(items, viewport.width);
    pages.push({
      index: number - 1, number,
      width: viewport.width, height: viewport.height,
      mode: items.length ? 'text' : 'empty',
      lines, blocks: [],
    });
  }
  return {
    id: 'benchmark',
    name: path.split('/').pop(),
    size: 0,
    pageCount: pages.length,
    pages,
    warnings: [],
  };
}

const input = process.argv[2];
if (!input) {
  console.error('用法: node tools/benchmark-pdf-import.mjs <file.pdf> [--json out.json]');
  process.exit(1);
}
const doc = await readPdf(resolve(input));
const ctx = makeContext(['pack-engine', 'import-agent']);
if (process.argv.includes('--debug')) {
  const trace = [];
  const internals = ctx.window.PdfImportAgent._internals;
  const lines = internals.flattenDocument(doc, trace);
  const segmented = internals.segmentDocument(lines, 'gaokao', trace);
  console.error(JSON.stringify({
    trace,
    sections: segmented.sections.map((section) => ({
      type: section.type, label: section.label, lines: section.lines.length,
      first: section.lines.slice(0, 4).map((line) => line.text), all: section.lines.map((line) => line.text),
    })),
  }, null, 2));
  console.error(JSON.stringify(lines.map((line, index) => ({ index, text: line.text.slice(0, 90), head: ctx.window.PdfImportAgent.detectHeading(line.text) })).filter((row) => row.head), null, 2));
  for (const section of segmented.sections.filter((row) => row.type === 'reading_choice')) {
    const parsed = internals.parseChoiceSection(section, 'gaokao');
    console.error('CHOICE', section.label, parsed.length, parsed.map((row) => row.questions.length));
  }
}
const draft = ctx.window.PdfImportAgent.analyze(doc, {});
const compiled = ctx.window.PdfImportAgent.compile(draft);
const summary = {
  meta: draft.meta,
  stats: draft.stats,
  missingAnswers: draft.missingAnswers,
  sections: draft.sections.map((section) => ({
    type: section.type,
    subtype: section.subtype || '',
    label: section.label,
    confidence: section.confidence,
    questions: section.questions.length,
    numbers: section.questions.map((question) => question.number),
    answered: section.questions.filter((question) => question.answer).length,
  })),
  warnings: draft.warnings,
  validation: compiled.validation,
};
console.log(JSON.stringify(summary, null, 2));
const jsonIndex = process.argv.indexOf('--json');
if (jsonIndex > 0 && process.argv[jsonIndex + 1]) {
  writeFileSync(resolve(process.argv[jsonIndex + 1]), JSON.stringify({
    draft, pack: compiled.pack, validation: compiled.validation,
  }, null, 2));
}