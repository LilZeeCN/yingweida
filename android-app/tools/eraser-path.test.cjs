const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

const filename = join(__dirname, '..', 'web-src', 'practice-canvas.jsx');
const { code } = transformSync(readFileSync(filename, 'utf8'), { loader: 'jsx' });
const ctx = vm.createContext({ window: {} });
vm.runInContext(code, ctx, { filename });
const { pressurePath, canvasPath, strokePathData, erasedRunPath, strokeHasPressure } = ctx;
const blockSize = vm.runInContext('ERASE_PREVIEW_BLOCK', ctx);

function verifyFragment(points, first, end) {
  const width = 3;
  const fragment = points.slice(first, end);
  const pressure = strokeHasPressure(fragment);
  const parts = [];
  for (let start = first; start < end;) {
    const next = (Math.floor(start / blockSize) + 1) * blockSize;
    const stop = Math.min(end, next + 2);
    const d = pressure
      ? pressurePath(fragment, width, start - first, stop - first)
      : canvasPath(points.slice(start, stop));
    parts.push({ start, pressure, path: { getAttribute: () => d } });
    if (stop === end) break;
    start = next;
  }
  const committed = erasedRunPath(parts, end);
  const reloaded = strokePathData(fragment, width);
  if (!pressure && parts.length > 1) {
    assert.equal(committed, null);
  } else {
    assert.equal(committed, reloaded, `fragment [${first}, ${end})`);
  }
}

const points = Array.from({ length: 260 }, (_, i) => [
  i * 0.8, 20 * Math.sin(i / 7), 0.5 + 0.4 * Math.sin(i / 5),
]);

test('committed pressure outlines match a reload on both sides of every preview block boundary', () => {
  for (const first of [0, 1, 62, 63, 64, 65]) {
    for (const length of [1, 2, 63, 64, 65, 66, 67, 127, 128, 129, 130, 192]) {
      verifyFragment(points, first, first + length);
    }
  }
});

test('a partial erase preserves mixed pressure, legacy lines, and isolated points', () => {
  const mixed = points.map(([x, y], i) => i === 94 ? [x, y, 0.8] : [x, y]);
  verifyFragment(mixed, 1, 258);
  verifyFragment(mixed, 95, 258);
  verifyFragment(mixed, 94, 95);
  verifyFragment(mixed, 95, 96);
});

test('intact preview blocks use the same outline as redrawing the original samples', () => {
  const ink = points.map(([x, y, p], i) => i % 3 ? [x, y, p] : [x, y]);
  const sourcePath = strokePathData(ink, 3);
  const entry = { source: { points: ink }, originalD: sourcePath };
  for (const [start, stop] of [[0, 66], [64, 130], [128, 194], [256, 260], [0, 260]]) {
    assert.equal(ctx.originalPressureBlock(entry, start, stop), pressurePath(ink, 3, start, stop));
  }
});

test('eraser candidates follow zoom, reflow and scrolling without measuring individual SVG paths', () => {
  const group = { firstElementChild: {} };
  const source = { id: 'ink', points: [[12, -4, .5], [-2, 6, .3]], width: 4 };
  vm.runInContext('savedInkGeometry', ctx).set(group, { source, sx: 2, tx: 10, ty: 30 });
  let top = 100;
  const sheet = {
    querySelectorAll: () => [group], dataset: { canvasSurface: 'passage' }, style: { zoom: '1.5' },
    closest: () => ({}), getBoundingClientRect: () => ({ left: 20, top }),
  };
  const page = { querySelectorAll: () => [sheet] };
  const [hit] = ctx.strokeCandidates(page, 12);
  assert.deepEqual([hit.left, hit.top, hit.right, hit.bottom], [14, 124, 86, 169]);
  top = 0;
  const [scrolled] = ctx.strokeCandidates(page, 12);
  assert.equal(scrolled.top, 24);
  assert.equal(scrolled.box, hit.box);
  assert.deepEqual({ ...ctx.strokeBounds([[2, 3, .7]]) }, { x: 2, y: 3, width: 0, height: 0 });
});

test('live reading cuts have the exact saved curve, including new tips and single samples', () => {
  for (const ink of [points, points.map(([x, y]) => [x, y]), points.map(([x, y, p], i) => i % 4 ? [x, y] : [x, y, p])]) {
    const entry = { source: { points: ink, width: 3 }, originalD: strokePathData(ink, 3) };
    for (const first of [0, 1, 2, 62, 63, 64, 65, 127, 254]) {
      for (const length of [1, 2, 3, 4, 5, 17, 64, 131, ink.length - first]) {
        const end = Math.min(first + length, ink.length);
        const fragment = ink.slice(first, end);
        assert.equal(ctx.previewRunPath(entry, first, end, strokeHasPressure(fragment)), strokePathData(fragment, 3));
      }
    }
  }
});
