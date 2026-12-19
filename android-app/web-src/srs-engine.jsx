/* 间隔重复记忆引擎（SM-2 变体）与背单词测验工具 */
(function initSrsEngine() {
  const MIN = 60000;
  const DAY = 86400000;
  const LEARNING_STEPS = [1, 10];
  const MAX_INTERVAL_DAYS = 3650;
  const MAX_LOG_ENTRIES = 5000;

  function newCard() {
    return {
      state: 'new',
      due: 0,
      interval: 0,
      ease: 2.5,
      reps: 0,
      lapses: 0,
      step: 0,
      lastReview: 0,
    };
  }

  function scheduleCard(card, grade, now = Date.now()) {
    const base = card && typeof card === 'object' ? card : {};
    const c = {
      ...newCard(),
      ...base,
      reps: (Number(base.reps) || 0) + 1,
      lastReview: now,
    };

    if (c.state === 'new' || c.state === 'learning') {
      const step = Math.max(0, Number(c.step) || 0);
      if (grade === 1) {
        c.state = 'learning';
        c.step = 0;
        c.due = now + LEARNING_STEPS[0] * MIN;
      } else if (grade === 2) {
        c.state = 'learning';
        c.step = step;
        const waitMin = step === 0 ? 6 : (LEARNING_STEPS[step] || 10);
        c.due = now + waitMin * MIN;
      } else if (grade === 3) {
        if (step + 1 < LEARNING_STEPS.length) {
          c.state = 'learning';
          c.step = step + 1;
          c.due = now + LEARNING_STEPS[c.step] * MIN;
        } else {
          c.state = 'review';
          c.step = 0;
          c.interval = 1;
          c.due = now + DAY;
        }
      } else {
        c.state = 'review';
        c.step = 0;
        c.interval = 4;
        c.due = now + 4 * DAY;
      }
      return c;
    }

    if (c.state === 'relearning') {
      if (grade === 1 || grade === 2) {
        c.state = 'relearning';
        c.step = 0;
        c.due = now + 10 * MIN;
      } else {
        c.state = 'review';
        c.step = 0;
        c.interval = Math.max(1, Math.min(MAX_INTERVAL_DAYS, Math.round(Number(c.interval) || 1)));
        c.due = now + c.interval * DAY;
      }
      return c;
    }

    // review 状态：先用旧 ease 计算新间隔，再调整 ease
    const oldInterval = Math.max(1, Number(c.interval) || 1);
    const oldEase = Math.max(1.3, Number(c.ease) || 2.5);

    if (grade === 1) {
      c.lapses = (Number(c.lapses) || 0) + 1;
      c.ease = Math.max(1.3, Number((oldEase - 0.2).toFixed(4)));
      c.state = 'relearning';
      c.step = 0;
      c.interval = Math.max(1, Math.min(MAX_INTERVAL_DAYS, Math.round(oldInterval * 0.5)));
      c.due = now + 10 * MIN;
    } else if (grade === 2) {
      c.interval = Math.min(MAX_INTERVAL_DAYS, Math.max(oldInterval + 1, Math.round(oldInterval * 1.2)));
      c.ease = Math.max(1.3, Number((oldEase - 0.15).toFixed(4)));
      c.due = now + c.interval * DAY;
    } else if (grade === 3) {
      c.interval = Math.min(MAX_INTERVAL_DAYS, Math.max(oldInterval + 1, Math.round(oldInterval * oldEase)));
      c.due = now + c.interval * DAY;
    } else {
      c.interval = Math.min(MAX_INTERVAL_DAYS, Math.max(oldInterval + 1, Math.round(oldInterval * oldEase * 1.3)));
      c.ease = Number((oldEase + 0.15).toFixed(4));
      c.due = now + c.interval * DAY;
    }
    return c;
  }

  function formatInterval(ms) {
    if (!Number.isFinite(ms) || ms <= MIN) return ms < MIN ? '<1分钟' : '1分钟';
    if (ms < 60 * MIN) return Math.round(ms / MIN) + '分钟';
    if (ms < DAY) return Math.round(ms / (60 * MIN)) + '小时';
    if (ms < 30 * DAY) return Math.round(ms / DAY) + '天';
    if (ms < 365 * DAY) {
      return (ms / (30 * DAY)).toFixed(1).replace(/\.0$/, '') + '月';
    }
    return (ms / (365 * DAY)).toFixed(1).replace(/\.0$/, '') + '年';
  }

  function previewIntervals(card, now = Date.now()) {
    return [1, 2, 3, 4].map((grade) => {
      const next = scheduleCard(card, grade, now);
      return formatInterval(Math.max(0, next.due - now));
    });
  }

  function deriveStatus(card) {
    if (!card || card.state === 'new' || card.state === 'learning' || card.state === 'relearning') {
      return 'learning';
    }
    if ((Number(card.interval) || 0) < 21) return 'familiar';
    return 'mastered';
  }

  function migrateEntry(entry, now = Date.now()) {
    if (entry?.srs && typeof entry.srs === 'object' && entry.srs.state) {
      return entry.srs;
    }
    if (entry?.status === 'familiar') {
      return { ...newCard(), state: 'review', interval: 3, reps: 1, due: now + DAY };
    }
    if (entry?.status === 'mastered') {
      return { ...newCard(), state: 'review', interval: 21, reps: 1, due: now + 21 * DAY };
    }
    return newCard();
  }

  // 以本地凌晨 4:00 作为学习日界线
  function dayKey(ms = Date.now()) {
    const d = new Date(dayStart(ms));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function dayStart(now = Date.now()) {
    const d = new Date(now);
    const day = d.getDate() - (d.getHours() < 4 ? 1 : 0);
    return new Date(d.getFullYear(), d.getMonth(), day, 4).getTime();
  }

  function dayEnd(now = Date.now()) {
    return stepLogicalDay(dayStart(now), 1);
  }

  function seededHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function seededShuffle(arr, seedStr) {
    const out = arr.slice();
    let s = seededHash(seedStr) || 1;
    for (let i = out.length - 1; i > 0; i -= 1) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const j = s % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function buildSession(list, prefs, log, now = Date.now()) {
    const items = Array.isArray(list) ? list : [];
    const logs = Array.isArray(log) ? log : [];
    const cfg = prefs || {};
    const todayKey = dayKey(now);
    const todayEnd = dayEnd(now);

    const introducedSet = new Set();
    const reviewedSet = new Set();
    for (const row of logs) {
      if (!row || dayKey(row.t) !== todayKey) continue;
      const w = String(row.w || '').toLowerCase();
      if (!w) continue;
      if (row.n === 1) introducedSet.add(w);
      if (row.r === 1) reviewedSet.add(w);
    }

    const learningPool = [];
    const reviewPool = [];
    const newPool = [];

    items.forEach((entry, idx) => {
      if (!entry || !entry.word) return;
      const srs = entry.srs && entry.srs.state ? entry.srs : migrateEntry(entry, now);
      const wrapped = { entry, srs, idx };
      if (srs.state === 'learning' || srs.state === 'relearning') {
        if ((Number(srs.due) || 0) <= now + 20 * MIN) learningPool.push(wrapped);
      } else if (srs.state === 'review') {
        if ((Number(srs.due) || 0) < todayEnd) reviewPool.push(wrapped);
      } else {
        newPool.push(wrapped);
      }
    });

    learningPool.sort((a, b) => (a.srs.due || 0) - (b.srs.due || 0));
    reviewPool.sort((a, b) => (a.srs.due || 0) - (b.srs.due || 0));

    const reviewPerDay = cfg.reviewPerDay === 0 ? 0 : (Number(cfg.reviewPerDay) || 200);
    const reviewBudget = reviewPerDay === 0 ? Infinity : Math.max(0, reviewPerDay - reviewedSet.size);
    const reviewDue = reviewPool.slice(0, reviewBudget);

    const newPerDay = Math.max(0, Number(cfg.newPerDay ?? 20));
    const newBudget = Math.max(0, newPerDay - introducedSet.size);
    const order = cfg.newOrder || 'oldest';
    let orderedNew;
    if (order === 'random') {
      orderedNew = seededShuffle(newPool, todayKey);
    } else if (order === 'newest') {
      orderedNew = newPool.slice().sort((a, b) => (b.entry.addedAtMs || 0) - (a.entry.addedAtMs || 0) || a.idx - b.idx);
    } else {
      orderedNew = newPool.slice().sort((a, b) => (a.entry.addedAtMs || 0) - (b.entry.addedAtMs || 0) || a.idx - b.idx);
    }
    const newCards = orderedNew.slice(0, newBudget);

    // 队列顺序：学习中优先 -> 复习每 3 个插 1 个新词 -> 余下追加
    const queue = learningPool.map((x) => x.entry.word);
    let rIdx = 0;
    let nIdx = 0;
    while (rIdx < reviewDue.length || nIdx < newCards.length) {
      let batch = 0;
      while (rIdx < reviewDue.length && batch < 3) {
        queue.push(reviewDue[rIdx].entry.word);
        rIdx += 1;
        batch += 1;
      }
      if (nIdx < newCards.length) {
        queue.push(newCards[nIdx].entry.word);
        nIdx += 1;
      }
    }

    return {
      queue,
      counts: {
        learning: learningPool.length,
        review: reviewDue.length,
        new: newCards.length,
      },
    };
  }

  function nextCard(queue, pending, now = Date.now()) {
    const q = Array.isArray(queue) ? queue.slice() : [];
    const p = Array.isArray(pending) ? pending.slice() : [];

    let readyIdx = -1;
    let readyDue = Infinity;
    for (let i = 0; i < p.length; i += 1) {
      if (p[i].due <= now && p[i].due < readyDue) {
        readyDue = p[i].due;
        readyIdx = i;
      }
    }
    if (readyIdx !== -1) {
      const picked = p.splice(readyIdx, 1)[0];
      return { word: picked.word, queue: q, pending: p };
    }
    if (q.length > 0) {
      const word = q.shift();
      return { word, queue: q, pending: p };
    }
    if (p.length > 0) {
      let minIdx = 0;
      for (let i = 1; i < p.length; i += 1) {
        if (p[i].due < p[minIdx].due) minIdx = i;
      }
      const picked = p.splice(minIdx, 1)[0];
      return { word: picked.word, queue: q, pending: p };
    }
    return { word: null, queue: [], pending: [] };
  }

  function stepLogicalDay(startMs, deltaDays) {
    const d = new Date(startMs);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays, 4, 0, 0, 0).getTime();
  }

  function streak(log, now = Date.now()) {
    const days = new Set();
    for (const row of (log || [])) {
      if (row && row.t) days.add(dayKey(row.t));
    }
    const todayStart = dayStart(now);
    let cursor = days.has(dayKey(todayStart)) ? todayStart : stepLogicalDay(todayStart, -1);
    let count = 0;
    while (days.has(dayKey(cursor))) {
      count += 1;
      cursor = stepLogicalDay(cursor, -1);
    }
    return count;
  }

  function forecast(list, days = 7, now = Date.now()) {
    const start = dayStart(now);
    const out = [];
    for (let i = 0; i < days; i += 1) {
      const ds = stepLogicalDay(start, i);
      const d = new Date(ds);
      const label = i === 0 ? '今天' : i === 1 ? '明天' : `${d.getMonth() + 1}/${d.getDate()}`;
      out.push({ key: dayKey(ds), label, count: 0 });
    }
    const byDay = new Map(out.map((bucket) => [bucket.key, bucket]));
    const todayEnd = stepLogicalDay(start, 1);
    for (const entry of (list || [])) {
      const srs = entry?.srs && entry.srs.state ? entry.srs : migrateEntry(entry, now);
      if (srs.state === 'new') continue;
      const due = srs.due || 0;
      const bucket = due < todayEnd ? out[0] : byDay.get(dayKey(due));
      if (bucket) bucket.count += 1;
    }
    return out;
  }

  function heatmap(log, days = 84, now = Date.now()) {
    const counts = new Map();
    for (const row of (log || [])) {
      if (!row || !row.t) continue;
      const k = dayKey(row.t);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const todayStart = dayStart(now);
    const out = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const k = dayKey(stepLogicalDay(todayStart, -i));
      out.push({ key: k, count: counts.get(k) || 0 });
    }
    return out;
  }

  function retention(log, days = 30, now = Date.now()) {
    const cutoff = now - days * DAY;
    let total = 0;
    let passed = 0;
    for (const row of (log || [])) {
      if (!row || row.r !== 1 || (row.t || 0) < cutoff) continue;
      total += 1;
      if (row.g >= 2) passed += 1;
    }
    return total > 0 ? passed / total : null;
  }

  function shortMeaning(meaning) {
    let text = String(meaning || '').trim();
    if (!text) return '';
    // 取第一条释义，剔除词性与专业标签，截断到 24 字
    text = text.split(/[;；\r\n]+/)[0].trim();
    text = text.replace(/^\*\*|\*\*$/g, '').trim();
    text = text.replace(/^(\/[^/]+\/|\[[^\]]+\])\s*/g, '');
    text = text.replace(/^(?:[（(][a-zA-Z.&/\s]+[)）]|(?:n|v|vt|vi|adj|adv|a|aux|prep|conj|pron|num|interj|int|det|art|abbr)\.(?:\s*(?:n|v|vt|vi|adj|adv|a|aux|prep|conj|pron|num|interj|int|det|art|abbr)\.)*|[\[［【][^\]］】]{1,8}[\]］】])\s*/gi, '');
    text = text.replace(/\s+/g, ' ').trim();
    if (text.length > 24) return text.slice(0, 23) + '…';
    return text;
  }

  function makeChoices(target, pool, rng = Math.random) {
    if (!target || !target.word) return null;
    const targetWord = target.word.toLowerCase();
    const targetGloss = shortMeaning(target.meaning);
    if (!targetGloss) return null;

    const seenGloss = new Set([targetGloss]);
    const candidates = [];
    for (const item of (pool || [])) {
      if (!item || !item.word) continue;
      if (item.word.toLowerCase() === targetWord) continue;
      const g = shortMeaning(item.meaning);
      if (!g || seenGloss.has(g)) continue;
      seenGloss.add(g);
      candidates.push(g);
    }
    if (candidates.length < 3) return null;

    for (let i = candidates.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const picked = [targetGloss, candidates[0], candidates[1], candidates[2]];
    const indexed = picked.map((text, idx) => ({ text, isTarget: idx === 0 }));
    for (let i = indexed.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
    }
    return {
      options: indexed.map((x) => x.text),
      answerIndex: indexed.findIndex((x) => x.isTarget),
    };
  }

  // 编辑距离：与旧实现逐值等价（|len 差|>2 时同样返回 99）。
  // 优化点：临时行缓冲复用 Int32Array，避免每次调用 Array.from 分配 + 闭包；
  // 字符比较走 charCodeAt，避免逐字符生成单字符串。
  let _editBuf = new Int32Array(64);
  function editDistance(a, b) {
    const m = a.length;
    const n = b.length;
    if (Math.abs(m - n) > 2) return 99;
    const dp = _editBuf.length > n ? _editBuf : (_editBuf = new Int32Array(n + 8));
    for (let j = 0; j <= n; j += 1) dp[j] = j;
    for (let i = 1; i <= m; i += 1) {
      let prev = dp[0];
      dp[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= n; j += 1) {
        const tmp = dp[j];
        dp[j] = ca === b.charCodeAt(j - 1) ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
        prev = tmp;
      }
    }
    return dp[n];
  }

  function cleanDictText(text) {
    return String(text || '')
      .replace(/[\uE000-\uF8FF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const MORPHEME_PREFIXES = [
    ['trans', '跨越 / 转移'], ['inter', '相互 / 之间'], ['super', '超越 / 上层'],
    ['under', '在…下 / 不足'], ['anti', '反 / 对抗'], ['auto', '自动 / 自身'],
    ['over', '过度 / 超过'], ['semi', '半'], ['sub', '下 / 次级'],
    ['pre', '预先 / 在前'], ['mis', '错误 / 不当'], ['dis', '否定 / 分离'],
    ['con', '共同 / 一起'], ['com', '共同 / 一起'], ['pro', '向前 / 支持'],
    ['re', '再次 / 回'], ['un', '否定 / 反'], ['de', '向下 / 去除'],
    ['ex', '向外 / 出'], ['im', '向内 / 否定'], ['in', '向内 / 否定'],
    ['co', '共同'],
  ];

  const MORPHEME_SUFFIXES = [
    ['ation', '名词（动作/状态）'], ['ition', '名词（动作/状态）'], ['tion', '名词（行为/结果）'],
    ['sion', '名词（行为/结果）'], ['ment', '名词（行为/结果）'], ['ness', '名词（性质/状态）'],
    ['able', '形容词（可…的）'], ['ible', '形容词（可…的）'], ['ious', '形容词（充满…的）'],
    ['less', '形容词（无…的）'], ['ence', '名词（性质/状态）'], ['ance', '名词（性质/状态）'],
    ['ous', '形容词（具…特征）'], ['ful', '形容词（充满…的）'], ['ive', '形容词（倾向/性质）'],
    ['ize', '动词（使…化）'], ['ify', '动词（使…）'], ['ity', '名词（抽象性质）'],
    ['ist', '名词（从事者/主义者）'], ['ism', '名词（主义/学说）'], ['ate', '动词/形容词'],
    ['ing', '现在分词/动名词'], ['al', '形容词/名词'], ['ic', '形容词（…的）'],
    ['er', '名词（人/物）'], ['or', '名词（人/物）'], ['ly', '副词（…地）'],
    ['ed', '过去式/被动'],
  ];

  // 辅音同化前缀仅在后续字母匹配对应辅音时才允许切分，避免 agitate 误切出 ag-
  const ASSIMILATED_PREFIX_NEXT = {
    ac: ['c', 'q'], af: ['f'], ag: ['g'], al: ['l'], an: ['n'], ap: ['p'], ar: ['r'], as: ['s'], at: ['t'],
    ef: ['f'], il: ['l'], ir: ['r'], im: ['m', 'p', 'b'],
    oc: ['c'], of: ['f'], op: ['p'],
    suc: ['c'], suf: ['f'], sug: ['g'], sup: ['p'], sum: ['m'],
    col: ['l'], cor: ['r'], com: ['m', 'p', 'b'],
    dif: ['f'], syl: ['l'], sym: ['m', 'p', 'b'],
  };

  // 未收录入白名单词根库时，仅切分高置信度透明前后缀，绝不强行猜词根
  const STRICT_PLAIN_PREFIXES = new Set([
    'trans', 'inter', 'super', 'under', 'counter', 'contra', 'circum', 'extra', 'intra', 'intro',
    'multi', 'micro', 'macro', 'hyper', 'hypo', 'anti', 'auto', 'over', 'semi', 'hemi', 'sub',
    'pre', 'post', 'fore', 'mis', 'dis', 'non', 'un', 're', 'out', 'tele', 'pseudo', 'poly',
    'mono', 'omni', 'ultra', 'bio', 'geo', 'hydro', 'photo', 'thermo', 'chron', 'neo', 'proto', 'meta',
  ]);
  const STRICT_PLAIN_SUFFIXES = new Set([
    'ation', 'ition', 'ution', 'tion', 'sion', 'ment', 'ness', 'able', 'ible', 'ious', 'eous',
    'less', 'ence', 'ance', 'ship', 'hood', 'ward', 'wise', 'logy', 'ology', 'graph', 'graphy',
    'scope', 'meter', 'phobia', 'cracy', 'ful', 'ize', 'ise', 'ify', 'ism', 'ist', 'ity', 'ive', 'ous',
  ]);

  let _etymologyDb = null;
  let _prefixLookup = null;
  let _suffixLookup = null;
  let _rootLookup = null;
  let _exMapLookup = null;

  function setEtymologyDb(db) {
    if (!db || typeof db !== 'object') return;
    _etymologyDb = db;
    _prefixLookup = null;
    _suffixLookup = null;
    _rootLookup = null;
    _exMapLookup = null;
  }

  function ensureMorphTables(dbOverride) {
    const db = dbOverride || _etymologyDb;
    if (!dbOverride && _prefixLookup && _suffixLookup && _rootLookup && _exMapLookup) {
      return { prefixes: _prefixLookup, suffixes: _suffixLookup, roots: _rootLookup, exMap: _exMapLookup };
    }

    const prefixes = [];
    const seenP = new Set();
    for (const [pText, pMeaning] of MORPHEME_PREFIXES) {
      if (pText.length < 2 || seenP.has(pText)) continue;
      seenP.add(pText);
      prefixes.push({ text: pText, base: pText, meaning: pMeaning, origin: '' });
    }
    if (Array.isArray(db?.prefixes)) {
      // 第一遍只处理主前缀，允许补充/丰富内置主前缀说明
      for (const item of db.prefixes) {
        const main = String(item?.p || '').trim().toLowerCase();
        if (main.length < 2) continue;
        if (!seenP.has(main)) {
          seenP.add(main);
          prefixes.push({ text: main, base: main, meaning: item.m || '', origin: item.o || '' });
        } else {
          const existing = prefixes.find((x) => x.text === main);
          if (existing && !existing.origin && item.o) existing.origin = item.o;
          if (existing && item.m && item.m.length > existing.meaning.length) existing.meaning = item.m;
        }
      }
      // 第二遍只补充尚未出现过的次级变体，绝不覆盖 un-/di- 等已有主前缀
      for (const item of db.prefixes) {
        const main = String(item?.p || '').trim().toLowerCase();
        if (!main) continue;
        for (const form of (Array.isArray(item.v) ? item.v : [])) {
          const clean = String(form || '').trim().toLowerCase();
          if (clean.length < 2 || seenP.has(clean)) continue;
          seenP.add(clean);
          prefixes.push({ text: clean, base: main, meaning: item.m || '', origin: item.o || '' });
        }
      }
    }
    prefixes.sort((a, b) => b.text.length - a.text.length);

    const suffixes = [];
    const seenS = new Set();
    for (const [sText, sMeaning] of MORPHEME_SUFFIXES) {
      if (sText.length < 2 || seenS.has(sText)) continue;
      seenS.add(sText);
      suffixes.push({ text: sText, base: sText, pos: '', meaning: sMeaning });
    }
    if (Array.isArray(db?.suffixes)) {
      for (const item of db.suffixes) {
        const main = String(item?.s || '').trim().toLowerCase();
        if (main.length < 2) continue;
        if (!seenS.has(main)) {
          seenS.add(main);
          suffixes.push({ text: main, base: main, pos: item.pos || '', meaning: item.m || '' });
        } else {
          const existing = suffixes.find((x) => x.text === main);
          if (existing) {
            if (item.pos && !existing.pos) existing.pos = item.pos;
            if (item.m && item.m.length > existing.meaning.length) existing.meaning = item.m;
          }
        }
      }
      for (const item of db.suffixes) {
        const main = String(item?.s || '').trim().toLowerCase();
        if (!main) continue;
        for (const form of (Array.isArray(item.v) ? item.v : [])) {
          const clean = String(form || '').trim().toLowerCase();
          if (clean.length < 2 || seenS.has(clean)) continue;
          seenS.add(clean);
          suffixes.push({ text: clean, base: main, pos: item.pos || '', meaning: item.m || '' });
        }
      }
    }
    suffixes.sort((a, b) => b.text.length - a.text.length);

    const roots = [];
    const exMap = new Map();
    if (Array.isArray(db?.roots)) {
      for (const item of db.roots) {
        const rawForms = Array.isArray(item?.r) ? item.r : [];
        const forms = rawForms.map((f) => String(f || '').trim().toLowerCase()).filter((f) => f.length >= 2);
        if (!forms.length) continue;
        const ex = (Array.isArray(item?.ex) ? item.ex : [])
          .map((w) => String(w || '').trim().toLowerCase())
          .filter(Boolean);
        const rootObj = {
          text: forms[0],
          variants: rawForms,
          forms: [...forms].sort((a, b) => b.length - a.length),
          meaning: item.m || '',
          origin: item.o || '',
          story: item.story || '',
          examples: ex,
        };
        roots.push(rootObj);
        for (const w of ex) {
          if (!exMap.has(w)) exMap.set(w, rootObj);
        }
      }
    }

    if (!dbOverride) {
      _prefixLookup = prefixes;
      _suffixLookup = suffixes;
      _rootLookup = roots;
      _exMapLookup = exMap;
    }
    return { prefixes, suffixes, roots, exMap };
  }

  function validAssimilatedPrefix(pText, after) {
    const req = ASSIMILATED_PREFIX_NEXT[pText];
    if (req && (!after || !req.includes(after[0]))) return false;
    return true;
  }

  function analyzeMorphemes(word, dbOverride) {
    const clean = String(word || '').trim().toLowerCase().replace(/[^a-z]/g, '');
    if (!clean) return { prefix: null, stem: '', root: null, suffix: null, family: [], summary: '' };

    const { prefixes, suffixes, exMap } = ensureMorphTables(dbOverride);

    const matchPrefixExact = (slice, after) => {
      if (!slice) return null;
      for (const p of prefixes) {
        if (p.text === slice && validAssimilatedPrefix(p.text, after)) {
          return { text: `${p.text}-`, meaning: p.meaning, origin: p.origin || '' };
        }
      }
      return null;
    };

    const matchSuffixExact = (slice) => {
      if (!slice) return null;
      for (const s of suffixes) {
        if (s.text === slice) return { text: `-${s.text}`, pos: s.pos || '', meaning: s.meaning };
      }
      if (slice.length >= 3) {
        const tail = slice.slice(1);
        for (const s of suffixes) {
          if (s.text.length >= 2 && s.text === tail) {
            return { text: `-${s.text}`, pos: s.pos || '', meaning: s.meaning };
          }
        }
      }
      return null;
    };

    const parseInsideWhitelist = (target, rootObj) => {
      let best = null;
      for (const f of rootObj.forms) {
        let idx = target.indexOf(f);
        while (idx !== -1) {
          const preSlice = target.slice(0, idx);
          const sufSlice = target.slice(idx + f.length);
          const pref = preSlice ? matchPrefixExact(preSlice, target.slice(idx)) : null;
          if (!preSlice || pref) {
            const suf = sufSlice ? matchSuffixExact(sufSlice) : null;
            const score = f.length * 10 + (!sufSlice || suf ? 5 : 0) + (pref ? 3 : 0);
            if (!best || score > best.score) {
              best = { score, form: f, pref, suf };
            }
          }
          idx = target.indexOf(f, idx + 1);
        }
      }
      return best;
    };

    const buildOutput = (prefix, stem, rootObj, rootDisplayText, suffix) => {
      const root = rootObj
        ? {
            text: rootDisplayText || rootObj.text,
            variants: rootObj.variants,
            meaning: rootObj.meaning,
            origin: rootObj.origin,
            story: rootObj.story,
            examples: rootObj.examples,
          }
        : null;
      const family = root ? (root.examples || []).filter((w) => w && w !== clean).slice(0, 8) : [];
      const parts = [];
      if (prefix) parts.push(`${prefix.text}(${prefix.meaning.split('/')[0].trim()})`);
      if (root) parts.push(`${root.text}(${root.meaning.split('/')[0].trim()})`);
      else if (stem) parts.push(stem);
      if (suffix) parts.push(`${suffix.text}(${suffix.meaning.split('（')[0].trim()})`);
      return { prefix, stem, root, suffix, family, summary: parts.join(' + ') };
    };

    // 第 1 层：严格命中词根库 ex 白名单
    const directRoot = exMap.get(clean);
    if (directRoot) {
      const parsed = parseInsideWhitelist(clean, directRoot);
      if (parsed) {
        return buildOutput(parsed.pref, parsed.form, directRoot, parsed.form, parsed.suf);
      }
      return buildOutput(null, clean, directRoot, directRoot.text, null);
    }

    // 第 2 层：白名单词的直接后缀派生（如 transportation <- transport + -ation）
    for (const s of suffixes) {
      if (clean.endsWith(s.text) && clean.length - s.text.length >= 4) {
        const base = clean.slice(0, clean.length - s.text.length);
        const candidates = [
          base,
          `${base}e`,
          base.endsWith('i') ? `${base.slice(0, -1)}y` : '',
          base.length >= 4 && base[base.length - 1] === base[base.length - 2] ? base.slice(0, -1) : '',
        ].filter(Boolean);
        for (const cand of candidates) {
          const baseRoot = exMap.get(cand);
          if (!baseRoot) continue;
          const parsed = parseInsideWhitelist(cand, baseRoot);
          const sufObj = { text: `-${s.text}`, pos: s.pos || '', meaning: s.meaning };
          if (parsed) {
            return buildOutput(parsed.pref, parsed.form, baseRoot, parsed.form, sufObj);
          }
          return buildOutput(null, cand, baseRoot, baseRoot.text, sufObj);
        }
      }
    }

    // 第 3 层：高置信度透明前后缀兜底（绝不按字母子串猜词根）
    let prefix = null;
    let rest = clean;
    for (const item of prefixes) {
      if (STRICT_PLAIN_PREFIXES.has(item.text) && rest.startsWith(item.text) && rest.length - item.text.length >= 4) {
        prefix = { text: `${item.text}-`, meaning: item.meaning, origin: item.origin || '' };
        rest = rest.slice(item.text.length);
        break;
      }
    }

    let suffix = null;
    for (const item of suffixes) {
      if (STRICT_PLAIN_SUFFIXES.has(item.text) && rest.endsWith(item.text) && rest.length - item.text.length >= 4) {
        suffix = { text: `-${item.text}`, pos: item.pos || '', meaning: item.meaning };
        rest = rest.slice(0, rest.length - item.text.length);
        break;
      }
    }

    return buildOutput(prefix, rest || clean, null, '', suffix);
  }

  function makeClozeQuestion(target, pool, dictData = {}, rng = Math.random) {
    if (!target || !target.word) return null;
    const targetWord = target.word.toLowerCase();
    const hit = dictData?.[targetWord];
    const rawSent = String(target.sentence || hit?.examples?.[0]?.en || '').trim();
    const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matchRe = new RegExp(`\\b(${escaped}[a-z]{0,4})\\b`, 'i');
    const matched = rawSent ? matchRe.exec(rawSent) : null;
    if (!rawSent || !matched) {
      return null;
    }
    const blankedSentence = rawSent.slice(0, matched.index) + '________' + rawSent.slice(matched.index + matched[0].length);
    const seen = new Set([targetWord]);
    const distractorWords = [];
    for (const item of (pool || [])) {
      const w = String(item?.word || '').trim().toLowerCase();
      if (!w || seen.has(w) || !/^[a-z-]{3,20}$/.test(w)) continue;
      seen.add(w);
      distractorWords.push(w);
    }
    if (distractorWords.length < 3) {
      for (const k of Object.keys(dictData || {})) {
        const w = k.toLowerCase();
        if (!seen.has(w) && /^[a-z]{3,16}$/.test(w)) {
          seen.add(w);
          distractorWords.push(w);
          if (distractorWords.length >= 24) break;
        }
      }
    }
    if (distractorWords.length < 3) return null;
    for (let i = distractorWords.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [distractorWords[i], distractorWords[j]] = [distractorWords[j], distractorWords[i]];
    }
    const items = [
      { word: matched[1], isTarget: true },
      { word: distractorWords[0], isTarget: false },
      { word: distractorWords[1], isTarget: false },
      { word: distractorWords[2], isTarget: false },
    ];
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return {
      sentence: blankedSentence,
      originalSentence: rawSent,
      zh: hit?.examples?.[0]?.zh || '',
      options: items.map((x) => x.word),
      answerIndex: items.findIndex((x) => x.isTarget),
    };
  }

  function makeMatchPairs(pool, count = 5, rng = Math.random) {
    const valid = [];
    const seenWord = new Set();
    const seenMeaning = new Set();
    const list = Array.isArray(pool) ? pool.slice() : [];
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    for (const item of list) {
      const w = String(item?.word || '').trim().toLowerCase();
      const gloss = shortMeaning(item?.meaning || '');
      if (!w || !gloss || seenWord.has(w) || seenMeaning.has(gloss)) continue;
      seenWord.add(w);
      seenMeaning.add(gloss);
      valid.push({ id: w, word: w, gloss });
      if (valid.length >= count) break;
    }
    if (valid.length < 2) return null;
    const left = valid.map((x) => ({ id: x.id, text: x.word }));
    const right = valid.map((x) => ({ id: x.id, text: x.gloss }));
    for (let i = right.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [right[i], right[j]] = [right[j], right[i]];
    }
    return { pairs: valid, left, right };
  }

  let _cachedDictRef = null;
  let _cachedDictMeta = null;

  function getDictIndex(dictData) {
    if (!dictData || typeof dictData !== 'object') return null;
    if (_cachedDictRef === dictData && _cachedDictMeta) return _cachedDictMeta;
    const items = [];
    const byLen = new Map();
    for (const key of Object.keys(dictData)) {
      const lower = key.toLowerCase();
      if (!/^[a-z]{2,24}$/.test(lower)) continue;
      const entry = dictData[key];
      const row = {
        word: lower,
        pos: entry?.pos || '',
        meaning: cleanDictText(entry?.meaning || ''),
      };
      items.push(row);
      const bucket = byLen.get(lower.length) || [];
      bucket.push(row);
      byLen.set(lower.length, bucket);
    }
    _cachedDictRef = dictData;
    _cachedDictMeta = { items, byLen };
    return _cachedDictMeta;
  }

  function findRelatedWords(word, dictData, { maxDerivatives = 6, maxConfusables = 6 } = {}) {
    const target = String(word || '').trim().toLowerCase();
    const index = getDictIndex(dictData);
    if (!target || !index) return { derivatives: [], confusables: [] };

    const morph = analyzeMorphemes(target);
    let rootBase = morph.stem.length >= 4 ? morph.stem : target.replace(/(?:e|y|ing|ed|es|s)$/, '');
    if (rootBase.length < 4) rootBase = target.slice(0, Math.min(target.length, 4));

    const derivatives = [];
    const derivSet = new Set([target]);
    if (rootBase.length >= 4) {
      const prefixCore = rootBase.replace(/[ey]$/, '');
      for (const row of index.items) {
        if (row.word === target) continue;
        if (Math.abs(row.word.length - target.length) > 10) continue;
        if (row.word.startsWith(prefixCore) || (morph.stem.length >= 4 && row.word.includes(morph.stem))) {
          derivatives.push(row);
          derivSet.add(row.word);
          if (derivatives.length >= maxDerivatives) break;
        }
      }
    }

    // confusables 目前在界面里没有任何消费者（全文仅此函数自身引用），
    // 但每次渲染都要付 80%+ 的编辑距离开销。改为惰性求值：不读不算，读到才算且只算一次。
    let confusablesCache = null;
    const computeConfusables = () => {
      if (confusablesCache) return confusablesCache;
      const confusableCandidates = [];
      for (let len = Math.max(2, target.length - 1); len <= target.length + 1; len += 1) {
        const bucket = index.byLen.get(len);
        if (!bucket) continue;
        for (const row of bucket) {
          if (derivSet.has(row.word)) continue;
          const d = editDistance(target, row.word);
          if (d >= 1 && d <= 2) {
            const sameInitial = row.word[0] === target[0] ? 0 : 1;
            confusableCandidates.push({ row, d, sameInitial });
          }
        }
      }
      confusableCandidates.sort((a, b) => a.d - b.d || a.sameInitial - b.sameInitial || a.row.word.localeCompare(b.row.word));
      confusablesCache = confusableCandidates.slice(0, maxConfusables).map((x) => x.row);
      return confusablesCache;
    };

    const result = { derivatives };
    Object.defineProperty(result, 'confusables', {
      enumerable: true,
      configurable: true,
      get: computeConfusables,
    });
    return result;
  }

  function weekActivity(log, now = Date.now()) {
    const counts = new Map();
    for (const row of (log || [])) {
      if (!row || !row.t) continue;
      const k = dayKey(row.t);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const todayStart = dayStart(now);
    const todayDate = new Date(todayStart);
    const jsDay = todayDate.getDay(); // 0=Sun..6=Sat
    const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
    const labels = ['一', '二', '三', '四', '五', '六', '日'];
    const todayKey = dayKey(todayStart);

    return labels.map((label, idx) => {
      const ms = stepLogicalDay(todayStart, mondayOffset + idx);
      const key = dayKey(ms);
      const count = counts.get(key) || 0;
      return {
        label,
        key,
        count,
        isToday: key === todayKey,
        active: count > 0,
      };
    });
  }

  function longestStreak(log) {
    const keys = [...new Set((log || []).filter((r) => r && r.t).map((r) => dayKey(r.t)))].sort();
    if (!keys.length) return 0;
    let best = 1;
    let cur = 1;
    for (let i = 1; i < keys.length; i += 1) {
      const [y1, m1, d1] = keys[i - 1].split('-').map(Number);
      const [y2, m2, d2] = keys[i].split('-').map(Number);
      const t1 = Date.UTC(y1, m1 - 1, d1);
      const t2 = Date.UTC(y2, m2 - 1, d2);
      if (Math.round((t2 - t1) / DAY) === 1) {
        cur += 1;
        if (cur > best) best = cur;
      } else {
        cur = 1;
      }
    }
    return best;
  }

  function spellingVerdict(input, word) {
    const a = String(input || '').trim().toLowerCase();
    const b = String(word || '').trim().toLowerCase();
    if (!a || !b) return 'wrong';
    if (a === b) return 'exact';
    if (b.length >= 5 && editDistance(a, b) <= 1) return 'close';
    return 'wrong';
  }

  window.SrsEngine = {
    MIN,
    DAY,
    MAX_LOG_ENTRIES,
    newCard,
    scheduleCard,
    formatInterval,
    previewIntervals,
    deriveStatus,
    migrateEntry,
    dayKey,
    dayStart,
    dayEnd,
    buildSession,
    nextCard,
    streak,
    longestStreak,
    weekActivity,
    forecast,
    heatmap,
    retention,
    shortMeaning,
    makeChoices,
    makeClozeQuestion,
    makeMatchPairs,
    cleanDictText,
    setEtymologyDb,
    analyzeMorphemes,
    findRelatedWords,
    spellingVerdict,
  };
})();
