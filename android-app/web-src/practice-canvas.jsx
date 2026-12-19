const CANVAS_WIDTHS = [{ value: 1.5, label: '细' }, { value: 3, label: '中' }, { value: 5, label: '粗' }];
// 手写笔专用色板：墨黑打头作为首选，其余沿用划线色板（stroke/darkStroke 供浅色/深色主题取色）
const CANVAS_COLORS = [
  { id: 'black', label: '墨黑', stroke: '#2B2A26', darkStroke: '#ECEBE7' },
  ...(window.INK_COLORS || [])
];
const EMPTY_STROKES = [];
const ERASE_PREVIEW_BLOCK = 64;
// 超长笔迹分块绘制，限制一次交给 SVG 解析的采样点数。
const INLINE_ERASE_LIMIT = 4096;
const CANVAS_WORD_SELECTOR = '[data-ink-para][data-ink-idx]';
const MIN_CANVAS_ZOOM = 0.75;
const clampCanvasZoom = (value) => Math.min(2.5, Math.max(MIN_CANVAS_ZOOM, Math.round(value * 100) / 100));

function usePracticeCanvas(settings) {
  const [surface, setSurface] = React.useState('');
  const zoomAnchor = React.useRef(null);
  const toolbarRef = React.useRef(null);
  const textInkRef = React.useRef(null);
  const beforeErase = React.useRef(new Set()).current;
  const settingsRef = React.useRef(settings);
  settingsRef.current = settings;

  React.useEffect(() => {
    if (!settings.enabled) return;
    const page = settings.pageRef?.current?.closest('.app-col')
      || settings.pageRef?.current
      || toolbarRef.current?.closest('.app-col');
    if (!page) return;
    page.classList.add('canvas-hold-enabled');
    let gesture = null;
    let suppressClick = false;
    const touchPointers = new Set();
    const cursor = document.createElement('div');
    cursor.className = 'canvas-eraser-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.style.transform = 'translate(-100px, -100px)';
    document.body.appendChild(cursor);

    // 阅读页一般笔迹只更新原路径的轮廓，避免落笔时增删节点，引起整页重新排版。
    // 长线沿用分块预览，避免每一帧都让 WebView 解析很长的 SVG 路径。
    function createEraseEntry(candidate) {
      return {
        ...candidate, inline: candidate.reading && candidate.source.points.length <= INLINE_ERASE_LIMIT,
        pressure: candidate.visible.classList.contains('canvas-pressure'),
        flags: new Uint8Array(candidate.source.points.length), runs: null, previewPaths: new Map(),
      };
    }

    function createPreviewGroup({ group, visible }) {
      const preview = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      preview.setAttribute('transform', group.getAttribute('transform') || '');
      preview.setAttribute('data-erase-preview', '');
      preview.setAttribute('style', visible.getAttribute('style') || '');
      return preview;
    }

    function paintRemainingStroke(entry) {
      const { points, width } = entry.source;
      const runs = [];
      const livePaths = new Map();
      let first = 0;
      let previousBlock = -1;
      let slot = 0;
      while (first < points.length) {
        if (entry.flags[first]) { first++; continue; }
        let end = first;
        let pressure = false;
        while (end < points.length && !entry.flags[end]) {
          const value = points[end][2];
          if (Number.isFinite(value) && value > 0) pressure = true;
          end++;
        }
        runs.push([first, end]);

        if (entry.inline) {
          const prev = entry.previewPaths.get(first);
          const part = prev?.stop === end ? prev : {
            start: first, stop: end, pressure, d: previewRunPath(entry, first, end, pressure),
          };
          livePaths.set(first, part);
          first = end;
          continue;
        }

        // Align blocks to the original samples. Only a block cut by the eraser needs new SVG
        // geometry. One shared edge prevents seams; neighboring samples retain the true normals.
        for (let start = first; start < end;) {
          const block = Math.floor(start / ERASE_PREVIEW_BLOCK);
          const next = (block + 1) * ERASE_PREVIEW_BLOCK;
          const stop = Math.min(end, next + 2);
          const from = Math.max(first, start - 1);
          const to = Math.min(end, stop + 1);
          slot = block === previousBlock ? slot + 1 : 0;
          previousBlock = block;
          const key = `${block}/${slot}`;
          let part = entry.previewPaths.get(key);
          if (!part) {
            part = {};
            if (!entry.bitmap) {
              part.path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
              part.path.setAttribute('stroke-width', width);
              entry.preview.appendChild(part.path);
            }
          }
          if (part.start !== start || part.stop !== stop || part.from !== from || part.to !== to || part.pressure !== pressure) {
            const cutStart = start === first && first > 0;
            const cutEnd = stop === end && end < points.length;
            let d;
            if (!pressure) {
              d = canvasPath(points.slice(start, stop));
            } else if (cutStart || cutEnd) {
              d = pressurePath(points.slice(from, to), width, start - from, stop - from);
            } else {
              d = originalPressureBlock(entry, start, stop);
            }
            if (entry.bitmap) {
              part.d = d;
              part.shape = new Path2D(d);
            } else {
              part.path.classList.toggle('canvas-pressure', pressure);
              part.path.setAttribute('d', d);
            }
            Object.assign(part, { start, stop, from, to, pressure });
          }
          livePaths.set(key, part);
          if (stop === end) break;
          start = next;
        }
        first = end;
      }
      if (entry.inline) {
        const main = [], plain = [];
        for (const part of livePaths.values()) {
          (entry.pressure && !part.pressure ? plain : main).push(part.d);
        }
        entry.visible.setAttribute('d', main.join(''));
        // 旧笔迹可能混用压感和普通点。只有切出的整段没有压感时才需要额外的描边。
        if (plain.length && !entry.plain) {
          entry.preview = createPreviewGroup(entry);
          entry.plain = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          entry.plain.setAttribute('stroke-width', width);
          entry.preview.appendChild(entry.plain);
          entry.group.after(entry.preview);
        }
        entry.plain?.setAttribute('d', plain.join(''));
      } else if (entry.bitmap) {
        const { ctx, x, y, w, h } = entry.bitmap;
        ctx.clearRect(x, y, w, h);
        for (const part of livePaths.values()) {
          if (part.pressure) ctx.fill(part.shape);
          else ctx.stroke(part.shape);
        }
      } else {
        for (const [key, part] of entry.previewPaths) {
          if (!livePaths.has(key)) part.path.remove();
        }
      }
      entry.previewPaths = livePaths;
      entry.runs = runs;
      if (!runs.length && !entry.bitmap) entry.preview?.remove();
    }

    function eraseStrokePoints(entry, samples) {
      const points = entry.source.points;
      const threshold = settingsRef.current.eraserRadius + (entry.source.width * entry.zoom) / 2;
      let changed = false;
      for (let i = 0; i < points.length; i++) {
        if (entry.flags[i]) continue;
        const px = entry.bounds.left + (entry.tx + points[i][0] * entry.sx) * entry.zoom;
        const py = entry.bounds.top + (entry.ty + points[i][1]) * entry.zoom;
        for (const sample of samples) {
          const dx = sample.clientX - px;
          const dy = sample.clientY - py;
          if (dx * dx + dy * dy <= threshold * threshold) {
            entry.flags[i] = 1;
            changed = true;
            break;
          }
        }
      }
      if (!changed) return;
      if (!entry.touched) {
        entry.touched = true;
        if (!entry.inline) {
          entry.preview = createPreviewGroup(entry);
          if (entry.reading) entry.bitmap = readingStrokePreview(entry);
          entry.visible.style.opacity = '0';
          entry.group.after(entry.preview);
        }
      }
      paintRemainingStroke(entry);
    }

    function paintErase() {
      const active = gesture;
      active.raf = 0;
      const { point } = active;
      cursor.style.transform = `translate(${point.clientX}px, ${point.clientY}px) translate(-50%, -50%)`;
      const path = active.samples.splice(0);
      if (path[path.length - 1] !== point) path.push(point);
      const points = [active.from];
      let from = active.from;
      for (const to of path) {
        const dx = to.clientX - from.clientX;
        const dy = to.clientY - from.clientY;
        const steps = Math.ceil(Math.hypot(dx, dy) / 5);
        for (let i = 1; i <= steps; i++) {
          points.push({ clientX: from.clientX + dx * i / steps, clientY: from.clientY + dy * i / steps });
        }
        from = to;
      }
      if (active.candidates.length) {
        const seen = new Set();
        for (const { clientX, clientY } of points) {
          for (const candidate of active.candidates) {
            if (clientX < candidate.left || clientX > candidate.right || clientY < candidate.top || clientY > candidate.bottom) continue;
            const { group } = candidate;
            if (seen.has(group)) continue;
            seen.add(group);
            let entry = active.erased.get(group);
            if (!entry) {
              entry = createEraseEntry(candidate);
              active.erased.set(group, entry);
            }
            eraseStrokePoints(entry, points);
          }
        }
      }
      active.from = point;
      active.textErase?.sweep(points);
    }

    function finish(commit) {
      const active = gesture;
      if (!active) return;
      clearTimeout(active.hold);
      cancelAnimationFrame(active.raf);
      if (active.erasing && commit) paintErase();
      gesture = null;
      if (!active.erasing) return;
      cursor.style.transform = 'translate(-100px, -100px)';
      settingsRef.current.onGestureActivity?.();
      page.classList.remove('canvas-erasing');
      active.textErase?.finish(commit);
      if (!commit) {
        for (const entry of active.erased.values()) {
          if (!entry.touched) continue;
          if (entry.inline) entry.visible.setAttribute('d', entry.originalD);
          else entry.visible.style.opacity = '';
          entry.preview?.remove();
        }
        return;
      }
      const remaps = new Map();
      for (const entry of active.erased.values()) {
        if (!entry.touched) continue;
        if (!remaps.has(entry.surface)) remaps.set(entry.surface, new Map());
        const blocks = [...entry.previewPaths.values()];
        let nextBlock = 0;
        const fragments = entry.runs.map(([first, end]) => {
          const firstBlock = nextBlock;
          while (nextBlock < blocks.length && blocks[nextBlock].start < end) nextBlock++;
          const stroke = {
            ...entry.source,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            points: entry.source.points.slice(first, end),
          };
          const d = erasedRunPath(blocks.slice(firstBlock, nextBlock), end);
          if (d) savedInkPaths.set(stroke, d);
          return stroke;
        });
        remaps.get(entry.surface).set(entry.id, fragments);
      }
      if (remaps.size) {
        // Keep the preview visible until React has mounted the replacement paths.
        ReactDOM.flushSync(() => {
          for (const [surface, map] of remaps) {
            settingsRef.current.updateStrokes(surface, (items) => items.flatMap((item) => map.get(item.id) || [item]));
          }
        });
      }
      for (const entry of active.erased.values()) entry.preview?.remove();
    }

    function activate(active) {
      if (gesture !== active || touchPointers.size > 1) return;
      active.erasing = true;
      suppressClick = true;
      settingsRef.current.onGestureActivity?.();
      for (const cancel of beforeErase) cancel();
      ReactDOM.flushSync(() => textInkRef.current?.cancelForCanvasErase());
      // Read the sheet positions once, before any preview writes.
      const radius = settingsRef.current.eraserRadius;
      active.candidates = strokeCandidates(page, radius);
      active.textErase = textInkRef.current?.beginCanvasTextErase(page, radius);
      page.classList.add('canvas-erasing');
      cursor.style.setProperty('--eraser-size', `${radius * 2}px`);
      navigator.vibrate?.(14);
      paintErase();
    }

    function down(event) {
      if (event.pointerType === 'touch') {
        touchPointers.add(event.pointerId);
        // 一律解除点击抑制：以前只有「当前没有手势」时才解，一旦上一笔没收尾，
        // 后续每一次点按都会被 click 拦截器吞掉——表现就是手写/橡皮按钮怎么点都没反应
        suppressClick = false;
        return;
      }
      // 手写笔不校验 isPrimary：华为这支笔在真机上一直上报 isPrimary=false，
      // 一旦据此返回，笔迹就全被浏览器当成滚动。
      if ((!event.isPrimary && event.pointerType !== 'pen') || event.button !== 0 || !page.contains(event.target)) return;
      suppressClick = false;
      if (gesture || event.pointerType !== 'pen' || touchPointers.size > 1) return;
      if (event.target.closest('input, textarea, select, [contenteditable], .canvas-tools, .tabbar, .question-rail, .cue-actions, .transcript-controls, .review-actions, .review-locate, .player, .seg, [role="dialog"], .reader-overlay-top, .reader-overlay-bottom, .reader-running-head, .reader-ink-popover, .book-para-trans-btn')) return;
      const point = { clientX: event.clientX, clientY: event.clientY };
      const active = { id: event.pointerId, point, from: point, samples: [], erased: new Map(), raf: 0, erasing: false };
      gesture = active;
      const viewport = event.target.closest('[data-canvas-viewport]');
      if (settingsRef.current.tool === 'erase' && viewport) {
        const sheet = viewport.querySelector('[data-canvas-surface]');
        if (sheet) setSurface(sheet.dataset.canvasSurface);
        event.preventDefault();
        event.stopImmediatePropagation();
        activate(active);
      } else {
        // 恢复原版：任何非橡皮工具下，笔停住 holdMs 都会切到橡皮（原版就是这样，长按任何地方都能擦）
        active.hold = setTimeout(() => activate(active), settingsRef.current.holdMs);
      }
    }

    function move(event) {
      const active = gesture;
      if (active?.id !== event.pointerId) return;
      const point = { clientX: event.clientX, clientY: event.clientY };
      if (!active.erasing) {
        if (Math.hypot(point.clientX - active.from.clientX, point.clientY - active.from.clientY) > 9) finish(false);
        return;
      }
      active.point = point;
      for (const sample of event.getCoalescedEvents?.() || []) {
        active.samples.push({ clientX: sample.clientX, clientY: sample.clientY });
      }
      active.samples.push(point);
      if (!active.raf) active.raf = requestAnimationFrame(paintErase);
    }

    function end(event) {
      touchPointers.delete(event.pointerId);
      if (gesture?.id !== event.pointerId) return;
      if (gesture.erasing) {
        gesture.point = { clientX: event.clientX, clientY: event.clientY };
        event.stopImmediatePropagation();
      }
      finish(event.type === 'pointerup');
    }

    function click(event) {
      if (!suppressClick || !event.detail || !page.contains(event.target)) return;
      // 工具栏、标签栏、弹窗、阅读菜单里的点击不参与「擦除后吞一次点击」的保护，否则按钮点不动
      if (event.target.closest?.('.canvas-tools, .tabbar, .question-rail, .cue-actions, .transcript-controls, .review-actions, .review-locate, .seg, [role="dialog"], .reader-overlay-top, .reader-overlay-bottom, .reader-running-head, .reader-ink-popover')) { suppressClick = false; return; }
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    function preventMenu(event) {
      if (gesture && page.contains(event.target)) event.preventDefault();
    }

    function keepEraserContact(event) {
      if (gesture?.erasing && event.cancelable) event.preventDefault();
    }

    function cancelInteraction() {
      finish(false);
      touchPointers.clear();
    }

    const listeners = [
      ['pointerdown', down], ['pointermove', move], ['pointerup', end], ['pointercancel', end],
      ['click', click], ['contextmenu', preventMenu],
    ];
    for (const [type, handler] of listeners) window.addEventListener(type, handler, true);
    window.addEventListener('touchmove', keepEraserContact, { capture: true, passive: false });
    window.addEventListener('blur', cancelInteraction);
    return () => {
      finish(false);
      cursor.remove();
      page.classList.remove('canvas-hold-enabled');
      for (const [type, handler] of listeners) window.removeEventListener(type, handler, true);
      window.removeEventListener('touchmove', keepEraserContact, true);
      window.removeEventListener('blur', cancelInteraction);
    };
  }, [settings.enabled, beforeErase, settings.pageRef]);

  return { ...settings, surface, setSurface, zoomAnchor, toolbarRef, textInkRef, beforeErase };
}

function CanvasToolbar({ canvas, surface, singlePane, surfaces }) {
  const [menu, setMenu] = React.useState('');
  const toolbar = canvas.toolbarRef;
  const currentSurface = singlePane || !surfaces[canvas.surface] ? surface : canvas.surface;
  const currentZoom = canvas.zooms[currentSurface] ?? 1;
  const currentPercent = Math.round(currentZoom * 100);
  const showTargets = !singlePane && Object.keys(surfaces).length > 1;
  const strokes = canvas.strokes[currentSurface] || EMPTY_STROKES;
  const color = CANVAS_COLORS.find((entry) => entry.id === canvas.color) || CANVAS_COLORS[0];

  React.useEffect(() => {
    if (!menu) return;
    const outside = (event) => { if (!toolbar.current?.contains(event.target)) setMenu(''); };
    const escape = (event) => { if (event.key === 'Escape') setMenu(''); };
    const back = (event) => { setMenu(''); event.preventDefault(); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('sparkread-back', back, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('sparkread-back', back, true);
    };
  }, [menu]);

  if (!canvas.enabled) return null;
  const undoStroke = () => canvas.updateStrokes(currentSurface, (items) => items.slice(0, -1));
  const toggleMenu = (next) => setMenu((current) => current === next ? '' : next);
  return (
    <div className="canvas-tools" data-tool={canvas.tool} ref={toolbar} role="group" aria-label="练习画布">
      <button type="button" className="canvas-tool canvas-mode" aria-label="手写"
        aria-pressed={canvas.tool === 'pen'} onClick={() => { canvas.setTool(canvas.tool === 'pen' ? 'browse' : 'pen'); setMenu(''); }}>
        <window.IconPenTool size={17} /><span>手写</span>
      </button>
      <button type="button" className="canvas-tool canvas-eraser-mode" aria-label="橡皮" aria-pressed={canvas.tool === 'erase'}
        onClick={() => { canvas.setTool(canvas.tool === 'erase' ? 'browse' : 'erase'); setMenu(''); }}>
        <window.IconEraser size={17} /><span>橡皮</span>
      </button>
      <button type="button" className="canvas-tool canvas-swatch" aria-label={canvas.tool === 'erase' ? '橡皮大小' : '笔色和粗细'}
        aria-expanded={menu === 'eraser-size' || menu === 'pen'} onClick={() => toggleMenu(canvas.tool === 'erase' ? 'eraser-size' : 'pen')}>
        {canvas.tool === 'erase' ? <i className="canvas-size-dot" style={{ '--eraser-dot': `${5 + canvas.eraserRadius / 3}px` }} />
          : <i style={{ '--nib-color': color.stroke, '--nib-dark': color.darkStroke, '--nib-width': `${canvas.width}px` }} />}
      </button>
      {!singlePane && (
        <button type="button" className="canvas-tool canvas-undo" aria-label={`撤销${surfaces[currentSurface]}上一笔`}
          disabled={!strokes.length} onClick={undoStroke}>
          <window.IconRotateBack size={17} />
        </button>
      )}
      <button type="button" className="canvas-tool canvas-scale" aria-label={`${surfaces[currentSurface]}缩放 ${currentPercent}%`} aria-expanded={menu === 'zoom'} onClick={() => toggleMenu('zoom')}>
        {showTargets && <span className="canvas-scale-target">{surfaces[currentSurface]}</span>}
        {currentPercent}<span>%</span>
      </button>
      {menu === 'pen' && (
        <div className="canvas-popover">
          <div className="canvas-popover-row" role="group" aria-label="笔色">
            <span>笔色</span>
            {CANVAS_COLORS.map((entry) => (
              <button key={entry.id} type="button" className="canvas-color" aria-label={entry.label} aria-pressed={entry.id === color.id}
                style={{ '--nib-color': entry.stroke, '--nib-dark': entry.darkStroke }} onClick={() => { canvas.setColor(entry.id); canvas.setTool('pen'); }} />
            ))}
          </div>
          <div className="canvas-popover-row" role="group" aria-label="粗细">
            <span>粗细</span>
            {CANVAS_WIDTHS.map(({ value, label }) => (
              <button key={value} type="button" className="canvas-weight" aria-label={`${label}笔`} aria-pressed={value === canvas.width}
                onClick={() => { canvas.setWidth(value); canvas.setTool('pen'); }}>
                <i style={{ height: value }} />{label}
              </button>
            ))}
          </div>
          <div className="canvas-popover-actions">
            <button type="button" className="btn-soft" disabled={!strokes.length} onClick={undoStroke}>撤销一笔</button>
          </div>
          <small className="canvas-gesture-hint">用手写笔写画，笔长按可临时擦除。</small>
        </div>
      )}
      {menu === 'eraser-size' && (
        <div className="canvas-popover canvas-eraser-popover">
          <label className="canvas-popover-row">
            <span>橡皮大小</span>
            <output>{canvas.eraserRadius * 2} px</output>
          </label>
          <div className="canvas-eraser-preview" aria-hidden="true"><i style={{ '--preview-size': `${canvas.eraserRadius * 2}px` }} /></div>
          <input type="range" min="6" max="32" step="2" value={canvas.eraserRadius} aria-label="橡皮大小"
            onChange={(event) => canvas.setEraserRadius(Number(event.target.value))} />
        </div>
      )}
      {menu === 'zoom' && (
        <div className="canvas-popover canvas-zoom-popover">
          {showTargets && (
            <div className="seg canvas-zoom-targets" role="group" aria-label="缩放范围">
              {Object.entries(surfaces).map(([key, label]) => (
                <button key={key} type="button" className={`seg-btn${key === currentSurface ? ' active' : ''}`}
                  aria-pressed={key === currentSurface} onClick={() => canvas.setSurface(key)}>
                  {label} <span>{Math.round((canvas.zooms[key] ?? 1) * 100)}%</span>
                </button>
              ))}
            </div>
          )}
          <div className="canvas-popover-row">
            <button type="button" className="btn-soft" aria-label="缩小画布" disabled={currentZoom <= 0.75} onClick={() => canvas.setZoom(currentSurface, clampCanvasZoom(currentZoom - 0.25))}>−</button>
            <button type="button" className="canvas-zoom-reset" aria-label="恢复原始大小" onClick={() => canvas.setZoom(currentSurface, 1)}>{currentPercent}%</button>
            <button type="button" className="btn-soft" aria-label="放大画布" disabled={currentZoom >= 2.5} onClick={() => canvas.setZoom(currentSurface, clampCanvasZoom(currentZoom + 0.25))}>+</button>
          </div>
          <small>双指缩放拖动 · 单指横滑平移 · 点比例复位</small>
        </div>
      )}
    </div>
  );
}

// A pressure outline holds one left and one right vertex per sample. Reuse the
// original contour verbatim for blocks whose neighboring samples all survived.
function originalPressureEdges(entry, start, stop) {
  const vertices = 2 * entry.source.points.length;
  if (!entry.outline) {
    const d = entry.originalD;
    const offsets = new Uint32Array(vertices + 1);
    let pos = 0;
    for (let i = 1; i < vertices; i++) {
      pos = d.indexOf('L', pos + 1);
      offsets[i] = pos;
    }
    offsets[vertices] = d.length - 1;
    entry.outline = { d, offsets };
  }
  const { d, offsets } = entry.outline;
  const left = d.slice(offsets[start] + 1, offsets[stop]);
  const right = d.slice(offsets[vertices - stop] + 1, offsets[vertices - start]);
  return { left, right };
}

function originalPressureBlock(entry, start, stop) {
  const { left, right } = originalPressureEdges(entry, start, stop);
  return `M${left}L${right}Z`;
}

// 压力平滑和法线都只看相邻两点，切断之后只需重算两端。中段从原轮廓原样取回。
function previewRunPath(entry, first, end, pressure) {
  const { points, width } = entry.source;
  if (!pressure) return canvasPath(points.slice(first, end));
  if (end - first < 4) return pressurePath(points.slice(first, end), width);
  const head = pressurePath(points.slice(first, first + 2), width, 0, 1).slice(1, -1).split('L');
  const tail = pressurePath(points.slice(end - 2, end), width, 1, 2).slice(1, -1).split('L');
  const { left, right } = originalPressureEdges(entry, first + 1, end - 1);
  return `M${head[0]}L${left}L${tail[0]}L${tail[1]}L${right}L${head[1]}Z`;
}

function setPreviewInk(entry, ctx) {
  const nib = document.documentElement.dataset.theme === 'dark' ? '--nib-dark' : '--nib-color';
  ctx.fillStyle = ctx.strokeStyle = entry.visible.style.getPropertyValue(nib);
}

// Paint the live reading preview in the original stroke's stacking position. Editing
// SVG children for every sample also invalidates the long passage's accessibility tree.
function readingStrokePreview(entry) {
  const box = entry.box;
  // A cut can change the endpoint normal. Leave room for the complete nib on all sides.
  const pad = Math.ceil(entry.source.width * PRESSURE_MAX + 2);
  const x = Math.floor(box.x) - pad, y = Math.floor(box.y) - pad;
  const w = Math.ceil(box.x + box.width) + pad - x, h = Math.ceil(box.y + box.height) + pad - y;
  const density = entry.zoom * (window.devicePixelRatio || 1);
  // Very large imported strokes can span an entire document. Keep their vector preview.
  const width = Math.ceil(w * density * entry.sx), height = Math.ceil(h * density);
  if (width > 4096 || height > 4096 || width * height > 4194304) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  setPreviewInk(entry, ctx);
  ctx.lineWidth = entry.source.width;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.setTransform(width / w, 0, 0, height / h, -x * width / w, -y * height / h);
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
  host.setAttribute('x', x);
  host.setAttribute('y', y);
  host.setAttribute('width', w);
  host.setAttribute('height', h);
  canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none';
  host.appendChild(canvas);
  entry.preview.appendChild(host);
  return { ctx, x, y, w, h };
}

// Join the painted pressure outlines into the same single path a reload would draw.
// Each block stores the left edge forwards and the right edge backwards. Adjacent
// blocks share samples, so copy each edge only up to the start of the next block.
function erasedRunPath(parts, end) {
  if (parts.length === 1) return parts[0].d ?? parts[0].path.getAttribute('d');
  if (!parts[0].pressure) return null;
  const left = [];
  const right = [];
  for (let i = 0; i < parts.length; i++) {
    const { d, path, start } = parts[i];
    const count = (parts[i + 1]?.start ?? end) - start;
    const edges = (d ?? path.getAttribute('d')).slice(1, -1).split('L');
    left.push(edges.slice(0, count).join('L'));
    right.push(edges.slice(-count).join('L'));
  }
  return `M${left.join('L')}L${right.reverse().join('L')}Z`;
}

function canvasPath(points) {
  const [[x, y], ...rest] = points;
  return `M${x} ${y}${rest.length ? ` L${rest.map(([px, py]) => `${px} ${py}`).join(' ')}` : ' l0.01 0'}`;
}

// Committed strokes are immutable. Reuse the same local bounds for page margins,
// hit testing and bitmap sizing. No SVG geometry reads or duplicate hit paths.
const savedInkPaths = new WeakMap();
const savedInkGeometry = new WeakMap();
const savedInkBounds = new WeakMap();
function strokeBounds(points) {
  let box = savedInkBounds.get(points);
  if (box) return box;
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [px, py] of points) {
    x = Math.min(x, px);
    y = Math.min(y, py);
    right = Math.max(right, px);
    bottom = Math.max(bottom, py);
  }
  box = { x, y, width: right - x, height: bottom - y };
  savedInkBounds.set(points, box);
  return box;
}

function strokeCandidates(page, eraserRadius) {
  const candidates = [];
  for (const sheet of page.querySelectorAll('[data-canvas-surface]')) {
    const groups = sheet.querySelectorAll('.canvas-erase-hit');
    if (!groups.length) continue;
    const surface = sheet.dataset.canvasSurface;
    const bounds = sheet.getBoundingClientRect();
    const zoom = parseFloat(sheet.style.zoom) || 1;
    const reading = Boolean(sheet.closest('.reading-root'));
    for (const group of groups) {
      const geometry = savedInkGeometry.get(group);
      if (!geometry) continue;
      const { source, originalD, tx, ty, sx } = geometry;
      const box = strokeBounds(source.points);
      const reach = eraserRadius + source.width * zoom / 2;
      const left = bounds.left + (tx + box.x * sx) * zoom;
      const top = bounds.top + (ty + box.y) * zoom;
      candidates.push({ id: source.id, source, originalD, group, visible: group.firstElementChild, surface, reading, bounds, zoom, tx, ty, sx, box,
        left: left - reach, top: top - reach, right: left + box.width * sx * zoom + reach, bottom: top + box.height * zoom + reach });
    }
  }
  return candidates;
}

// 压感粗细：把中心线按每点的压力值向两侧偏移成一个闭合轮廓（填充渲染，接缝不会出现断笔）。
// 压力值来自 PointerEvent.pressure，真机上这支笔大约给 0.01（极轻）~ 0.6（用力）。
const PRESSURE_MIN = 0.34;   // 最轻时相对笔宽
const PRESSURE_MAX = 1.75;   // 最重时相对笔宽
function pressureFactor(pressure) {
  const p = Number.isFinite(pressure) ? Math.max(0, Math.min(1, pressure)) : 0.5;
  // 平方根曲线：轻触也能看出变化，重压不至于糊成一团
  return PRESSURE_MIN + (PRESSURE_MAX - PRESSURE_MIN) * Math.sqrt(p);
}

function strokeHasPressure(points) {
  if (!points) return false;
  for (let i = 0; i < points.length; i += 1) {
    if (Number.isFinite(points[i][2]) && points[i][2] > 0) return true;
  }
  return false;
}

// 压力平滑：相邻 3 点做滑动平均，避免指针压力抖动导致笔迹坑洼
function smoothedPressure(points) {
  const out = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 1) {
    const a = points[Math.max(0, i - 1)][2] ?? 0.5;
    const b = points[i][2] ?? 0.5;
    const c = points[Math.min(points.length - 1, i + 1)][2] ?? 0.5;
    out[i] = (a + 2 * b + c) / 4;
  }
  return out;
}

function pressurePath(points, width, first = 0, end = points.length) {
  if (!points.length) return '';
  const half = Math.max(0.4, width / 2);
  if (points.length === 1) {
    const r = half * pressureFactor(points[0][2]);
    const [x, y] = points[0];
    return `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
  }
  const pressure = smoothedPressure(points);
  const left = [];
  const right = [];
  for (let i = first; i < end; i += 1) {
    const [x, y] = points[i];
    const r = Math.max(0.35, half * pressureFactor(pressure[i]));
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let dx = next[0] - prev[0];
    let dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy);
    if (!len) { dx = 0; dy = 1; } else { dx /= len; dy /= len; }
    left.push([x - dy * r, y + dx * r]);
    right.push([x + dy * r, y - dx * r]);
  }
  let d = `M${left[0][0].toFixed(2)} ${left[0][1].toFixed(2)}`;
  for (let i = 1; i < left.length; i += 1) d += `L${left[i][0].toFixed(2)} ${left[i][1].toFixed(2)}`;
  for (let i = right.length - 1; i >= 0; i -= 1) d += `L${right[i][0].toFixed(2)} ${right[i][1].toFixed(2)}`;
  return d + 'Z';
}

// 统一入口：有压力值走填充轮廓，没有就退回原来的描边中心线
function strokePathData(points, width) {
  return strokeHasPressure(points) ? pressurePath(points, width) : canvasPath(points);
}
function strokeIsPressure(points) {
  return strokeHasPressure(points);
}

function canvasAnchors(sheet, scale) {
  const bounds = sheet.getBoundingClientRect();
  return [...sheet.querySelectorAll('[data-canvas-anchor]')].map((node) => {
    const rect = node.getBoundingClientRect();
    return {
      id: node.dataset.canvasAnchor,
      x: (rect.left - bounds.left) / scale,
      y: (rect.top - bounds.top) / scale,
      width: rect.width / scale,
      height: rect.height / scale,
    };
  });
}

function canvasWordCenter(word, sheetBounds, scale) {
  const rect = word.getBoundingClientRect();
  return {
    x: (rect.left + rect.width / 2 - sheetBounds.left) / scale,
    y: (rect.top + rect.height / 2 - sheetBounds.top) / scale,
  };
}

function findStrokeWord(sheet, draft, scale) {
  if (!draft.origin.id) return null;
  const block = sheet.querySelector(`[data-canvas-anchor="${CSS.escape(draft.origin.id)}"]`);
  if (!block) return null;
  const bounds = sheet.getBoundingClientRect();
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of draft.points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  const centerX = bounds.left + (draft.origin.x + (left + right) / 2) * scale;
  const centerY = bounds.top + (draft.origin.y + (top + bottom) / 2) * scale;
  let nearestWord = null;
  let nearestDistance = 6 * scale;
  for (const word of block.querySelectorAll(CANVAS_WORD_SELECTOR)) {
    if (!word.textContent.trim()) continue;
    const rect = word.getBoundingClientRect();
    const distance = Math.hypot(Math.max(rect.left - centerX, 0, centerX - rect.right),
      Math.max(rect.top - centerY, 0, centerY - rect.bottom));
    if (distance < nearestDistance) {
      nearestWord = word;
      nearestDistance = distance;
    }
  }
  if (!nearestWord) return null;
  const { x, y } = canvasWordCenter(nearestWord, bounds, scale);
  return {
    paragraph: nearestWord.dataset.inkPara, index: nearestWord.dataset.inkIdx,
    x: x - draft.origin.x, y: y - draft.origin.y,
  };
}

function paperMargins(strokes, inkLayout, width, height, gutter) {
  const margins = { left: gutter, right: gutter, top: 16, bottom: 72 };
  const anchors = new Map(inkLayout.anchors.map((anchor) => [anchor.id, anchor]));
  for (const stroke of strokes) {
    const anchor = stroke.anchor ? anchors.get(stroke.anchor) : { x: 0, y: 0, width };
    if (!anchor) continue;
    const word = inkLayout.words[stroke.id];
    const x = word && stroke.word ? word.x - stroke.word.x : anchor.x;
    const y = word && stroke.word ? word.y - stroke.word.y : anchor.y;
    const ratio = word && stroke.word ? 1 : anchor.width / (stroke.anchorWidth || anchor.width);
    const edge = stroke.width / 2;
    const box = strokeBounds(stroke.points);
    const left = x + box.x * ratio, top = y + box.y;
    margins.left = Math.max(margins.left, edge - left);
    margins.right = Math.max(margins.right, left + box.width * ratio + edge - width);
    margins.top = Math.max(margins.top, edge - top);
    margins.bottom = Math.max(margins.bottom, top + box.height + edge - height);
  }
  return margins;
}

function paperFrameAtZoom(width, height, availableWidth, margins, zoom) {
  const centerMargin = (availableWidth - width * zoom) / 2;
  const left = Math.max(centerMargin, margins.left * zoom);
  const right = Math.max(centerMargin, margins.right * zoom);
  const top = margins.top * zoom;
  const bottom = margins.bottom * zoom;
  return { left, right, top, bottom, width: width * zoom + left + right, height: height * zoom + top + bottom };
}

function PracticeCanvas({ canvas, surface, layoutKey, drawing = true, children }) {
  const frameRef = React.useRef(null);
  const sheetRef = React.useRef(null);
  const draftRef = React.useRef(null);
  const strokeRef = React.useRef(null);
  const pinchRef = React.useRef(null);
  const layoutRef = React.useRef(null);
  const stateRef = React.useRef(null);
  const penHandlersRef = React.useRef(null);
  const [availableWidth, setAvailableWidth] = React.useState(0);
  const [paperHeight, setPaperHeight] = React.useState(0);
  const [inkLayout, setInkLayout] = React.useState({ anchors: [], words: {} });
  stateRef.current = canvas;
  const scale = canvas.enabled ? canvas.zooms[surface] ?? 1 : 1;
  const strokes = canvas.strokes[surface] || EMPTY_STROKES;
  const activeTool = drawing ? canvas.tool : 'browse';
  const gutter = Math.min(24, Math.round(availableWidth * 0.06));
  const baseWidth = availableWidth - 2 * gutter;
  const margins = React.useMemo(() => paperMargins(strokes, inkLayout, baseWidth, paperHeight, gutter),
    [strokes, inkLayout, baseWidth, paperHeight, gutter]);
  const frameLayout = paperFrameAtZoom(baseWidth, paperHeight, availableWidth, margins, scale);
  const frameMetrics = React.useRef(null);
  frameMetrics.current = { baseWidth, paperHeight, availableWidth, margins };

  const clearDraft = React.useCallback(() => {
    if (!strokeRef.current) return;
    strokeRef.current = null;
    draftRef.current?.removeAttribute('d');
  }, []);

  React.useLayoutEffect(() => {
    canvas.beforeErase.add(clearDraft);
    return () => { canvas.beforeErase.delete(clearDraft); };
  }, [canvas.beforeErase, clearDraft]);

  React.useLayoutEffect(() => {
    if (activeTool !== 'pen') clearDraft();
  }, [activeTool, clearDraft]);

  React.useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const viewport = frameRef.current?.parentElement;
    if (!viewport || !sheet) return;
    viewport.setAttribute('data-canvas-viewport', '');
    function measure() {
      const style = getComputedStyle(viewport);
      const width = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (width > 0) setAvailableWidth(width);
      if (sheet.offsetHeight) setPaperHeight(sheet.offsetHeight);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(sheet);
    return () => {
      observer.disconnect();
      viewport.removeAttribute('data-canvas-viewport');
    };
  }, [canvas.enabled]);

  React.useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const viewport = frameRef.current?.parentElement;
    if (!viewport || !viewport.clientWidth) return;
    const previous = layoutRef.current;
    const anchor = canvas.zoomAnchor.current;
    if (previous && previous.scale !== scale) {
      const previousBounds = previous.bounds;
      const view = viewport.getBoundingClientRect();
      const pinchAnchor = anchor?.viewport === viewport ? anchor : null;
      const x = pinchAnchor?.x ?? Math.max(view.left, previousBounds.left);
      const y = pinchAnchor?.y ?? (viewport.scrollTop <= 2 ? previousBounds.top : view.top + viewport.clientHeight / 2);
      const contentX = pinchAnchor?.contentX ?? (x - previousBounds.left) / previous.scale;
      const contentY = pinchAnchor?.contentY ?? (y - previousBounds.top) / previous.scale;
      const bounds = sheet.getBoundingClientRect();
      const centerShift = bounds.left + bounds.width / 2 - (view.left + viewport.clientWidth / 2);
      viewport.scrollLeft += scale === MIN_CANVAS_ZOOM ? centerShift : bounds.left + contentX * scale - x;
      viewport.scrollTop += bounds.top + contentY * scale - y;
      if (pinchAnchor) canvas.zoomAnchor.current = null;
    }
    const rememberBounds = () => {
      layoutRef.current = { scale, bounds: sheet.getBoundingClientRect() };
    };
    rememberBounds();
    viewport.addEventListener('scroll', rememberBounds, { passive: true });
    return () => viewport.removeEventListener('scroll', rememberBounds);
  }, [canvas.enabled, scale, baseWidth]);

  React.useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet || !drawing || !strokes.length) return;
    function refresh() {
      if (!sheet.clientWidth) return;
      const next = { anchors: canvasAnchors(sheet, scale), words: {} };
      const bounds = sheet.getBoundingClientRect();
      for (const { id, word } of strokes) {
        if (!word) continue;
        const token = sheet.querySelector(`[data-ink-para="${CSS.escape(word.paragraph)}"][data-ink-idx="${CSS.escape(word.index)}"]`);
        if (token) next.words[id] = canvasWordCenter(token, bounds, scale);
      }
      setInkLayout((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    }
    refresh();
    const observer = new ResizeObserver(refresh);
    observer.observe(sheet);
    for (const node of sheet.querySelectorAll('[data-canvas-anchor]')) observer.observe(node);
    return () => observer.disconnect();
  }, [canvas.enabled, layoutKey, drawing, scale, baseWidth, strokes]);

  React.useEffect(() => {
    const sheet = sheetRef.current;
    const frameElement = frameRef.current;
    const viewport = frameElement?.parentElement;
    if (!viewport || !sheet) return;
    const RECENT_WINDOW_MS = 180;
    const STATIONARY_MS = 80;
    let frame = 0;
    let momentumFrame = 0;
    let pan = null;
    let pairBaseline = null;
    let peerSnapshots = null;
    let hadGestureInSession = false;
    const tracks = new Map();
    const measure = (touches) => {
      const [a, b] = [touches[0], touches[1]];
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
    };

    function stopMomentum() {
      if (momentumFrame) {
        cancelAnimationFrame(momentumFrame);
        momentumFrame = 0;
      }
    }

    function isInViewport(touch) {
      if (touch.target instanceof Node && viewport.contains(touch.target)) return true;
      const rect = viewport.getBoundingClientRect();
      return touch.clientX >= rect.left && touch.clientX <= rect.right
        && touch.clientY >= rect.top && touch.clientY <= rect.bottom;
    }

    function syncTouches(touchList, now) {
      const activeIds = new Set();
      for (const touch of touchList) {
        const id = touch.identifier;
        activeIds.add(id);
        let track = tracks.get(id);
        if (!track) {
          track = {
            id,
            startX: touch.clientX,
            startY: touch.clientY,
            lastX: touch.clientX,
            lastY: touch.clientY,
            startTime: now,
            lastMoveTime: now,
            target: touch.target,
            inViewport: isInViewport(touch),
            samples: [{ t: now, x: touch.clientX, y: touch.clientY }],
          };
          tracks.set(id, track);
        } else {
          if (Math.hypot(touch.clientX - track.lastX, touch.clientY - track.lastY) >= 1) {
            track.lastMoveTime = now;
          }
          track.lastX = touch.clientX;
          track.lastY = touch.clientY;
          track.inViewport = track.inViewport || isInViewport(touch);
          const lastSample = track.samples[track.samples.length - 1];
          if (!lastSample || lastSample.x !== touch.clientX || lastSample.y !== touch.clientY || now - lastSample.t >= 16) {
            track.samples.push({ t: now, x: touch.clientX, y: touch.clientY });
          }
          while (track.samples.length > 1 && now - track.samples[0].t > RECENT_WINDOW_MS) {
            track.samples.shift();
          }
        }
      }
      for (const id of tracks.keys()) {
        if (!activeIds.has(id)) tracks.delete(id);
      }
    }

    function recentDistance(track, now) {
      if (!track || !track.samples.length) return 0;
      if (now - track.lastMoveTime > STATIONARY_MS) return 0;
      const first = track.samples[0];
      return Math.hypot(track.lastX - first.x, track.lastY - first.y);
    }

    function capturePeerSnapshots() {
      const next = [];
      for (const el of document.querySelectorAll('[data-canvas-viewport]')) {
        if (el !== viewport) {
          next.push({ el, scrollLeft: el.scrollLeft, scrollTop: el.scrollTop });
        }
      }
      peerSnapshots = next;
    }

    function restoreStationaryPeers(now) {
      if (!peerSnapshots?.length) return;
      for (const snap of peerSnapshots) {
        const rect = snap.el.getBoundingClientRect();
        let peerMoving = false;
        for (const track of tracks.values()) {
          const inPeer = (track.target instanceof Node && snap.el.contains(track.target))
            || (track.lastX >= rect.left && track.lastX <= rect.right && track.lastY >= rect.top && track.lastY <= rect.bottom);
          if (inPeer && recentDistance(track, now) >= 6) {
            peerMoving = true;
            break;
          }
        }
        if (!peerMoving) {
          snap.el.scrollLeft = snap.scrollLeft;
          snap.el.scrollTop = snap.scrollTop;
        }
      }
    }

    function startMomentum(vx, vy) {
      stopMomentum();
      const speed = Math.hypot(vx, vy);
      if (speed < 0.25) return;
      const scaleFactor = Math.min(1, 2.5 / speed);
      let velX = vx * scaleFactor;
      let velY = vy * scaleFactor;
      let posX = viewport.scrollLeft;
      let posY = viewport.scrollTop;
      let prevTime = performance.now();
      const step = (now) => {
        const dt = Math.min(32, Math.max(1, now - prevTime));
        prevTime = now;
        const decay = Math.pow(0.92, dt / 16);
        velX *= decay;
        velY *= decay;
        if (Math.hypot(velX, velY) < 0.03) {
          momentumFrame = 0;
          return;
        }
        const maxLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
        const maxTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
        const nextX = Math.min(maxLeft, Math.max(0, posX + velX * dt));
        const nextY = Math.min(maxTop, Math.max(0, posY + velY * dt));
        const moved = Math.abs(nextX - posX) > 0.1 || Math.abs(nextY - posY) > 0.1;
        posX = nextX;
        posY = nextY;
        viewport.scrollLeft = posX;
        viewport.scrollTop = posY;
        if (!moved) {
          momentumFrame = 0;
          return;
        }
        momentumFrame = requestAnimationFrame(step);
      };
      momentumFrame = requestAnimationFrame(step);
    }

    function start(event) {
      const now = performance.now();
      syncTouches(event.touches, now);
      if (Array.from(event.touches).some((touch) => isInViewport(touch))) {
        stopMomentum();
      }
      if (event.touches.length === 1) {
        hadGestureInSession = false;
        pairBaseline = null;
        peerSnapshots = null;
      }
      if (event.touches.length >= 2) {
        if (!peerSnapshots) capturePeerSnapshots();
        const pair = Array.from(event.touches);
        if (pair.length === 2 && pair.every((touch) => isInViewport(touch))) {
          const [a, b] = pair;
          if (!pairBaseline || pairBaseline.ids[0] !== a.identifier || pairBaseline.ids[1] !== b.identifier) {
            pairBaseline = {
              ids: [a.identifier, b.identifier],
              span: measure([a, b]).distance,
              p0: { clientX: a.clientX, clientY: a.clientY },
              p1: { clientX: b.clientX, clientY: b.clientY },
            };
          }
        } else {
          pairBaseline = null;
        }
        if (Array.from(event.touches).some((touch) => isInViewport(touch))) {
          stateRef.current.textInkRef.current?.cancelTouchGesture();
        }
      }
    }

    function startPinch(touches, baselinePair) {
      const pinch = measure(baselinePair);
      if (pinch.distance < 8) return null;
      const current = stateRef.current;
      current.onGestureActivity?.();
      current.setSurface(surface);
      const zoom = current.zooms[surface] ?? 1;
      const bounds = sheet.getBoundingClientRect();
      const frameBounds = frameElement.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      const style = getComputedStyle(viewport);
      pinchRef.current = {
        ...pinch, zoom, bounds, frameBounds, nextZoom: zoom, shiftX: 0, shiftY: 0,
        ids: touches.map((touch) => touch.identifier),
        scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop,
        endX: frameBounds.left - view.left - viewport.clientLeft + parseFloat(style.paddingRight) - viewport.clientWidth,
        endY: frameBounds.top - view.top - viewport.clientTop + parseFloat(style.paddingBottom) - viewport.clientHeight,
        viewCenterX: view.left + viewport.clientWidth / 2,
        contentX: (pinch.x - bounds.left) / zoom, contentY: (pinch.y - bounds.top) / zoom,
      };
      sheet.classList.add('canvas-pinching');
      hadGestureInSession = true;
      return pinchRef.current;
    }

    function drawPreview() {
      frame = 0;
      const origin = pinchRef.current;
      if (!origin) return;
      const { zoom, nextZoom, shiftX, shiftY } = origin;
      sheet.style.transform = `translate3d(${shiftX / zoom}px, ${shiftY / zoom}px, 0) scale(${nextZoom / zoom})`;
    }

    function move(event) {
      const touches = Array.from(event.touches);
      const now = performance.now();
      syncTouches(touches, now);

      if (touches.length === 1) return;

      if (touches.length < 2 && !pan && !pinchRef.current) return;
      if (strokeRef.current || viewport.closest('.canvas-erasing') || viewport.classList.contains('ink-locked')) return;

      const entries = touches.map((touch) => {
        const track = tracks.get(touch.identifier);
        const inView = track ? track.inViewport : isInViewport(touch);
        return {
          touch,
          id: touch.identifier,
          track,
          inView,
          recentDist: recentDistance(track, now),
        };
      });

      let origin = pinchRef.current;
      const anyInView = entries.some((entry) => entry.inView);
      if (!pan && !origin && !anyInView) return;

      const inViewEntries = entries.filter((entry) => entry.inView);
      const best = inViewEntries.reduce((furthest, entry) => (
        entry.recentDist > (furthest?.recentDist ?? -1) ? entry : furthest
      ), null);

      if (!pan && !origin) {
        let maybePinch = false;
        if (entries.length === 2 && entries.every((entry) => entry.inView)) {
          const [a, b] = entries;
          const pairMatches = pairBaseline
            && pairBaseline.ids[0] === a.id && pairBaseline.ids[1] === b.id;
          if (!pairMatches) {
            pairBaseline = {
              ids: [a.id, b.id],
              span: measure([a.touch, b.touch]).distance,
              p0: { clientX: a.touch.clientX, clientY: a.touch.clientY },
              p1: { clientX: b.touch.clientX, clientY: b.touch.clientY },
            };
          } else {
            const d0 = Math.hypot(a.touch.clientX - pairBaseline.p0.clientX, a.touch.clientY - pairBaseline.p0.clientY);
            const d1 = Math.hypot(b.touch.clientX - pairBaseline.p1.clientX, b.touch.clientY - pairBaseline.p1.clientY);
            const curSpan = measure([a.touch, b.touch]).distance;
            const minMove = Math.min(d0, d1);
            const maxMove = Math.max(d0, d1);
            const spanDelta = Math.abs(curSpan - pairBaseline.span);
            if (event.cancelable && minMove >= 10 && minMove >= maxMove * 0.3 && spanDelta >= 14) {
              origin = startPinch([a.touch, b.touch], [pairBaseline.p0, pairBaseline.p1]);
            } else if (event.cancelable && minMove >= 4 && spanDelta >= 6 && maxMove < 16) {
              maybePinch = true;
            }
          }
        } else {
          pairBaseline = null;
        }

        if (!origin && !maybePinch && best && best.recentDist >= 8) {
          const anchor = event.cancelable && best.track?.samples?.[0]
            ? best.track.samples[0]
            : { x: best.touch.clientX, y: best.touch.clientY };
          pan = {
            id: best.id,
            lastX: anchor.x,
            lastY: anchor.y,
            scrollLeft: viewport.scrollLeft,
            scrollTop: viewport.scrollTop,
            vx: 0,
            vy: 0,
            totalDist: 0,
            lastMoveTime: now,
            lastTime: now,
          };
          hadGestureInSession = true;
          stateRef.current.onGestureActivity?.();
        }
      } else if (pan && !origin) {
        const currentPan = entries.find((entry) => entry.id === pan.id);
        if (!currentPan) {
          pan = null;
        } else if (currentPan.recentDist < 4 && best && best.id !== pan.id
          && best.recentDist >= 14 && best.recentDist > currentPan.recentDist * 3) {
          pan = {
            id: best.id,
            lastX: best.touch.clientX,
            lastY: best.touch.clientY,
            scrollLeft: viewport.scrollLeft,
            scrollTop: viewport.scrollTop,
            vx: 0,
            vy: 0,
            totalDist: 0,
            lastMoveTime: now,
            lastTime: now,
          };
          hadGestureInSession = true;
        }
      }

      if (event.cancelable && (pan || origin || anyInView)) {
        event.preventDefault();
      }

      if (pan) {
        const touch = touches.find((item) => item.identifier === pan.id);
        if (!touch) return;
        const dx = pan.lastX - touch.clientX;
        const dy = pan.lastY - touch.clientY;
        const maxLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
        const maxTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
        pan.scrollLeft = Math.min(maxLeft, Math.max(0, pan.scrollLeft + dx));
        pan.scrollTop = Math.min(maxTop, Math.max(0, pan.scrollTop + dy));
        viewport.scrollLeft = pan.scrollLeft;
        viewport.scrollTop = pan.scrollTop;
        const stepDist = Math.hypot(dx, dy);
        pan.totalDist += stepDist;
        if (stepDist >= 0.5) pan.lastMoveTime = now;
        const dt = Math.max(1, now - pan.lastTime);
        if (dt <= 80) {
          pan.vx = pan.vx * 0.4 + (dx / dt) * 0.6;
          pan.vy = pan.vy * 0.4 + (dy / dt) * 0.6;
        } else {
          pan.vx = dx / dt;
          pan.vy = dy / dt;
        }
        pan.lastX = touch.clientX;
        pan.lastY = touch.clientY;
        pan.lastTime = now;
        if (!event.cancelable) restoreStationaryPeers(now);
        return;
      }

      if (!origin) return;
      const pair = origin.ids.map((id) => touches.find((touch) => touch.identifier === id));
      if (pair.some((touch) => !touch)) return;
      const { x, y, distance } = measure(pair);
      const zoom = Math.min(2.5, Math.max(MIN_CANVAS_ZOOM, origin.zoom * distance / origin.distance));
      const { baseWidth, paperHeight, availableWidth, margins } = frameMetrics.current;
      const layout = paperFrameAtZoom(baseWidth, paperHeight, availableWidth, margins, zoom);
      const maxX = Math.max(0, origin.endX + origin.scrollLeft + layout.width);
      const maxY = Math.max(0, origin.endY + origin.scrollTop + layout.height);
      const paperX = origin.frameBounds.left + layout.left;
      const paperY = origin.frameBounds.top + layout.top;
      const center = zoom === MIN_CANVAS_ZOOM && origin.zoom !== MIN_CANVAS_ZOOM;
      const nextX = origin.scrollLeft + paperX + (center ? baseWidth / 2 : origin.contentX) * zoom - (center ? origin.viewCenterX : x);
      const nextY = origin.scrollTop + paperY + origin.contentY * zoom - y;
      origin.shiftX = paperX - origin.bounds.left + origin.scrollLeft - Math.min(maxX, Math.max(0, nextX));
      origin.shiftY = paperY - origin.bounds.top + origin.scrollTop - Math.min(maxY, Math.max(0, nextY));
      origin.nextZoom = zoom;
      if (!frame) frame = requestAnimationFrame(drawPreview);
    }

    function clearPreview() {
      cancelAnimationFrame(frame);
      frame = 0;
      sheet.classList.remove('canvas-pinching');
      sheet.style.removeProperty('transform');
      pinchRef.current = null;
    }

    function end(event) {
      const now = performance.now();
      const activeIds = new Set(Array.from(event.touches, (touch) => touch.identifier));
      const wasPanning = Boolean(pan);
      const origin = pinchRef.current;

      if (event.type === 'touchend' && !wasPanning && !origin && !hadGestureInSession && event.touches.length >= 1) {
        for (const touch of event.changedTouches) {
          const track = tracks.get(touch.identifier);
          if (!track || !track.inViewport) continue;
          const totalDist = Math.hypot(touch.clientX - track.startX, touch.clientY - track.startY);
          if (now - track.startTime <= 350 && totalDist <= 10) {
            const targetNode = touch.target instanceof Element ? touch.target : touch.target?.parentElement;
            const clickable = targetNode?.closest?.('button, a, [role="button"], .opt, .wb-chip, .blank-slot, label, input');
            if (clickable && viewport.contains(clickable) && !clickable.disabled) {
              let nativeClicked = false;
              const onNativeClick = () => { nativeClicked = true; };
              clickable.addEventListener('click', onNativeClick, { capture: true, once: true });
              setTimeout(() => {
                clickable.removeEventListener('click', onNativeClick, true);
                if (!nativeClicked && clickable.isConnected && !clickable.disabled) clickable.click();
              }, 40);
              break;
            }
          }
        }
      }

      if (pan && !activeIds.has(pan.id)) {
        if (event.type === 'touchend' && pan.totalDist >= 24 && now - pan.lastMoveTime <= STATIONARY_MS) {
          startMomentum(pan.vx, pan.vy);
        }
        if (!event.cancelable) restoreStationaryPeers(now);
        pan = null;
      }

      syncTouches(event.touches, now);
      if (event.touches.length < 2) {
        pairBaseline = null;
        peerSnapshots = null;
      }

      if (pan) return;
      if (origin?.ids.every((id) => activeIds.has(id))) return;
      if (!origin) return;
      clearPreview();
      if (event.type === 'touchcancel') return;
      const zoom = clampCanvasZoom(origin.nextZoom);
      if (zoom === origin.zoom) {
        viewport.scrollTo(origin.scrollLeft - origin.shiftX, origin.scrollTop - origin.shiftY);
        return;
      }
      const current = stateRef.current;
      current.zoomAnchor.current = {
        viewport, contentX: origin.contentX, contentY: origin.contentY,
        x: origin.bounds.left + origin.contentX * origin.nextZoom + origin.shiftX,
        y: origin.bounds.top + origin.contentY * origin.nextZoom + origin.shiftY,
      };
      // Keep the animated transform and the final document layout in the same frame.
      ReactDOM.flushSync(() => current.setZoom(surface, zoom));
    }
    // The resting contact can be on the other pane or outside the canvas.
    window.addEventListener('touchstart', start, { capture: true, passive: true });
    window.addEventListener('touchmove', move, { capture: true, passive: false });
    window.addEventListener('touchend', end, true);
    window.addEventListener('touchcancel', end, true);
    return () => {
      clearPreview();
      stopMomentum();
      window.removeEventListener('touchstart', start, true);
      window.removeEventListener('touchmove', move, true);
      window.removeEventListener('touchend', end, true);
      window.removeEventListener('touchcancel', end, true);
    };
  }, [canvas.enabled, surface]);

  const savedPaths = React.useMemo(() => {
    if (!drawing || !strokes.length) return null;
    const byId = new Map(inkLayout.anchors.map((anchor) => [anchor.id, anchor]));
    return strokes.map((stroke) => {
      const origin = stroke.anchor ? byId.get(stroke.anchor) : { x: 0, y: 0, width: baseWidth };
      if (!origin || !origin.width) return null;
      const ink = CANVAS_COLORS.find((entry) => entry.id === stroke.color) || CANVAS_COLORS[0];
      let d = savedInkPaths.get(stroke);
      if (!d) {
        d = strokePathData(stroke.points, stroke.width);
        savedInkPaths.set(stroke, d);
      }
      const word = inkLayout.words[stroke.id];
      const tx = word && stroke.word ? word.x - stroke.word.x : origin.x;
      const ty = word && stroke.word ? word.y - stroke.word.y : origin.y;
      const sx = word && stroke.word ? 1 : origin.width / (stroke.anchorWidth || origin.width);
      return (
        <g key={stroke.id} transform={`translate(${tx} ${ty}) scale(${sx} 1)`} className="canvas-erase-hit" data-stroke-id={stroke.id}
          ref={(group) => { if (group) savedInkGeometry.set(group, { source: stroke, originalD: d, tx, ty, sx }); }}>
          <path d={d} strokeWidth={stroke.width} className={strokeIsPressure(stroke.points) ? 'canvas-pressure' : undefined}
            style={{ '--nib-color': ink.stroke, '--nib-dark': ink.darkStroke }} />
        </g>
      );
    });
  }, [baseWidth, drawing, inkLayout, strokes]);

  React.useEffect(() => {
    const viewport = frameRef.current?.parentElement;
    if (!viewport) return;
    const start = (event) => penHandlersRef.current.start(event);
    const move = (event) => penHandlersRef.current.move(event);
    const end = (event) => penHandlersRef.current.end(event);
    const keepPenContact = (event) => {
      if (strokeRef.current && event.cancelable) event.preventDefault();
    };
    viewport.addEventListener('pointerdown', start, true);
    viewport.addEventListener('pointermove', move, true);
    viewport.addEventListener('pointerup', end, true);
    viewport.addEventListener('pointercancel', end, true);
    viewport.addEventListener('lostpointercapture', end, true);
    viewport.addEventListener('touchmove', keepPenContact, { capture: true, passive: false });
    return () => {
      viewport.removeEventListener('pointerdown', start, true);
      viewport.removeEventListener('pointermove', move, true);
      viewport.removeEventListener('pointerup', end, true);
      viewport.removeEventListener('pointercancel', end, true);
      viewport.removeEventListener('lostpointercapture', end, true);
      viewport.removeEventListener('touchmove', keepPenContact, true);
    };
  }, [canvas.enabled]);

  if (!canvas.enabled) return children;
  const color = CANVAS_COLORS.find((entry) => entry.id === canvas.color) || CANVAS_COLORS[0];

  function point(event, origin, bounds) {
    return [(event.clientX - bounds.left) / scale - origin.x, (event.clientY - bounds.top) / scale - origin.y]
      .map((coordinate) => Math.round(coordinate * 10) / 10);
  }

  function beginStroke(event) {
    const allowPointer = event.pointerType === 'pen' || (Boolean(window.YWD_BUILD?.webFullscreen) && event.pointerType === 'mouse');
    // 手写笔不校验 isPrimary：真机上报的笔事件恒为 isPrimary=false
    const primaryOk = event.isPrimary || event.pointerType === 'pen';
    if (activeTool !== 'pen' || !allowPointer || !primaryOk || event.button !== 0 || pinchRef.current || strokeRef.current) return;
    if (event.target.closest('.canvas-erasing, input, textarea, select, [contenteditable], .review-actions, .review-locate, .player, .seg, .reader-overlay-top, .reader-overlay-bottom, .reader-running-head, .reader-ink-popover, .book-para-trans-btn')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    canvas.onGestureActivity?.();
    canvas.setSurface(surface);
    const bounds = sheetRef.current.getBoundingClientRect();
    const [x, y] = point(event, { x: 0, y: 0 }, bounds);
    let origin = { id: '', x: 0, y: 0, width: baseWidth };
    let nearestDistance = 0;
    for (const candidate of canvasAnchors(sheetRef.current, scale)) {
      const distance = Math.hypot(Math.max(candidate.x - x, 0, x - candidate.x - candidate.width),
        Math.max(candidate.y - y, 0, y - candidate.y - candidate.height));
      if (candidate.width > 0 && distance <= nearestDistance) {
        origin = candidate;
        nearestDistance = distance;
      }
    }
    const [sx0, sy0] = point(event, origin, bounds);
    const points = [[sx0, sy0, event.pressure]];
    strokeRef.current = { pointerId: event.pointerId, origin, points, color: color.id, width: canvas.width };
    draftRef.current.setAttribute('transform', `translate(${origin.x} ${origin.y})`);
    draftRef.current.setAttribute('d', strokePathData(points, canvas.width));
    draftRef.current.setAttribute('class', strokeIsPressure(points) ? 'canvas-pressure' : '');
    frameRef.current.setPointerCapture(event.pointerId);
  }

  function moveStroke(event) {
    const draft = strokeRef.current;
    if (draft?.pointerId !== event.pointerId) return;
    const bounds = sheetRef.current.getBoundingClientRect();
    const events = event.getCoalescedEvents?.() || [];
    for (const sample of events.length ? events : [event]) {
      const next = point(sample, draft.origin, bounds);
      const last = draft.points[draft.points.length - 1];
      if (Math.hypot(next[0] - last[0], next[1] - last[1]) >= 0.6) {
        draft.points.push([next[0], next[1], sample.pressure]);
      }
    }
    draftRef.current.setAttribute('d', strokePathData(draft.points, draft.width));
    draftRef.current.setAttribute('class', strokeIsPressure(draft.points) ? 'canvas-pressure' : '');
  }

  function finishStroke(event) {
    const draft = strokeRef.current;
    if (draft?.pointerId !== event.pointerId) return;
    if (event.type === 'pointerup') {
      moveStroke(event);
      const stroke = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        anchor: draft.origin.id, anchorWidth: draft.origin.width,
        word: findStrokeWord(sheetRef.current, draft, scale),
        points: draft.points, color: draft.color, width: draft.width,
      };
      canvas.updateStrokes(surface, (items) => [...items, stroke]);
      canvas.onGestureActivity?.();
    }
    clearDraft();
  }
  penHandlersRef.current = { start: beginStroke, move: moveStroke, end: finishStroke };

  return (
    <div className="practice-canvas-frame" ref={frameRef} style={{ width: frameLayout.width || '100%',
      paddingLeft: frameLayout.left, paddingRight: frameLayout.right, paddingTop: frameLayout.top, paddingBottom: frameLayout.bottom }}>
      <div className="practice-sheet" ref={sheetRef} data-canvas-tool={activeTool} data-canvas-surface={surface} style={{ width: baseWidth || '100%', zoom: scale }}>
        {children}
        {drawing && (strokes.length > 0 || activeTool === 'pen' || activeTool === 'erase') && (
          <svg className="canvas-ink" aria-hidden="true">
            {savedPaths}
            {/* 手写与橡皮共用同一层；切工具不卸载草稿路径。 */}
            {canvas.enabled && <path ref={draftRef} strokeWidth={canvas.width} style={{ '--nib-color': color.stroke, '--nib-dark': color.darkStroke }} />}
          </svg>
        )}
      </div>
    </div>
  );
}

Object.assign(window, { usePracticeCanvas, CanvasToolbar, PracticeCanvas });
