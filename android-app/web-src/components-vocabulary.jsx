/* 拾词工坊 · 单词与自评、语境与辅助工具、默写画板和词表。 */
const FEED_AUX_TABS = [
  { id: 'queue', label: '词列' },
  { id: 'etym', label: '词源' },
  { id: 'memory', label: '速记' },
  { id: 'note', label: '笔记' }
];

function chunkEnglishWord(word) {
  const clean = String(word || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length <= 4) return clean;
  const parts = clean.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?![aeiouy])|(?=$))?/gi);
  if (!parts || parts.length <= 1) return clean;
  const matchedLen = parts.reduce((sum, p) => sum + p.length, 0);
  if (matchedLen < clean.length) {
    parts[parts.length - 1] += clean.slice(matchedLen);
  }
  const merged = [];
  for (const p of parts) {
    if (merged.length && p.length === 1 && !/[aeiouy]/.test(p)) {
      merged[merged.length - 1] += p;
    } else {
      merged.push(p);
    }
  }
  if (merged.length > 1 && merged[merged.length - 1].length === 1) {
    const tail = merged.pop();
    merged[merged.length - 1] += tail;
  }
  return merged.length > 1 ? merged.join(' · ') : clean;
}

const BOOST_ANGLE_ORDER = ['prototype', 'nuance', 'scene'];

function normalizeSpeedMethodLabel(rawMethod, fallback) {
  const clean = String(rawMethod || '').trim();
  if (!clean) return fallback;
  const head = clean.split(/[：:→，,(（]/)[0].trim();
  if (!head || head.length > 8) return head ? `${head.slice(0, 8)}` : fallback;
  return head;
}

function parseAiSpeedCard(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const stripped = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let candidate = stripped;
  if (!candidate.startsWith('{')) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) candidate = candidate.slice(start, end + 1);
  }
  if (candidate.startsWith('{')) {
    try {
      const obj = JSON.parse(candidate);
      if (obj && typeof obj === 'object') {
        if (obj.prototype || obj.sceneEn || obj.anchor || obj.scene || obj.mode === 'boost') {
          return {
            kind: 'boost',
            angle: normalizeSpeedMethodLabel(obj.angle || obj.method, '底层意象'),
            prototype: String(obj.prototype || obj.anchor || '').trim(),
            bridge: String(obj.bridge || '').trim(),
            sceneEn: String(obj.sceneEn || obj.scene || '').trim(),
            sceneZh: String(obj.sceneZh || '').trim(),
            rawText: text,
          };
        }
        if (obj.hook || obj.collocation || obj.link || obj.contrast) {
          return {
            kind: 'standard',
            method: normalizeSpeedMethodLabel(obj.method, '核心意象'),
            hook: String(obj.hook || '').trim(),
            collocation: String(obj.collocation || '').trim(),
            link: String(obj.link || obj.contrast || '').trim(),
            rawText: text,
          };
        }
      }
    } catch {}
  }
  return { kind: 'plain', text, rawText: text };
}

function summarizeAiSpeedText(raw) {
  const parsed = parseAiSpeedCard(raw);
  if (!parsed) return '';
  if (parsed.kind === 'boost') return [parsed.angle, parsed.prototype, parsed.sceneEn].filter(Boolean).join('；').slice(0, 110);
  if (parsed.kind === 'standard') return [parsed.hook, parsed.collocation].filter(Boolean).join('；').slice(0, 110);
  return String(parsed.text || '').replace(/\s+/g, ' ').trim().slice(0, 110);
}

const {
  useState: useStateV,
  useEffect: useEffectV,
  useRef: useRefV,
  useMemo: useMemoV,
  useLayoutEffect: useLayoutEffectV,
  useCallback: useCallbackV,
} = React;

const vocabularyStatuses = [
  { id: 'learning', label: '学习中' },
  { id: 'familiar', label: '熟悉' },
  { id: 'mastered', label: '已掌握' },
];

const SRS_STATE_META = {
  new: { id: 'new', label: '新词' },
  learning: { id: 'learning', label: '学习中' },
  relearning: { id: 'relearning', label: '重学中' },
  review: { id: 'review', label: '巩固中' },
  mastered: { id: 'mastered', label: '已掌握' },
};

const SPELL_INK_PALETTE = [
  { id: 'ink', label: '墨黑', light: '#1B1A18', dark: '#EDE4D3' },
  { id: 'tan', label: '檀棕', light: '#7A543E', dark: '#D6A980' },
  { id: 'indigo', label: '靛蓝', light: '#2B4C7E', dark: '#7DA7E3' },
];

const SPELL_NIB_WIDTHS = [
  { id: 'fine', label: '细锋', value: 2.3 },
  { id: 'bold', label: '粗锋', value: 4.1 },
];

const SPELL_PAPER_MODES = [
  { id: 'fourline', label: '四线格' },
  { id: 'lined', label: '横线纸' },
  { id: 'blank', label: '素棉纸' },
];

const CHINESE_PAPER_MODES = [
  { id: 'grid', label: '方格纸' },
  ...SPELL_PAPER_MODES.slice(1),
];

const SPELL_DIRECTIONS = [
  { id: 'zh-en', label: '中译英', title: '看中文，拼写英文' },
  { id: 'en-zh', label: '英译中', title: '看英文，写中文释义' },
];

function vocabularyTone(word) {
  let hash = 0;
  for (const char of String(word || '')) hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
  return hash % 6;
}

function vocabularyContext({ sentence, word }) {
  const source = String(sentence || '').replace(/[(（][^()（）]*[\u3400-\u9fff][^()（）]*[)）]/g, '');
  return wordContextSentence(source, word).replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1');
}

function entrySrs(entry) {
  if (entry?.srs && entry.srs.state) return entry.srs;
  return window.SrsEngine ? window.SrsEngine.migrateEntry(entry) : { state: 'new', due: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, step: 0, lastReview: 0 };
}

function entryStageBadge(entry) {
  const srs = entrySrs(entry);
  if (srs.state === 'new') return SRS_STATE_META.new;
  if (srs.state === 'learning') return SRS_STATE_META.learning;
  if (srs.state === 'relearning') return SRS_STATE_META.relearning;
  if ((Number(srs.interval) || 0) >= 21) return SRS_STATE_META.mastered;
  return SRS_STATE_META.review;
}

function formatDueText(entry, now = Date.now()) {
  const srs = entrySrs(entry);
  if (srs.state === 'new') return '未开始';
  const Srs = window.SrsEngine;
  if (!Srs) return '';
  const diff = (Number(srs.due) || 0) - now;
  const todayEnd = Srs.dayEnd(now);
  if (srs.due < Srs.dayStart(now)) return '已逾期';
  if (srs.due < todayEnd) return diff <= 0 ? '今日到期' : Srs.formatInterval(diff) + '后';
  const days = Math.max(1, Math.ceil((srs.due - todayEnd) / Srs.DAY));
  return `${days}天后`;
}

function maskSentenceWord(sentence, word) {
  const clean = String(sentence || '').trim();
  const target = String(word || '').trim();
  if (!clean || !target) return clean;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return clean.replace(new RegExp(`\\b${escaped}[a-z]*\\b`, 'gi'), '____');
}

/** 拼写题例句渲染：未揭晓用固定宽度暗槽（绝不泄露字母数），揭晓后高亮回填 */
function renderMaskedSentenceSegments(sentence, word, revealed) {
  const clean = String(sentence || '').trim();
  const target = String(word || '').trim();
  if (!clean || !target) return clean;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(\\b${escaped}[a-z]*\\b)`, 'gi');
  const parts = clean.split(regex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (regex.test(part)) {
      regex.lastIndex = 0;
      if (revealed) {
        return <mark key={idx} className="vs-ex-revealed">{part}</mark>;
      }
      return <span key={idx} className="vs-blank-slot" aria-label="待拼写词位" />;
    }
    regex.lastIndex = 0;
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function VocabularyCover({ item, titleId }) {
  const phonetic = titleId ? '' : splitWordDefinition(item.word, item.phonetic, item.meaning).phonetic;
  const length = item.word.length >= 12 ? 'long' : item.word.length <= 6 ? 'short' : 'medium';
  const Cover = titleId ? 'div' : 'span';
  return (
    <Cover className="vocab-cover" data-length={length}>
      <span className="vocab-initial" aria-hidden="true">{item.word.charAt(0).toUpperCase()}</span>
      {titleId
        ? <h2 id={titleId} className="vocab-headword">{item.word}</h2>
        : <strong className="vocab-headword">{item.word}</strong>}
      {phonetic && <span className="vocab-phonetic">{phonetic}</span>}
    </Cover>
  );
}

function downloadTextFile(filename, content, mimeType) {
  if (window.AndroidApp?.saveDocument) {
    window.AndroidApp.saveDocument(filename, content);
    return true;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

function csvEscape(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function VIcon({ name, size = 18, filled = false }) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: filled ? 'currentColor' : 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  if (name === 'star') return <svg {...props}><polygon points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.7 12 17.6 6.2 20.7 7.3 14.2 2.6 9.6 9.1 8.7 12 2.8" /></svg>;
  if (name === 'slash') return <svg {...props}><circle cx="12" cy="12" r="9" /><path d="m8.5 12.2 2.3 2.3 4.8-5" /></svg>;
  if (name === 'eye') return <svg {...props}><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" /><circle cx="12" cy="12" r="2.8" /></svg>;
  if (name === 'eyeOff') return <svg {...props}><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><line x1="2" x2="22" y1="2" y2="22" /></svg>;
  if (name === 'feed') return <svg {...props}><rect x="5" y="3" width="14" height="18" rx="3" /><path d="M9 9h6" /><path d="M9 13h4" /></svg>;
  if (name === 'quiz' || name === 'pen') return <svg {...props}><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" /></svg>;
  if (name === 'eraser') return <svg {...props}><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" /><path d="M22 21H7" /><path d="m5 11 9 9" /></svg>;
  if (name === 'keyboard') return <svg {...props}><rect x="2" y="5" width="20" height="14" rx="2.5" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></svg>;
  if (name === 'paper') return <svg {...props}><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 9h8M8 13h8M8 17h5" /></svg>;
  if (name === 'undo') return <svg {...props}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" /></svg>;
  if (name === 'clear') return <svg {...props}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /></svg>;
  if (name === 'stylus') return <svg {...props}><path d="m18 2 4 4" /><path d="m2 22 4-1 14-14-3-3L3 18Z" /><path d="m14 6 3 3" /></svg>;
  if (name === 'trace') return <svg {...props}><path d="M4 19h16" /><path d="M7 15 12 5l5 10" /><path d="M8.8 11.5h6.4" /></svg>;
  if (name === 'list') return <svg {...props}><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><circle cx="4" cy="6" r="1" fill="currentColor" /><circle cx="4" cy="12" r="1" fill="currentColor" /><circle cx="4" cy="18" r="1" fill="currentColor" /></svg>;
  if (name === 'stats') return <svg {...props}><path d="M5 20V13" /><path d="M12 20V5" /><path d="M19 20V10" /></svg>;
  if (name === 'gear') return <svg {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
  if (name === 'badgeStar') return <svg {...props}><path d="M12 2.5 14.5 7l5 .8-3.6 3.5.9 5-4.8-2.5L7.2 16.3l.9-5L4.5 7.8l5-.8L12 2.5Z" /></svg>;
  if (name === 'info') return <svg {...props}><circle cx="12" cy="12" r="9" /><path d="M12 16v-4" /><circle cx="12" cy="8.2" r="0.8" fill="currentColor" stroke="none" /></svg>;
  if (name === 'sliders') return <svg {...props}><line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" /><circle cx="8" cy="6" r="2" fill="var(--sheet, #fff)" /><circle cx="16" cy="12" r="2" fill="var(--sheet, #fff)" /><circle cx="10" cy="18" r="2" fill="var(--sheet, #fff)" /></svg>;
  if (name === 'download') return <svg {...props}><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 20h14" /></svg>;
  if (name === 'note') return <svg {...props}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6" /><path d="M8 13h8M8 17h5" /></svg>;
  if (name === 'bolt') return <svg {...props}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>;
  return <IconRotateBack size={size} />;
}

function buildCoreDeckOrder(dictData) {
  const keys = Object.keys(dictData || {});
  const withEx = [];
  const plain = [];
  for (const k of keys) {
    const item = dictData[k];
    if (!item || !item.meaning) continue;
    if (Array.isArray(item.examples) && item.examples.length > 0) withEx.push(k);
    else plain.push(k);
  }
  return [...withEx, ...plain];
}

function FitWord({ text, className, maxSize = 62, minSize = 22, onClick, title }) {
  const ref = React.useRef(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const fit = () => {
      const box = el.parentElement;
      if (!box) return;
      const avail = box.clientWidth;
      if (!avail) return;
      let size = maxSize;
      el.style.fontSize = `${size}px`;
      let guard = 0;
      while (size > minSize && el.scrollWidth > avail - 1 && guard < 60) {
        size -= 2;
        el.style.fontSize = `${size}px`;
        guard += 1;
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(fit);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [text, maxSize, minSize]);
  return (
    <button
      ref={ref}
      type="button"
      className={className}
      onClick={onClick}
      title={title}
      style={{ maxWidth: '100%' }}
    >
      {text}
    </button>
  );
}

function GooTabs({ items, value, onChange, ariaLabel, className = '' }) {
  const wrapRef = React.useRef(null);
  const layerRef = React.useRef(null);
  const thumbRef = React.useRef(null);
  const uid = React.useId().replace(/:/g, '');
  const filterId = `goo-${uid}`;
  const geometryRef = React.useRef({ x: 0, w: 0, ready: false });

  const reduced = React.useRef(false);
  React.useEffect(() => {
    try { reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { reduced.current = false; }
  }, []);

  const animRef = React.useRef(0);
  const paintThumb = React.useCallback((x, w, stretch) => {
    const el = thumbRef.current;
    if (!el) return;
    geometryRef.current.visibleX = x;
    geometryRef.current.visibleW = w;
    el.style.transform = `translate3d(${x - stretch / 2}px,0,0)`;
    el.style.width = `${w + stretch}px`;
    el.style.opacity = '1';
  }, []);

  const animateTo = React.useCallback((fromX, fromW, toX, toW) => {
    if (animRef.current) cancelAnimationFrame(animRef.current);
    const reducedNow = reduced.current;
    if (reducedNow) { paintThumb(toX, toW, 0); return; }
    const start = performance.now();
    const tick = (now) => {
      const t = Math.max(0, now - start) / 1000;
      if (t >= 0.62) { paintThumb(toX, toW, 0); animRef.current = 0; return; }
      const decay = Math.exp(-9 * t);
      const cos = Math.cos(8.5 * t);
      const sin = Math.sin(8.5 * t);
      const d = fromX - toX;
      const x = toX + decay * (d * cos + (9 * d) / 8.5 * sin);
      const w = toW + (fromW - toW) * decay * cos;
      const remain = Math.abs(toX - x);
      const stretch = Math.min(42, remain * 0.48) * Math.min(1, t / 0.09);
      paintThumb(x, w, stretch);
      animRef.current = requestAnimationFrame(tick);
    };
    animRef.current = requestAnimationFrame(tick);
  }, [paintThumb]);

  React.useEffect(() => () => { if (animRef.current) cancelAnimationFrame(animRef.current); }, []);

  const measure = React.useCallback((animate) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const segs = Array.from(wrap.querySelectorAll('[data-goo-seg]'));
    const index = Math.max(0, items.findIndex((item) => item.id === value));
    const btn = segs[index];
    if (!btn) return;
    const x = btn.offsetLeft - layerRef.current.offsetLeft;
    const w = btn.offsetWidth;
    const prev = geometryRef.current;
    if (prev.ready && Math.abs(prev.x - x) < 0.5 && Math.abs(prev.w - w) < 0.5) return;
    if (!animate || !prev.ready) {
      cancelAnimationFrame(animRef.current);
      paintThumb(x, w, 0);
    }
    else animateTo(prev.visibleX ?? prev.x, prev.visibleW ?? prev.w, x, w);
    Object.assign(prev, { x, w, ready: true });
  }, [items, value, paintThumb, animateTo]);

  const prevValueRef = React.useRef(value);
  React.useLayoutEffect(() => {
    const changed = prevValueRef.current !== value;
    prevValueRef.current = value;
    measure(changed);
  }, [measure, value]);
  React.useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [measure]);

  const activeIndex = Math.max(0, items.findIndex((item) => item.id === value));

  const onKeyDown = (event) => {
    const key = event.key;
    let next = null;
    if (key === 'ArrowRight' || key === 'ArrowDown') next = items[(activeIndex + 1) % items.length];
    else if (key === 'ArrowLeft' || key === 'ArrowUp') next = items[(activeIndex - 1 + items.length) % items.length];
    else if (key === 'Home') next = items[0];
    else if (key === 'End') next = items[items.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next.id);
    const wrap = wrapRef.current;
    const segs = wrap ? wrap.querySelectorAll('[data-goo-seg]') : null;
    const idx = items.findIndex((item) => item.id === next.id);
    segs?.[idx]?.focus?.({ preventScroll: true });
  };

  return (
    <div
      ref={wrapRef}
      className={`seg-goo${className ? ' ' + className : ''}`}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      <svg className="seg-goo-defs" aria-hidden="true" focusable="false">
        <defs>
          <filter id={filterId} x="-40%" y="-120%" width="180%" height="340%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="blur" />
            <feColorMatrix
              in="blur"
              type="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
            />
          </filter>
        </defs>
      </svg>
      <span
        ref={layerRef}
        className="seg-goo-layer"
        style={{ filter: `url(#${filterId})` }}
        aria-hidden="true"
      >
        <span ref={thumbRef} className="seg-goo-thumb" />
      </span>
      {items.map((item, index) => {
        const on = item.id === value;
        const near = Math.abs(index - activeIndex) === 1;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            data-goo-seg
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            aria-label={item.ariaLabel || item.label}
            title={item.title || item.label}
            className={`seg-goo-btn${on ? ' is-on' : ''}${near ? ' is-near' : ''}${item.icon ? ' has-icon' : ''}${!item.label ? ' is-icon-only' : ''}`}
            onClick={() => onChange(item.id)}
          >
            {item.icon ? <span className="seg-goo-ico" aria-hidden="true">{item.icon}</span> : null}
            {item.label ? <span className="seg-goo-label">{item.label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * 高 DPR 双层压感手写画板（墨纸默写台核心）
 * - 双层 Canvas：staticCanvas 渲染已落定笔画；liveCanvas 60/120fps 绘制当前动态笔锋
 * - 适配华为/荣耀手写笔（不校验 isPrimary + 真实压感平方根曲线 + 首次检测自动防误触）
 * - 支持英文四线格 / 中文方格 / 横线纸 / 素棉纸背景与「描红临摹」字帖水印
 * ============================================================================ */
function resolveInkHex(colorId, isDark) {
  const spec = SPELL_INK_PALETTE.find((c) => c.id === colorId) || SPELL_INK_PALETTE[0];
  return isDark ? spec.dark : spec.light;
}

function pointSegDistSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function strokeHitTest(stroke, x, y, radius = 18) {
  const pts = stroke?.points;
  if (!pts || !pts.length) return false;
  const rSq = (radius + (stroke.width || 2.5) * 0.5) ** 2;
  if (pts.length === 1) {
    const dx = pts[0][0] - x;
    const dy = pts[0][1] - y;
    return dx * dx + dy * dy <= rSq;
  }
  for (let i = 1; i < pts.length; i += 1) {
    if (pointSegDistSq(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= rSq) return true;
  }
  return false;
}

function computeStrokeSegmentWidth(p0, p1, baseWidth, hasRealPressure) {
  if (hasRealPressure) {
    const avgP = ((p0[2] ?? 0.5) + (p1[2] ?? 0.5)) * 0.5;
    const clamped = Math.max(0, Math.min(1, avgP));
    const factor = 0.38 + (1.62 - 0.38) * Math.sqrt(clamped);
    return Math.max(0.9, baseWidth * factor);
  }
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dt = Math.max(1, (p1[3] || 16) - (p0[3] || 0));
  const speed = Math.hypot(dx, dy) / dt;
  const speedFactor = 1.16 - Math.min(0.42, speed * 0.15);
  return Math.max(1.1, baseWidth * speedFactor);
}

function drawInkStroke(ctx, stroke, isDark) {
  const pts = stroke?.points;
  if (!ctx || !pts || !pts.length) return;
  const hex = resolveInkHex(stroke.color, isDark);
  const baseWidth = Number(stroke.width) || 2.5;
  const hasRealPressure = pts.some((pt) => Number.isFinite(pt[2]) && pt[2] > 0 && Math.abs(pt[2] - 0.5) > 0.002);

  ctx.save();
  ctx.fillStyle = hex;
  ctx.strokeStyle = hex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    const r = (hasRealPressure ? baseWidth * (0.45 + 1.15 * Math.sqrt(Math.max(0, Math.min(1, pts[0][2])))) : baseWidth) * 0.55;
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], Math.max(0.8, r), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  let prevMidX = pts[0][0];
  let prevMidY = pts[0][1];
  for (let i = 1; i < pts.length; i += 1) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const midX = i === pts.length - 1 ? p1[0] : (p0[0] + p1[0]) * 0.5;
    const midY = i === pts.length - 1 ? p1[1] : (p0[1] + p1[1]) * 0.5;
    ctx.beginPath();
    ctx.lineWidth = computeStrokeSegmentWidth(p0, p1, baseWidth, hasRealPressure);
    ctx.moveTo(prevMidX, prevMidY);
    ctx.quadraticCurveTo(p0[0], p0[1], midX, midY);
    ctx.stroke();
    prevMidX = midX;
    prevMidY = midY;
  }
  ctx.restore();
}

function SpellingInkCanvas({
  strokes,
  onChangeStrokes,
  inkColor = 'ink',
  nibWidth = 2.3,
  tool = 'pen',
  paperStyle = 'fourline',
  penOnly = false,
  onPenDetected,
  ghostWord = '',
  emptyHint = '在纸面落笔默写英文…',
  ariaLabel = '拼写手写画板',
}) {
  const wrapRef = useRefV(null);
  const staticCanvasRef = useRefV(null);
  const liveCanvasRef = useRefV(null);
  const sizeRef = useRefV({ width: 0, height: 0, dpr: 1 });
  const draftRef = useRefV(null);
  const eraseRef = useRefV({ active: false, pointerId: null });
  const [eraserCursor, setEraserCursor] = useStateV(null);
  const [isDark, setIsDark] = useStateV(() => document.documentElement.getAttribute('data-theme') === 'dark');

  const strokesRef = useRefV(strokes);
  strokesRef.current = strokes;

  useEffectV(() => {
    const checkTheme = () => setIsDark(document.documentElement.getAttribute('data-theme') === 'dark');
    checkTheme();
    const mo = new MutationObserver(checkTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  const repaintStatic = useCallbackV(() => {
    const canvas = staticCanvasRef.current;
    const { width, height, dpr } = sizeRef.current;
    if (!canvas || !width || !height) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const s of (strokesRef.current || [])) {
      drawInkStroke(ctx, s, isDark);
    }
  }, [isDark]);

  const paintLive = useCallbackV(() => {
    const canvas = liveCanvasRef.current;
    const { width, height, dpr } = sizeRef.current;
    if (!canvas || !width || !height) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (draftRef.current) {
      drawInkStroke(ctx, draftRef.current, isDark);
    }
  }, [isDark]);

  useLayoutEffectV(() => {
    const wrap = wrapRef.current;
    const sCanvas = staticCanvasRef.current;
    const lCanvas = liveCanvasRef.current;
    if (!wrap || !sCanvas || !lCanvas) return undefined;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      sizeRef.current = { width, height, dpr };
      for (const c of [sCanvas, lCanvas]) {
        c.width = Math.round(width * dpr);
        c.height = Math.round(height * dpr);
      }
      repaintStatic();
      paintLive();
    };
    resize();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [repaintStatic, paintLive]);

  useEffectV(() => {
    repaintStatic();
  }, [strokes, isDark, repaintStatic]);

  const localPoint = (e) => {
    const rect = liveCanvasRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0, 0.5, performance.now()];
    return [
      Math.round((e.clientX - rect.left) * 10) / 10,
      Math.round((e.clientY - rect.top) * 10) / 10,
      Number.isFinite(e.pressure) ? e.pressure : 0.5,
      e.timeStamp || performance.now(),
    ];
  };

  const eraseAt = (x, y) => {
    const current = strokesRef.current || [];
    if (!current.length) return;
    if (!current.some((s) => strokeHitTest(s, x, y, 18))) return;
    onChangeStrokes((prev) => (prev || []).filter((s) => !strokeHitTest(s, x, y, 18)));
  };

  const handlePointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 华为/荣耀手写笔经常上报 isPrimary=false，且部分笔/触控事件 button 可能为 -1
    if (e.pointerType === 'pen') {
      onPenDetected?.();
    } else if (penOnly && e.pointerType === 'touch') {
      return;
    } else if (e.pointerType === 'touch' && ((e.width && e.width > 36) || (e.height && e.height > 36))) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const target = liveCanvasRef.current;
    try { target?.setPointerCapture?.(e.pointerId); } catch (_) {}

    const pt = localPoint(e);
    if (tool === 'eraser') {
      eraseRef.current = { active: true, pointerId: e.pointerId };
      setEraserCursor({ x: pt[0], y: pt[1] });
      eraseAt(pt[0], pt[1]);
      return;
    }

    draftRef.current = {
      id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      pointerId: e.pointerId,
      color: inkColor,
      width: nibWidth,
      points: [pt],
    };
    paintLive();
  };

  const handlePointerMove = (e) => {
    if (eraseRef.current.active && eraseRef.current.pointerId === e.pointerId) {
      e.preventDefault();
      e.stopPropagation();
      const rawEvents = e.nativeEvent?.getCoalescedEvents?.();
      const events = rawEvents && rawEvents.length ? rawEvents : [e];
      let lastPt = null;
      for (const sample of events) {
        const pt = localPoint(sample);
        eraseAt(pt[0], pt[1]);
        lastPt = pt;
      }
      if (lastPt) setEraserCursor({ x: lastPt[0], y: lastPt[1] });
      return;
    }

    const draft = draftRef.current;
    if (!draft || draft.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const rawEvents = e.nativeEvent?.getCoalescedEvents?.();
    const events = rawEvents && rawEvents.length ? rawEvents : [e];
    let appended = false;
    for (const sample of events) {
      const nextPt = localPoint(sample);
      const last = draft.points[draft.points.length - 1];
      if (Math.hypot(nextPt[0] - last[0], nextPt[1] - last[1]) >= 0.75) {
        draft.points.push(nextPt);
        appended = true;
      }
    }
    if (appended) paintLive();
  };

  const finishPointer = (e) => {
    if (eraseRef.current.active && eraseRef.current.pointerId === e.pointerId) {
      eraseRef.current = { active: false, pointerId: null };
      setEraserCursor(null);
      return;
    }
    const draft = draftRef.current;
    if (!draft || draft.pointerId !== e.pointerId) return;
    draftRef.current = null;
    paintLive();
    if (e.type !== 'pointercancel' && draft.points.length > 0) {
      const cleanPts = draft.points.map(([x, y, p]) => [x, y, Math.round((p ?? 0.5) * 1000) / 1000]);
      const newStroke = { id: draft.id, color: draft.color, width: draft.width, points: cleanPts };
      onChangeStrokes((prev) => [...(prev || []), newStroke]);
    }
  };

  const ghostFontSize = ghostWord
    ? Math.max(36, Math.min(78, Math.round(540 / Math.max(6, ghostWord.length * 0.62))))
    : 74;

  const renderPaperLines = () => {
    if (paperStyle === 'blank') return null;
    if (paperStyle === 'grid') return <div className="vs-paper-grid" aria-hidden="true" />;
    if (paperStyle === 'lined') {
      return <div className="vs-paper-lined" aria-hidden="true" />;
    }
    return (
      <div className="vs-paper-fourline" aria-hidden="true">
        <div className="vs-fl-band">
          <i className="vs-fl-top" />
          <i className="vs-fl-mid" />
          <i className="vs-fl-base" />
          <i className="vs-fl-bot" />
          {ghostWord && (
            <span className="vs-fl-ghost" style={{ fontSize: `${ghostFontSize}px` }}>
              {ghostWord}
            </span>
          )}
        </div>
        <div className="vs-fl-band is-secondary">
          <i className="vs-fl-top" />
          <i className="vs-fl-mid" />
          <i className="vs-fl-base" />
          <i className="vs-fl-bot" />
        </div>
      </div>
    );
  };

  return (
    <div
      ref={wrapRef}
      className={`vs-canvas-stage paper-${paperStyle}${tool === 'eraser' ? ' is-eraser' : ''}`}
    >
      {renderPaperLines()}

      {ghostWord && paperStyle !== 'fourline' && (
        <div className="vs-ghost-trace" aria-hidden="true">
          <span style={{ fontSize: `${ghostFontSize}px` }}>{ghostWord}</span>
        </div>
      )}

      {emptyHint && !ghostWord && (!strokes || strokes.length === 0) && (
        <div className="vs-canvas-placeholder" aria-hidden="true">
          <span>{emptyHint}</span>
        </div>
      )}

      <canvas ref={staticCanvasRef} className="vs-canvas-layer" aria-hidden="true" />
      <canvas
        ref={liveCanvasRef}
        className="vs-canvas-layer is-live"
        aria-label={ariaLabel}
        style={{ touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onLostPointerCapture={finishPointer}
        onTouchStart={(e) => {
          if (penOnly) return;
          e.stopPropagation();
        }}
        onTouchMove={(e) => {
          if (penOnly) return;
          e.stopPropagation();
        }}
      />

      {eraserCursor && tool === 'eraser' && (
        <div
          className="vs-eraser-ring"
          aria-hidden="true"
          style={{ left: `${eraserCursor.x}px`, top: `${eraserCursor.y}px` }}
        />
      )}
    </div>
  );
}

const SPELL_HAN = /[\u3400-\u9fff]/;

// 首次换方向时，把刚刚看到答案的词留到后面；从单词卡点进来则优先练指定词。
function buildSpellingQueue(words, firstWord, deferWord, resolveTranslation) {
  const queue = [];
  const seen = new Set();
  const add = (word) => {
    const key = String(word || '').toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    if (resolveTranslation) {
      if (!/[a-z]/i.test(word) || SPELL_HAN.test(word)) return;
      const meaning = resolveTranslation(word)?.meaning || '';
      if (!SPELL_HAN.test(meaning) || /^(?:暂无(?:离线|中文)?释义|[（(]?暂未获取到释义)/.test(meaning)) return;
    }
    queue.push(word);
  };
  add(firstWord);
  for (const word of words) {
    add(word);
    if (queue.length >= 20) break;
  }
  if (!firstWord && queue.length > 1 && queue[0].toLowerCase() === deferWord?.toLowerCase()) {
    queue.push(queue.shift());
  }
  return queue;
}

// 两个方向各自保留进度和草稿，只挂载当前画板。
function useSpellingRound(initialPaper) {
  const [queue, setQueue] = useStateV(null);
  const [idx, setIdx] = useStateV(0);
  const [revealed, setRevealed] = useStateV(false);
  const [tracing, setTracing] = useStateV(false);
  const [typedValue, setTypedValue] = useStateV('');
  const [typedVerdict, setTypedVerdict] = useStateV(null);
  const [strokes, setStrokes] = useStateV([]);
  const [paperStyle, setPaperStyle] = useStateV(initialPaper);
  const [stats, setStats] = useStateV({ done: 0, correct: 0, combo: 0, maxCombo: 0, missed: [] });
  const [sessionDone, setSessionDone] = useStateV(false);

  const clearAnswer = () => {
    setRevealed(false);
    setTracing(false);
    setTypedValue('');
    setTypedVerdict(null);
    setStrokes([]);
  };
  return {
    queue, setQueue, idx, setIdx, revealed, setRevealed, tracing, setTracing,
    typedValue, setTypedValue, typedVerdict, setTypedVerdict, strokes, setStrokes,
    paperStyle, setPaperStyle, stats, setStats, sessionDone, setSessionDone, clearAnswer,
  };
}

function SpellingAtelier({
  poolWords,
  focusWord,
  resolveCardData,
  ensureInVocab,
  onGrade,
  accent,
  prefs,
  direction,
  onDirectionChange,
  onShowToast,
}) {
  const Srs = window.SrsEngine;
  const toChinese = direction === 'en-zh';
  const english = useSpellingRound('fourline');
  const chinese = useSpellingRound('grid');
  const other = toChinese ? english : chinese;
  const {
    queue: savedQueue, setQueue, idx, setIdx, revealed, setRevealed, tracing, setTracing,
    typedValue, setTypedValue, typedVerdict, setTypedVerdict, strokes, setStrokes,
    paperStyle, setPaperStyle, stats, setStats, sessionDone, setSessionDone, clearAnswer,
  } = toChinese ? chinese : english;
  const [inputMode, setInputMode] = useStateV('canvas'); // 'canvas' | 'keyboard'
  const [showExample, setShowExample] = useStateV(true);
  const [inkColor, setInkColor] = useStateV('ink');
  const [nibWidth, setNibWidth] = useStateV(SPELL_NIB_WIDTHS[0].value);
  const [tool, setTool] = useStateV('pen');
  const [penOnly, setPenOnly] = useStateV(false);
  const penTipShownRef = useRefV(false);
  const keyboardRef = useRefV(null);
  const composingRef = useRefV(false);
  const resolveTranslation = toChinese ? resolveCardData : null;
  const deferWord = other.queue?.[other.idx];
  // 直接显示首题，异步词库到齐后再固定非空题序，避免评分触发的排序打乱本轮。
  const queue = useMemoV(() => savedQueue || buildSpellingQueue(poolWords, focusWord, deferWord, resolveTranslation),
    [savedQueue, poolWords, focusWord, deferWord, resolveTranslation]);
  useEffectV(() => {
    if (!savedQueue && queue.length) setQueue(queue);
  }, [savedQueue, queue, setQueue]);

  const restart = (words = poolWords) => {
    setQueue(buildSpellingQueue(words, null, null, resolveTranslation));
    setIdx(0);
    clearAnswer();
    setTool('pen');
    setStats({ done: 0, correct: 0, combo: 0, maxCombo: 0, missed: [] });
    setSessionDone(false);
  };

  const currentWord = queue[idx] || '';
  const card = useMemoV(() => (currentWord ? resolveCardData(currentWord) : null), [currentWord, resolveCardData]);
  const quotation = !toChinese && card ? (card.savedSentence || card.dictExamples?.[0]?.en || '') : '';
  const quotationZh = useMemoV(() => {
    if (!card || !quotation) return '';
    const hitEx = (card.dictExamples || []).find((ex) => ex?.en?.trim() === quotation.trim());
    return hitEx?.zh || '';
  }, [card, quotation]);

  useEffectV(() => {
    composingRef.current = false;
    if (inputMode === 'keyboard' && card && !revealed && !sessionDone) {
      const timer = setTimeout(() => keyboardRef.current?.focus?.({ preventScroll: true }), 40);
      return () => clearTimeout(timer);
    }
  }, [inputMode, direction, currentWord, idx, revealed, sessionDone]);

  const handlePenDetected = useCallbackV(() => {
    if (!penTipShownRef.current) {
      penTipShownRef.current = true;
      setPenOnly(true);
      onShowToast?.('已检测到手写笔，自动开启「仅笔书写」防掌触');
    }
  }, [onShowToast]);

  const handleReveal = (fromForgot = false) => {
    if (!card || revealed) return;
    // 中文可有多义、近义表达，核对时只展示参考释义，不用英文拼写距离判错。
    if (toChinese) {
      // 回车核对时收起软键盘，给释义和原答案腾出空间。
      keyboardRef.current?.blur();
    } else if (inputMode === 'keyboard') {
      const verdict = fromForgot ? 'wrong' : Srs?.spellingVerdict?.(typedValue, card.word);
      if (verdict) setTypedVerdict({ verdict, typed: typedValue.trim() });
    }
    setRevealed(true);
    setTool('pen');
    if (prefs?.autoPlay && typeof speakWordOrPhrase === 'function') {
      speakWordOrPhrase(card.word, accent, { auto: true });
    }
  };

  const handleSelfGrade = (grade) => {
    if (!card) return;
    const entry = ensureInVocab(card.word);
    onGrade?.(card.word, grade, toChinese ? 'translation_en_zh' : 'spelling_canvas', entry);

    const isPass = grade >= 3;
    const isHard = grade === 2;
    const nextCombo = isPass ? stats.combo + 1 : 0;
    const nextMaxCombo = Math.max(stats.maxCombo, nextCombo);

    let nextQueue = queue;
    const nextMissed = [...stats.missed];
    if (grade === 1) {
      if (!nextMissed.some((w) => w.toLowerCase() === card.word.toLowerCase())) {
        nextMissed.push(card.word);
      }
      // 写错的词插到 3 题后当场再巩固一次（仅限第一次插回）
      const alreadyAttempted = queue.slice(0, idx).some((w) => w.toLowerCase() === card.word.toLowerCase());
      if (!alreadyAttempted && queue.length < 32) {
        const insertAt = Math.min(queue.length, idx + 4);
        nextQueue = [...queue.slice(0, insertAt), card.word, ...queue.slice(insertAt)];
        setQueue(nextQueue);
      }
    } else if (isHard && !nextMissed.some((w) => w.toLowerCase() === card.word.toLowerCase())) {
      nextMissed.push(card.word);
    }

    setStats({
      done: stats.done + 1,
      correct: stats.correct + (isPass ? 1 : 0),
      combo: nextCombo,
      maxCombo: nextMaxCombo,
      missed: nextMissed,
    });

    const nextIdx = idx + 1;
    if (nextIdx >= nextQueue.length) {
      setSessionDone(true);
    } else {
      setIdx(nextIdx);
      clearAnswer();
      setTool('pen');
    }
  };

  const paperModes = toChinese ? CHINESE_PAPER_MODES : SPELL_PAPER_MODES;
  const cyclePaper = () => {
    const order = paperModes.map((m) => m.id);
    const next = order[(order.indexOf(paperStyle) + 1) % order.length];
    setPaperStyle(next);
  };

  const currentPaperLabel = paperModes.find((m) => m.id === paperStyle).label;
  const directionTabs = (
    <GooTabs
      className="vs-direction is-equal"
      ariaLabel="默写方向"
      value={direction}
      items={SPELL_DIRECTIONS}
      onChange={(next) => {
        if (next === direction) return;
        setTool('pen');
        onDirectionChange(next);
      }}
    />
  );

  if (!queue.length) {
    return (
      <div className="vocab-board vs-spell-empty-wrap">
        <div className="vfeed-empty">
          {directionTabs}
          <h3>{toChinese && poolWords.length ? '本词本暂无可练习的中文释义' : '暂无可默写单词'}</h3>
          <p>请切换到有中文释义的词本，或选择「核心词海」开始练习。</p>
        </div>
      </div>
    );
  }

  if (sessionDone) {
    const accuracy = stats.done ? Math.round((stats.correct / stats.done) * 100) : 0;
    return (
      <div className="vocab-board vs-spell-summary-board">
        <div className="vs-spell-summary" data-testid="spelling-summary">
          {directionTabs}
          <div className="vs-sum-badge">{toChinese ? '英译中' : '中译英'} · 本轮已完成</div>
          <h2 className="vs-sum-title">落笔见真章</h2>
          <div className="vs-sum-metrics">
            <div className="vs-sum-stat">
              <span>完成题数</span>
              <strong>{stats.done}</strong>
            </div>
            <div className="vs-sum-stat">
              <span>{toChinese ? '译对率' : '拼对率'}</span>
              <strong>{accuracy}%</strong>
            </div>
            <div className="vs-sum-stat">
              <span>最高连对</span>
              <strong>×{stats.maxCombo}</strong>
            </div>
          </div>

          {stats.missed.length > 0 ? (
            <div className="vs-sum-missed">
              <div className="vs-sum-missed-head">
                <strong>需重点巩固（{stats.missed.length} 词）</strong>
                <span>轻点可听发音</span>
              </div>
              <div className="vs-sum-missed-chips">
                {stats.missed.map((w) => {
                  const cd = resolveCardData(w);
                  return (
                    <button
                      key={w}
                      type="button"
                      className="vs-sum-word-chip"
                      onClick={() => speakWordOrPhrase?.(w, accent)}
                    >
                      <strong>{w}</strong>
                      <span>{Srs?.shortMeaning ? Srs.shortMeaning(cd?.meaning || '') : (cd?.meaning || '')}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="vs-sum-perfect">{toChinese ? '本轮全部译对了。' : '本轮零失误全部拼对，记忆十分稳固。'}</p>
          )}

          <div className="vs-sum-actions">
            {stats.missed.length > 0 && (
              <button
                type="button"
                className="btn-warm"
                onClick={() => restart(stats.missed)}
              >
                只练错词 ({stats.missed.length})
              </button>
            )}
            <button
              type="button"
              className="btn-ink"
              onClick={() => restart()}
            >
              再来一轮
            </button>
          </div>
        </div>
      </div>
    );
  }

  const progressPct = Math.min(100, Math.round(((idx + 1) / Math.max(1, queue.length)) * 100));
  const accuracyPct = stats.done > 0 ? Math.round((stats.correct / stats.done) * 100) : null;

  return (
    <div className="vs-spell-shell" data-testid="spelling-atelier" data-direction={direction} data-input={inputMode}>
      {/* 英译中在题面原位揭晓，不移动右侧笔迹。 */}
      <aside className="vs-spell-prompt">
        <div className="vs-prompt-meta">
          {directionTabs}
          <div className="vs-prompt-tools">
            {quotation && (
              <button
                type="button"
                className={`vs-chip-btn${showExample ? ' is-on' : ''}`}
                onClick={() => setShowExample((v) => !v)}
                aria-pressed={showExample}
              >
                例句
              </button>
            )}
            {stats.done > 0 && (
              <button
                type="button"
                className="vs-chip-btn"
                onClick={() => setSessionDone(true)}
              >
                结卷
              </button>
            )}
          </div>
        </div>

        <div className="vs-prompt-progress-row">
          <span className="vs-prompt-count">{String(idx + 1).padStart(2, '0')} / {String(queue.length).padStart(2, '0')}</span>
          <div className="vs-prompt-bar" aria-hidden="true">
            <i style={{ width: `${progressPct}%` }} />
          </div>
          {stats.combo >= 2 && <span className="vs-combo-badge">连对 ×{stats.combo}</span>}
          {accuracyPct !== null && <span className="vs-acc-txt">正确率 {accuracyPct}%</span>}
        </div>

        <div className="vs-prompt-body" key={`${direction}-${idx}`}>
          {toChinese ? (
            <div className="vs-translation-word" lang="en">
              <FitWord
                className="vs-feed-word-btn"
                maxSize={56}
                text={card.word}
                onClick={() => speakWordOrPhrase?.(card.word, accent)}
                title="轻点单词发音"
              />
              <div className="vs-feed-phon-row">
                {card.phonetic && !SPELL_HAN.test(card.phonetic) && <span className="vs-feed-phonetic">{card.phonetic}</span>}
                <button type="button" className="vs-feed-speak-pill" aria-label={`朗读 ${card.word}`}
                  onClick={() => speakWordOrPhrase?.(card.word, accent)}>
                  <IconVolume size={16} />
                </button>
              </div>
            </div>
          ) : (
            <div className="vs-prompt-kicker-row">
              <span className="vs-prompt-kicker">看义默写</span>
              {card?.pos && <span className="vs-prompt-pos">{card.pos}</span>}
              {card?.saved && <span className="vocab-stage-pill" data-stage={entryStageBadge(card.saved).id}>{entryStageBadge(card.saved).label}</span>}
            </div>
          )}

          {(!toChinese || revealed) && (
            <div className="vs-prompt-meaning" data-testid={toChinese ? 'spell-answer-banner' : undefined}>
              {toChinese && <div className="vs-prompt-kicker">参考释义</div>}
              {card?.senseRows?.length
                ? <LookupSenseList rows={card.senseRows} />
                : <p className="vs-prompt-plain">{card?.meaning || '暂无释义'}</p>}
            </div>
          )}

          {showExample && quotation && (
            <div className="vs-prompt-example">
              <p className="vs-prompt-ex-en" lang="en">
                {renderMaskedSentenceSegments(quotation, card.word, revealed)}
              </p>
              {revealed && quotationZh && (
                <p className="vs-prompt-ex-zh">{quotationZh}</p>
              )}
            </div>
          )}
        </div>

        <div className="vs-prompt-foot">
          {!revealed ? (
            <div className="vs-prompt-actions">
              <button
                type="button"
                className="btn-ink vs-check-btn"
                data-testid="spell-reveal-btn"
                onClick={() => handleReveal(false)}
              >
                {toChinese ? '核对释义' : '核对答案'}
              </button>
              <button
                type="button"
                className="btn-soft vs-forgot-btn"
                onClick={() => handleReveal(true)}
              >
                忘了
              </button>
            </div>
          ) : (
            <div className="vs-grade-row" role="group" aria-label={toChinese ? '英译中自评' : '拼写自评'}>
              <button
                type="button"
                className={`vs-grade-btn is-wrong${typedVerdict?.verdict === 'wrong' ? ' is-suggested' : ''}`}
                data-testid="spell-grade-wrong"
                onClick={() => handleSelfGrade(1)}
              >
                <strong>{toChinese ? '译错了' : '写错了'}</strong>
                <span>稍后重默</span>
              </button>
              <button
                type="button"
                className={`vs-grade-btn is-hard${typedVerdict?.verdict === 'close' ? ' is-suggested' : ''}`}
                onClick={() => handleSelfGrade(2)}
              >
                <strong>犹豫</strong>
                <span>加强巩固</span>
              </button>
              <button
                type="button"
                className={`vs-grade-btn is-right${typedVerdict?.verdict === 'exact' ? ' is-suggested' : ''}`}
                data-testid="spell-grade-right"
                onClick={() => handleSelfGrade(3)}
              >
                <strong>{toChinese ? '译对了' : '拼对了'}</strong>
                <span>下一词</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* 右栏：墨纸画板（揭晓对比浮条 + 高 DPR 压感画布 / 键盘切换 + 悬浮笔具坞） */}
      <section className="vs-spell-board" aria-label="默写画板区域">
        {!toChinese && revealed && card && (
          <div className="vs-reveal-banner" data-testid="spell-answer-banner">
            <div className="vs-reveal-word-group">
              <strong className="vs-reveal-word" lang="en">{card.word}</strong>
              {card.phonetic && <span className="vs-reveal-phonetic">{card.phonetic}</span>}
              <button
                type="button"
                className="vfeed-speak-pill"
                aria-label={`朗读 ${card.word}`}
                onClick={() => speakWordOrPhrase?.(card.word, accent)}
              >
                <IconVolume size={15} />
              </button>
            </div>
            {inputMode === 'canvas' && (
              <button
                type="button"
                className={`vs-trace-btn${tracing ? ' is-active' : ''}`}
                onClick={() => {
                  const next = !tracing;
                  setTracing(next);
                  if (next) {
                    setStrokes([]);
                    setTool('pen');
                  }
                }}
              >
                <VIcon name="trace" size={14} />
                <span>{tracing ? '退出描红' : '描红再写'}</span>
              </button>
            )}
          </div>
        )}

        <div className="vs-board-stage" key={direction}>
          {inputMode === 'canvas' ? (
            <SpellingInkCanvas
              strokes={strokes}
              onChangeStrokes={setStrokes}
              inkColor={inkColor}
              nibWidth={nibWidth}
              tool={tool}
              paperStyle={paperStyle}
              penOnly={penOnly}
              onPenDetected={handlePenDetected}
              ghostWord={revealed && tracing && card ? card.word : ''}
              ariaLabel={toChinese ? '中文释义手写画板' : '拼写手写画板'}
              emptyHint={toChinese ? (revealed ? '' : '在这里写出中文释义') : '用笔或手指在纸上写出英文…'}
            />
          ) : (
            <div className={`vs-keyboard-stage paper-${paperStyle}`}>
              {paperStyle === 'fourline' && (
                <div className="vs-paper-fourline" aria-hidden="true">
                  <div className="vs-fl-band">
                    <i className="vs-fl-top" />
                    <i className="vs-fl-mid" />
                    <i className="vs-fl-base" />
                    <i className="vs-fl-bot" />
                  </div>
                </div>
              )}
              {!toChinese && paperStyle === 'lined' && <div className="vs-paper-lined" aria-hidden="true" />}
              <form
                className="vs-keyboard-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (composingRef.current) return;
                  if (!revealed) handleReveal(false);
                  else if (typedVerdict) handleSelfGrade(typedVerdict.verdict === 'exact' ? 3 : typedVerdict.verdict === 'close' ? 2 : 1);
                }}
              >
                <input
                  ref={keyboardRef}
                  type="text"
                  className={`vs-keyboard-input${revealed && typedVerdict ? ` is-${typedVerdict.verdict}` : ''}`}
                  data-testid="spell-keyboard-input"
                  autoCapitalize="none"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck="false"
                  readOnly={revealed}
                  lang={toChinese ? 'zh-CN' : 'en'}
                  aria-label={toChinese ? '输入中文释义' : '输入英文拼写'}
                  placeholder={toChinese ? (revealed ? '未作答' : '输入中文释义，回车核对') : '键入英文拼写，回车核对…'}
                  onCompositionStart={() => { composingRef.current = true; }}
                  onCompositionEnd={() => { composingRef.current = false; }}
                  value={typedValue}
                  onChange={(e) => setTypedValue(e.target.value)}
                />
                {revealed && typedVerdict && (
                  <div className={`vs-keyboard-verdict is-${typedVerdict.verdict}`}>
                    {typedVerdict.verdict === 'exact'
                      ? '拼写完全正确'
                      : typedVerdict.verdict === 'close'
                        ? `非常接近（你输入：${typedVerdict.typed || '空'}）`
                        : `拼写有误（你输入：${typedVerdict.typed || '空'}）`}
                  </div>
                )}
              </form>
            </div>
          )}
        </div>

        {/* 底部悬浮精工笔具坞 */}
        <div className="vs-ink-dock" role="toolbar" aria-label="画板工具栏">
          {inputMode === 'canvas' && (
            <>
              <div className="vs-dock-colors" role="group" aria-label="墨水颜色">
                {SPELL_INK_PALETTE.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`vs-dock-dot${inkColor === c.id && tool === 'pen' ? ' is-on' : ''}`}
                    aria-label={c.label}
                    title={c.label}
                    style={{ '--dot-light': c.light, '--dot-dark': c.dark }}
                    onClick={() => { setInkColor(c.id); setTool('pen'); }}
                  />
                ))}
              </div>

              <span className="vs-dock-sep" aria-hidden="true" />

              <div className="vs-dock-nibs" role="group" aria-label="笔锋粗细">
                {SPELL_NIB_WIDTHS.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className={`vs-dock-btn${nibWidth === n.value && tool === 'pen' ? ' is-on' : ''}`}
                    aria-label={n.label}
                    title={n.label}
                    onClick={() => { setNibWidth(n.value); setTool('pen'); }}
                  >
                    <i className={`vs-nib-preview is-${n.id}`} />
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`vs-dock-btn${tool === 'eraser' ? ' is-on' : ''}`}
                aria-label="橡皮擦"
                title="橡皮擦（划过笔画即可擦除）"
                onClick={() => setTool((t) => (t === 'eraser' ? 'pen' : 'eraser'))}
              >
                <VIcon name="eraser" size={16} />
              </button>

              <span className="vs-dock-sep vs-dock-break" aria-hidden="true" />

              <button
                type="button"
                className="vs-dock-btn vs-dock-pill"
                aria-label={`切换纸纹，当前 ${currentPaperLabel}`}
                title={`切换纸纹（${paperModes.map((m) => m.label).join(' / ')}）`}
                onClick={cyclePaper}
              >
                <VIcon name="paper" size={14} />
                <span>{currentPaperLabel}</span>
              </button>

              <button
                type="button"
                className={`vs-dock-btn vs-dock-pill${penOnly ? ' is-on' : ''}`}
                aria-label="切换仅手写笔防误触"
                aria-pressed={penOnly}
                title={penOnly ? '当前仅手写笔可写（防掌触）' : '当前笔和手指皆可写'}
                onClick={() => setPenOnly((v) => !v)}
              >
                <VIcon name="stylus" size={14} />
                <span>{penOnly ? '仅笔' : '触控'}</span>
              </button>

              <button
                type="button"
                className="vs-dock-btn"
                aria-label="撤销上一笔"
                title="撤销上一笔"
                disabled={!strokes.length}
                onClick={() => setStrokes((prev) => prev.slice(0, -1))}
              >
                <VIcon name="undo" size={16} />
              </button>

              <button
                type="button"
                className="vs-dock-btn"
                aria-label="清空画板"
                title="清空画板"
                disabled={!strokes.length}
                onClick={() => setStrokes([])}
              >
                <VIcon name="clear" size={16} />
              </button>

              <span className="vs-dock-sep" aria-hidden="true" />
            </>
          )}

          {!toChinese && inputMode === 'keyboard' && (
            <>
              <button
                type="button"
                className="vs-dock-btn vs-dock-pill"
                onClick={cyclePaper}
              >
                <VIcon name="paper" size={14} />
                <span>{currentPaperLabel}</span>
              </button>
              <span className="vs-dock-sep" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            className="vs-dock-btn vs-dock-pill"
            data-testid="spell-mode-toggle"
            aria-label={inputMode === 'canvas' ? '切换为键盘输入' : '切换为手写画板'}
            onClick={() => setInputMode((m) => (m === 'canvas' ? 'keyboard' : 'canvas'))}
          >
            <VIcon name={inputMode === 'canvas' ? 'keyboard' : 'pen'} size={15} />
            <span>{inputMode === 'canvas' ? '键盘' : '画板'}</span>
          </button>
        </div>
      </section>
    </div>
  );
}

/* ============================================================================
 * 词条档案卡 WordDossierCard（复用于词表右侧常驻面板与高定详情弹窗）
 * ============================================================================ */
function WordDossierCard({
  entry,
  card,
  accent,
  vocabMap,
  readingBookName = '拾词手札',
  onSpeak,
  onToggleStar,
  onSpell,
  onEnsureInVocab,
  onUpdateEntry,
  onSetMastery,
  onRemoveMany,
  onClose,
  showClose = false,
  onShowToast,
  titleId,
}) {
  const Srs = window.SrsEngine;
  const [noteDraft, setNoteDraft] = useStateV(entry?.note || '');

  useEffectV(() => {
    setNoteDraft(entry?.note || '');
  }, [entry?.word, entry?.note]);

  if (!entry || !card) {
    return (
      <div className="vs-dossier-empty">
        <VIcon name="note" size={28} />
        <strong>选择左侧任意词条</strong>
        <p>在此查阅完整释义、词根词缀拆解、原句语境与个人联想笔记。</p>
      </div>
    );
  }

  const srs = entrySrs(entry);
  const badge = entryStageBadge(entry);
  const morph = Srs?.analyzeMorphemes ? Srs.analyzeMorphemes(entry.word) : null;
  const hasMorph = Boolean(morph && (morph.prefix || morph.root || morph.suffix));
  const dictEx = card.dictExamples?.[0];
  const quotation = card.savedSentence || dictEx?.en || '';
  const quotationZh = quotation && dictEx?.en && quotation.trim() === dictEx.en.trim() ? dictEx.zh : '';
  const dueTxt = badge.id === 'new' ? '未开始' : formatDueText(entry);
  const wKey = entry.word.toLowerCase();

  return (
    <div className="vs-dossier" data-tone={vocabularyTone(entry.word)}>
      <header className="vs-dossier-head">
        <span className="vs-dossier-watermark" aria-hidden="true">
          {entry.word.charAt(0).toUpperCase()}
        </span>
        <div className="vs-dossier-head-top">
          <div className="vs-dossier-title-col">
            {titleId
              ? <h2 id={titleId} className="vs-dossier-word">{entry.word}</h2>
              : <h2 className="vs-dossier-word">{entry.word}</h2>}
            <div className="vs-dossier-phon-row">
              {card.phonetic && <span className="vs-dossier-phonetic">{card.phonetic}</span>}
              {entry.pos && <span className="vs-dossier-pos">{entry.pos}</span>}
              <span className="vocab-stage-pill" data-stage={badge.id}>{badge.label}</span>
            </div>
          </div>
          {showClose && (
            <button type="button" className="vs-dossier-close" aria-label="关闭" autoFocus onClick={onClose}>
              <IconClose size={17} />
            </button>
          )}
        </div>

        <div className="vs-dossier-quick-bar">
          <button type="button" className="vs-dossier-pill" onClick={() => onSpeak?.(entry.word, accent)}>
            <IconVolume size={14} />
            <span>发音</span>
          </button>
          <button
            type="button"
            className={`vs-dossier-pill${entry.starred ? ' is-starred' : ''}`}
            onClick={() => onToggleStar?.(entry.word)}
          >
            <VIcon name="star" size={14} filled={Boolean(entry.starred)} />
            <span>{entry.starred ? '已星标' : '标星'}</span>
          </button>
          <button type="button" className="vs-dossier-pill is-primary" onClick={() => onSpell?.(entry.word)}>
            <VIcon name="pen" size={14} />
            <span>默写</span>
          </button>
        </div>
      </header>

      <div className="vs-dossier-body">
        <section className="vs-dossier-sec">
          <span className="vs-dossier-label">核心释义</span>
          <div className="vs-dossier-meaning">
            {card.senseRows?.length
              ? <LookupSenseList rows={card.senseRows} />
              : <p>{card.meaning || '暂无离线释义。'}</p>}
          </div>
        </section>

        {hasMorph && (
          <section className="vs-dossier-sec">
            <div className="vs-dossier-label-row">
              <span className="vs-dossier-label">词源拆解</span>
              {morph.root?.origin && <span className="vs-dossier-origin">{morph.root.origin}</span>}
            </div>
            <div className="vfeed-morph-blocks vs-dossier-morph-blocks">
              {morph.prefix && (
                <div className="vfeed-morph-chip is-prefix">
                  <strong>{morph.prefix.text}</strong>
                  <span>{morph.prefix.meaning}</span>
                </div>
              )}
              {morph.prefix && <span className="vfeed-morph-plus" aria-hidden="true">+</span>}
              <div className={`vfeed-morph-chip ${morph.root ? 'is-root' : 'is-stem'}`}>
                <strong>{morph.root ? (morph.root.variants?.slice(0, 2).join(' / ') || morph.root.text) : morph.stem}</strong>
                <span>{morph.root ? morph.root.meaning : '核心词干'}</span>
              </div>
              {morph.suffix && <span className="vfeed-morph-plus" aria-hidden="true">+</span>}
              {morph.suffix && (
                <div className="vfeed-morph-chip is-suffix">
                  <strong>{morph.suffix.text}</strong>
                  <span>{morph.suffix.meaning}</span>
                </div>
              )}
            </div>
            {morph.root?.story && <p className="vs-dossier-story">{morph.root.story}</p>}
            {Array.isArray(morph.family) && morph.family.length > 0 && (
              <div className="vfeed-morph-family vs-dossier-family">
                {morph.family.slice(0, 6).map((fw) => {
                  const inBook = vocabMap?.has(fw);
                  return (
                    <button
                      key={fw}
                      type="button"
                      className={`vfeed-morph-fam-chip${inBook ? ' in-book' : ''}`}
                      onClick={() => {
                        onSpeak?.(fw, accent);
                        if (!inBook) {
                          onEnsureInVocab?.(fw);
                          onShowToast?.(`已将同根词「${fw}」收入「${readingBookName}」`);
                        }
                      }}
                    >
                      <span>{fw}</span>
                      {!inBook && <i>+</i>}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {quotation && (
          <section className="vs-dossier-sec">
            <span className="vs-dossier-label">语境例句</span>
            <blockquote className="vs-dossier-quote" lang="en">
              <div className="vs-dossier-quote-row">
                <p>
                  {tokenizeReadingParagraph(quotation).map((tok) => {
                    if (tok.type !== 'word') return tok.raw;
                    const isTarget = tok.raw.toLowerCase().startsWith(wKey.slice(0, Math.max(3, wKey.length - 1)));
                    return isTarget ? <strong key={tok.idx} className="vfeed-ex-hit">{tok.raw}</strong> : tok.raw;
                  })}
                </p>
                <button
                  type="button"
                  className="vfeed-ex-speak"
                  aria-label="朗读例句"
                  onClick={() => onSpeak?.(quotation, accent)}
                >
                  <IconVolume size={14} />
                </button>
              </div>
              {quotationZh && <p className="vs-dossier-quote-zh">{quotationZh}</p>}
            </blockquote>
          </section>
        )}

        {entry.aiNote && (() => {
          const parsedAi = parseAiSpeedCard(entry.aiNote);
          if (!parsedAi) return null;
          return (
            <section className="vs-dossier-sec">
              <div className="vs-dossier-label-row">
                <span className="vs-dossier-label">
                  {parsedAi.kind === 'boost' ? `深度速记 · ${parsedAi.angle}` : 'AI 速记'}
                </span>
              </div>
              <div className={`vs-dossier-ai-box${parsedAi.kind === 'boost' ? ' is-boost' : ''}`}>
                {parsedAi.kind === 'boost' && (
                  <>
                    {parsedAi.prototype && <p>{parsedAi.prototype}</p>}
                    {parsedAi.bridge && <p className="vs-dossier-ai-sub">{parsedAi.bridge}</p>}
                    {parsedAi.sceneEn && (
                      <p className="vs-dossier-ai-sub" lang="en">
                        {parsedAi.sceneEn}{parsedAi.sceneZh ? ` — ${parsedAi.sceneZh}` : ''}
                      </p>
                    )}
                  </>
                )}
                {parsedAi.kind === 'standard' && (
                  <>
                    {parsedAi.hook && <p>{parsedAi.hook}</p>}
                    {parsedAi.collocation && <p className="vs-dossier-ai-sub">搭配：{parsedAi.collocation}</p>}
                    {parsedAi.link && <p className="vs-dossier-ai-sub">关联：{parsedAi.link}</p>}
                  </>
                )}
                {parsedAi.kind === 'plain' && <p>{parsedAi.text}</p>}
              </div>
            </section>
          );
        })()}

        <section className="vs-dossier-sec">
          <span className="vs-dossier-label">个人笔记</span>
          <textarea
            className="inp vs-dossier-note"
            rows={2}
            placeholder="记下词根联想、易混词或常见搭配（离开焦点自动保存）…"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={() => {
              if (noteDraft !== (entry.note || '')) {
                onUpdateEntry?.(entry.word, { note: noteDraft });
                onShowToast?.('笔记已保存');
              }
            }}
          />
        </section>

        <div className="vs-dossier-meta">
          {entry.source && <span>来源：{entry.source}</span>}
          <span>间隔：{srs.interval || 0} 天</span>
          <span>下次：{dueTxt}</span>
          <span>遗忘：{srs.lapses || 0} 次</span>
        </div>
      </div>

      <footer className="vs-dossier-foot" role="group" aria-label="词条管理">
        <button
          type="button"
          className="vs-dossier-act is-master"
          onClick={() => {
            const masteredSrs = { ...Srs.newCard(), state: 'review', interval: 30, reps: Math.max(1, srs.reps || 0), due: Date.now() + 30 * Srs.DAY };
            if (onUpdateEntry) onUpdateEntry(entry.word, { srs: masteredSrs });
            else onSetMastery?.(entry.word, 'mastered');
            onShowToast?.(`已将「${entry.word}」标为已掌握`);
            if (showClose) onClose?.();
          }}
        >
          标记掌握
        </button>
        <button
          type="button"
          className="vs-dossier-act"
          onClick={() => {
            if (onUpdateEntry) onUpdateEntry(entry.word, { srs: Srs.newCard() });
            else onSetMastery?.(entry.word, 'learning');
            onShowToast?.(`已重置「${entry.word}」学习进度`);
            if (showClose) onClose?.();
          }}
        >
          重置进度
        </button>
        <button
          type="button"
          className="vs-dossier-act is-danger"
          onClick={() => {
            onRemoveMany?.([entry.word]);
            if (showClose) onClose?.();
          }}
        >
          {window.IconTrash ? <window.IconTrash size={14} /> : null}
          <span>删除</span>
        </button>
      </footer>
    </div>
  );
}

/* ============================================================================
 * 生词本主工作台 VocabularyHub
 * ============================================================================ */
function VocabularyHub({
  vocabList,
  vocabReviewLog = [],
  vocabPrefs = {},
  setVocabPrefs,
  dictData = {},
  accent = 'US',
  setAccent,
  wideColumns,
  apiConfig,
  installedWordbooks = ['reading-notes'],
  activeDeckId = 'reading-notes',
  setActiveDeckId,
  wordbookCatalog = [],
  importingWordbookId = '',
  onImportWordbook,
  onRemoveWordbook,
  onOpenAiArticleStudio,
  onWordTap,
  onGrade,
  onUndoGrade,
  onUpdateEntry,
  onRemoveMany,
  onAddEntries,
  onSetMastery,
  onShowToast,
}) {
  const Srs = window.SrsEngine;
  const Wb = window.WordbookEngine;
  const isStudyRoom = document.documentElement.hasAttribute('data-ywd-preview');
  const READING_BOOK_ID = Wb?.READING_WORDBOOK_ID || 'reading-notes';
  const READING_BOOK_NAME = Wb?.READING_WORDBOOK_NAME || '拾词手札';

  const [view, setView] = useStateV('feed'); // 'feed' | 'quiz' | 'list' | 'stats'
  const [spellFocusWord, setSpellFocusWord] = useStateV('');
  const [localDeckId, setLocalDeckId] = useStateV(() => {
    const readingCount = (vocabList || []).filter((v) => !Wb || Wb.matchEntryInDeck(v, READING_BOOK_ID)).length;
    if (readingCount > 0) return READING_BOOK_ID;
    return (vocabList && vocabList.length > 0) ? 'all' : 'core';
  });
  const deckId = setActiveDeckId ? activeDeckId : localDeckId;
  const setDeckId = (next) => {
    if (next !== deckId) setSpellFocusWord('');
    if (setActiveDeckId) setActiveDeckId(next);
    else setLocalDeckId(next);
  };

  const [deckPickerOpen, setDeckPickerOpen] = useStateV(false);
  const [prefsOpen, setPrefsOpen] = useStateV(false);

  // 刷词流状态
  const [feedWords, setFeedWords] = useStateV([]);
  const [activeIdx, setActiveIdx] = useStateV(0);
  const [revealedWords, setRevealedWords] = useStateV(() => ({}));
  const [cardTabMap, setCardTabMap] = useStateV(() => ({}));
  const [exIdxMap, setExIdxMap] = useStateV(() => ({}));
  const [feedNoteDrafts, setFeedNoteDrafts] = useStateV(() => ({}));
  const [aiCache, setAiCache] = useStateV(() => ({}));
  const [aiBoostRoundMap, setAiBoostRoundMap] = useStateV(() => ({}));
  const [aiLoadingWord, setAiLoadingWord] = useStateV('');
  const [aiLoadingMode, setAiLoadingMode] = useStateV('standard');
  const [undoSnap, setUndoSnap] = useStateV(null);

  // 词表状态
  const [search, setSearch] = useStateV('');
  const [listFilter, setListFilter] = useStateV('all');
  const [sortBy, setSortBy] = useStateV('recent');
  const [listLimit, setListLimit] = useStateV(80);
  const [multiMode, setMultiMode] = useStateV(false);
  const [selectedSet, setSelectedSet] = useStateV(() => new Set());
  const [filterOpen, setFilterOpen] = useStateV(false);
  const [inspectedWord, setInspectedWord] = useStateV('');
  const [isWideInspector, setIsWideInspector] = useStateV(() => (
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 900px)').matches : true
  ));
  const [detailWord, setDetailWord] = useStateV(null);
  const [addOpen, setAddOpen] = useStateV(false);
  const [addWordInput, setAddWordInput] = useStateV('');
  const [addMeaningInput, setAddMeaningInput] = useStateV('');
  const [hoverDay, setHoverDay] = useStateV(null);
  const [hoverForecast, setHoverForecast] = useStateV(null);

  const feedRef = useRefV(null);
  const filterPopRef = useRefV(null);
  const deckDialogRef = useRefV(null);
  const prefsDialogRef = useRefV(null);
  const detailDialogRef = useRefV(null);
  const addDialogRef = useRefV(null);
  const scrollRafRef = useRefV(null);
  const prevSlideRef = useRefV({ idx: 0, word: '', peeked: false, graded: false });
  const gradedInFeedRef = useRefV(new Set());
  const peekedInFeedRef = useRefV(new Set());
  const autoPlayedWordRef = useRefV('');
  const titleId = React.useId();

  const prefs = {
    newPerDay: vocabPrefs.newPerDay ?? 20,
    reviewPerDay: vocabPrefs.reviewPerDay ?? 200,
    newOrder: vocabPrefs.newOrder || 'oldest',
    autoPlay: vocabPrefs.autoPlay !== false,
    blurMask: vocabPrefs.blurMask !== false,
  };

  const updatePref = (patch) => {
    setVocabPrefs?.((prev) => ({ ...prev, ...patch }));
  };

  const now = Date.now();
  const todayKey = Srs ? Srs.dayKey(now) : '';

  const vocabMap = useMemoV(() => {
    const m = new Map();
    for (const item of (vocabList || [])) {
      if (item?.word) m.set(item.word.toLowerCase(), item);
    }
    return m;
  }, [vocabList]);

  const coreOrder = useMemoV(() => buildCoreDeckOrder(dictData), [dictData]);

  const starredCount = useMemoV(() => (vocabList || []).filter((v) => v.starred).length, [vocabList]);

  const bookStatsMap = useMemoV(() => {
    const map = new Map();
    const ensure = (id) => {
      if (!map.has(id)) map.set(id, { total: 0, mastered: 0, due: 0 });
      return map.get(id);
    };
    const todayEnd = Srs ? Srs.dayEnd(now) : now;
    for (const item of (vocabList || [])) {
      const books = Wb ? Wb.normalizeEntryWordbooks(item) : [READING_BOOK_ID];
      const badge = entryStageBadge(item);
      const srs = entrySrs(item);
      const isDue = srs.state === 'learning' || srs.state === 'relearning' || (srs.state === 'review' && (srs.due || 0) < todayEnd);
      for (const bid of books) {
        const st = ensure(bid);
        st.total += 1;
        if (badge.id === 'mastered') st.mastered += 1;
        if (isDue) st.due += 1;
      }
    }
    return map;
  }, [vocabList, todayKey]);

  const deckEntries = useMemoV(() => {
    if (deckId === 'core') return [];
    if (!Wb) {
      if (deckId === 'starred') return (vocabList || []).filter((v) => v.starred);
      if (deckId.startsWith('source:')) return (vocabList || []).filter((v) => v.source === deckId.slice(7));
      return vocabList || [];
    }
    return (vocabList || []).filter((v) => Wb.matchEntryInDeck(v, deckId));
  }, [deckId, vocabList]);

  const deckMeta = useMemoV(() => {
    if (deckId === 'core') {
      return { id: 'core', label: '核心词海', total: coreOrder.length };
    }
    if (deckId === 'starred') {
      return { id: 'starred', label: '星标重点', total: starredCount };
    }
    if (deckId === READING_BOOK_ID) {
      return { id: READING_BOOK_ID, label: READING_BOOK_NAME, total: deckEntries.length };
    }
    if (deckId.startsWith('book:')) {
      const bid = deckId.slice(5);
      const found = (wordbookCatalog || []).find((b) => b.id === bid);
      return { id: deckId, label: found?.name || bid.toUpperCase(), total: deckEntries.length };
    }
    if (deckId.startsWith('source:')) {
      const src = deckId.slice(7);
      return { id: deckId, label: src, total: deckEntries.length };
    }
    return { id: 'all', label: '全部生词', total: (vocabList || []).length };
  }, [deckId, coreOrder.length, starredCount, vocabList, deckEntries.length, wordbookCatalog]);

  const fullDeckPool = useMemoV(() => {
    if (deckId === 'core') return coreOrder;
    const poolItems = deckEntries;
    if (!Srs) return poolItems.map((v) => v.word);
    const built = Srs.buildSession(poolItems, prefs, vocabReviewLog, now);
    const seen = new Set(built.queue.map((w) => w.toLowerCase()));
    const tail = [];
    for (const item of poolItems) {
      const lw = item.word.toLowerCase();
      if (!seen.has(lw)) {
        seen.add(lw);
        tail.push(item.word);
      }
    }
    return [...built.queue, ...tail];
  }, [deckId, coreOrder, deckEntries, prefs.newPerDay, prefs.reviewPerDay, prefs.newOrder, vocabReviewLog, todayKey]);

  useEffectV(() => {
    const initial = fullDeckPool.slice(0, 24);
    setFeedWords(initial);
    setActiveIdx(0);
    setUndoSnap(null);
    gradedInFeedRef.current = new Set();
    peekedInFeedRef.current = new Set();
    prevSlideRef.current = { idx: 0, word: initial[0] || '', peeked: false, graded: false };
    if (feedRef.current) feedRef.current.scrollTop = 0;
  }, [deckId, fullDeckPool.length === 0]);

  useEffectV(() => {
    const available = new Set(fullDeckPool);
    setFeedWords((prev) => {
      const kept = prev.filter((word) => available.has(word));
      const nearEnd = view === 'feed' && activeIdx >= kept.length - 6;
      const target = Math.min(fullDeckPool.length, Math.max(24, kept.length + (nearEnd ? 20 : 0)));
      if (kept.length === prev.length && kept.length >= target) return prev;
      const seen = new Set(kept);
      for (const word of fullDeckPool) {
        if (kept.length >= target) break;
        if (!seen.has(word)) {
          kept.push(word);
          seen.add(word);
        }
      }
      return kept;
    });
  }, [fullDeckPool, view, activeIdx]);

  useEffectV(() => {
    if (activeIdx >= feedWords.length) setActiveIdx(Math.max(0, feedWords.length - 1));
  }, [feedWords.length, activeIdx]);

  const activeFeedWord = feedWords[activeIdx] || '';

  useEffectV(() => {
    if (view !== 'feed' || !activeFeedWord) return;
    const prev = prevSlideRef.current;
    if (prev.word && prev.idx !== activeIdx) {
      const prevKey = prev.word.toLowerCase();
      if (activeIdx > prev.idx && vocabMap.has(prevKey) && !gradedInFeedRef.current.has(prevKey)) {
        const wasPeeked = peekedInFeedRef.current.has(prevKey) || !prefs.blurMask;
        const autoGrade = wasPeeked ? 2 : 3;
        gradedInFeedRef.current.add(prevKey);
        onGrade?.(prev.word, autoGrade, 'feed_auto');
      }
      prevSlideRef.current = {
        idx: activeIdx,
        word: activeFeedWord,
        peeked: peekedInFeedRef.current.has(activeFeedWord.toLowerCase()),
        graded: gradedInFeedRef.current.has(activeFeedWord.toLowerCase()),
      };
    } else if (!prev.word) {
      prevSlideRef.current = {
        idx: activeIdx,
        word: activeFeedWord,
        peeked: peekedInFeedRef.current.has(activeFeedWord.toLowerCase()),
        graded: gradedInFeedRef.current.has(activeFeedWord.toLowerCase()),
      };
    }

    if (!prefs.autoPlay || typeof speakWordOrPhrase !== 'function') return;
    const timer = setTimeout(() => {
      if (autoPlayedWordRef.current !== activeFeedWord.toLowerCase()) {
        autoPlayedWordRef.current = activeFeedWord.toLowerCase();
        speakWordOrPhrase(activeFeedWord, accent, { auto: true });
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [view, activeIdx, activeFeedWord, prefs.autoPlay, accent]);

  const todayStats = useMemoV(() => {
    const studied = new Set();
    const revSet = new Set();
    const newSet = new Set();
    for (const row of vocabReviewLog) {
      if (!row || !Srs || Srs.dayKey(row.t) !== todayKey) continue;
      const w = String(row.w || '').toLowerCase();
      if (!w) continue;
      studied.add(w);
      if (row.n === 1) newSet.add(w);
      if (row.r === 1) revSet.add(w);
    }
    return { todayReviewed: revSet.size, todayNew: newSet.size, todayTotal: studied.size };
  }, [vocabReviewLog, todayKey]);

  const streakDays = useMemoV(() => (Srs ? Srs.streak(vocabReviewLog, now) : 0), [vocabReviewLog]);
  const bestStreakDays = useMemoV(() => (Srs?.longestStreak ? Srs.longestStreak(vocabReviewLog) : streakDays), [vocabReviewLog, streakDays]);
  const weekDays = useMemoV(() => (Srs?.weekActivity ? Srs.weekActivity(vocabReviewLog, now) : []), [vocabReviewLog]);
  const forecastData = useMemoV(() => (Srs ? Srs.forecast(vocabList, 7, now) : []), [vocabList]);
  const heatmapData = useMemoV(() => (Srs ? Srs.heatmap(vocabReviewLog, 84, now) : []), [vocabReviewLog]);
  const retentionRate = useMemoV(() => (Srs ? Srs.retention(vocabReviewLog, 30, now) : null), [vocabReviewLog]);

  const statusCounts = useMemoV(() => {
    const out = { new: 0, learning: 0, review: 0, mastered: 0 };
    for (const item of vocabList) {
      const id = entryStageBadge(item).id;
      if (id === 'relearning') out.learning += 1;
      else out[id] = (out[id] || 0) + 1;
    }
    return out;
  }, [vocabList]);

  const heatmapWeeks = useMemoV(() => {
    const weeks = [];
    for (let i = 0; i < heatmapData.length; i += 7) {
      weeks.push(heatmapData.slice(i, i + 7));
    }
    return weeks;
  }, [heatmapData]);

  const maxForecast = Math.max(1, ...forecastData.map((d) => d.count));
  const maxHeat = Math.max(1, ...heatmapData.map((d) => d.count));
  const dueReviewCount = useMemoV(() => {
    const todayEnd = Srs ? Srs.dayEnd(now) : now;
    return (vocabList || []).filter((item) => {
      const srs = entrySrs(item);
      if (srs.state === 'learning' || srs.state === 'relearning') return true;
      return srs.state === 'review' && (srs.due || 0) < todayEnd;
    }).length;
  }, [vocabList, todayKey]);

  const deckScopedList = useMemoV(() => {
    return (vocabList || []).filter((item) => {
      if (deckId === 'starred') return Boolean(item.starred);
      if (deckId === 'all' || deckId === 'core' || deckId === 'vocab') return true;
      return Wb ? Wb.matchEntryInDeck(item, deckId) : true;
    });
  }, [vocabList, deckId, Wb]);

  const listTabCounts = useMemoV(() => {
    const todayEnd = Srs ? Srs.dayEnd(now) : now;
    let due = 0;
    let mastered = 0;
    let starred = 0;
    for (const item of deckScopedList) {
      const srs = entrySrs(item);
      const badge = entryStageBadge(item);
      if (srs.state === 'learning' || srs.state === 'relearning' || (srs.state === 'review' && (srs.due || 0) < todayEnd)) {
        due += 1;
      }
      if (badge.id === 'mastered') mastered += 1;
      if (item.starred) starred += 1;
    }
    return { all: deckScopedList.length, due, mastered, starred };
  }, [deckScopedList, todayKey]);

  const filteredList = useMemoV(() => {
    const q = search.trim().toLowerCase();
    const todayEnd = Srs ? Srs.dayEnd(now) : now;
    const rows = deckScopedList.filter((item) => {
      const srs = entrySrs(item);
      const badge = entryStageBadge(item);
      if (listFilter === 'starred') {
        if (!item.starred) return false;
      } else if (listFilter === 'due') {
        if (!(srs.state === 'learning' || srs.state === 'relearning' || (srs.state === 'review' && (srs.due || 0) < todayEnd))) {
          return false;
        }
      } else if (listFilter === 'mastered') {
        if (badge.id !== 'mastered') return false;
      }
      if (q) {
        const hitWord = item.word.toLowerCase().includes(q);
        const hitMeaning = String(item.meaning || '').toLowerCase().includes(q);
        if (!hitWord && !hitMeaning) return false;
      }
      return true;
    });

    rows.sort((a, b) => {
      if (sortBy === 'alpha') return a.word.localeCompare(b.word);
      if (sortBy === 'due') return (entrySrs(a).due || Infinity) - (entrySrs(b).due || Infinity);
      if (sortBy === 'lapses') return (entrySrs(b).lapses || 0) - (entrySrs(a).lapses || 0);
      return (b.addedAtMs || 0) - (a.addedAtMs || 0);
    });
    return rows;
  }, [deckScopedList, search, listFilter, sortBy, todayKey]);

  useEffectV(() => {
    setListLimit(80);
  }, [search, listFilter, deckId, sortBy]);

  const detailEntry = useMemoV(
    () => vocabList.find((item) => item.word === detailWord) || null,
    [vocabList, detailWord]
  );

  const inspectedEntry = useMemoV(() => {
    if (!filteredList.length) return null;
    return filteredList.find((item) => item.word === inspectedWord) || filteredList[0];
  }, [filteredList, inspectedWord]);

  useEffectV(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(min-width: 900px)');
    const syncWide = () => setIsWideInspector(mq.matches);
    syncWide();
    mq.addEventListener?.('change', syncWide);
    return () => mq.removeEventListener?.('change', syncWide);
  }, []);

  useEffectV(() => {
    if (!filterOpen) return undefined;
    const onPointerDown = (event) => {
      if (filterPopRef.current && !filterPopRef.current.contains(event.target)) {
        setFilterOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setFilterOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [filterOpen]);

  useLayoutEffectV(() => {
    const sync = (ref, open) => {
      const d = ref.current;
      if (!d) return;
      if (open && !d.open) d.showModal();
      if (!open && d.open) d.close();
    };
    sync(deckDialogRef, deckPickerOpen);
    sync(prefsDialogRef, prefsOpen);
    sync(detailDialogRef, Boolean(detailEntry));
    sync(addDialogRef, addOpen);
  }, [deckPickerOpen, prefsOpen, detailEntry, addOpen]);

  useEffectV(() => {
    const onBack = (event) => {
      if (detailEntry) { setDetailWord(null); event.preventDefault(); return; }
      if (addOpen) { setAddOpen(false); event.preventDefault(); return; }
      if (filterOpen) { setFilterOpen(false); event.preventDefault(); return; }
      if (deckPickerOpen) { setDeckPickerOpen(false); event.preventDefault(); return; }
      if (prefsOpen) { setPrefsOpen(false); event.preventDefault(); return; }
      if (view !== 'feed') { setView('feed'); event.preventDefault(); }
    };
    window.addEventListener('sparkread-back', onBack);
    return () => window.removeEventListener('sparkread-back', onBack);
  }, [detailEntry, addOpen, filterOpen, deckPickerOpen, prefsOpen, view]);

  const resolveCardData = useCallbackV((rawWord) => {
    const key = String(rawWord || '').toLowerCase();
    const saved = vocabMap.get(key) || null;
    const hit = typeof lookupOfflineDict === 'function' ? lookupOfflineDict(rawWord, dictData) : null;
    const cleanText = Srs?.cleanDictText || ((s) => String(s || '').trim());
    const rawPhonetic = saved?.phonetic || hit?.phonetic || hit?.pronunciation || '';
    const rawMeaning = cleanText(saved?.meaning || hit?.meaning || '');
    const def = splitWordDefinition(rawWord, rawPhonetic, rawMeaning);
    const senses = wordLookupSenses(def.meaning, saved?.pos || hit?.pos || '');
    const senseRows = senses.general.length ? senses.general : senses.technical;
    const dictExamples = Array.isArray(hit?.examples) ? hit.examples : [];
    const savedSentence = saved?.sentence ? vocabularyContext(saved) : '';
    return {
      word: saved?.word || rawWord,
      saved,
      hit,
      phonetic: def.phonetic,
      pos: saved?.pos || hit?.pos || '',
      meaning: def.meaning,
      senseRows,
      savedSentence,
      dictExamples,
      srs: saved ? entrySrs(saved) : (Srs ? Srs.newCard() : null),
    };
  }, [vocabMap, dictData, Srs]);

  const inspectedCard = useMemoV(
    () => (inspectedEntry ? resolveCardData(inspectedEntry.word) : null),
    [inspectedEntry, resolveCardData]
  );

  const detailCard = useMemoV(
    () => (detailEntry ? resolveCardData(detailEntry.word) : null),
    [detailEntry, resolveCardData]
  );

  const ensureInVocab = useCallbackV((rawWord, extra = {}) => {
    const key = String(rawWord || '').toLowerCase();
    const existing = vocabMap.get(key);
    if (existing) return existing;
    const data = resolveCardData(rawWord);
    onAddEntries?.([{
      word: key,
      pos: data.pos,
      phonetic: data.phonetic,
      meaning: data.meaning || '暂无离线释义',
      source: '核心词库',
      sentence: data.dictExamples?.[0]?.en || '',
      ...extra,
    }]);
    return { word: key, srs: Srs ? Srs.newCard() : undefined, ...extra };
  }, [vocabMap, resolveCardData, onAddEntries, Srs]);

  const handleToggleStar = (word) => {
    const key = word.toLowerCase();
    const existing = vocabMap.get(key);
    if (!existing) {
      ensureInVocab(word, { starred: true });
      onShowToast?.(`已收藏并标星「${key}」`);
      return;
    }
    const nextStar = !existing.starred;
    onUpdateEntry?.(existing.word, { starred: nextStar });
    onShowToast?.(nextStar ? `已标星「${existing.word}」` : `已取消「${existing.word}」星标`);
  };

  const smoothAdvance = (fromIdx) => {
    const scroller = feedRef.current;
    if (!scroller) return;
    const targetIdx = Math.min(feedWords.length - 1, fromIdx + 1);
    if (targetIdx === fromIdx) return;
    scroller.scrollTo({
      top: targetIdx * scroller.clientHeight,
      behavior: 'smooth',
    });
  };

  const handleFeedGrade = (word, grade, idx) => {
    const key = word.toLowerCase();
    const entry = ensureInVocab(word);
    const change = onGrade?.(word, grade, 'feed', entry);
    if (!change) return;
    gradedInFeedRef.current.add(key);
    setUndoSnap({ change, idx });
    if (grade === 4) onShowToast?.(`已斩掉「${word}」`);
    else if (grade === 1) onShowToast?.(`已加入重记「${word}」`);
    smoothAdvance(idx);
  };

  const handleFeedUndo = () => {
    if (!undoSnap || !onUndoGrade) return;
    if (!onUndoGrade(undoSnap.change)) {
      setUndoSnap(null);
      onShowToast?.('这个词的进度已更新');
      return;
    }
    const key = undoSnap.change.word;
    gradedInFeedRef.current.delete(key);
    const scroller = feedRef.current;
    if (scroller && typeof undoSnap.idx === 'number') {
      scroller.scrollTo({ top: undoSnap.idx * scroller.clientHeight, behavior: 'smooth' });
    }
    setUndoSnap(null);
    onShowToast?.('已撤销上一次评分');
  };

  const jumpToFeedIdx = (targetIdx) => {
    const scroller = feedRef.current;
    if (!scroller) return;
    const clamped = Math.max(0, Math.min(feedWords.length - 1, targetIdx));
    scroller.scrollTo({ top: clamped * scroller.clientHeight, behavior: 'smooth' });
  };

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el || el.clientHeight <= 0) return;
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const body = feedRef.current;
      if (!body || body.clientHeight <= 0) return;
      const idx = Math.max(0, Math.min(feedWords.length - 1, Math.round(body.scrollTop / body.clientHeight)));
      setActiveIdx((prev) => (prev === idx ? prev : idx));
    });
  };

  useEffectV(() => {
    if (view !== 'feed' || !activeFeedWord) return;
    const onKey = (e) => {
      if (document.querySelector('dialog[open]')) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        smoothAdvance(activeIdx);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        const scroller = feedRef.current;
        if (scroller && activeIdx > 0) {
          scroller.scrollTo({ top: (activeIdx - 1) * scroller.clientHeight, behavior: 'smooth' });
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
        const k = activeFeedWord.toLowerCase();
        peekedInFeedRef.current.add(k);
        setRevealedWords((prev) => ({ ...prev, [k]: !prev[k] }));
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        handleFeedGrade(activeFeedWord, Number(e.key), activeIdx);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, activeIdx, activeFeedWord, feedWords.length]);

  const loadAiMemoryHook = async (word, cardData, options = {}) => {
    const key = word.toLowerCase();
    const mode = options?.mode === 'boost' ? 'boost' : 'standard';
    const force = Boolean(options?.force) || mode === 'boost';
    const existingRaw = aiCache[key] || cardData.saved?.aiNote || '';
    if (!force && existingRaw) return;
    if (aiLoadingWord === key) return;
    const hasCreds = Boolean(
      window.useCloudProxyMode?.() ||
      (apiConfig?.apiUrl?.trim() && (window.AndroidApp?.sessionToken ? apiConfig.hasKey : apiConfig.apiKey?.trim()))
    );
    if (!hasCreds) {
      setAiCache((prev) => ({ ...prev, [key]: '暂未配置 AI 接口或云端代理，请在「设置」配置后点击重试。' }));
      return;
    }
    const roundIdx = aiBoostRoundMap[key] || 0;
    const angle = options?.angle || BOOST_ANGLE_ORDER[roundIdx % BOOST_ANGLE_ORDER.length];
    if (mode === 'boost') {
      setAiBoostRoundMap((prev) => ({ ...prev, [key]: (prev[key] || 0) + 1 }));
    }
    const morph = Srs?.analyzeMorphemes ? Srs.analyzeMorphemes(word) : null;
    const morphHint = morph && (morph.root || morph.prefix || morph.suffix) ? (morph.summary || '') : '';
    const prevSummary = summarizeAiSpeedText(existingRaw);
    const sentence = cardData.savedSentence || cardData.dictExamples?.[0]?.en || '';

    setAiLoadingWord(key);
    setAiLoadingMode(mode);
    try {
      let text = '';
      if (window.useCloudProxyMode?.() && window.cloudAiMnemonic) {
        text = await window.cloudAiMnemonic({
          word,
          phonetic: cardData.phonetic || '',
          meaning: cardData.meaning || '',
          sentence,
          morphHint,
          mode,
          angle,
          prevNote: prevSummary,
        });
      } else if (window.useCloudProxyMode?.() && window.cloudAiLookup) {
        text = await window.cloudAiLookup(word, sentence);
      } else if (window.smartLlmFetch) {
        const built = window.buildMnemonicPrompt
          ? window.buildMnemonicPrompt({
              word,
              phonetic: cardData.phonetic || '',
              meaning: cardData.meaning || '',
              morphHint,
              mode,
              angle,
              prevNote: prevSummary,
            })
          : {
              system: mode === 'boost'
                ? '你是顶级英语认知记忆专家。严禁编造假词根与自我矛盾。严格输出 JSON：{"mode":"boost","angle":"底层意象","prototype":"讲透核心画面逻辑（45-80字）","bridge":"熟词语义网与搭配（<=52字）","sceneEn":"1句地道纯英文短句（10-18词）","sceneZh":"精炼中文意译（<=32字）"}'
                : '你是严谨高效的英语词汇教练。禁止编造假词根。严格输出 JSON：{"mode":"standard","method":"只填2到4字标签","hook":"1句核心意象（<=42字）","collocation":"高频搭配（<=30字）","link":"熟词关联（<=30字）"}',
              user: `单词：${word}\n释义：${cardData.meaning}${prevSummary ? `\n此前已生成过互补内容，请换角度补充全新解释：${prevSummary}` : ''}`,
            };
        const res = await window.smartLlmFetch(apiConfig, {
          model: apiConfig.model || 'deepseek-flash',
          messages: [
            { role: 'system', content: built.system },
            { role: 'user', content: built.user },
          ],
          temperature: mode === 'boost' ? 0.68 : 0.3,
        });
        if (res.ok) {
          const json = await res.json();
          text = (json.choices?.[0]?.message?.content || '').trim();
        }
      }
      if (text) {
        const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        setAiCache((prev) => ({ ...prev, [key]: cleaned }));
        if (cardData.saved) onUpdateEntry?.(cardData.saved.word, { aiNote: cleaned });
      }
    } catch (err) {
      const msg = err?.message || 'AI 速记请求失败，可稍后重试。';
      if (existingRaw) onShowToast?.(msg);
      else setAiCache((prev) => ({ ...prev, [key]: msg }));
    } finally {
      setAiLoadingWord((cur) => (cur === key ? '' : cur));
    }
  };

  const handleManualAdd = (e) => {
    e.preventDefault();
    const raw = addWordInput.trim();
    if (!raw) { onShowToast?.('请输入英文单词'); return; }
    const hit = typeof lookupOfflineDict === 'function' ? lookupOfflineDict(raw, dictData) : null;
    const word = (hit?.word || raw).toLowerCase();
    const rawMeaning = addMeaningInput.trim() || hit?.meaning || '';
    if (!rawMeaning) { onShowToast?.('离线词库未收录该词，请手写一条释义'); return; }
    const def = splitWordDefinition(word, hit?.phonetic || hit?.pronunciation, rawMeaning);
    const added = onAddEntries?.([{
      word,
      pos: hit?.pos || '',
      phonetic: def.phonetic,
      meaning: def.meaning,
      source: '手动添加',
      sentence: hit?.examples?.[0]?.en || '',
    }]) || 0;
    setAddOpen(false);
    setAddWordInput('');
    setAddMeaningInput('');
    onShowToast?.(added ? `已添加「${word}」` : `「${word}」已在生词本中`);
  };

  const handleExport = (format) => {
    if (!vocabList.length) { onShowToast?.('生词本暂无可导出的单词'); return; }
    if (format === 'csv') {
      const header = 'word,phonetic,meaning,sentence,source,status,interval_days,lapses,note';
      const lines = vocabList.map((v) => {
        const srs = entrySrs(v);
        return [
          v.word, v.phonetic || '', v.meaning || '', v.sentence || '',
          v.source || '', entryStageBadge(v).label, srs.interval || 0, srs.lapses || 0, v.note || '',
        ].map(csvEscape).join(',');
      });
      downloadTextFile('yingweida-vocab.csv', '\uFEFF' + [header, ...lines].join('\n'), 'text/csv;charset=utf-8');
      onShowToast?.('已导出 CSV 文件');
    } else {
      const lines = vocabList.map((v) => {
        const front = `${v.word}${v.phonetic ? ' ' + v.phonetic : ''}`.replace(/[\t\r\n]+/g, ' ');
        const back = `${v.meaning || ''}${v.sentence ? ' | ' + v.sentence : ''}`.replace(/[\t\r\n]+/g, ' ');
        return `${front}\t${back}`;
      });
      downloadTextFile('yingweida-anki.tsv', lines.join('\n'), 'text/tab-separated-values;charset=utf-8');
      onShowToast?.('已导出 Anki TSV 制表符文件');
    }
  };

  const launchSpellingFor = (word) => {
    setSpellFocusWord(word || '');
    setDetailWord(null);
    setView('quiz');
  };

  const feedProgressPct = feedWords.length > 0
    ? Math.min(100, Math.round(((activeIdx + 1) / Math.max(1, feedWords.length)) * 100))
    : 0;

  return (
    <section
      className="vocab-review vstudio-root vocab-studio"
      aria-label="生词工坊"
      data-wide-columns={wideColumns}
      style={{ '--vocab-wide-columns': wideColumns }}
    >
      {/* 极简 Studio 单行顶栏（彻底去除大标题，与左侧书房印章共享顶部空间） */}
      <header className="vs-topbar">
        <div className="vs-top-left">
          <button
            type="button"
            className="vs-deck-btn"
            onClick={() => setDeckPickerOpen(true)}
            aria-label="切换词库"
          >
            {window.IconBookMarked ? <window.IconBookMarked size={15} /> : null}
            <span className="vs-deck-name">{deckMeta.label}</span>
            <span className="vs-deck-count">{deckMeta.total}</span>
            <IconChevronDown size={13} />
          </button>
        </div>

        <div className="vs-top-center">
          <GooTabs
            className="vs-nav-goo"
            ariaLabel="生词工坊视图"
            value={view}
            items={[
              { id: 'feed', label: '刷词', icon: <VIcon name="feed" size={14} /> },
              { id: 'quiz', label: '拼写', icon: <VIcon name="pen" size={14} /> },
              { id: 'list', label: '词表', icon: <VIcon name="list" size={14} /> },
              { id: 'stats', label: '统计', icon: <VIcon name="stats" size={14} /> },
            ]}
            onChange={(nextView) => {
              if (nextView !== 'quiz') setSpellFocusWord('');
              setView(nextView);
            }}
          />
        </div>

        <div className="vs-top-right">
          <button
            type="button"
            className="vs-pulse-pill"
            onClick={() => setView('stats')}
            title="查看学习统计与记忆保持"
          >
            <span>{dueReviewCount > 0 ? `待巩固 ${dueReviewCount}` : `今日 ${todayStats.todayTotal} 词`}</span>
            <i aria-hidden="true" />
            <span>连续 {streakDays} 天</span>
          </button>
          {onOpenAiArticleStudio && view === 'feed' && (
            <button
              type="button"
              className="vs-ai-btn"
              title="挑选生词让 AI 生成专属英文短文"
              onClick={() => onOpenAiArticleStudio(feedWords.slice(0, 20))}
            >
              {window.IconWand ? <window.IconWand size={13} /> : null}
              <span>AI 成文</span>
            </button>
          )}
          <button
            type="button"
            className="vs-icon-btn"
            aria-label="学习偏好设置"
            title="学习偏好设置"
            onClick={() => setPrefsOpen(true)}
          >
            <VIcon name="gear" size={16} />
          </button>
        </div>
      </header>

      {/* ========== 1. 刷词流（双栏沉浸桌面） ========== */}
      {view === 'feed' && (
        <div className="vfeed-wrap">
          {feedWords.length ? (
            <>
              <div
                ref={feedRef}
                className="vfeed-scroller"
                onScroll={handleFeedScroll}
              >
                {feedWords.map((rawWord, idx) => {
                  const inWindow = Math.abs(idx - activeIdx) <= 2;
                  if (!inWindow) {
                    return <div key={`${rawWord}-${idx}`} className="vfeed-slide" data-feed-idx={idx} aria-hidden="true" />;
                  }

                  const card = resolveCardData(rawWord);
                  const wKey = card.word.toLowerCase();
                  const isRevealed = !prefs.blurMask || Boolean(revealedWords[wKey]);
                  const stageBadge = card.saved ? entryStageBadge(card.saved) : null;
                  const intervals = Srs && card.srs ? Srs.previewIntervals(card.srs, now) : ['1分', '6分', '1天', '4天'];
                  const morph = Srs?.analyzeMorphemes ? Srs.analyzeMorphemes(card.word) : null;
                  const hasMorphParts = Boolean(morph && (morph.prefix || morph.root || morph.suffix));
                  const aiText = aiCache[wKey] || card.saved?.aiNote || '';
                  const aiCard = parseAiSpeedCard(aiText);
                  const related = Srs?.findRelatedWords ? Srs.findRelatedWords(card.word, dictData) : null;
                  const hasDeriv = Boolean(related?.derivatives?.length);
                  const hasEtymData = hasMorphParts || hasDeriv;
                  const defaultAuxTab = aiCard && isRevealed ? 'memory' : 'queue';
                  const rawAuxTab = cardTabMap[wKey];
                  const activeAuxTab = FEED_AUX_TABS.some((tab) => tab.id === rawAuxTab) ? rawAuxTab : defaultAuxTab;

                  const examplesList = [];
                  if (card.savedSentence) {
                    const matchedDict = (card.dictExamples || []).find(
                      (ex) => ex?.en && ex.en.trim() === card.savedSentence.trim()
                    );
                    examplesList.push({
                      en: card.savedSentence,
                      zh: matchedDict?.zh || '',
                      source: card.saved?.source || '语境摘录',
                    });
                  }
                  for (const ex of (card.dictExamples || [])) {
                    if (!ex?.en) continue;
                    if (examplesList.some((item) => item.en.trim() === ex.en.trim())) continue;
                    examplesList.push({ en: ex.en, zh: ex.zh || '', source: '词典例句' });
                  }
                  const exIdxRaw = exIdxMap[wKey] || 0;
                  const exIdx = examplesList.length
                    ? ((exIdxRaw % examplesList.length) + examplesList.length) % examplesList.length
                    : 0;
                  const activeExample = examplesList[exIdx] || null;
                  const feedNoteValue = feedNoteDrafts[wKey] !== undefined
                    ? feedNoteDrafts[wKey]
                    : (card.saved?.note || '');
                  const srsReps = card.srs?.reps || 0;
                  const srsLapses = card.srs?.lapses || 0;
                  const dueTxt = card.saved
                    ? (stageBadge?.id === 'new' ? '新收入未复习' : formatDueText(card.saved))
                    : '核心词海待收录';

                  return (
                    <article key={`${rawWord}-${idx}`} className="vfeed-slide" data-feed-idx={idx}>
                      <div
                        className="vs-feed-shell"
                        data-tone={vocabularyTone(card.word)}
                        style={isStudyRoom ? { '--card-progress': `${(idx + 1) * 100 / feedWords.length}%` } : undefined}
                      >
                        <div className="vs-feed-grid">
                          {/* 左页只保留单词、发音与自评，遮罩时右页默认不显示释义。 */}
                          <div className="vs-feed-left-col">
                            <section className="vs-feed-hero" aria-label={`当前词条 ${card.word}`}>
                              <div className="vs-feed-hero-top">
                                <div className="vs-feed-hero-meta">
                                  <span className="vs-feed-counter" aria-label={`第 ${idx + 1} 词，共 ${feedWords.length} 词`}>
                                    {idx + 1} / {feedWords.length}
                                  </span>
                                  {stageBadge && (
                                    <span className="vocab-stage-pill" data-stage={stageBadge.id}>{stageBadge.label}</span>
                                  )}
                                  {undoSnap && (
                                    <button type="button" className="vs-feed-undo-chip" onClick={handleFeedUndo}>
                                      撤销
                                    </button>
                                  )}
                                </div>

                                <div className="vs-feed-tools">
                                  <button
                                    type="button"
                                    className={`vs-feed-tool${card.saved?.starred ? ' is-starred' : ''}`}
                                    aria-label={card.saved?.starred ? '取消星标' : '收藏并标星'}
                                    onClick={() => handleToggleStar(card.word)}
                                  >
                                    <VIcon name="star" size={14} filled={Boolean(card.saved?.starred)} />
                                    <span>{card.saved?.starred ? '已星标' : '标星'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    className={`vs-feed-tool${!prefs.blurMask ? ' is-active' : ''}`}
                                    aria-label="切换全局释义遮罩"
                                    onClick={() => updatePref({ blurMask: !prefs.blurMask })}
                                  >
                                    <VIcon name={prefs.blurMask ? 'eyeOff' : 'eye'} size={14} />
                                    <span>{prefs.blurMask ? '遮罩' : '明文'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="vs-feed-tool"
                                    aria-label={`默写 ${card.word}`}
                                    onClick={() => launchSpellingFor(card.word)}
                                  >
                                    <VIcon name="pen" size={14} />
                                    <span>默写</span>
                                  </button>
                                  {card.saved && (
                                    <button
                                      type="button"
                                      className="vs-feed-tool"
                                      aria-label="打开完整词条档案"
                                      onClick={() => setDetailWord(card.saved.word)}
                                    >
                                      <VIcon name="info" size={14} />
                                      <span>档案</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="vs-feed-word-stage">
                                <FitWord
                                  className="vs-feed-word-btn"
                                  maxSize={72}
                                  text={card.word}
                                  onClick={() => speakWordOrPhrase?.(card.word, accent)}
                                  title="轻点单词发音"
                                />
                                <div className="vs-feed-phon-row">
                                  {card.phonetic && <span className="vs-feed-phonetic">{card.phonetic}</span>}
                                  <button
                                    type="button"
                                    className="vs-feed-speak-pill"
                                    aria-label={`播放 ${card.word} 发音`}
                                    onClick={() => speakWordOrPhrase?.(card.word, accent)}
                                  >
                                    <IconVolume size={15} />
                                  </button>
                                  {setAccent && (
                                    <button
                                      type="button"
                                      className="vs-feed-accent-chip"
                                      onClick={() => {
                                        const next = accent === 'US' ? 'UK' : 'US';
                                        setAccent(next);
                                        speakWordOrPhrase?.(card.word, next);
                                      }}
                                    >
                                      {accent}
                                    </button>
                                  )}
                                  {card.pos && <span className="vs-feed-pos-tag">{card.pos}</span>}
                                </div>
                              </div>

                              <div
                                className={`vs-feed-gloss${isRevealed ? ' is-revealed' : ' is-masked'}`}
                                role="button"
                                tabIndex={0}
                                aria-label={isRevealed ? '词义已展示，轻点重新遮蔽' : '轻点揭晓释义'}
                                onClick={() => {
                                  peekedInFeedRef.current.add(wKey);
                                  setRevealedWords((prev) => ({ ...prev, [wKey]: !prev[wKey] }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    peekedInFeedRef.current.add(wKey);
                                    setRevealedWords((prev) => ({ ...prev, [wKey]: !prev[wKey] }));
                                  }
                                }}
                              >
                                <div className="vs-feed-gloss-body">
                                  {card.senseRows.length ? (
                                    <LookupSenseList rows={card.senseRows} />
                                  ) : (
                                    <p className="vs-feed-plain-meaning">{card.meaning || '暂无离线释义'}</p>
                                  )}
                                </div>
                                {!isRevealed && (
                                  <div className="vs-feed-veil">
                                    <span className="vs-feed-veil-pill">
                                      <IconEye size={14} />
                                      <span>显示释义</span>
                                    </span>
                                  </div>
                                )}
                              </div>

                              {/* 紧贴释义下方、位于视线中轴的 SRS 四枚 Bento 判定按钮 */}
                              <div className="vs-feed-judge-row" role="group" aria-label="记忆程度反馈">
                                {[
                                  { grade: 1, label: '忘了', cls: 'g-again' },
                                  { grade: 2, label: '模糊', cls: 'g-hard' },
                                  { grade: 3, label: '认识', cls: 'g-good' },
                                  { grade: 4, label: '斩掉', cls: 'g-easy' },
                                ].map((btn, gIdx) => (
                                  <button
                                    key={btn.grade}
                                    type="button"
                                    className={`vs-feed-grade-pill ${btn.cls}`}
                                    onClick={() => handleFeedGrade(card.word, btn.grade, idx)}
                                  >
                                    <kbd className="vs-grade-kbd" aria-hidden="true">{btn.grade}</kbd>
                                    <strong>{btn.label}</strong>
                                    <span>{intervals[gIdx]}</span>
                                  </button>
                                ))}
                              </div>
                            </section>

                          </div>
                          <section className="vs-feed-desk" aria-label="语境与学习工具">
                            <section className="vs-feed-ex-card" aria-label="语境例句">
                              <div className="vs-feed-ex-head">
                                <div className="vs-feed-ex-kicker-row">
                                  <span className="vs-feed-kicker">语境例句</span>
                                  {activeExample?.source && (
                                    <span className="vs-feed-src-tag">{activeExample.source}</span>
                                  )}
                                </div>
                                <div className="vs-feed-ex-actions">
                                  {examplesList.length > 1 && (
                                    <button
                                      type="button"
                                      className="vs-feed-mini-btn"
                                      onClick={() => setExIdxMap((prev) => ({ ...prev, [wKey]: (prev[wKey] || 0) + 1 }))}
                                      title="切换下一条真题/词典例句"
                                    >
                                      换一句 {exIdx + 1}/{examplesList.length}
                                    </button>
                                  )}
                                  {activeExample && (
                                    <button
                                      type="button"
                                      className="vs-feed-mini-btn is-icon"
                                      aria-label="朗读例句"
                                      onClick={() => speakWordOrPhrase?.(activeExample.en, accent)}
                                    >
                                      <IconVolume size={14} />
                                      <span>朗读</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {activeExample ? (
                                <div className="vs-feed-ex-body">
                                  <p className="vs-feed-ex-en" lang="en">
                                    {tokenizeReadingParagraph(activeExample.en).map((tok) => {
                                      if (tok.type !== 'word') return tok.raw;
                                      const isTarget = tok.raw.toLowerCase().startsWith(wKey.slice(0, Math.max(3, wKey.length - 1)));
                                      if (isTarget) return <strong key={tok.idx} className="vs-feed-ex-hit">{tok.raw}</strong>;
                                      if (onWordTap) {
                                        return (
                                          <span
                                            key={tok.idx}
                                            className="vs-feed-ex-tok"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onWordTap(tok.raw, activeExample.en, tok.start, { label: activeExample.source || '例句查词' });
                                            }}
                                          >
                                            {tok.raw}
                                          </span>
                                        );
                                      }
                                      return tok.raw;
                                    })}
                                  </p>
                                  {activeExample.zh && (
                                    <p className={`vs-feed-ex-zh${isRevealed ? '' : ' is-blurred'}`}>
                                      {activeExample.zh}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div className="vs-feed-ex-empty">
                                  <span>还没有收录例句。可以在下方写笔记或生成 AI 速记。</span>
                                </div>
                              )}

                              <footer className="vs-feed-ex-foot">
                                <div className="vs-feed-ex-meta">
                                  <span>{dueTxt}</span>
                                  <span className="vs-feed-foot-dot" aria-hidden="true" />
                                  <span>复习 {srsReps} 次{srsLapses ? ` · 遗忘 ${srsLapses}` : ''}</span>
                                  {card.saved?.source && (
                                    <>
                                      <span className="vs-feed-foot-dot" aria-hidden="true" />
                                      <span className="vs-feed-foot-src">{card.saved.source}</span>
                                    </>
                                  )}
                                </div>
                                <span className="vs-feed-ex-hint">上下滑动切词</span>
                              </footer>
                            </section>
                            <section className="vs-feed-aux-card" aria-label="本轮词列与学习工具">
                              <div className="vs-feed-aux-head">
                                <GooTabs className="vs-page-switch is-equal" ariaLabel="学习工具" value={activeAuxTab}
                                  items={FEED_AUX_TABS.map((tab) => {
                                    if (tab.id === 'note' && feedNoteValue.trim()) return { ...tab, label: '笔记 •' };
                                    return tab;
                                  })}
                                  onChange={(id) => setCardTabMap((prev) => ({ ...prev, [wKey]: id }))} />
                              </div>
                              <div className="vs-feed-aux-body" key={activeAuxTab}>
                                {activeAuxTab === 'memory' && (() => {
                                  const isBusy = aiLoadingWord === wKey;
                                  const wordChunks = chunkEnglishWord(card.word);
                                  const shortGloss = (Srs?.shortMeaning ? Srs.shortMeaning(card.meaning) : card.meaning) || '';
                                  const confusables = !aiCard ? (related?.confusables?.slice(0, 3) || []) : [];
                                  const cardModeClass = isBusy
                                    ? (aiLoadingMode === 'boost' ? 'is-boost' : 'is-standard')
                                    : (aiCard ? (aiCard.kind === 'boost' ? 'is-boost' : 'is-standard') : 'is-instant');

                                  const highlightScene = (text) => {
                                    if (!text) return null;
                                    return tokenizeReadingParagraph(text).map((tok) => {
                                      if (tok.type === 'word' && tok.raw.toLowerCase().startsWith(wKey.slice(0, Math.max(3, wKey.length - 1)))) {
                                        return <strong key={tok.idx} className="vs-feed-ex-hit">{tok.raw}</strong>;
                                      }
                                      return tok.raw;
                                    });
                                  };

                                  const collocationEn = aiCard?.collocation
                                    ? String(aiCard.collocation).split(/[=：:—]/)[0].trim()
                                    : '';

                                  return (
                                    <div className={`vs-ai-card ${cardModeClass}`}>
                                      <div className="vs-ai-card-head">
                                        <span className="vs-ai-badge">
                                          {isBusy
                                            ? (aiLoadingMode === 'boost' ? '正在分析…' : 'AI 速记生成中…')
                                            : aiCard?.kind === 'boost'
                                              ? `深度速记 · ${aiCard.angle || '底层意象'}`
                                              : aiCard?.kind === 'standard'
                                                ? `AI 速记 · ${aiCard.method || '核心意象'}`
                                                : aiCard?.kind === 'plain'
                                                  ? 'AI 速记笔记'
                                                  : '速记'}
                                        </span>

                                        <div className="vs-ai-actions">
                                          {!aiCard && (
                                            <button
                                              type="button"
                                              className="vs-ai-act-btn"
                                              disabled={isBusy}
                                              onClick={() => loadAiMemoryHook(card.word, card, { mode: 'standard' })}
                                            >
                                              AI 速记
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            className="vs-ai-boost-btn"
                                            disabled={isBusy}
                                            onClick={() => loadAiMemoryHook(card.word, card, { mode: 'boost', force: true })}
                                          >
                                            <VIcon name="bolt" size={12} />
                                            <span>{aiCard?.kind === 'boost' ? '换视角' : '深度加强'}</span>
                                          </button>
                                        </div>
                                      </div>

                                      {isBusy ? (
                                        <div className="vs-ai-loading">
                                          <p>
                                            {aiLoadingMode === 'boost'
                                              ? `正在为「${card.word}」梳理底层意象、熟词语义网与地道画面金句…`
                                              : `正在为「${card.word}」凝练核心意象、地道搭配与熟词关联…`}
                                          </p>
                                        </div>
                                      ) : aiCard?.kind === 'boost' ? (
                                        <div className="vs-ai-stack">
                                          {aiCard.prototype && (
                                            <div className="vs-ai-block is-proto">
                                              <span className="vs-ai-lbl">{aiCard.angle || '底层意象'}</span>
                                              <p>{aiCard.prototype}</p>
                                            </div>
                                          )}
                                          {aiCard.bridge && (
                                            <div className="vs-ai-block is-bridge">
                                              <span className="vs-ai-lbl">熟词语义网</span>
                                              <p>{aiCard.bridge}</p>
                                            </div>
                                          )}
                                          {aiCard.sceneEn && (
                                            <div
                                              className="vs-ai-block is-scene is-speakable"
                                              role="button"
                                              tabIndex={0}
                                              onClick={() => speakWordOrPhrase?.(aiCard.sceneEn, accent)}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                  e.preventDefault();
                                                  speakWordOrPhrase?.(aiCard.sceneEn, accent);
                                                }
                                              }}
                                              title="轻点朗读英文金句"
                                            >
                                              <div className="vs-ai-scene-head">
                                                <span className="vs-ai-lbl">画面金句</span>
                                                <IconVolume size={12} />
                                              </div>
                                              <p className="vs-ai-scene-en" lang="en">{highlightScene(aiCard.sceneEn)}</p>
                                              {aiCard.sceneZh && <p className="vs-ai-scene-zh">{aiCard.sceneZh}</p>}
                                            </div>
                                          )}
                                        </div>
                                      ) : aiCard?.kind === 'standard' ? (
                                        <div className="vs-ai-stack">
                                          {aiCard.hook && (
                                            <div className="vs-ai-block is-hook">
                                              <span className="vs-ai-lbl">核心意象</span>
                                              <p>{aiCard.hook}</p>
                                            </div>
                                          )}
                                          {(aiCard.collocation || aiCard.link) && (
                                            <div className="vs-ai-subgrid">
                                              {aiCard.collocation && (
                                                <div
                                                  className="vs-ai-subcard is-speakable"
                                                  role="button"
                                                  tabIndex={0}
                                                  onClick={() => speakWordOrPhrase?.(collocationEn || card.word, accent)}
                                                  onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                      e.preventDefault();
                                                      speakWordOrPhrase?.(collocationEn || card.word, accent);
                                                    }
                                                  }}
                                                  title="轻点朗读搭配"
                                                >
                                                  <div className="vs-ai-subhead">
                                                    <span className="vs-ai-lbl">高频搭配</span>
                                                    <IconVolume size={12} />
                                                  </div>
                                                  <span>{aiCard.collocation}</span>
                                                </div>
                                              )}
                                              {aiCard.link && (
                                                <div className="vs-ai-subcard">
                                                  <span className="vs-ai-lbl">熟词关联</span>
                                                  <span>{aiCard.link}</span>
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      ) : aiCard?.kind === 'plain' ? (
                                        <div className="vs-ai-plain">
                                          {window.CoachMarkdown ? <window.CoachMarkdown text={aiCard.text} /> : aiCard.text}
                                        </div>
                                      ) : (
                                        <div className="vs-ai-stack">
                                          <div className="vs-ai-chunk-row">
                                            <div className="vs-ai-chunk-pill">
                                              <span className="vs-ai-lbl">{hasMorphParts ? '词根拆解' : '音形切块'}</span>
                                              <strong>{hasMorphParts ? morph.summary : wordChunks}</strong>
                                            </div>
                                            {shortGloss && (
                                              <div className="vs-ai-anchor-gloss">
                                                <span className="vs-ai-lbl">核心释义</span>
                                                <span>{shortGloss}</span>
                                              </div>
                                            )}
                                          </div>

                                          {hasMorphParts && morph.root?.story ? (
                                            <p className="vs-ai-instant-tip">{morph.root.story}</p>
                                          ) : confusables.length > 0 ? (
                                            <div className="vs-ai-conf-row">
                                              <span className="vs-ai-lbl">形近易混</span>
                                              <div className="vs-ai-conf-chips">
                                                {confusables.map((cw) => (
                                                  <button
                                                    key={cw.word}
                                                    type="button"
                                                    className="vs-ai-conf-chip"
                                                    onClick={() => speakWordOrPhrase?.(cw.word, accent)}
                                                    title="点击发音"
                                                  >
                                                    <b>{cw.word}</b>
                                                    <span>{Srs.shortMeaning(cw.meaning) || cw.meaning}</span>
                                                  </button>
                                                ))}
                                              </div>
                                            </div>
                                          ) : (
                                            <p className="vs-ai-instant-tip">
                                              用「AI 速记」生成记忆提示，或用「深度加强」查看搭配和例句。
                                            </p>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()}

                                {activeAuxTab === 'queue' && (() => {
                                  const qCount = Math.min(8, feedWords.length);
                                  const qStart = Math.max(0, Math.min(feedWords.length - qCount, idx - 1));
                                  const qSlice = feedWords.slice(qStart, qStart + qCount);
                                  return (
                                    <div className="vs-feed-queue-grid" role="list" aria-label="本轮即将刷到的单词">
                                      {qSlice.map((qWord, offset) => {
                                        const qIdx = qStart + offset;
                                        const qKey = String(qWord || '').toLowerCase();
                                        const isCurrent = qIdx === idx;
                                        const isDone = gradedInFeedRef.current.has(qKey);
                                        const isPeeked = !prefs.blurMask || Boolean(revealedWords[qKey]);
                                        const qEntry = vocabMap.get(qKey);
                                        const qDict = dictData?.[qKey];
                                        const qRawMean = qEntry?.meaning || qDict?.meaning || '';
                                        const qShortMean = qRawMean
                                          ? (Srs?.shortMeaning ? Srs.shortMeaning(Srs.cleanDictText ? Srs.cleanDictText(qRawMean) : qRawMean) : qRawMean)
                                          : '';
                                        const qPos = qEntry?.pos || qDict?.pos || '';
                                        return (
                                          <button
                                            key={`${qWord}-${qIdx}`}
                                            type="button"
                                            className={`vs-feed-queue-item${isCurrent ? ' is-current' : ''}${isDone ? ' is-done' : ''}`}
                                            onClick={() => jumpToFeedIdx(qIdx)}
                                          >
                                            <span className="vs-queue-num">{String(qIdx + 1).padStart(2, '0')}</span>
                                            <div className="vs-queue-main">
                                              <strong>{qWord}</strong>
                                              <span>
                                                {isDone
                                                  ? `✓ ${qShortMean || '已评分'}`
                                                  : isPeeked
                                                    ? (qShortMean || qPos || '点击查看')
                                                    : (qPos ? `${qPos} · 待揭晓` : '轻点切换')}
                                              </span>
                                            </div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  );
                                })()}

                                {activeAuxTab === 'etym' && (
                                  hasEtymData ? (
                                    <div className="vs-feed-etym-stack">
                                      {hasMorphParts && (
                                        <div className="vfeed-morph-wrap">
                                          <div className="vfeed-morph-blocks">
                                            {morph.prefix && (
                                              <div className="vfeed-morph-chip is-prefix">
                                                <strong>{morph.prefix.text}</strong>
                                                <span>{morph.prefix.meaning}</span>
                                              </div>
                                            )}
                                            {morph.prefix && <span className="vfeed-morph-plus" aria-hidden="true">+</span>}
                                            <div className={`vfeed-morph-chip ${morph.root ? 'is-root' : 'is-stem'}`}>
                                              <strong>{morph.root ? (morph.root.variants?.slice(0, 2).join(' / ') || morph.root.text) : morph.stem}</strong>
                                              <span>{morph.root ? morph.root.meaning : '核心词干'}</span>
                                            </div>
                                            {morph.suffix && <span className="vfeed-morph-plus" aria-hidden="true">+</span>}
                                            {morph.suffix && (
                                              <div className="vfeed-morph-chip is-suffix">
                                                <strong>{morph.suffix.text}</strong>
                                                <span>{morph.suffix.meaning}</span>
                                              </div>
                                            )}
                                          </div>
                                          {morph.root?.story && (
                                            <p className="vfeed-morph-story">{morph.root.story}</p>
                                          )}
                                          {Array.isArray(morph.family) && morph.family.length > 0 && (
                                            <div className="vfeed-morph-family">
                                              <span className="vfeed-morph-family-lbl">同根家族</span>
                                              {morph.family.slice(0, 6).map((fw) => {
                                                const inBook = vocabMap.has(fw);
                                                return (
                                                  <button
                                                    key={fw}
                                                    type="button"
                                                    className={`vfeed-morph-fam-chip${inBook ? ' in-book' : ''}`}
                                                    onClick={() => {
                                                      speakWordOrPhrase?.(fw, accent);
                                                      if (!inBook) {
                                                        ensureInVocab(fw);
                                                        onShowToast?.(`已将同根词「${fw}」收入「${READING_BOOK_NAME}」`);
                                                      }
                                                    }}
                                                    title={inBook ? '已在词本 · 轻点发音' : '轻点发音并收入拾词手札'}
                                                  >
                                                    <span>{fw}</span>
                                                    {!inBook && <i>+</i>}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          )}
                                        </div>
                                      )}

                                      {related?.derivatives?.length > 0 && (
                                        <div className="vs-feed-deriv-grid">
                                          {related.derivatives.map((item) => {
                                            const inBook = vocabMap.has(item.word);
                                            return (
                                              <div key={item.word} className="vs-feed-deriv-item">
                                                <div className="vs-feed-deriv-main" onClick={() => speakWordOrPhrase?.(item.word, accent)}>
                                                  <strong>{item.word}</strong>
                                                  <span>{Srs.shortMeaning(item.meaning) || item.meaning}</span>
                                                </div>
                                                <button
                                                  type="button"
                                                  className={`vs-feed-deriv-add${inBook ? ' is-in' : ''}`}
                                                  disabled={inBook}
                                                  onClick={() => {
                                                    ensureInVocab(item.word);
                                                    onShowToast?.(`已加入「${item.word}」`);
                                                  }}
                                                >
                                                  {inBook ? '已收' : '+ 词本'}
                                                </button>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="vs-feed-know-fallback">
                                      <p>「{card.word}」暂无复合拉丁/希腊词缀或同族派生记录，可直接看「本轮词列」或上方用 AI 速记编码。</p>
                                      <div className="vs-feed-fallback-btns">
                                        <button
                                          type="button"
                                          className="btn-soft"
                                          onClick={() => setCardTabMap((prev) => ({ ...prev, [wKey]: 'queue' }))}
                                        >
                                          切到本轮词列
                                        </button>
                                        <button
                                          type="button"
                                          className="btn-soft"
                                          onClick={() => setCardTabMap((prev) => ({ ...prev, [wKey]: 'note' }))}
                                        >
                                          记一条笔记
                                        </button>
                                      </div>
                                    </div>
                                  )
                                )}

                                {activeAuxTab === 'note' && (
                                  <div className="vs-feed-note-box">
                                    <textarea
                                      className="vs-feed-note-input"
                                      rows={3}
                                      value={feedNoteValue}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setFeedNoteDrafts((prev) => ({ ...prev, [wKey]: val }));
                                      }}
                                      placeholder={`记下「${card.word}」的联想画面、真题同义替换或易错陷阱…`}
                                    />
                                    <div className="vs-feed-note-foot">
                                      <span className="vs-feed-note-hint">保存后同步至词表档案</span>
                                      <button
                                        type="button"
                                        className="btn-ink"
                                        onClick={() => {
                                          const ensured = ensureInVocab(card.word);
                                          const targetWord = ensured?.word || card.word;
                                          onUpdateEntry?.(targetWord, { note: feedNoteValue.trim() });
                                          onShowToast?.(`已保存「${targetWord}」笔记`);
                                        }}
                                      >
                                        保存笔记
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </section>
                          </section>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {!isStudyRoom && <div className="vfeed-ruler" aria-hidden="true">
                <div className="vfeed-ruler-fill" style={{ width: `${feedProgressPct}%` }} />
              </div>}
            </>
          ) : (
            <div className="vfeed-empty vfeed-empty-edition">
              <div className="vfeed-empty-mark" aria-hidden="true"><span>Aa</span></div>
              <h3>{deckId === READING_BOOK_ID ? '收藏你的第一个单词' : `${deckMeta.label}里还没有单词`}</h3>
              <p>阅读或精听时，轻点单词就能收藏。<br />也可以从四级、六级或考研词本开始。</p>
              <div className="vfeed-empty-btns">
                <button type="button" className="btn-ink" onClick={() => setDeckPickerOpen(true)}>
                  选择词本
                </button>
                <button type="button" className="btn-soft" onClick={() => setDeckId('core')}>
                  练习 5,248 个核心词
                </button>
                <button type="button" className="btn-soft" onClick={() => setView('list')}>
                  手动添加
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========== 2. 墨纸画板拼写测验 ========== */}
      {view === 'quiz' && (
        <SpellingAtelier
          key={deckId}
          poolWords={fullDeckPool}
          focusWord={spellFocusWord}
          direction={vocabPrefs.spellDirection === 'en-zh' ? 'en-zh' : 'zh-en'}
          onDirectionChange={(spellDirection) => updatePref({ spellDirection })}
          resolveCardData={resolveCardData}
          ensureInVocab={ensureInVocab}
          onGrade={onGrade}
          accent={accent}
          prefs={prefs}
          onShowToast={onShowToast}
        />
      )}

      {/* ========== 3. 「词表」目录与常驻档案工坊 ========== */}
      {view === 'list' && (() => {
        const sortOptions = [
          { id: 'recent', label: '最近加入' },
          { id: 'alpha', label: '字母 A–Z' },
          { id: 'due', label: '到期优先' },
          { id: 'lapses', label: '最易忘' },
        ];
        const activeSortLabel = sortOptions.find((o) => o.id === sortBy)?.label || '最近加入';
        const effectiveFilter = ['all', 'due', 'mastered', 'starred'].includes(listFilter) ? listFilter : 'all';

        return (
          <div className="vocab-board">
            <div className="vs-list-wrap">
              <div className="vs-list-controls">
                <div className="vs-list-toolbar">
                  <div className="vs-list-search">
                    {window.IconSearch ? <window.IconSearch size={14} /> : null}
                    <input
                      type="search"
                      className="vocab-search-inp"
                      placeholder="搜索单词或中文释义…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>

                  <div className="vs-filter-anchor" ref={filterPopRef}>
                    <button
                      type="button"
                      className={`vs-list-filter-btn${filterOpen || sortBy !== 'recent' ? ' is-active' : ''}`}
                      aria-expanded={filterOpen}
                      aria-haspopup="dialog"
                      onClick={() => setFilterOpen((o) => !o)}
                    >
                      <VIcon name="sliders" size={14} />
                      <span>排序 · {activeSortLabel}</span>
                    </button>

                    {filterOpen && (
                      <div className="vs-sort-pop" role="dialog" aria-label="排序与导出">
                        <span className="vs-sort-pop-title">排序方式</span>
                        <div className="vs-sort-list">
                          {sortOptions.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              className={`vs-sort-item${sortBy === opt.id ? ' is-selected' : ''}`}
                              onClick={() => {
                                setSortBy(opt.id);
                                setFilterOpen(false);
                              }}
                            >
                              <span>{opt.label}</span>
                              {sortBy === opt.id && <i aria-hidden="true">✓</i>}
                            </button>
                          ))}
                        </div>

                        <div className="vs-sort-pop-foot">
                          <button
                            type="button"
                            className="vs-filter-pill"
                            onClick={() => { handleExport('csv'); setFilterOpen(false); }}
                          >
                            <VIcon name="download" size={13} />
                            <span>导出 CSV</span>
                          </button>
                          <button
                            type="button"
                            className="vs-filter-pill"
                            onClick={() => { handleExport('anki'); setFilterOpen(false); }}
                          >
                            <VIcon name="download" size={13} />
                            <span>Anki TSV</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <button type="button" className="btn-ink vlist-head-btn" onClick={() => setAddOpen(true)}>
                    {window.IconPlus ? <window.IconPlus size={14} /> : '+'}
                    <span>加词</span>
                  </button>

                  {onOpenAiArticleStudio && (
                    <button
                      type="button"
                      className="btn-warm vlist-head-btn vlist-ai-btn"
                      data-testid="vocab-ai-article-btn"
                      onClick={() => onOpenAiArticleStudio(filteredList.slice(0, 20).map((v) => v.word))}
                    >
                      {window.IconWand ? <window.IconWand size={14} /> : null}
                      <span>AI 成文</span>
                    </button>
                  )}
                </div>

                <div className="vs-list-subrow">
                  <div className="vocab-filters" role="group" aria-label="按学习状态筛选">
                    {[
                      { id: 'all', label: '全部', count: listTabCounts.all },
                      { id: 'due', label: '待复习', count: listTabCounts.due },
                      { id: 'mastered', label: '已掌握', count: listTabCounts.mastered },
                      { id: 'starred', label: '星标', count: listTabCounts.starred },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className="vocab-filter"
                        aria-pressed={effectiveFilter === f.id}
                        onClick={() => setListFilter(f.id)}
                      >
                        <span>{f.label}</span>
                        <span className="vs-tab-num">{f.count}</span>
                      </button>
                    ))}
                  </div>
                  <div className="vs-list-subright">
                    {search.trim() && (
                      <span className="vs-list-count-meta">命中 {filteredList.length} 词</span>
                    )}
                    <button
                      type="button"
                      className={`btn-soft${multiMode ? ' is-active' : ''}`}
                      onClick={() => {
                        setMultiMode((v) => !v);
                        setSelectedSet(new Set());
                      }}
                    >
                      {multiMode ? '完成' : '多选'}
                    </button>
                  </div>
                </div>

                {multiMode && (
                  <div className="vocab-batch-bar">
                    <span>已选 {selectedSet.size} 词</span>
                    <div className="vocab-list-action-group">
                      {onOpenAiArticleStudio && (
                        <button
                          type="button"
                          className="btn-warm"
                          disabled={!selectedSet.size}
                          onClick={() => {
                            const picked = [...selectedSet].slice(0, 20);
                            if (selectedSet.size > 20) onShowToast?.('AI 成文每次最多 20 词，已自动截取前 20 个');
                            onOpenAiArticleStudio(picked);
                          }}
                        >
                          用所选词 AI 成文 ({Math.min(20, selectedSet.size)}/20)
                        </button>
                      )}
                      <button type="button" className="btn-soft" onClick={() => setSelectedSet(new Set(filteredList.slice(0, listLimit).map((i) => i.word)))}>
                        全选本页
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        disabled={!selectedSet.size}
                        onClick={() => {
                          onUpdateEntry?.([...selectedSet], { srs: Srs.newCard() });
                          onShowToast?.('已重置所选单词进度');
                        }}
                      >
                        重置进度
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        disabled={!selectedSet.size}
                        onClick={() => {
                          const masteredSrs = { ...Srs.newCard(), state: 'review', interval: 30, reps: 1, due: Date.now() + 30 * Srs.DAY };
                          onUpdateEntry?.([...selectedSet], { srs: masteredSrs });
                          onShowToast?.('已标为掌握');
                        }}
                      >
                        标记掌握
                      </button>
                      <button
                        type="button"
                        className="btn-soft"
                        style={{ color: 'var(--err)' }}
                        disabled={!selectedSet.size}
                        onClick={() => {
                          onRemoveMany?.([...selectedSet]);
                          setSelectedSet(new Set());
                        }}
                      >
                        批量删除
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {filteredList.length ? (
                <div className={`vs-list-shell${isWideInspector ? ' has-inspector' : ''}`}>
                  <div className="vs-list-pane" role="list" aria-label="词表目录">
                    {filteredList.slice(0, listLimit).map((item) => {
                      const badge = entryStageBadge(item);
                      const def = splitWordDefinition(item.word, item.phonetic, Srs?.cleanDictText ? Srs.cleanDictText(item.meaning) : item.meaning);
                      const checked = selectedSet.has(item.word);
                      const isInspected = isWideInspector && !multiMode && inspectedEntry?.word === item.word;
                      const books = Wb ? Wb.normalizeEntryWordbooks(item) : [READING_BOOK_ID];
                      const showBookPill = deckId === 'all';
                      const primaryBookTag = showBookPill
                        ? (books.includes(READING_BOOK_ID)
                          ? READING_BOOK_NAME
                          : ((wordbookCatalog || []).find((b) => b.id === books[0])?.shortName || books[0]?.toUpperCase()))
                        : '';
                      const dueTxt = badge.id === 'new' ? '' : formatDueText(item, now);

                      return (
                        <div
                          key={item.word}
                          role="button"
                          tabIndex={0}
                          className={`vs-list-row${isInspected ? ' is-active' : ''}${checked ? ' is-checked' : ''}`}
                          onClick={() => {
                            if (multiMode) {
                              setSelectedSet((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.word)) next.delete(item.word);
                                else next.add(item.word);
                                return next;
                              });
                            } else if (isWideInspector) {
                              setInspectedWord(item.word);
                            } else {
                              setDetailWord(item.word);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              if (!multiMode) {
                                if (isWideInspector) setInspectedWord(item.word);
                                else setDetailWord(item.word);
                              }
                            }
                          }}
                        >
                          {multiMode && (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {}}
                              aria-label={`选择 ${item.word}`}
                            />
                          )}
                          <div className="vs-list-row-main">
                            <div className="vs-list-row-head">
                              <strong className="vs-list-row-word">{item.word}</strong>
                              {def.phonetic && <span className="vs-list-row-phon">{def.phonetic}</span>}
                              {item.pos && <span className="vlist-pos-chip">{item.pos}</span>}
                              {primaryBookTag && (
                                <span className="vlist-book-pill">{primaryBookTag}</span>
                              )}
                            </div>
                            <div className="vs-list-row-meaning">{Srs ? Srs.shortMeaning(def.meaning) || def.meaning : def.meaning}</div>
                          </div>
                          <div className="vs-list-row-right">
                            <button
                              type="button"
                              className="vlist-mini-btn"
                              aria-label={`发音 ${item.word}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                speakWordOrPhrase?.(item.word, accent);
                              }}
                            >
                              <IconVolume size={14} />
                            </button>
                            <button
                              type="button"
                              className={`vlist-mini-btn${item.starred ? ' is-star' : ''}`}
                              aria-label={item.starred ? '取消星标' : '标星'}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleStar(item.word);
                              }}
                            >
                              <VIcon name="star" size={14} filled={Boolean(item.starred)} />
                            </button>
                            <div className="vocab-row-meta">
                              <span className="vocab-stage-pill" data-stage={badge.id}>{badge.label}</span>
                              {dueTxt && <span className="vocab-due-txt">{dueTxt}</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {filteredList.length > listLimit && (
                      <button
                        type="button"
                        className="btn-soft vlist-load-more"
                        onClick={() => setListLimit((n) => n + 100)}
                      >
                        加载更多（已显示 {listLimit} / {filteredList.length} 词）
                      </button>
                    )}
                  </div>

                  {isWideInspector && (
                    <aside className="vs-inspector-pane" aria-label="词条详细档案">
                      <WordDossierCard
                        entry={inspectedEntry}
                        card={inspectedCard}
                        accent={accent}
                        vocabMap={vocabMap}
                        readingBookName={READING_BOOK_NAME}
                        onSpeak={speakWordOrPhrase}
                        onToggleStar={handleToggleStar}
                        onSpell={(w) => launchSpellingFor(w)}
                        onEnsureInVocab={ensureInVocab}
                        onUpdateEntry={onUpdateEntry}
                        onSetMastery={onSetMastery}
                        onRemoveMany={onRemoveMany}
                        onShowToast={onShowToast}
                      />
                    </aside>
                  )}
                </div>
              ) : (
                <p className="vocab-empty">{vocabList.length ? '当前筛选条件下没有匹配单词，试试切为「全部词本」或导入考试词书。' : '词本为空，可点击左上角词本胶囊免费导入四六级/考研词库，或在阅读时轻点单词收入「拾词手札」。'}</p>
              )}
            </div>
          </div>
        );
      })()}

      {/* ========== 4. ScreenBench Bento 统计工坊 ========== */}
      {view === 'stats' && (() => {
        const masteredPct = vocabList.length ? Math.round((statusCounts.mastered / vocabList.length) * 100) : 0;
        return (
          <div className="vocab-board">
            <div className="vs-bento-grid">
              <div className="vbento-card vs-bento-5">
                <div className="vbento-head">
                  <h3>掌握总览</h3>
                  <span className="coach-meta">共 {vocabList.length} 词</span>
                </div>
                <div className="vbento-hero-row">
                  <strong className="vbento-hero-num">{masteredPct}%</strong>
                  <span className="coach-meta">已稳固掌握 {statusCounts.mastered} 词</span>
                </div>
                <div className="vocab-stack-bar" role="img" aria-label="词汇掌握分布堆叠条">
                  {[
                    { id: 'mastered', label: '已掌握', count: statusCounts.mastered },
                    { id: 'review', label: '巩固中', count: statusCounts.review },
                    { id: 'learning', label: '学习中', count: statusCounts.learning },
                    { id: 'new', label: '新词', count: statusCounts.new },
                  ].filter((s) => s.count > 0).map((s) => (
                    <div key={s.id} className={`vocab-stack-seg seg-${s.id}`} style={{ flex: s.count }} title={`${s.label}：${s.count} 词`} />
                  ))}
                </div>
                <div className="vocab-stack-legend">
                  {[
                    { id: 'mastered', label: '已掌握', count: statusCounts.mastered },
                    { id: 'review', label: '巩固中', count: statusCounts.review },
                    { id: 'learning', label: '学习中', count: statusCounts.learning },
                    { id: 'new', label: '新词', count: statusCounts.new },
                  ].map((s) => (
                    <span key={s.id} className="vocab-legend-item">
                      <i className={`seg-${s.id}`} />
                      <span>{s.label} {s.count}</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="vbento-card vs-bento-7">
                <div className="vbento-head">
                  <h3>本周连胜星徽</h3>
                  <span className="coach-meta">历史最高 {bestStreakDays} 天</span>
                </div>
                <div className="vbento-hero-row">
                  <strong className="vbento-hero-num is-streak">{streakDays} 天</strong>
                  <span className="coach-meta">{streakDays > 0 ? '连续学习打卡中' : '今日背 1 词即可点亮'}</span>
                </div>
                <div className="vbento-week-chain">
                  {weekDays.map((day) => (
                    <div key={day.key} className={`vbento-week-day${day.active ? ' active' : ''}${day.isToday ? ' today' : ''}`}>
                      <span className="vbento-week-lbl">{day.label}</span>
                      <span className="vbento-week-badge" title={`${day.key}：${day.count} 次`}>
                        <VIcon name="badgeStar" size={18} filled={day.active} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="vbento-card vs-bento-5">
                <div className="vbento-head">
                  <h3>今日脉搏</h3>
                  <span className="coach-meta">凌晨 4 点刷新</span>
                </div>
                <div className="vbento-today-pills">
                  <div className="vbento-pill"><span>今日复习</span><strong>{todayStats.todayReviewed}</strong></div>
                  <div className="vbento-pill"><span>今日新学</span><strong>{todayStats.todayNew}</strong></div>
                  <div className="vbento-pill"><span>星标重点</span><strong>{starredCount}</strong></div>
                  <div className="vbento-pill"><span>30天保持率</span><strong>{retentionRate === null ? '—' : `${Math.round(retentionRate * 100)}%`}</strong></div>
                  <div className="vbento-pill"><span>累计复习</span><strong>{vocabReviewLog.length}</strong></div>
                  <div className="vbento-pill"><span>当前词本</span><strong>{deckMeta.total}</strong></div>
                </div>
              </div>

              <div className="vbento-card vs-bento-7">
                <div className="vbento-head">
                  <h3>未来 7 天到期负荷</h3>
                  <span className="coach-meta">
                    {hoverForecast ? `${hoverForecast.label}：${hoverForecast.count} 词` : '逾期归入今天'}
                  </span>
                </div>
                {forecastData.every((d) => d.count === 0) ? (
                  <div className="vbento-empty-forecast">未来 7 天暂无待复习安排 · 刷过或默写过的词会按遗忘曲线自动排入</div>
                ) : (
                  <div className="vocab-forecast-chart" role="img" aria-label="未来7天到期负荷柱状图">
                    {forecastData.map((d) => {
                      const pct = d.count ? Math.max(8, Math.round((d.count / maxForecast) * 100)) : 3;
                      return (
                        <button
                          key={d.key}
                          type="button"
                          className="vocab-forecast-col"
                          onMouseEnter={() => setHoverForecast(d)}
                          onMouseLeave={() => setHoverForecast(null)}
                          onFocus={() => setHoverForecast(d)}
                          onBlur={() => setHoverForecast(null)}
                          aria-label={`${d.label} ${d.count} 词`}
                        >
                          <span className="vocab-forecast-num">{d.count > 0 ? d.count : ''}</span>
                          <span className="vocab-forecast-track">
                            <span className="vocab-forecast-bar" style={{ height: `${pct}%` }} />
                          </span>
                          <span className="vocab-forecast-lbl">{d.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="vbento-card vs-bento-12">
                <div className="vbento-head">
                  <h3>近 84 天学习轨迹</h3>
                  <div className="vbento-heat-legend">
                    <span className="coach-meta">
                      {hoverDay ? `${hoverDay.key}：${hoverDay.count} 次` : '12 周'}
                    </span>
                    <span className="vbento-legend-scale" aria-hidden="true">
                      <small>少</small>
                      <i className="vocab-heat-cell lv-0" />
                      <i className="vocab-heat-cell lv-1" />
                      <i className="vocab-heat-cell lv-2" />
                      <i className="vocab-heat-cell lv-3" />
                      <i className="vocab-heat-cell lv-4" />
                      <small>多</small>
                    </span>
                  </div>
                </div>
                <div className="vs-heatmap-row">
                  <div className="vs-heatmap-wrap">
                    <div className="vs-heatmap-days" aria-hidden="true">
                      <span>一</span><span></span><span>三</span><span></span><span>五</span><span></span><span>日</span>
                    </div>
                    <div className="vocab-heatmap vs-heatmap-full" role="img" aria-label="近84天学习热力图">
                      {heatmapWeeks.map((week, wIdx) => (
                        <div key={wIdx} className="vocab-heat-col">
                          {week.map((day) => {
                            const level = day.count === 0 ? 0
                              : day.count <= maxHeat * 0.25 ? 1
                              : day.count <= maxHeat * 0.5 ? 2
                              : day.count <= maxHeat * 0.75 ? 3 : 4;
                            return (
                              <button
                                key={day.key}
                                type="button"
                                className={`vocab-heat-cell lv-${level}`}
                                aria-label={`${day.key} 复习 ${day.count} 次`}
                                onMouseEnter={() => setHoverDay(day)}
                                onMouseLeave={() => setHoverDay(null)}
                                onFocus={() => setHoverDay(day)}
                                onBlur={() => setHoverDay(null)}
                              />
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="vs-heat-aside">
                    <div className="vs-heat-stat">
                      <span>84 天总复习</span>
                      <strong>{heatmapData.reduce((s, d) => s + d.count, 0)} 次</strong>
                    </div>
                    <div className="vs-heat-stat">
                      <span>活跃天数</span>
                      <strong>{heatmapData.filter((d) => d.count > 0).length} 天</strong>
                    </div>
                    <div className="vs-heat-stat">
                      <span>单日最高</span>
                      <strong>{heatmapData.reduce((m, d) => Math.max(m, d.count), 0)} 次</strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ---------- 词本选择与考试词库导入广场 ---------- */}
      <dialog
        ref={deckDialogRef}
        className="ql-sheet vbook-plaza-dialog"
        aria-label="选择词本与免费导入"
        onClose={(e) => { if (!e.currentTarget.open) setDeckPickerOpen(false); }}
        onClick={(e) => dismissWordCardOnBackdrop(e, () => setDeckPickerOpen(false))}
      >
        <div className="ql-header">
          <div>
            <h3 style={{ fontSize: '17px', fontWeight: 650 }}>我的词本与免费词库</h3>
            <div className="coach-meta">阅读轻点默认收入「{READING_BOOK_NAME}」 · 考试词书与 660+ 词根永久免费</div>
          </div>
          <button type="button" className="ql-icon-button" aria-label="关闭" onClick={() => setDeckPickerOpen(false)}>
            <IconClose size={17} />
          </button>
        </div>

        <div className="vbook-plaza-scroll">
          <div className="vbook-sec-label">我的在学词本</div>
          <div className="vbook-my-grid">
            {(() => {
              const rSt = bookStatsMap.get(READING_BOOK_ID) || { total: 0, mastered: 0, due: 0 };
              const rPct = rSt.total ? Math.round((rSt.mastered / rSt.total) * 100) : 0;
              return (
                <button
                  type="button"
                  data-testid="deck-pick-reading-notes"
                  className={`vbook-card is-personal${deckId === READING_BOOK_ID ? ' active' : ''}`}
                  onClick={() => { setDeckId(READING_BOOK_ID); setDeckPickerOpen(false); }}
                >
                  <div className="vbook-card-head">
                    <strong>{READING_BOOK_NAME}</strong>
                    <span className="vbook-badge is-personal">默认阅读本</span>
                  </div>
                  <p className="vbook-card-desc">在原版书、真题阅读与精听中点击收藏的生词自动归入这里</p>
                  <div className="vbook-card-foot">
                    <span>{rSt.total} 词 · 今日待复习 {rSt.due}</span>
                    <span>已掌握 {rPct}%</span>
                  </div>
                  <div className="vbook-prog-track"><i style={{ width: `${rPct}%` }} /></div>
                </button>
              );
            })()}

            {(wordbookCatalog || []).filter((b) => installedWordbooks.includes(b.id)).map((b) => {
              const st = bookStatsMap.get(b.id) || { total: 0, mastered: 0, due: 0 };
              const pct = st.total ? Math.round((st.mastered / st.total) * 100) : 0;
              const targetDeck = `book:${b.id}`;
              return (
                <div key={b.id} className={`vbook-card${deckId === targetDeck ? ' active' : ''}`}>
                  <button
                    type="button"
                    className="vbook-card-main-btn"
                    onClick={() => { setDeckId(targetDeck); setDeckPickerOpen(false); }}
                  >
                    <div className="vbook-card-head">
                      <strong>{b.name}</strong>
                      <span className="vbook-badge">{b.shortName}</span>
                    </div>
                    <div className="vbook-card-foot">
                      <span>{st.total || b.count} 词 · 待复习 {st.due}</span>
                      <span>已掌握 {pct}%</span>
                    </div>
                    <div className="vbook-prog-track"><i style={{ width: `${pct}%` }} /></div>
                  </button>
                  {onRemoveWordbook && (
                    <button
                      type="button"
                      className="vbook-remove-btn"
                      onClick={() => onRemoveWordbook(b.id)}
                      title={`移除 ${b.name}`}
                    >
                      移出
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="vbook-quick-row">
            {[
              { id: 'all', title: '全部生词', sub: `${vocabList.length} 词` },
              { id: 'starred', title: '星标重点', sub: `${starredCount} 词` },
              { id: 'core', title: '5,248 核心词海', sub: '双语例句免导入直接刷' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`vbook-mini-chip${deckId === opt.id ? ' active' : ''}`}
                onClick={() => { setDeckId(opt.id); setDeckPickerOpen(false); }}
              >
                <strong>{opt.title}</strong>
                <span>{opt.sub}</span>
              </button>
            ))}
          </div>

          <div className="vbook-sec-label">
            <span>考试词库广场</span>
            <small>精选开源考纲词库 · 永久免费一键导入</small>
          </div>
          <div className="vbook-store-grid">
            {(wordbookCatalog || []).map((book) => {
              const isInstalled = installedWordbooks.includes(book.id);
              const isBusy = importingWordbookId === book.id;
              return (
                <div key={book.id} className="vbook-store-card" data-testid={`wordbook-store-${book.id}`}>
                  <div className="vbook-card-head">
                    <strong>{book.name}</strong>
                    <span className="vbook-badge">{book.badge || book.shortName}</span>
                  </div>
                  <p className="vbook-card-desc">{book.desc}</p>
                  <div className="vbook-store-foot">
                    <span>{book.count.toLocaleString('en-US')} 词</span>
                    {isInstalled ? (
                      <button
                        type="button"
                        className="btn-warm vbook-action-btn is-installed"
                        onClick={() => {
                          setDeckId(`book:${book.id}`);
                          setDeckPickerOpen(false);
                        }}
                      >
                        <IconCheck size={13} />
                        <span>去背此书</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="vbook-action-btn is-import"
                        disabled={Boolean(importingWordbookId)}
                        onClick={async () => {
                          const ok = await onImportWordbook?.(book);
                          if (ok) setDeckPickerOpen(false);
                        }}
                      >
                        {isBusy ? '导入中…' : '导入词书'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </dialog>

      {/* ---------- 学习偏好设置弹窗 ---------- */}
      <dialog
        ref={prefsDialogRef}
        className="ql-sheet"
        aria-label="学习偏好设置"
        onClose={(e) => { if (!e.currentTarget.open) setPrefsOpen(false); }}
        onClick={(e) => dismissWordCardOnBackdrop(e, () => setPrefsOpen(false))}
      >
        <div className="ql-header">
          <div>
            <h3 style={{ fontSize: '17px', fontWeight: 650 }}>刷词偏好设置</h3>
            <div className="coach-meta">设置每日节奏与自测反馈</div>
          </div>
          <button type="button" className="ql-icon-button" aria-label="关闭" onClick={() => setPrefsOpen(false)}>
            <IconClose size={17} />
          </button>
        </div>
        <div className="vocab-prefs-grid" style={{ borderTop: 0, paddingTop: 0 }}>
          <div className="vocab-pref-row">
            <span>每日新词上限</span>
            <div className="seg">
              {[5, 10, 20, 30, 50].map((n) => (
                <button key={n} type="button" className={`seg-btn${prefs.newPerDay === n ? ' active' : ''}`}
                  onClick={() => updatePref({ newPerDay: n })}>{n}</button>
              ))}
            </div>
          </div>
          <div className="vocab-pref-row">
            <span>每日复习上限</span>
            <div className="seg">
              {[[50, '50'], [100, '100'], [200, '200'], [0, '不限']].map(([val, lbl]) => (
                <button key={val} type="button" className={`seg-btn${prefs.reviewPerDay === val ? ' active' : ''}`}
                  onClick={() => updatePref({ reviewPerDay: val })}>{lbl}</button>
              ))}
            </div>
          </div>
          <div className="vocab-pref-row">
            <span>新词顺序</span>
            <div className="seg">
              {[['oldest', '最早加入'], ['newest', '最新加入'], ['random', '随机']].map(([val, lbl]) => (
                <button key={val} type="button" className={`seg-btn${prefs.newOrder === val ? ' active' : ''}`}
                  onClick={() => updatePref({ newOrder: val })}>{lbl}</button>
              ))}
            </div>
          </div>
          <div className="vocab-pref-row">
            <span>切卡 / 揭晓自动发音</span>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.autoPlay}
              aria-label="切换切卡自动发音"
              className={`spark-switch${prefs.autoPlay ? ' on' : ''}`}
              onClick={() => updatePref({ autoPlay: !prefs.autoPlay })}
            />
          </div>
          <div className="vocab-pref-row">
            <span>默认遮罩自测（先想再看）</span>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.blurMask}
              aria-label="切换默认遮罩自测"
              className={`spark-switch${prefs.blurMask ? ' on' : ''}`}
              onClick={() => updatePref({ blurMask: !prefs.blurMask })}
            />
          </div>
        </div>
      </dialog>

      {/* ---------- 单词详情档案弹窗（窄屏或刷词跳转复用） ---------- */}
      <dialog
        ref={detailDialogRef}
        className="ql-sheet vs-dossier-dialog"
        aria-labelledby={titleId}
        onClose={(event) => { if (!event.currentTarget.open) setDetailWord(null); }}
        onClick={(event) => dismissWordCardOnBackdrop(event, () => setDetailWord(null))}
      >
        {detailEntry && detailCard && (
          <WordDossierCard
            entry={detailEntry}
            card={detailCard}
            accent={accent}
            vocabMap={vocabMap}
            readingBookName={READING_BOOK_NAME}
            onSpeak={speakWordOrPhrase}
            onToggleStar={handleToggleStar}
            onSpell={(w) => launchSpellingFor(w)}
            onEnsureInVocab={ensureInVocab}
            onUpdateEntry={onUpdateEntry}
            onSetMastery={onSetMastery}
            onRemoveMany={onRemoveMany}
            showClose
            onClose={() => setDetailWord(null)}
            onShowToast={onShowToast}
            titleId={titleId}
          />
        )}
      </dialog>

      {/* ---------- 手动添加单词弹窗 ---------- */}
      <dialog
        ref={addDialogRef}
        className="ql-sheet"
        aria-label="添加生词"
        onClose={(e) => { if (!e.currentTarget.open) setAddOpen(false); }}
        onClick={(e) => dismissWordCardOnBackdrop(e, () => setAddOpen(false))}
      >
        <div className="ql-header">
          <div>
            <h3 style={{ fontSize: '17px', fontWeight: 650 }}>添加生词</h3>
            <div className="coach-meta">输入单词自动匹配离线词库释义</div>
          </div>
          <button type="button" className="ql-icon-button" aria-label="关闭" onClick={() => setAddOpen(false)}>
            <IconClose size={17} />
          </button>
        </div>
        <form onSubmit={handleManualAdd} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <input
            type="text"
            className="inp"
            placeholder="英文单词（如 resilient）"
            value={addWordInput}
            onChange={(e) => {
              const val = e.target.value;
              setAddWordInput(val);
              const hit = typeof lookupOfflineDict === 'function' ? lookupOfflineDict(val.trim(), dictData) : null;
              if (hit?.meaning) setAddMeaningInput(Srs?.cleanDictText ? Srs.cleanDictText(hit.meaning) : hit.meaning);
            }}
          />
          <textarea
            className="inp"
            rows={3}
            placeholder="中文释义（命中核心词库时会自动填充，也可自行修改）"
            value={addMeaningInput}
            onChange={(e) => setAddMeaningInput(e.target.value)}
          />
          <div className="ql-actions">
            <button type="button" className="btn-soft" onClick={() => setAddOpen(false)}>取消</button>
            <button type="submit" className="btn-ink">加入生词本</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}

const AI_ARTICLE_LEVELS = [
  { value: '四级 CET-4', label: '四级 CET-4' },
  { value: '六级 CET-6', label: '六级 CET-6' },
  { value: '考研学术', label: '考研学术' },
  { value: '雅思外刊', label: '雅思 / 经济学人' },
  { value: '轻松故事', label: '轻松短篇' },
];

const AI_ARTICLE_GENRES = [
  { value: '人文社科随笔', label: '人文社科随笔' },
  { value: '悬疑微小说', label: '悬疑微小说' },
  { value: '科技与未来观察', label: '科技未来观察' },
  { value: '心理成长叙事', label: '心理成长叙事' },
  { value: '商业案例评论', label: '商业案例评论' },
];

function AiArticleStudioModal({
  open,
  onClose,
  vocabList = [],
  dictData = {},
  initialWords = [],
  activeDeckId = 'reading-notes',
  apiConfig,
  onArticleCreated,
  onShowToast,
}) {
  const [selectedWords, setSelectedWords] = useStateV([]);
  const [pickScope, setPickScope] = useStateV('all');
  const [searchKw, setSearchKw] = useStateV('');
  const [level, setLevel] = useStateV('考研学术');
  const [genre, setGenre] = useStateV('人文社科随笔');
  const [topic, setTopic] = useStateV('');
  const [engine, setEngine] = useStateV('standard');
  const [busy, setBusy] = useStateV(false);
  const [errMsg, setErrMsg] = useStateV('');
  const [resultBook, setResultBook] = useStateV(null);
  const dialogRef = useRefV(null);

  const cloudStatus = window.__ywdCloudStatus || null;
  const isProUnlocked = Boolean(cloudStatus?.isProUnlocked);
  const stdCost = cloudStatus?.costs?.article ?? 15;
  const proCost = cloudStatus?.costs?.articlePro ?? 28;
  const curCost = engine === 'pro' ? proCost : stdCost;

  useEffectV(() => {
    if (!open) return;
    setErrMsg('');
    setResultBook(null);
    setPickScope('all');
    if (Array.isArray(initialWords) && initialWords.length) {
      setSelectedWords([...new Set(initialWords.map((w) => String(w || '').trim().toLowerCase()).filter(Boolean))].slice(0, 20));
    } else {
      const def = (vocabList || []).slice(0, 12).map((v) => v.word.toLowerCase());
      setSelectedWords(def);
    }
  }, [open, JSON.stringify(initialWords || [])]);

  useLayoutEffectV(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const meaningByWord = useMemoV(() => {
    const map = new Map();
    const shortM = window.SrsEngine?.shortMeaning || ((s) => s || '');
    for (const v of (vocabList || [])) {
      if (v?.word) map.set(v.word.toLowerCase(), shortM(v.meaning) || v.meaning || '');
    }
    return map;
  }, [vocabList]);

  const wordCandidates = useMemoV(() => {
    const kw = searchKw.trim().toLowerCase();
    const fromVocab = (vocabList || []).map((v) => ({
      word: v.word.toLowerCase(),
      meaning: meaningByWord.get(v.word.toLowerCase()) || '',
      lapses: entrySrs(v).lapses || 0,
      addedAtMs: v.addedAtMs || 0,
    }));
    const pool = fromVocab.length
      ? fromVocab
      : Object.keys(dictData || {}).slice(0, 120).map((k) => ({
          word: k.toLowerCase(),
          meaning: window.SrsEngine?.shortMeaning ? window.SrsEngine.shortMeaning(dictData[k]?.meaning) : '',
          lapses: 0,
          addedAtMs: 0,
        }));
    const scopedPool = pickScope === 'selected'
      ? selectedWords.map((w) => {
          const hit = pool.find((p) => p.word === w);
          if (hit) return hit;
          const dm = dictData?.[w]?.meaning || dictData?.[w.toLowerCase()]?.meaning || '';
          return {
            word: w,
            meaning: meaningByWord.get(w) || (window.SrsEngine?.shortMeaning ? window.SrsEngine.shortMeaning(dm) : dm),
            lapses: 0,
            addedAtMs: 0,
          };
        })
      : pool;
    if (!kw) return scopedPool.slice(0, 90);
    return scopedPool.filter((x) => x.word.includes(kw) || String(x.meaning || '').toLowerCase().includes(kw)).slice(0, 90);
  }, [vocabList, dictData, searchKw, pickScope, selectedWords, meaningByWord]);

  const toggleWord = (w) => {
    const key = w.toLowerCase();
    setSelectedWords((prev) => {
      if (prev.includes(key)) return prev.filter((x) => x !== key);
      if (prev.length >= 20) {
        onShowToast?.('单篇 AI 文章最多选择 20 个生词');
        return prev;
      }
      return [...prev, key];
    });
  };

  const quickPick = (mode) => {
    const Wb = window.WordbookEngine;
    const deckPool = (vocabList || []).filter((v) => {
      if (!Wb || activeDeckId === 'all' || activeDeckId === 'core') return true;
      return Wb.matchEntryInDeck(v, activeDeckId);
    });
    const base = deckPool.length ? deckPool : (vocabList || []);
    if (!base.length) {
      const coreSample = Object.keys(dictData || {}).slice(0, 20).map((k) => k.toLowerCase());
      setSelectedWords(coreSample);
      return;
    }
    let sorted = base.slice();
    if (mode === 'hard') {
      sorted.sort((a, b) => (entrySrs(b).lapses || 0) - (entrySrs(a).lapses || 0));
    } else if (mode === 'recent') {
      sorted.sort((a, b) => (b.addedAtMs || 0) - (a.addedAtMs || 0));
    } else {
      for (let i = sorted.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
      }
    }
    setSelectedWords(sorted.slice(0, 20).map((v) => v.word.toLowerCase()));
  };

  const handleGenerate = async () => {
    if (!selectedWords.length || busy) return;
    if (selectedWords.length > 20) {
      setErrMsg('每次最多选择 20 个生词');
      return;
    }
    setBusy(true);
    setErrMsg('');
    try {
      let generated = null;
      if (window.useCloudProxyMode?.() && window.cloudAiArticle) {
        generated = await window.cloudAiArticle({
          words: selectedWords,
          level,
          genre,
          topic,
          engine: isProUnlocked && engine === 'pro' ? 'pro' : 'standard',
        });
      } else if (window.smartLlmFetch) {
        const res = await window.smartLlmFetch(apiConfig, {
          model: apiConfig?.model || 'deepseek-flash',
          messages: [
            {
              role: 'system',
              content: '你是外刊级英文主笔。请严格用 JSON 格式返回：{ "title": "英文标题", "zhTitle": "中文副标题", "summary": "2句中文导读", "paragraphs": ["段落1", "段落2", "段落3", "段落4"], "usedWords": ["..."], "discussionQuestions": ["思考题1", "思考题2"] }。要求自然融合全部给定词汇，篇幅 380-520 词。',
            },
            {
              role: 'user',
              content: `难度：${level}\n体裁：${genre}\n主题补充：${topic || '自由发挥但有思想深度'}\n必用生词（${selectedWords.length}词）：${selectedWords.join(', ')}`,
            },
          ],
          temperature: 0.72,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const raw = (json.choices?.[0]?.message?.content || '').trim();
        const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        generated = JSON.parse(cleaned);
      } else {
        throw new Error(window.useCloudProxyMode?.() ? '请先登录云端积分或配置 AI API Key' : '请先在「设置 › AI 接口」配置 API Key');
      }

      const paras = Array.isArray(generated?.paragraphs) && generated.paragraphs.length
        ? generated.paragraphs.map((p) => String(p || '').trim()).filter(Boolean)
        : String(generated?.content || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
      if (!paras.length) throw new Error('生成结果正文为空，请重试');

      const title = String(generated.title || `Custom Reading: ${selectedWords.slice(0, 3).join(', ')}`).trim();
      const wordCount = paras.join(' ').split(/\s+/).filter(Boolean).length;
      const bookObj = {
        id: `ai-art-${Date.now().toString(36)}`,
        title,
        author: `英味达 AI 定制 · ${genre}`,
        format: 'ai',
        wordCount,
        chapterCount: 1,
        chapters: [{ title: generated.zhTitle ? `${title}（${generated.zhTitle}）` : title, paragraphs: paras }],
        targetWords: selectedWords,
        aiSummary: String(generated.summary || '').trim(),
        discussionQuestions: Array.isArray(generated.discussionQuestions) ? generated.discussionQuestions : [],
        createdAt: Date.now(),
        progress: { chapter: 0, paraIndex: 0, percent: 0 },
      };
      if (window.SparkReadBookDB?.putBook) {
        await window.SparkReadBookDB.putBook(bookObj);
      }
      setResultBook(bookObj);
      onShowToast?.(`已生成《${bookObj.title}》并存入书架`);
    } catch (err) {
      setErrMsg(err?.message || '文章生成失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="ql-sheet vs-art-dialog"
      data-testid="ai-article-modal"
      aria-label="AI 生词定制成文"
      onClose={(e) => { if (!e.currentTarget.open) onClose?.(); }}
      onClick={(e) => dismissWordCardOnBackdrop(e, () => onClose?.())}
    >
      <header className="vs-art-header">
        <div className="vs-art-head-title">
          <div className="vs-art-kicker-row">
            <span className="vs-art-kicker">AI 定制精读工坊</span>
            <span className="vs-art-count-pill">
              已选 <strong data-testid="vart-count">{selectedWords.length}</strong> / 20 词
            </span>
          </div>
          <h3>用正在背的生词，编织一篇专属外刊短文</h3>
        </div>
        <button type="button" className="ql-icon-button" aria-label="关闭" onClick={() => onClose?.()}>
          <IconClose size={17} />
        </button>
      </header>

      {resultBook ? (
        <div className="vs-art-result" data-testid="ai-article-result">
          <span className="vocab-done-badge">已生成并存入书架</span>
          <h4 className="vs-art-res-title">{resultBook.title}</h4>
          {resultBook.aiSummary && <p className="vs-art-res-sum">{resultBook.aiSummary}</p>}
          <div className="vs-art-res-meta">
            含目标生词 {resultBook.targetWords.length} 词 · 约 {resultBook.wordCount} 英文词 · 阅读时轻点任意词即可查义
          </div>
          {resultBook.targetWords?.length > 0 && (
            <div className="vs-art-res-words">
              {resultBook.targetWords.map((w) => (
                <span key={w} className="vs-art-res-word">{w}</span>
              ))}
            </div>
          )}
          <div className="ql-actions">
            <button type="button" className="btn-soft" onClick={() => onClose?.()}>留在当前页</button>
            <button type="button" className="btn-ink" onClick={() => onArticleCreated?.(resultBook)}>
              <span>立即打开阅读</span>
              {window.IconArrowRight ? <window.IconArrowRight size={14} /> : null}
            </button>
          </div>
        </div>
      ) : (
        <div className="vs-art-workspace">
          {/* 左栏：生词遴选网格 */}
          <section className="vs-art-picker" aria-label="挑选生词">
            <div className="vs-art-picker-top">
              <div className="vs-art-search-row">
                <div className="vs-art-search-box">
                  {window.IconSearch ? <window.IconSearch size={14} /> : null}
                  <input
                    type="search"
                    className="vocab-search-inp"
                    placeholder="搜索单词或中文释义…"
                    value={searchKw}
                    onChange={(e) => setSearchKw(e.target.value)}
                  />
                </div>
                <div className="seg vs-art-scope-seg" role="group" aria-label="词表显示范围">
                  <button
                    type="button"
                    className={`seg-btn${pickScope === 'all' ? ' active' : ''}`}
                    onClick={() => setPickScope('all')}
                  >
                    词池
                  </button>
                  <button
                    type="button"
                    className={`seg-btn${pickScope === 'selected' ? ' active' : ''}`}
                    onClick={() => setPickScope('selected')}
                  >
                    已选 ({selectedWords.length})
                  </button>
                </div>
              </div>

              <div className="vs-art-quick-row">
                <button type="button" className="vs-art-quick-btn" onClick={() => quickPick('hard')}>最易忘 20</button>
                <button type="button" className="vs-art-quick-btn" onClick={() => quickPick('recent')}>最近拾词 20</button>
                <button type="button" className="vs-art-quick-btn" onClick={() => quickPick('random')}>随机 20</button>
                {selectedWords.length > 0 && (
                  <button type="button" className="vs-art-quick-btn is-clear" onClick={() => setSelectedWords([])}>清空已选</button>
                )}
              </div>
            </div>

            <div className="vs-art-grid">
              {wordCandidates.length ? wordCandidates.map((item) => {
                const active = selectedWords.includes(item.word);
                return (
                  <button
                    key={item.word}
                    type="button"
                    className={`vs-art-word-card${active ? ' is-selected' : ''}`}
                    onClick={() => toggleWord(item.word)}
                  >
                    <div className="vs-art-word-top">
                      <strong>{item.word}</strong>
                      <span className={`vs-art-check${active ? ' is-checked' : ''}`} aria-hidden="true">
                        {active ? '✓' : '+'}
                      </span>
                    </div>
                    {item.meaning && <span className="vs-art-word-meaning">{item.meaning}</span>}
                  </button>
                );
              }) : (
                <div className="vs-art-grid-empty">
                  {pickScope === 'selected' ? '尚未勾选生词，切回「词池」或使用上方快捷选词。' : '未找到匹配的单词。'}
                </div>
              )}
            </div>
          </section>

          {/* 右栏：文体参数与生成控制台 */}
          <aside className="vs-art-config" aria-label="成文偏好设置">
            <div className="vs-art-config-scroll">
              <div className="vs-art-field">
                <span className="vs-art-label">难度对标</span>
                <div className="vs-art-pills" role="group" aria-label="难度对标">
                  {AI_ARTICLE_LEVELS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`vs-art-pill${level === opt.value ? ' is-selected' : ''}`}
                      onClick={() => setLevel(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="vs-art-field">
                <span className="vs-art-label">体裁风格</span>
                <div className="vs-art-pills" role="group" aria-label="体裁风格">
                  {AI_ARTICLE_GENRES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`vs-art-pill${genre === opt.value ? ' is-selected' : ''}`}
                      onClick={() => setGenre(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="vs-art-field">
                <span className="vs-art-label">主题线索（可选）</span>
                <input
                  type="text"
                  className="inp vs-art-topic-inp"
                  placeholder="如：克服拖延、海边灯塔、人工智能伦理…"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  maxLength={120}
                />
              </div>
            </div>

            <div className="vs-art-cta-box">
              {window.useCloudProxyMode?.() ? (
                <div className="vs-art-cloud-row">
                  <div className="seg">
                    <button type="button" className={`seg-btn${engine === 'standard' ? ' active' : ''}`} onClick={() => setEngine('standard')}>
                      标准 ({stdCost} 积分)
                    </button>
                    <button
                      type="button"
                      disabled={!isProUnlocked}
                      className={`seg-btn${engine === 'pro' ? ' active' : ''}`}
                      onClick={() => isProUnlocked && setEngine('pro')}
                      title={isProUnlocked ? 'Gemini Pro 精雕文学版' : '充值任意积分包后解锁'}
                    >
                      Pro ({proCost} 永久分)
                    </button>
                  </div>
                  <span className="coach-meta">
                    {cloudStatus ? `可用 ${cloudStatus.totalAvailable} 分 · 消耗 ${curCost} 分 · 失败不扣` : `本篇消耗 ${curCost} 积分`}
                  </span>
                </div>
              ) : (
                <span className="coach-meta">将使用当前配置的 AI 模型生成</span>
              )}

              {errMsg && <div className="ql-lookup-error" role="status">{errMsg}</div>}

              <button
                type="button"
                className="btn-ink vs-art-submit"
                data-testid="vart-generate-btn"
                disabled={busy || !selectedWords.length}
                onClick={handleGenerate}
              >
                {busy ? '正在编织专属文章…' : `生成专属文章并入架 (${selectedWords.length} 词)`}
              </button>
            </div>
          </aside>
        </div>
      )}
    </dialog>
  );
}

window.VocabularyHub = VocabularyHub;
window.GooTabs = GooTabs;
window.VocabularyReviewView = VocabularyHub;
window.AiArticleStudioModal = AiArticleStudioModal;
