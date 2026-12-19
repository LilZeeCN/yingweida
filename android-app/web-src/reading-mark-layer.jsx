// The transparent tiles sit behind the browser's text. Only their pixels change during erasure.
const READING_MARK_TILE_PIXELS = 512;
const READING_MARK_OVERSCAN = 80;
const readingMarkSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

function readingMarkCells(span, range, position, style, runs) {
  const node = span.firstChild;
  if (node?.nodeType !== Node.TEXT_NODE) return [];
  const cells = [];
  const segments = readingMarkSegmenter
    ? Array.from(readingMarkSegmenter.segment(node.data), ({ segment }) => segment)
    : Array.from(node.data);
  let start = 0;
  for (const segment of segments) {
    const end = start + segment.length;
    if (runs.some(([first, last]) => start < last && first < end)) {
      range.setStart(node, start);
      range.setEnd(node, end);
      for (const rect of range.getClientRects()) {
        if (!rect.width) continue;
        const bottom = (rect.bottom - position.top) / position.zoom;
        cells.push({
          start, end,
          left: (rect.left - position.left) / position.zoom,
          right: (rect.right - position.left) / position.zoom,
          top: style === 'highlight' ? (rect.top - position.top) / position.zoom - 1 : bottom - 1,
          bottom: bottom + (style === 'wavy' ? 5 : 2),
          baseline: bottom,
        });
      }
    }
    start = end;
  }
  return cells;
}

function paintReadingMarkTile(tile, dark) {
  const { ctx, canvas, size, scale, x, y, tokens } = tile;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, -x * size * scale, -y * size * scale);
  for (const token of tokens) {
    const { style, color } = token.mark;
    const palette = getInkColorSpec(color);
    const stroke = dark ? palette.darkStroke : palette.stroke;
    ctx.fillStyle = style === 'highlight' ? (dark ? palette.fillDark : palette.fillLight) : stroke;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';

    function draw(run) {
      if (!run) return;
      const { left, right, top, bottom, baseline } = run;
      if (style !== 'wavy') {
        const y = style === 'highlight' ? top : baseline;
        ctx.fillRect(left, y, right - left, bottom - y);
        return;
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, right - left, bottom - top);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(left, baseline + 2);
      for (let x = left; x < right; x += 14) {
        ctx.quadraticCurveTo(x + 3.5, baseline - 1.4, x + 7, baseline + 2);
        ctx.quadraticCurveTo(x + 10.5, baseline + 5.4, x + 14, baseline + 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    let run = null;
    for (const cell of token.cells) {
      if (token.removed?.has(cell.start)) {
        draw(run);
        run = null;
      } else if (run && run.end === cell.start && run.baseline === cell.baseline && Math.abs(run.right - cell.left) < 0.5) {
        run.right = cell.right;
        run.end = cell.end;
      } else {
        draw(run);
        run = { ...cell };
      }
    }
    draw(run);
  }
  ctx.resetTransform();
}

function createReadingMarkLayer(root) {
  const layers = new Map();
  const range = document.createRange();
  let frame = 0;
  let model;
  let gesture = null;

  function tileAt(layer, x, y) {
    const key = `${x}:${y}`;
    let tile = layer.tiles.get(key);
    if (!tile) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = READING_MARK_TILE_PIXELS;
      layer.host.appendChild(canvas);
      tile = { canvas, ctx: canvas.getContext('2d'), x, y, tokens: new Set(), cells: [] };
      layer.tiles.set(key, tile);
    }
    return tile;
  }

  function refresh() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!model) return;
    const { marks, draft, erased, dark } = model;
    const live = new Set();
    const panes = new Map();
    const dpr = window.devicePixelRatio || 1;

    // Read the browser's layout before creating, moving or painting any tile.
    const measured = [];
    for (const host of root.querySelectorAll('[data-reading-mark-layer]')) {
      const para = host.dataset.readingMarkLayer;
      if (!marks?.[para] && !draft?.[para]) continue;
      if (host.closest('.canvas-pinching')) {
        live.add(host);
        continue;
      }
      const pane = host.closest('.pane, [data-canvas-viewport]');
      if (!pane) continue;
      if (!panes.has(pane)) panes.set(pane, pane.getBoundingClientRect());
      const clip = panes.get(pane);
      if (!clip.width || !clip.height) continue;
      const bounds = host.getBoundingClientRect();
      const { left, top } = bounds;
      const zoom = host.currentCSSZoom || bounds.width / parseFloat(getComputedStyle(host).width);
      if (!zoom || bounds.bottom < clip.top - READING_MARK_OVERSCAN || top > clip.bottom + READING_MARK_OVERSCAN) continue;
      const position = { left, top, zoom };
      const tokens = [];
      for (const span of host.parentElement.children) {
        const index = Number(span.dataset.inkIdx);
        if (span.dataset.inkPara !== para || erased?.[para]?.has(index)) continue;
        const mark = draft?.[para]?.has(index) ? model.pen : marks?.[para]?.[index];
        if (!mark) continue;
        const box = span.getBoundingClientRect();
        if (box.bottom < clip.top - READING_MARK_OVERSCAN || box.top > clip.bottom + READING_MARK_OVERSCAN
          || box.right < clip.left - READING_MARK_OVERSCAN || box.left > clip.right + READING_MARK_OVERSCAN) continue;
        const length = span.textContent.length;
        const cells = readingMarkCells(span, range, position, mark.style, mark.ranges || [[0, length]]);
        if (!cells.length) continue;
        const removed = gesture?.touched.get(para)?.get(index)?.removed;
        tokens.push({ para, index, length, mark, cells, tiles: new Set(), removed });
      }
      measured.push({ host, position, clip, tokens });
    }

    for (const { host, position, clip, tokens } of measured) {
      live.add(host);
      let layer = layers.get(host);
      if (!layer) {
        layer = { host, tiles: new Map() };
        layers.set(host, layer);
      }
      const scale = position.zoom * dpr;
      const size = READING_MARK_TILE_PIXELS / scale;
      Object.assign(layer, position, { size, clip });
      for (const tile of layer.tiles.values()) {
        tile.tokens.clear();
        tile.cells.length = 0;
      }
      for (const token of tokens) {
        for (const cell of token.cells) {
          for (let y = Math.floor(cell.top / size); y <= Math.floor(cell.bottom / size); y++) {
            for (let x = Math.floor(cell.left / size); x <= Math.floor(cell.right / size); x++) {
              const tile = tileAt(layer, x, y);
              tile.tokens.add(token);
              tile.cells.push({ cell, token });
              token.tiles.add(tile);
            }
          }
        }
      }
      for (const [key, tile] of layer.tiles) {
        if (!tile.tokens.size) {
          tile.canvas.remove();
          layer.tiles.delete(key);
          continue;
        }
        if (tile.size !== size) {
          const { style } = tile.canvas;
          style.left = `${tile.x * size}px`;
          style.top = `${tile.y * size}px`;
          style.width = style.height = `${size}px`;
          tile.size = size;
          tile.scale = scale;
        }
        paintReadingMarkTile(tile, dark);
      }
    }
    for (const [host, layer] of layers) {
      if (live.has(host)) continue;
      for (const tile of layer.tiles.values()) tile.canvas.remove();
      layers.delete(host);
    }
  }

  function scheduleRefresh() {
    if (!frame) frame = requestAnimationFrame(refresh);
  }

  const observer = new ResizeObserver(scheduleRefresh);
  for (const element of root.querySelectorAll('.pane, [data-canvas-viewport], [data-canvas-surface]')) observer.observe(element);
  root.addEventListener('scroll', scheduleRefresh, true);
  document.fonts?.addEventListener('loadingdone', scheduleRefresh);

  return {
    update(next) {
      if (gesture?.committed && model.marks !== next.marks) gesture = null;
      model = next;
      scheduleRefresh();
    },
    begin(radius) {
      if (frame) refresh();
      const touched = new Map();
      const active = { touched, committed: false };
      gesture = active;
      return {
        sweep(points) {
          if (gesture !== active) return;
          const dirty = new Set();
          for (const layer of layers.values()) {
            const { left, top, zoom, size, clip, tiles } = layer;
            const reach = radius / zoom;
            for (const { clientX, clientY } of points) {
              if (clientX < clip.left - radius || clientX > clip.right + radius
                || clientY < clip.top - radius || clientY > clip.bottom + radius) continue;
              const x = (clientX - left) / zoom;
              const y = (clientY - top) / zoom;
              for (let row = Math.floor((y - reach) / size); row <= Math.floor((y + reach) / size); row++) {
                for (let col = Math.floor((x - reach) / size); col <= Math.floor((x + reach) / size); col++) {
                  const tile = tiles.get(`${col}:${row}`);
                  if (!tile) continue;
                  for (const { cell, token } of tile.cells) {
                    if (token.removed?.has(cell.start)) continue;
                    const dx = Math.max(cell.left - x, 0, x - cell.right);
                    const dy = Math.max(cell.top - y, 0, y - cell.bottom);
                    if (dx * dx + dy * dy > reach * reach) continue;
                    if (!token.removed) {
                      token.removed = new Set();
                      if (!touched.has(token.para)) touched.set(token.para, new Map());
                      touched.get(token.para).set(token.index, token);
                    }
                    for (let i = cell.start; i < cell.end; i++) token.removed.add(i);
                    for (const affected of token.tiles) dirty.add(affected);
                  }
                }
              }
            }
          }
          for (const tile of dirty) paintReadingMarkTile(tile, model.dark);
        },
        finish(commit) {
          if (gesture !== active) return [];
          const tokens = Array.from(touched.values()).flatMap((paragraph) => Array.from(paragraph.values()));
          if (commit && tokens.length) {
            active.committed = true;
            return tokens;
          }
          gesture = null;
          if (tokens.length) {
            const masks = new Set(tokens.map((token) => token.removed));
            const dirty = new Set();
            for (const layer of layers.values()) {
              for (const tile of layer.tiles.values()) {
                for (const token of tile.tokens) {
                  if (!masks.has(token.removed)) continue;
                  token.removed = null;
                  for (const affected of token.tiles) dirty.add(affected);
                }
              }
            }
            for (const tile of dirty) paintReadingMarkTile(tile, model.dark);
          }
          return [];
        },
      };
    },
    destroy() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      root.removeEventListener('scroll', scheduleRefresh, true);
      document.fonts?.removeEventListener('loadingdone', scheduleRefresh);
      for (const layer of layers.values()) {
        for (const tile of layer.tiles.values()) tile.canvas.remove();
      }
      layers.clear();
    },
  };
}
