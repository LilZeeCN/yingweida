/* 词本广场管理引擎、个人「拾词手札」默认本、以及免费词根词缀数据库加载器 */
(function initWordbookEngine() {
  const READING_WORDBOOK_ID = 'reading-notes';
  const READING_WORDBOOK_NAME = '拾词手札';
  const READING_WORDBOOK_DESC = '在原版书、真题阅读与精听中轻点收录的专属生词默认归入此本。';

  let _catalogCache = null;
  let _etymologyCache = null;
  const _entriesCache = new Map();

  function cleanText(s) {
    return String(s || '').replace(/[\uE000-\uF8FF]/g, '').replace(/\s+/g, ' ').trim();
  }

  async function loadCatalog() {
    if (_catalogCache) return _catalogCache;
    try {
      const res = await fetch('assets/wordbooks/catalog.json', { cache: 'force-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      _catalogCache = data;
      return data;
    } catch {
      return { version: 1, books: [] };
    }
  }

  async function loadEtymologyDb() {
    if (_etymologyCache) {
      if (window.SrsEngine?.setEtymologyDb) window.SrsEngine.setEtymologyDb(_etymologyCache);
      return _etymologyCache;
    }
    try {
      const res = await fetch('assets/etymology-roots.json', { cache: 'force-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const db = await res.json();
      _etymologyCache = db;
      if (window.SrsEngine?.setEtymologyDb) window.SrsEngine.setEtymologyDb(db);
      return db;
    } catch {
      return null;
    }
  }

  async function loadWordbookEntries(bookId, dictData = {}) {
    const id = String(bookId || '').trim();
    if (!id) return [];
    if (_entriesCache.has(id)) return _entriesCache.get(id);
    const catalog = await loadCatalog();
    const meta = (catalog?.books || []).find((b) => b.id === id);
    const file = meta?.file || `${id}.json`;
    const res = await fetch(`assets/wordbooks/${file}`, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`词本 ${id} 加载失败 (HTTP ${res.status})`);
    const rows = await res.json();
    const list = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const word = cleanText(Array.isArray(row) ? row[0] : row?.word).toLowerCase();
      if (!word) continue;
      const pos = cleanText(Array.isArray(row) ? row[1] : row?.pos);
      const meaning = cleanText(Array.isArray(row) ? row[2] : row?.meaning);
      const phrase = cleanText(Array.isArray(row) ? row[3] : row?.phrase);
      const hit = dictData?.[word];
      const phonetic = cleanText(hit?.phonetic || hit?.pronunciation || '');
      const dictEx = Array.isArray(hit?.examples) && hit.examples[0]?.en ? hit.examples[0].en : '';
      list.push({
        word,
        pos: pos || hit?.pos || '',
        phonetic,
        meaning: meaning || cleanText(hit?.meaning) || '',
        phrase,
        sentence: dictEx || '',
        source: meta?.name || id.toUpperCase(),
        wordbooks: [id],
      });
    }
    _entriesCache.set(id, list);
    return list;
  }

  function normalizeEntryWordbooks(entry) {
    if (!entry || typeof entry !== 'object') return [READING_WORDBOOK_ID];
    const books = Array.isArray(entry.wordbooks) ? entry.wordbooks.filter(Boolean) : [];
    if (books.length) return [...new Set(books)];
    // 旧版无 wordbooks 标签或阅读中收录的词默认归入「拾词手札」
    const src = String(entry.source || '');
    if (src === '四级大纲' || src === '大学四级核心') return ['cet4'];
    if (src === '六级大纲' || src === '大学六级高频') return ['cet6'];
    if (src === '考研英语大纲') return ['kaoyan'];
    return [READING_WORDBOOK_ID];
  }

  function matchEntryInDeck(entry, deckId) {
    if (!entry || !entry.word) return false;
    const id = String(deckId || 'all');
    if (id === 'all' || id === 'vocab') return true;
    if (id === 'starred') return Boolean(entry.starred);
    const books = normalizeEntryWordbooks(entry);
    if (id === READING_WORDBOOK_ID) return books.includes(READING_WORDBOOK_ID);
    if (id.startsWith('book:')) {
      const bid = id.slice(5);
      return books.includes(bid);
    }
    if (id.startsWith('source:')) {
      return entry.source === id.slice(7);
    }
    return books.includes(id);
  }

  function mergeEntriesIntoVocab(existingList, incomingEntries, targetBookId) {
    const list = Array.isArray(existingList) ? existingList.slice() : [];
    const byWord = new Map();
    list.forEach((item, idx) => {
      if (item?.word) byWord.set(item.word.toLowerCase(), idx);
    });
    const now = Date.now();
    const toPrepend = [];
    let addedCount = 0;
    let taggedCount = 0;
    const bookTag = String(targetBookId || READING_WORDBOOK_ID);

    for (let i = 0; i < (incomingEntries || []).length; i += 1) {
      const raw = incomingEntries[i];
      const w = cleanText(raw?.word).toLowerCase();
      if (!w) continue;
      const existingIdx = byWord.get(w);
      if (existingIdx !== undefined) {
        const cur = list[existingIdx];
        const curBooks = normalizeEntryWordbooks(cur);
        if (!curBooks.includes(bookTag)) {
          list[existingIdx] = {
            ...cur,
            wordbooks: [...curBooks, bookTag],
            phrase: cur.phrase || raw.phrase || '',
            sentence: cur.sentence || raw.sentence || '',
          };
          taggedCount += 1;
        }
        continue;
      }
      const srs = raw.srs || (window.SrsEngine ? window.SrsEngine.newCard() : { state: 'new', due: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, step: 0, lastReview: 0 });
      const books = [...new Set([...(Array.isArray(raw.wordbooks) ? raw.wordbooks : []), bookTag])];
      toPrepend.push({
        word: w,
        pos: raw.pos || '',
        phonetic: raw.phonetic || '',
        meaning: raw.meaning || '',
        phrase: raw.phrase || '',
        status: window.SrsEngine ? window.SrsEngine.deriveStatus(srs) : 'learning',
        srs,
        source: raw.source || (bookTag === READING_WORDBOOK_ID ? READING_WORDBOOK_NAME : bookTag.toUpperCase()),
        wordbooks: books,
        bookId: raw.bookId || null,
        sentence: raw.sentence || '',
        starred: Boolean(raw.starred),
        aiNote: raw.aiNote || '',
        addedAt: '刚刚',
        addedAtMs: raw.addedAtMs || (now - i),
      });
      byWord.set(w, -1);
      addedCount += 1;
    }

    return {
      nextList: [...toPrepend, ...list],
      addedCount,
      taggedCount,
    };
  }

  window.WordbookEngine = {
    READING_WORDBOOK_ID,
    READING_WORDBOOK_NAME,
    READING_WORDBOOK_DESC,
    loadCatalog,
    loadEtymologyDb,
    loadWordbookEntries,
    normalizeEntryWordbooks,
    matchEntryInDeck,
    mergeEntriesIntoVocab,
  };
})();
