#!/usr/bin/env node
/* 一次性清洗题库数据：把被当成「章节标题」抓进来的卷面指令从 reading-papers.json
 * 与 beta-demo-data.jsx 里移除。
 *
 * 用法： node tools/clean-reading-corpus.mjs [--dry]
 *
 * 只动标题，不动段落。原因：手写批注按「段落下标 + token 下标」存储，
 * 删掉段落或改动字符会让用户已画的线整体错位、甚至串到别的段落上去。
 * 正文里的指令段由渲染层隐藏（ReadingTextHygiene.isHiddenParagraph），
 * 下标保持不变，批注始终对得上。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import vm from 'node:vm';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(HERE, '..');
const DRY = process.argv.includes('--dry');

// 复用前端模块，保证"运行时净化"和"数据清洗"永远同源
const hygieneSource = fs.readFileSync(path.join(APP_DIR, 'web-src', 'reading-hygiene.jsx'), 'utf8');
const { code } = transformSync(hygieneSource, { loader: 'jsx', target: 'es2020' });
const ctx = vm.createContext({ window: {} });
vm.runInContext(code, ctx);
const H = ctx.window.ReadingTextHygiene;

function cleanPaper(paper, stats) {
  let touched = 0;
  for (const section of paper.sections || []) {
    const before = section.title;
    const title = H.cleanTitle(section.title, section);
    if (title !== before) {
      section.title = title;
      stats.titles += 1;
      touched += 1;
      if (stats.verbose) {
        console.log(`  ${paper.id}/${section.id}`);
        console.log(`    原: ${JSON.stringify(before.slice(0, 130))}`);
        console.log(`    新: ${JSON.stringify(title)}`);
      }
    }
  }
  return touched;
}

function readPapers(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function processJsonFile(file, stats) {
  const papers = readPapers(file);
  let touched = 0;
  for (const paper of papers) touched += cleanPaper(paper, stats);
  if (touched && !DRY) fs.writeFileSync(file, JSON.stringify(papers), 'utf8');
  console.log(`${DRY ? '[dry] ' : ''}${path.basename(file)}: ${papers.length} 套，标题改动 ${touched} 处`);
}

function processBetaDemo(file, stats) {
  const raw = fs.readFileSync(file, 'utf8');
  const header = raw.slice(0, raw.indexOf('window.BETA_LISTENING_PAPERS'));
  const match = /window\.BETA_LISTENING_PAPERS\s*=\s*([\s\S]*?);\s*\nwindow\.BETA_READING_PAPERS\s*=\s*([\s\S]*?);\s*$/.exec(raw);
  if (!match) throw new Error('beta-demo-data.jsx 结构不符预期，未做改动');
  const listening = JSON.parse(match[1]);
  const reading = JSON.parse(match[2]);
  let touched = 0;
  for (const paper of reading) touched += cleanPaper(paper, stats);
  if (touched && !DRY) {
    fs.writeFileSync(file, `${header}window.BETA_LISTENING_PAPERS = ${JSON.stringify(listening)};\n`
      + `window.BETA_READING_PAPERS = ${JSON.stringify(reading)};\n`, 'utf8');
  }
  console.log(`${DRY ? '[dry] ' : ''}${path.basename(file)}: 阅读 ${reading.length} 套 / 听力 ${listening.length} 套，标题改动 ${touched} 处`);
}

const stats = { titles: 0, verbose: true };
processJsonFile(path.join(APP_DIR, 'assets', 'www', 'assets', 'reading-papers.json'), stats);
processBetaDemo(path.join(APP_DIR, 'web-src', 'beta-demo-data.jsx'), stats);
console.log(`\n合计清理标题 ${stats.titles} 处（段落结构未改动，批注偏移安全）`);
if (DRY) console.log('（--dry 模式，未写回文件）');
