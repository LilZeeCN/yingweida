/* 书架与默认全屏沉浸式小说阅读器（无缝连续章节滚动 + 轻点呼出悬浮菜单 + 左右翻页） */
const { useState: useStateBk, useEffect: useEffectBk, useRef: useRefBk, useMemo: useMemoBk } = React;

const READER_PREFS_KEY = 'sparkread_reader_prefs_v1';

function loadReaderPrefs() {
  try {
    const raw = localStorage.getItem(READER_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      readMode: parsed.readMode === 'paged' ? 'paged' : 'scroll',
      paperTheme: ['auto', 'plain', 'sepia', 'sage', 'ink'].includes(parsed.paperTheme) ? parsed.paperTheme : 'auto',
      fontSize: Math.min(24, Math.max(15, Number(parsed.fontSize) || 19)),
      lineHeight: [1.6, 1.8, 2.05].includes(Number(parsed.lineHeight)) ? Number(parsed.lineHeight) : 1.8,
      fontFamily: parsed.fontFamily === 'sans' ? 'sans' : 'serif',
      widthMode: parsed.widthMode === 'wide' ? 'wide' : 'narrow',
      indent: parsed.indent !== false,
      highlightSaved: parsed.highlightSaved !== false,
    };
  } catch (e) {
    return {
      readMode: 'scroll',
      paperTheme: 'auto',
      fontSize: 19,
      lineHeight: 1.8,
      fontFamily: 'serif',
      widthMode: 'narrow',
      indent: true,
      highlightSaved: true,
    };
  }
}

function bookTone(key) {
  let hash = 0;
  for (const ch of String(key || '')) hash = (Math.imul(hash, 31) + ch.codePointAt(0)) >>> 0;
  return hash % 6;
}

function formatWordCount(count) {
  const n = Number(count) || 0;
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万词';
  return n.toLocaleString('en-US') + ' 词';
}

const INIT_WINDOW_BEFORE = 10;
const INIT_WINDOW_AFTER = 35;
const WINDOW_STEP_PARAS = 35;

function makeScrollWindow(allChapters, chIdx, paraIdx) {
  const list = Array.isArray(allChapters) ? allChapters : [];
  const safeCh = Math.min(Math.max(0, chIdx || 0), Math.max(0, list.length - 1));
  const parasLen = list[safeCh]?.paragraphs?.length || 0;
  const safePara = Math.min(Math.max(0, paraIdx || 0), Math.max(0, parasLen - 1));
  return {
    startCh: safeCh,
    endCh: safeCh,
    startPara: Math.max(0, safePara - INIT_WINDOW_BEFORE),
    endPara: Math.min(parasLen, safePara + INIT_WINDOW_AFTER),
  };
}

function isReaderKeyInRange(tKey, rangeObj, orderMap) {
  if (!rangeObj || !orderMap) return false;
  const ord = orderMap.get(tKey);
  const ordA = orderMap.get(rangeObj.pA);
  const ordB = orderMap.get(rangeObj.pB);
  if (ord === undefined || ordA === undefined || ordB === undefined) return false;
  return ord >= Math.min(ordA, ordB) && ord <= Math.max(ordA, ordB);
}

const ReaderParaItem = React.memo(function ReaderParaItem({
  para,
  cIdx,
  pIdx,
  tKey,
  trans,
  isBusy,
  renderTokens,
  useMarkLayer,
  inkLocked,
  paraMarks,
  paraCanvasErase,
  paraFlash,
  paraDraftSig,
  paraSelSig,
  readerHighlightMap,
  effectiveDark,
  penStyle,
  penColor,
  onTranslateRef,
}) {
  return (
    <div data-para-idx={pIdx} data-canvas-anchor={`p:${tKey}`} className="book-para-wrap">
      <p
        data-para-key={tKey}
        className={`book-para r-para-ink${inkLocked ? ' ink-locked' : ''}`}
        lang="en"
        onContextMenu={(e) => e.preventDefault()}
      >
        {useMarkLayer && <span className="reading-mark-layer" data-reading-mark-layer={tKey} aria-hidden="true" />}
        {renderTokens ? renderTokens(tKey) : para}
        <button
          type="button"
          className={`book-para-trans-btn${trans ? ' active' : ''}`}
          disabled={isBusy}
          aria-label="翻译本段"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onTranslateRef.current?.(para, cIdx, pIdx);
          }}
        >
          {isBusy ? '译…' : '译'}
        </button>
      </p>
      {trans && (
        <div className="book-para-translation">
          <span className="book-para-trans-tag">段落译文</span>
          {window.CoachMarkdown ? <window.CoachMarkdown text={trans} /> : trans}
        </div>
      )}
    </div>
  );
});

function BookshelfView({
  deviceMode,
  theme = 'light',
  dictData,
  vocabMap,
  vocabList,
  accent = 'US',
  apiConfig,
  penConfig,
  setPenConfig,
  canvasEnabled = true,
  readingMarks,
  onUpdateBookMarks,
  canvasNotes,
  canvasZooms,
  setCanvasZooms,
  onUpdateBookStrokes,
  onClearBookAnnotations,
  onLookup,
  onReadingChange,
  onOpenAiArticleStudio,
  onDiscussBookWithAI,
  autoOpenBookId = '',
  onAutoOpenedBook,
  onShowToast,
}) {
  const isStudyRoom = document.documentElement.hasAttribute('data-ywd-preview');
  const [booksMeta, setBooksMeta] = useStateBk([]);
  const [loadingShelf, setLoadingShelf] = useStateBk(true);
  const [shelfFilter, setShelfFilter] = useStateBk('all'); // 'all' | 'reading' | 'magazine' | 'classic' | 'ai'
  const [viewMode, setViewMode] = useStateBk('shelf'); // 'shelf' | 'library'
  const [libraryTab, setLibraryTab] = useStateBk('classics'); // 'classics' | 'magazines' | 'search'
  const [classicLevel, setClassicLevel] = useStateBk('all');
  const [magFilter, setMagFilter] = useStateBk('all');
  const [magLimit, setMagLimit] = useStateBk(24);
  const [magCatalog, setMagCatalog] = useStateBk({ items: [], fetchedAt: 0, loading: false, error: '' });
  const [libQuery, setLibQuery] = useStateBk('');
  const [seResults, setSeResults] = useStateBk({ query: '', items: [], loading: false, error: '' });
  const [downloadingMap, setDownloadingMap] = useStateBk({});
  const [importingMsg, setImportingMsg] = useStateBk('');
  const [importError, setImportError] = useStateBk('');
  const [pasteOpen, setPasteOpen] = useStateBk(false);
  const [pasteTitle, setPasteTitle] = useStateBk('');
  const [pasteText, setPasteText] = useStateBk('');
  const mountedRef = useRefBk(true);

  const [activeBook, setActiveBook] = useStateBk(null);
  const [chapterIdx, setChapterIdx] = useStateBk(0);
  const [pageIdx, setPageIdx] = useStateBk(0);
  const [scrollParaIdx, setScrollParaIdx] = useStateBk(0);
  const [scrollWindow, setScrollWindow] = useStateBk({ startCh: 0, endCh: 0, startPara: 0, endPara: INIT_WINDOW_AFTER });
  const [menuOpen, setMenuOpen] = useStateBk(false);
  /* 阅读时顶部书名不是常驻条：进入正文就退场，回到顶部或上滑才回来 */
  const [headHidden, setHeadHidden] = useStateBk(false);
  const lastScrollTopRef = useRefBk(0);
  const chapterIdxRef = useRefBk(0);
  const scrollParaIdxRef = useRefBk(0);
  chapterIdxRef.current = chapterIdx;
  scrollParaIdxRef.current = scrollParaIdx;
  const [tocOpen, setTocOpen] = useStateBk(false);
  const [aaOpen, setAaOpen] = useStateBk(false);
  const [vocabDrawerOpen, setVocabDrawerOpen] = useStateBk(false);
  const [inkPopoverOpen, setInkPopoverOpen] = useStateBk(false);
  const [prefs, setPrefs] = useStateBk(loadReaderPrefs);
  const [paraTranslations, setParaTranslations] = useStateBk({});
  const [paraTranslating, setParaTranslating] = useStateBk({});
  const [viewportSize, setViewportSize] = useStateBk(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 800,
    height: typeof window !== 'undefined' ? window.innerHeight : 600,
  }));
  const [pageTurnAnim, setPageTurnAnim] = useStateBk('');

  const fileInputRef = useRefBk(null);
  const readerShellRef = useRefBk(null);
  const readerBodyRef = useRefBk(null);
  const readerArticleRef = useRefBk(null);
  const inkPopoverWrapRef = useRefBk(null);
  const pasteDialogRef = useRefBk(null);
  const tocDialogRef = useRefBk(null);
  const aaDialogRef = useRefBk(null);
  const vocabDialogRef = useRefBk(null);
  const swipeRef = useRefBk(null);
  const tapDownRef = useRefBk(null);
  const menuScrollAnchorRef = useRefBk(0);
  const progressTimerRef = useRefBk(null);
  const pendingProgressRef = useRefBk(null);
  const readerSessionRef = useRefBk(0);
  const searchSeqRef = useRefBk(0);
  const pendingScrollTargetRef = useRefBk(null);
  const prependAdjustRef = useRefBk(null);
  const scrollRafRef = useRefBk(null);
  const pageTurnTimerRef = useRefBk(0);
  const goPrevPageRef = useRefBk(null);
  const goNextPageRef = useRefBk(null);
  const inkRef = useRefBk(null);
  const lastGestureAtRef = useRefBk(0);
  const readerGuardRef = useRefBk({
    penDown: false,
    lastPenUpAt: 0,
    activeTouches: new Set(),
    hadMultiTouch: false,
    multiResetTimer: 0,
  });
  const markGestureActivity = React.useCallback(() => {
    lastGestureAtRef.current = performance.now();
    setMenuOpen(false);
    setInkPopoverOpen(false);
  }, []);

  useEffectBk(() => {
    if (!activeBook) return undefined;
    const el = readerBodyRef.current;
    if (!el) return undefined;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setViewportSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };
    measure();
    if (typeof ResizeObserver === 'function') {
      const obs = new ResizeObserver(measure);
      obs.observe(el);
      return () => obs.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [Boolean(activeBook)]);

  const pageMetrics = useMemoBk(() => {
    const vw = viewportSize.width || (typeof window !== 'undefined' ? window.innerWidth : 800);
    const vh = viewportSize.height || (typeof window !== 'undefined' ? window.innerHeight : 600);
    const maxW = prefs.widthMode === 'wide' ? 940 : 680;
    const usableW = Math.max(240, Math.min(vw - 48, maxW));
    const usableH = Math.max(240, vh - 138);
    const lineH = prefs.fontSize * prefs.lineHeight;
    const charFactor = prefs.fontFamily === 'serif' ? 0.50 : 0.53;
    const charsPerLine = Math.max(20, Math.floor(usableW / (prefs.fontSize * charFactor)));
    const maxLines = Math.max(5, Math.floor(usableH / lineH));
    return { charsPerLine, maxLines, indent: prefs.indent, titleLines: 2.5 };
  }, [viewportSize.width, viewportSize.height, prefs.widthMode, prefs.fontSize, prefs.lineHeight, prefs.fontFamily, prefs.indent]);

  const refreshShelf = async () => {
    if (!window.SparkReadBookDB) { setLoadingShelf(false); return; }
    try {
      const list = await window.SparkReadBookDB.listMeta();
      setBooksMeta(list);
    } catch (err) {
      onShowToast?.(err.message || '读取书架失败');
    } finally {
      setLoadingShelf(false);
    }
  };

  useEffectBk(() => {
    let alive = true;
    (async () => {
      if (window.SparkReadBookDB?.seedStarterBooks) {
        await window.SparkReadBookDB.seedStarterBooks();
      }
      if (window.SparkReadBookDB?.migrateBookHygiene) {
        await window.SparkReadBookDB.migrateBookHygiene();
      }
      if (alive) await refreshShelf();
    })();
    return () => { alive = false; };
  }, []);

  useEffectBk(() => {
    if (!autoOpenBookId || !window.SparkReadBookDB) return;
    let alive = true;
    (async () => {
      try {
        await refreshShelf();
        const full = await window.SparkReadBookDB.getBook(autoOpenBookId);
        if (alive && full) {
          await openBook(full);
          onAutoOpenedBook?.();
        }
      } catch {}
    })();
    return () => { alive = false; };
  }, [autoOpenBookId]);

  useEffectBk(() => () => {
    mountedRef.current = false;
    readerSessionRef.current += 1;
    onReadingChange?.(false);
    try { window.AndroidApp?.setImmersiveReader?.(false, '', false); } catch (e) {}
    if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    if (pageTurnTimerRef.current) clearTimeout(pageTurnTimerRef.current);
  }, []);

  useEffectBk(() => {
    try { localStorage.setItem(READER_PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }, [prefs]);

  useEffectBk(() => {
    const bridge = window.AndroidApp;
    if (!bridge?.setImmersiveReader) return;
    if (!activeBook) {
      try { bridge.setImmersiveReader(false, '', false); } catch (e) {}
      return;
    }
    const isGlobalDark = document.documentElement.dataset.theme === 'dark';
    const themeMap = {
      sepia: { bg: '#F3EAD5', dark: false },
      sage: { bg: '#E2EFE2', dark: false },
      ink: { bg: '#18191B', dark: true },
      plain: { bg: '#FAF9F7', dark: false },
      auto: isGlobalDark ? { bg: '#16130F', dark: true } : { bg: '#FAF9F7', dark: false },
    };
    const spec = themeMap[prefs.paperTheme] || themeMap.auto;
    try { bridge.setImmersiveReader(true, spec.bg, spec.dark); } catch (e) {}
  }, [Boolean(activeBook), prefs.paperTheme]);

  useEffectBk(() => {
    const syncDialog = (ref, open) => {
      const el = ref.current;
      if (!el) return;
      if (open && !el.open) el.showModal();
      if (!open && el.open) el.close();
    };
    syncDialog(pasteDialogRef, pasteOpen);
    syncDialog(tocDialogRef, tocOpen);
    syncDialog(aaDialogRef, aaOpen);
    syncDialog(vocabDialogRef, vocabDrawerOpen);
  }, [pasteOpen, tocOpen, aaOpen, vocabDrawerOpen]);

  const flushBookProgress = React.useCallback(() => {
    clearTimeout(progressTimerRef.current);
    const pending = pendingProgressRef.current;
    if (!pending) return;
    pendingProgressRef.current = null;
    window.SparkReadBookDB.updateProgress(pending.bookId, pending.progress).catch(() => {});
  }, []);

  const closeBookToShelf = () => {
    readerSessionRef.current += 1;
    flushBookProgress();
    setActiveBook(null);
    setMenuOpen(false);
    setVocabDrawerOpen(false);
    setTocOpen(false);
    setAaOpen(false);
    onReadingChange?.(false);
    refreshShelf();
  };

  // 返回键优先顺序：划线弹层 -> 弹窗 -> 收起悬浮菜单 -> 返回书架 -> 退出开源书库
  useEffectBk(() => {
    const onBack = (event) => {
      if (inkPopoverOpen) { setInkPopoverOpen(false); event.preventDefault(); return; }
      if (pasteOpen) { setPasteOpen(false); event.preventDefault(); return; }
      if (vocabDrawerOpen) { setVocabDrawerOpen(false); event.preventDefault(); return; }
      if (tocOpen) { setTocOpen(false); event.preventDefault(); return; }
      if (aaOpen) { setAaOpen(false); event.preventDefault(); return; }
      if (menuOpen) { setMenuOpen(false); event.preventDefault(); return; }
      if (activeBook) {
        closeBookToShelf();
        event.preventDefault();
        return;
      }
      if (viewMode === 'library') {
        setViewMode('shelf');
        event.preventDefault();
      }
    };
    window.addEventListener('sparkread-back', onBack);
    return () => window.removeEventListener('sparkread-back', onBack);
  }, [inkPopoverOpen, pasteOpen, vocabDrawerOpen, tocOpen, aaOpen, menuOpen, activeBook, viewMode]);

  useEffectBk(() => {
    if (!menuOpen && inkPopoverOpen) setInkPopoverOpen(false);
  }, [menuOpen, inkPopoverOpen]);

  useEffectBk(() => {
    if (!inkPopoverOpen) return undefined;
    const onDown = (e) => {
      if (!inkPopoverWrapRef.current?.contains(e.target)) setInkPopoverOpen(false);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') setInkPopoverOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onEsc);
    };
  }, [inkPopoverOpen]);

  useEffectBk(() => {
    if (!activeBook) return undefined;
    const g = readerGuardRef.current;
    const onCaptureDown = (e) => {
      if (e.pointerType === 'pen') {
        g.penDown = true;
      } else if (e.pointerType === 'touch') {
        if (g.multiResetTimer) {
          clearTimeout(g.multiResetTimer);
          g.multiResetTimer = 0;
        }
        g.activeTouches.add(e.pointerId);
        if (g.activeTouches.size > 1) g.hadMultiTouch = true;
      }
    };
    const onCaptureUp = (e) => {
      if (e.pointerType === 'pen') {
        g.penDown = false;
        g.lastPenUpAt = performance.now();
      } else if (e.pointerType === 'touch') {
        g.activeTouches.delete(e.pointerId);
        if (g.activeTouches.size === 0 && g.hadMultiTouch) {
          if (g.multiResetTimer) clearTimeout(g.multiResetTimer);
          g.multiResetTimer = setTimeout(() => {
            g.hadMultiTouch = false;
            g.multiResetTimer = 0;
          }, 90);
        }
      }
    };
    window.addEventListener('pointerdown', onCaptureDown, true);
    window.addEventListener('pointerup', onCaptureUp, true);
    window.addEventListener('pointercancel', onCaptureUp, true);
    return () => {
      window.removeEventListener('pointerdown', onCaptureDown, true);
      window.removeEventListener('pointerup', onCaptureUp, true);
      window.removeEventListener('pointercancel', onCaptureUp, true);
      if (g.multiResetTimer) {
        clearTimeout(g.multiResetTimer);
        g.multiResetTimer = 0;
      }
      g.penDown = false;
      g.activeTouches.clear();
      g.hadMultiTouch = false;
    };
  }, [Boolean(activeBook)]);

  const loadMagazines = async (force = false) => {
    if (!window.BookCatalog?.fetchMagazineCatalog) return;
    setMagCatalog((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const res = await window.BookCatalog.fetchMagazineCatalog({ force });
      if (!mountedRef.current) return;
      setMagCatalog({
        items: res.items || [],
        fetchedAt: res.fetchedAt || Date.now(),
        loading: false,
        error: res.staleError ? `刷新失败，展示缓存（${res.staleError}）` : '',
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setMagCatalog((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || '外刊仓库连接失败，请稍后重试',
      }));
    }
  };

  useEffectBk(() => {
    if (viewMode === 'library' && libraryTab === 'magazines' && !magCatalog.items.length && !magCatalog.loading && !magCatalog.error) {
      loadMagazines(false);
    }
  }, [viewMode, libraryTab]);

  const installedLookup = useMemoBk(() => {
    const byCatalogId = new Map();
    const byTitle = new Map();
    for (const meta of booksMeta) {
      if (meta.catalogId) byCatalogId.set(meta.catalogId, meta);
      const tKey = String(meta.title || '').trim().toLowerCase();
      if (tKey && !byTitle.has(tKey)) byTitle.set(tKey, meta);
    }
    return { byCatalogId, byTitle };
  }, [booksMeta]);

  const findInstalledMeta = (item) => {
    if (!item) return null;
    if (item.catalogId && installedLookup.byCatalogId.has(item.catalogId)) {
      return installedLookup.byCatalogId.get(item.catalogId);
    }
    const tKey = String(item.title || '').trim().toLowerCase();
    return tKey ? (installedLookup.byTitle.get(tKey) || null) : null;
  };

  const handleDownloadCatalogBook = async (item) => {
    if (!item || !window.BookCatalog?.downloadCatalogBook) return;
    if (downloadingMap[item.catalogId]) return;

    setDownloadingMap((prev) => ({
      ...prev,
      [item.catalogId]: { stage: 'fetch', percent: 3, label: '正在连接书源…' },
    }));
    try {
      await window.BookCatalog.downloadCatalogBook(item, {
        onProgress: (prog) => {
          if (!mountedRef.current) return;
          setDownloadingMap((prev) => ({
            ...prev,
            [item.catalogId]: {
              stage: prog?.stage || 'download',
              percent: prog?.percent ?? null,
              label: prog?.label || '下载中…',
            },
          }));
        },
      });
      if (!mountedRef.current) return;
      await refreshShelf();
      onShowToast?.(`已下载《${item.zhTitle || item.title}》，点击即可开始精读`);
    } catch (err) {
      if (!mountedRef.current) return;
      onShowToast?.(err?.message || '下载失败，请稍后重试');
    } finally {
      if (mountedRef.current) {
        setDownloadingMap((prev) => {
          const next = { ...prev };
          delete next[item.catalogId];
          return next;
        });
      }
    }
  };

  const handleSearchStandardEbooks = async (queryText) => {
    const q = String(queryText !== undefined ? queryText : libQuery).trim();
    if (!q) {
      onShowToast?.('请输入英文书名或作者关键词');
      return;
    }
    if (!window.BookCatalog?.searchStandardEbooks) return;
    // 连续搜索时旧请求可能后回来，把新结果盖成旧结果。用代际号只认最后一次。
    const seq = (searchSeqRef.current || 0) + 1;
    searchSeqRef.current = seq;
    setLibraryTab('search');
    setSeResults({ query: q, items: [], loading: true, error: '' });
    try {
      const items = await window.BookCatalog.searchStandardEbooks(q);
      if (!mountedRef.current || searchSeqRef.current !== seq) return;
      setSeResults({ query: q, items, loading: false, error: '' });
    } catch (err) {
      if (!mountedRef.current || searchSeqRef.current !== seq) return;
      setSeResults({ query: q, items: [], loading: false, error: err?.message || '全网检索失败，请稍后重试' });
    }
  };

  const chapters = activeBook?.chapters || [];
  const currentChapter = chapters[chapterIdx] || { title: '', paragraphs: [] };

  const pages = useMemoBk(() => {
    if (!activeBook) return [{ start: 0, end: 0 }];
    return window.BookEngine.paginateChapter(currentChapter.paragraphs, pageMetrics);
  }, [activeBook?.id, chapterIdx, pageMetrics]);

  const safePageIdx = Math.min(Math.max(0, pageIdx), Math.max(0, pages.length - 1));
  const currentPage = pages[safePageIdx] || { start: 0, end: 0 };

  const totalBookParas = useMemoBk(() => {
    if (!activeBook) return 0;
    return activeBook.paragraphCount || chapters.reduce((s, c) => s + c.paragraphs.length, 0);
  }, [activeBook]);

  const priorParasCount = useMemoBk(() => {
    let sum = 0;
    for (let i = 0; i < chapterIdx && i < chapters.length; i += 1) {
      sum += chapters[i].paragraphs.length;
    }
    return sum;
  }, [chapters, chapterIdx]);

  const activeParaIndex = prefs.readMode === 'scroll'
    ? Math.min(Math.max(0, scrollParaIdx), Math.max(0, currentChapter.paragraphs.length - 1))
    : (currentPage.start || 0);

  const bookPercent = useMemoBk(() => {
    if (!activeBook || totalBookParas <= 0) return 0;
    if (prefs.readMode === 'scroll') {
      if (chapterIdx === 0 && activeParaIndex === 0) return 0;
      if (chapterIdx === chapters.length - 1 && activeParaIndex >= Math.max(0, currentChapter.paragraphs.length - 1)) return 100;
      return Math.min(99, Math.max(1, Math.round(((priorParasCount + activeParaIndex + 1) / totalBookParas) * 100)));
    }
    if (chapterIdx === 0 && safePageIdx === 0) return 0;
    if (chapterIdx === chapters.length - 1 && safePageIdx === pages.length - 1) return 100;
    return Math.min(99, Math.max(1, Math.round(((priorParasCount + currentPage.end) / totalBookParas) * 100)));
  }, [activeBook, totalBookParas, prefs.readMode, chapterIdx, activeParaIndex, safePageIdx, chapters.length, currentChapter.paragraphs.length, pages.length, priorParasCount, currentPage.end]);

  // 连续滚动时合并写入；返回书架、切到后台和卸载时立即提交最后一次进度。
  useEffectBk(() => {
    if (!activeBook || !window.SparkReadBookDB) return;
    clearTimeout(progressTimerRef.current);
    const bookId = activeBook.id;
    const progress = {
      chapter: chapterIdx,
      paraIndex: activeParaIndex,
      percent: bookPercent,
    };
    pendingProgressRef.current = { bookId, progress };
    progressTimerRef.current = setTimeout(flushBookProgress, 600);
    return () => clearTimeout(progressTimerRef.current);
  }, [activeBook?.id, chapterIdx, activeParaIndex, bookPercent]);

  useEffectBk(() => {
    const onVisibility = () => { if (document.hidden) flushBookProgress(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushBookProgress);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushBookProgress);
      flushBookProgress();
    };
  }, [flushBookProgress]);

  // 向前扩展章节/段落窗口时保持滚动条不跳动
  useEffectBk(() => {
    const info = prependAdjustRef.current;
    const container = readerBodyRef.current;
    if (info && container) {
      prependAdjustRef.current = null;
      const diff = container.scrollHeight - info.prevHeight;
      if (diff > 0) container.scrollTop = info.prevTop + diff;
    }
  }, [scrollWindow.startCh, scrollWindow.startPara]);

  // 打开书 / 切章 / 切模式时定位到目标章节段落
  useEffectBk(() => {
    if (!activeBook) return;
    const container = readerBodyRef.current;
    if (!container) return;
    if (prefs.readMode === 'scroll') {
      const target = pendingScrollTargetRef.current;
      if (!target) return;
      pendingScrollTargetRef.current = null;
      const selector = `[data-ch-idx="${target.chapter}"] [data-para-idx="${target.para}"]`;
      const el = container.querySelector(selector) || container.querySelector(`[data-ch-idx="${target.chapter}"]`);
      if (el) {
        if (target.chapter === 0 && target.para === 0) container.scrollTop = 0;
        else el.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    } else {
      container.scrollTop = 0;
    }
  }, [activeBook?.id, safePageIdx, prefs.readMode, scrollWindow.startCh, scrollWindow.endCh, scrollWindow.startPara, scrollWindow.endPara]);

  const bookVocabs = useMemoBk(() => {
    if (!activeBook) return [];
    return (vocabList || []).filter((v) => v.bookId === activeBook.id);
  }, [vocabList, activeBook?.id]);

  // 仅高亮用户个人「拾词手札」与本书收藏词，避免批量导入的四六级/考研词书把正文变成满屏网格
  const readerHighlightMap = useMemoBk(() => {
    const Wb = window.WordbookEngine;
    const out = Object.create(null);
    for (const v of (vocabList || [])) {
      if (!v?.word) continue;
      const inPersonal = Wb ? Wb.matchEntryInDeck(v, 'reading-notes') : true;
      const fromBook = Boolean(activeBook?.id && v.bookId === activeBook.id);
      if (inPersonal || fromBook) out[v.word.toLowerCase()] = true;
    }
    return out;
  }, [vocabList, activeBook?.id]);

  const openBook = async (meta) => {
    const session = ++readerSessionRef.current;
    try {
      let full = await window.SparkReadBookDB.getBook(meta.id);
      if (readerSessionRef.current !== session) return;
      if (!full) { onShowToast?.('书籍内容不存在'); return; }
      const targetHygiene = window.BookEngine?.BOOK_HYGIENE_VERSION || 1;
      const isHygieneTarget = Boolean(full.catalogId || full.category === 'magazine' || full.category === 'classic' || full.format === '外刊' || full.format === '名著' || full.format === 'epub');
      // 自愈：这本书在修复前就被净化过（版本已达标），但带着批注且没有保护标记。
      // 启动时那次迁移可能跑在批注 KV 可读之前而错过它；打开书时批注一定就绪，补一次。
      if (isHygieneTarget && (Number(full.hygieneVersion) || 0) >= targetHygiene && !full.coordinatesPreserved) {
        let ids = null;
        try { ids = window.BookEngine?.readAnnotatedBookIds?.(); } catch (err) { ids = null; }
        if (ids && ids.has(meta.id) && window.SparkReadBookDB?.putBook) {
          full = { ...full, coordinatesPreserved: true };
          await window.SparkReadBookDB.putBook(full).catch(() => {});
        }
      }
      if ((Number(full.hygieneVersion) || 0) < targetHygiene
        && isHygieneTarget
        && window.BookEngine?.sanitizeBook) {
        full = window.BookEngine.sanitizeBook(full, {
          pureEnglish: true,
          // 已有用户划线的书不能做结构净化：章/段下标就是批注坐标（"章:段"），
          // 一旦删段移位，旧划线会静默漂到别的单词，或因段数变少直接丢失。
          // 判定走持久层（与启动迁移用同一函数），避免内存 state 未水合时误判成「无批注」。
          preserveCoordinates: (() => {
            let ids = null;
            try { ids = window.BookEngine.readAnnotatedBookIds?.(); } catch (err) { ids = null; }
            if (ids === null || ids === undefined) {
              // 读不出来 → 保守跳过净化（读不到 ≠ 没批注）
              return true;
            }
            return ids.has(meta.id);
          })(),
        });
        await window.SparkReadBookDB.putBook({
          ...full,
          lastReadAt: meta.lastReadAt || full.lastReadAt || full.createdAt || Date.now(),
          progress: meta.progress || full.progress || { chapter: 0, paraIndex: 0, percent: 0 },
        });
      }
      if (readerSessionRef.current !== session) return;
      const len = full.chapters.length;
      const savedCh = Math.min(Math.max(0, meta.progress?.chapter || 0), Math.max(0, len - 1));
      const savedPara = Math.max(0, meta.progress?.paraIndex || 0);
      const chPages = window.BookEngine.paginateChapter(full.chapters[savedCh]?.paragraphs || [], pageMetrics);
      let targetPage = chPages.findIndex((p) => savedPara >= p.start && savedPara < p.end);
      if (targetPage < 0) targetPage = 0;

      const initWin = makeScrollWindow(full.chapters, savedCh, savedPara);

      pendingScrollTargetRef.current = { chapter: savedCh, para: savedPara };
      setScrollWindow(initWin);
      setParaTranslations({});
      setParaTranslating({});
      setMenuOpen(false);
      setHeadHidden(false);
      lastScrollTopRef.current = 0;
      setActiveBook(full);
      setChapterIdx(savedCh);
      setPageIdx(targetPage);
      setScrollParaIdx(savedPara);
      onReadingChange?.(true);

      try {
        if (!sessionStorage.getItem('sparkread_reader_hint_v1')) {
          sessionStorage.setItem('sparkread_reader_hint_v1', '1');
          onShowToast?.('轻点空白处呼出菜单 · 轻点单词查词');
        }
      } catch (e) {}
    } catch (err) {
      if (readerSessionRef.current === session) onShowToast?.(err.message || '打开书籍失败');
    }
  };

  const canGoPrev = chapterIdx > 0 || (prefs.readMode === 'paged' && safePageIdx > 0);
  const canGoNext = chapterIdx < chapters.length - 1 || (prefs.readMode === 'paged' && safePageIdx < pages.length - 1);

  const jumpToChapter = (nextChIdx, targetPara = 0) => {
    const len = chapters.length;
    const safeCh = Math.min(Math.max(0, nextChIdx), Math.max(0, len - 1));
    if (prefs.readMode === 'scroll') {
      const chLen = chapters[safeCh]?.paragraphs?.length || 0;
      const inWindow = safeCh >= scrollWindow.startCh
        && safeCh <= scrollWindow.endCh
        && (safeCh > scrollWindow.startCh || targetPara >= scrollWindow.startPara)
        && (safeCh < scrollWindow.endCh || targetPara < scrollWindow.endPara || scrollWindow.endPara >= chLen);
      if (!inWindow) {
        setScrollWindow(makeScrollWindow(chapters, safeCh, targetPara));
      }
      pendingScrollTargetRef.current = { chapter: safeCh, para: targetPara };
      setChapterIdx(safeCh);
      setScrollParaIdx(targetPara);
      setPageIdx(0);
      setTimeout(() => {
        const container = readerBodyRef.current;
        if (!container) return;
        const el = container.querySelector(`[data-ch-idx="${safeCh}"] [data-para-idx="${targetPara}"]`)
          || container.querySelector(`[data-ch-idx="${safeCh}"]`);
        if (el) {
          if (safeCh === 0 && targetPara === 0) container.scrollTop = 0;
          else el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          pendingScrollTargetRef.current = null;
        }
      }, 24);
    } else {
      setChapterIdx(safeCh);
      setScrollParaIdx(targetPara);
      setPageIdx(0);
    }
  };

  const triggerPageTurnAnim = (dir) => {
    if (pageTurnTimerRef.current) clearTimeout(pageTurnTimerRef.current);
    setPageTurnAnim('');
    requestAnimationFrame(() => {
      setPageTurnAnim(dir);
      pageTurnTimerRef.current = setTimeout(() => {
        setPageTurnAnim('');
        pageTurnTimerRef.current = 0;
      }, 220);
    });
  };

  const goPrevPage = () => {
    if (menuOpen) setMenuOpen(false);
    if (inkRef.current?.selectionBox) inkRef.current.closeSelection();
    if (prefs.readMode === 'scroll') {
      if (chapterIdx > 0) jumpToChapter(chapterIdx - 1, 0);
      return;
    }
    if (safePageIdx > 0) {
      triggerPageTurnAnim('prev');
      setPageIdx(safePageIdx - 1);
    } else if (chapterIdx > 0) {
      const prevChIdx = chapterIdx - 1;
      const prevPages = window.BookEngine.paginateChapter(chapters[prevChIdx].paragraphs, pageMetrics);
      triggerPageTurnAnim('prev');
      setChapterIdx(prevChIdx);
      setPageIdx(Math.max(0, prevPages.length - 1));
    } else {
      onShowToast?.('已是第一页');
    }
  };

  const goNextPage = () => {
    if (menuOpen) setMenuOpen(false);
    if (inkRef.current?.selectionBox) inkRef.current.closeSelection();
    if (prefs.readMode === 'scroll') {
      if (chapterIdx + 1 < chapters.length) jumpToChapter(chapterIdx + 1, 0);
      return;
    }
    if (safePageIdx + 1 < pages.length) {
      triggerPageTurnAnim('next');
      setPageIdx(safePageIdx + 1);
    } else if (chapterIdx + 1 < chapters.length) {
      triggerPageTurnAnim('next');
      jumpToChapter(chapterIdx + 1, 0);
    } else {
      onShowToast?.('已是最后一页');
    }
  };
  goPrevPageRef.current = goPrevPage;
  goNextPageRef.current = goNextPage;

  useEffectBk(() => {
    if (!activeBook) return;
    const onKey = (e) => {
      if (tocOpen || aaOpen || pasteOpen || vocabDrawerOpen) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      if (document.querySelector('dialog[open]')) return;
      if (prefs.readMode === 'paged') {
        if (e.key === 'ArrowLeft') { e.preventDefault(); goPrevPage(); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); goNextPage(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeBook, prefs.readMode, chapterIdx, safePageIdx, pages.length, chapters.length, tocOpen, aaOpen, pasteOpen, vocabDrawerOpen]);

  const switchReadMode = (nextMode) => {
    if (nextMode === prefs.readMode) return;
    if (nextMode === 'scroll') {
      const anchorPara = currentPage.start || 0;
      setScrollWindow(makeScrollWindow(chapters, chapterIdx, anchorPara));
      pendingScrollTargetRef.current = { chapter: chapterIdx, para: anchorPara };
      setScrollParaIdx(anchorPara);
    } else {
      const targetPg = pages.findIndex((p) => scrollParaIdx >= p.start && scrollParaIdx < p.end);
      setPageIdx(targetPg >= 0 ? targetPg : 0);
    }
    setPrefs((p) => ({ ...p, readMode: nextMode }));
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    setImportingMsg(`正在导入「${file.name}」…`);
    try {
      const book = await window.BookEngine.importBookFile(file, {
        onProgress: (info) => {
          if (info?.stage === 'extract') {
            setImportingMsg(`正在解析 PDF 第 ${info.page} / ${info.total} 页…`);
          }
        },
      });
      await window.SparkReadBookDB.putBook(book);
      await refreshShelf();
      onShowToast?.(`已导入「${book.title}」`);
    } catch (err) {
      const msg = err?.message || '导入失败';
      setImportError(msg);
      onShowToast?.(msg);
    } finally {
      setImportingMsg('');
    }
  };

  const handlePasteSubmit = async (e) => {
    e.preventDefault();
    const raw = pasteText.trim();
    if (!raw) { onShowToast?.('请先粘贴英文文本'); return; }
    const title = pasteTitle.trim() || '粘贴阅读片段';
    try {
      const book = window.BookEngine.parseTxtBook(raw, title + '.txt');
      book.title = title;
      await window.SparkReadBookDB.putBook(book);
      await refreshShelf();
      setPasteOpen(false);
      setPasteTitle('');
      setPasteText('');
      onShowToast?.(`已加入书架「${book.title}」`);
    } catch (err) {
      onShowToast?.(err.message || '保存失败');
    }
  };

  const handleRemoveBook = async (e, meta) => {
    e.stopPropagation();
    if (!window.confirm(`确定从书架移除《${meta.title}》吗？已收藏的生词会保留在生词本中。`)) return;
    try {
      await window.SparkReadBookDB.remove(meta.id);
      onClearBookAnnotations?.(meta.id);
      await refreshShelf();
      onShowToast?.('已移出书架');
    } catch (err) {
      onShowToast?.(err.message || '移除失败');
    }
  };

  const handleTranslatePara = async (paraText, cIdx, pIdx) => {
    const key = `${cIdx}:${pIdx}`;
    if (paraTranslations[key]) {
      setParaTranslations((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    if (paraTranslating[key]) return;
    const session = readerSessionRef.current;
    setParaTranslating((prev) => ({ ...prev, [key]: true }));
    try {
      const tr = window.translateSentenceSmart
        ? await window.translateSentenceSmart(paraText, apiConfig, dictData, false, { translationOnly: true })
        : '请先在设置中配置 AI API Key 后开启整段翻译。';
      if (readerSessionRef.current === session) setParaTranslations((prev) => ({ ...prev, [key]: tr }));
    } catch (err) {
      if (readerSessionRef.current === session) onShowToast?.(err?.message || '段落翻译失败');
    } finally {
      if (readerSessionRef.current === session) setParaTranslating((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleTranslateRef = useRefBk(null);
  handleTranslateRef.current = handleTranslatePara;

  const chapterSourceMetas = useMemoBk(() => {
    if (!activeBook) return [];
    return (activeBook.chapters || []).map((ch) => ({
      label: `${activeBook.title} · ${ch.title}`,
      bookId: activeBook.id,
    }));
  }, [activeBook]);

  const effectiveDark = prefs.paperTheme === 'ink' || (prefs.paperTheme === 'auto' && theme === 'dark');
  const bookCanvasSettings = {
    enabled: Boolean(canvasEnabled && activeBook),
    pageRef: readerShellRef,
    zooms: canvasZooms?.books || {},
    setZoom: (surface, zoom) => setCanvasZooms?.((prev) => ({
      ...prev,
      books: { ...(prev?.books || {}), [surface]: zoom },
    })),
    color: penConfig?.canvasColor || 'black',
    setColor: (canvasColor) => setPenConfig?.((prev) => ({ ...prev, canvasColor })),
    width: penConfig?.canvasWidth || 3,
    setWidth: (canvasWidth) => setPenConfig?.((prev) => ({ ...prev, canvasWidth })),
    tool: penConfig?.canvasTool || 'browse',
    setTool: (canvasTool) => setPenConfig?.((prev) => ({ ...prev, canvasTool })),
    eraserRadius: penConfig?.canvasEraserRadius || 12,
    setEraserRadius: (canvasEraserRadius) => setPenConfig?.((prev) => ({ ...prev, canvasEraserRadius })),
    holdMs: Math.max(400, Math.min(4000, Number(penConfig?.eraserHoldMs) || 1500)),
    strokes: activeBook ? (canvasNotes?.[`book:${activeBook.id}`] || {}) : {},
    updateStrokes: (surface, updater) => activeBook && onUpdateBookStrokes?.(activeBook.id, surface, updater),
    onGestureActivity: markGestureActivity,
  };
  const canvas = window.usePracticeCanvas
    ? window.usePracticeCanvas(bookCanvasSettings)
    : { enabled: false, zooms: {}, strokes: {}, tool: 'browse', textInkRef: { current: null }, toolbarRef: { current: null } };
  const useMarkLayer = Boolean(canvas.enabled && isStudyRoom);

  const inkEntries = useMemoBk(() => {
    if (!activeBook) return [];
    const list = [];
    if (prefs.readMode === 'scroll') {
      const wStart = Math.min(Math.max(0, scrollWindow.startCh), Math.max(0, chapters.length - 1));
      const wEnd = Math.min(Math.max(wStart, scrollWindow.endCh), Math.max(0, chapters.length - 1));
      for (let c = wStart; c <= wEnd; c += 1) {
        const ch = chapters[c];
        if (!ch?.paragraphs) continue;
        const fromP = c === wStart ? Math.min(scrollWindow.startPara, ch.paragraphs.length) : 0;
        const toP = c === wEnd ? Math.min(scrollWindow.endPara, ch.paragraphs.length) : ch.paragraphs.length;
        const src = chapterSourceMetas[c];
        for (let p = fromP; p < toP; p += 1) {
          list.push({ key: `${c}:${p}`, text: ch.paragraphs[p], source: src });
        }
      }
    } else {
      const paras = currentChapter.paragraphs || [];
      const src = chapterSourceMetas[chapterIdx];
      const fromP = Math.max(0, currentPage.start || 0);
      const toP = Math.min(paras.length, currentPage.end || 0);
      for (let p = fromP; p < toP; p += 1) {
        list.push({ key: `${chapterIdx}:${p}`, text: paras[p], source: src });
      }
    }
    return list;
  }, [
    activeBook, prefs.readMode, chapters, chapterIdx, currentChapter.paragraphs,
    currentPage.start, currentPage.end, scrollWindow.startCh, scrollWindow.endCh,
    scrollWindow.startPara, scrollWindow.endPara, chapterSourceMetas,
  ]);

  const inkOrderMap = useMemoBk(() => {
    const map = new Map();
    inkEntries.forEach((entry, idx) => map.set(entry.key, idx));
    return map;
  }, [inkEntries]);

  const bookMarks = activeBook ? (readingMarks?.[`book:${activeBook.id}`] || {}) : {};
  const handleUpdateBookMarks = React.useCallback((updater) => {
    if (activeBook?.id) onUpdateBookMarks?.(activeBook.id, updater);
  }, [activeBook?.id, onUpdateBookMarks]);

  const ink = window.useInkSurface ? window.useInkSurface({
    entries: inkEntries,
    resetKey: activeBook?.id || '',
    sectionMarks: bookMarks,
    onUpdateSectionMarks: handleUpdateBookMarks,
    penConfig,
    externalEraser: canvas.enabled,
    readingMarkRoot: useMarkLayer ? readerShellRef : null,
    readingMarkZooms: canvas.zooms,
    theme: effectiveDark ? 'dark' : 'light',
    dictData,
    vocabMap: readerHighlightMap,
    apiConfig,
    onWordTap: onLookup,
    onShowToast,
    skipDictLookup: true,
    onGestureActivity: markGestureActivity,
    getPaneBoundsForKey: () => {
      const rect = readerBodyRef.current?.getBoundingClientRect();
      return {
        boundLeft: rect ? rect.left + 12 : 14,
        boundRight: rect ? rect.right - 12 : (window.innerWidth - 14),
      };
    },
  }) : null;
  if (canvas.textInkRef) canvas.textInkRef.current = ink;
  inkRef.current = ink;

  useEffectBk(() => {
    if (ink?.inkLocked && menuOpen) setMenuOpen(false);
  }, [ink?.inkLocked, menuOpen]);

  const curBookZoom = canvas.zooms?.book ?? 1;
  useEffectBk(() => {
    const body = readerBodyRef.current;
    if (!activeBook || !body || prefs.readMode !== 'paged' || canvas.tool !== 'browse' || curBookZoom > 1.02) {
      return undefined;
    }
    let drag = null;
    const clearDragVisual = () => {
      const art = readerArticleRef.current;
      if (art) {
        art.style.transition = '';
        art.style.transform = '';
      }
    };
    const onTouchStart = (e) => {
      if (e.touches.length !== 1) {
        drag = null;
        clearDragVisual();
        return;
      }
      const t = e.touches[0];
      const tgt = t.target instanceof Element ? t.target : t.target?.parentElement;
      if (tgt?.closest('.ink-sel-popover, .canvas-tools, .reader-overlay-top, .reader-overlay-bottom, .reader-running-head, .reader-ink-popover, .book-para-trans-btn, button, a, input, textarea, .ink-handle-dot')) {
        drag = null;
        return;
      }
      const guard = readerGuardRef.current;
      const now = performance.now();
      if (guard.penDown || (now - guard.lastPenUpAt < 450) || guard.hadMultiTouch) {
        drag = null;
        return;
      }
      drag = {
        id: t.identifier,
        startX: t.clientX,
        startY: t.clientY,
        time: now,
        dragging: false,
        dx: 0,
      };
    };
    const onTouchMove = (e) => {
      if (!drag) return;
      if (e.touches.length > 1 || inkRef.current?.inkLocked) {
        drag = null;
        clearDragVisual();
        return;
      }
      const t = Array.from(e.touches).find((item) => item.identifier === drag.id);
      if (!t) return;
      const dx = t.clientX - drag.startX;
      const dy = t.clientY - drag.startY;
      drag.dx = dx;
      if (!drag.dragging) {
        if (Math.abs(dy) >= 16 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          drag = null;
          return;
        }
        if (Math.abs(dx) >= 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          drag.dragging = true;
          inkRef.current?.cancelTouchGesture?.();
          if (e.cancelable) e.preventDefault();
        }
      }
      if (drag.dragging) {
        if (e.cancelable) e.preventDefault();
        const art = readerArticleRef.current;
        if (art) {
          const offset = Math.max(-58, Math.min(58, dx * 0.28));
          art.style.transition = 'none';
          art.style.transform = `translate3d(${offset}px, 0, 0)`;
        }
      }
    };
    const onTouchEnd = (e) => {
      if (!drag) return;
      const finished = drag;
      drag = null;
      clearDragVisual();
      if (!finished.dragging || e.type !== 'touchend') return;
      const dt = performance.now() - finished.time;
      const dx = finished.dx;
      if (Math.abs(dx) >= 40 || (Math.abs(dx) >= 22 && dt < 240)) {
        markGestureActivity();
        if (dx < 0) goNextPageRef.current?.();
        else goPrevPageRef.current?.();
      }
    };
    body.addEventListener('touchstart', onTouchStart, { passive: true });
    body.addEventListener('touchmove', onTouchMove, { passive: false });
    body.addEventListener('touchend', onTouchEnd, { passive: true });
    body.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      clearDragVisual();
      body.removeEventListener('touchstart', onTouchStart);
      body.removeEventListener('touchmove', onTouchMove);
      body.removeEventListener('touchend', onTouchEnd);
      body.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [Boolean(activeBook), prefs.readMode, canvas.tool, curBookZoom, markGestureActivity]);

  const handleReaderScroll = () => {
    if (prefs.readMode !== 'scroll') return;
    const container = readerBodyRef.current;
    // 书名浮标：下滑隐藏、上滑或回到顶部显示（不受 rAF 节流影响，手指一动就跟）
    if (container) {
      const y = container.scrollTop;
      const prev = lastScrollTopRef.current;
      lastScrollTopRef.current = y;
      if (y <= 24) {
        if (headHidden) setHeadHidden(false);
      } else if (y - prev > 6) {
        if (!headHidden) setHeadHidden(true);
      } else if (prev - y > 10) {
        if (headHidden) setHeadHidden(false);
      }
    }
    if (menuOpen && container && Math.abs(container.scrollTop - menuScrollAnchorRef.current) > 45) {
      setMenuOpen(false);
    }
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const body = readerBodyRef.current;
      if (!body) return;

      // 按需前后扩展段落/章节渲染窗口（不论总章数多少都保持轻量 DOM）
      const endChParasLen = chapters[scrollWindow.endCh]?.paragraphs?.length || 0;
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 900) {
        if (scrollWindow.endPara < endChParasLen) {
          setScrollWindow((w) => ({ ...w, endPara: Math.min(endChParasLen, w.endPara + WINDOW_STEP_PARAS) }));
        } else if (scrollWindow.endCh < chapters.length - 1) {
          const nextCh = scrollWindow.endCh + 1;
          const nextLen = chapters[nextCh]?.paragraphs?.length || 0;
          setScrollWindow((w) => ({ ...w, endCh: nextCh, endPara: Math.min(nextLen, WINDOW_STEP_PARAS) }));
        }
      } else if (body.scrollTop < 550) {
        if (scrollWindow.startPara > 0) {
          prependAdjustRef.current = { prevHeight: body.scrollHeight, prevTop: body.scrollTop };
          setScrollWindow((w) => ({ ...w, startPara: Math.max(0, w.startPara - WINDOW_STEP_PARAS) }));
        } else if (scrollWindow.startCh > 0) {
          prependAdjustRef.current = { prevHeight: body.scrollHeight, prevTop: body.scrollTop };
          const prevCh = scrollWindow.startCh - 1;
          const prevLen = chapters[prevCh]?.paragraphs?.length || 0;
          setScrollWindow((w) => ({ ...w, startCh: prevCh, startPara: Math.max(0, prevLen - WINDOW_STEP_PARAS) }));
        }
      }

      if (body.scrollTop <= 12 && scrollWindow.startCh === 0 && scrollWindow.startPara === 0) {
        if (chapterIdxRef.current !== 0) setChapterIdx(0);
        if (scrollParaIdxRef.current !== 0) setScrollParaIdx(0);
        return;
      }

      const topEdge = body.getBoundingClientRect().top + 36;
      const nodes = body.querySelectorAll('[data-ch-idx] [data-para-idx]');
      for (let i = 0; i < nodes.length; i += 1) {
        const rect = nodes[i].getBoundingClientRect();
        if (rect.bottom > topEdge) {
          const cNode = nodes[i].closest('[data-ch-idx]');
          const cIdx = Number(cNode?.dataset?.chIdx);
          const pIdx = Number(nodes[i].dataset.paraIdx);
          if (!Number.isNaN(cIdx) && cIdx !== chapterIdxRef.current) setChapterIdx(cIdx);
          if (!Number.isNaN(pIdx) && pIdx !== scrollParaIdxRef.current) setScrollParaIdx(pIdx);
          break;
        }
      }
    });
  };

  const handleReaderPointerDown = (e) => {
    if (e.target.closest('.ink-sel-popover, .canvas-tools, .reader-overlay-top, .reader-overlay-bottom, .reader-running-head, .reader-ink-popover, .book-para-trans-btn')) {
      tapDownRef.current = null;
      return;
    }
    const now = performance.now();
    const guard = readerGuardRef.current;
    const pType = e.pointerType || 'touch';
    if (pType === 'pen') {
      if (menuOpen && (canvas.tool === 'pen' || canvas.tool === 'erase')) {
        setMenuOpen(false);
        setInkPopoverOpen(false);
      }
      if (canvas.tool !== 'browse') {
        tapDownRef.current = null;
        return;
      }
    } else if (pType === 'touch') {
      const palm = guard.penDown
        || (now - guard.lastPenUpAt < 450)
        || guard.activeTouches.size > 1
        || guard.hadMultiTouch
        || Number(e.width) >= 48
        || Number(e.height) >= 48;
      if (palm) {
        tapDownRef.current = null;
        swipeRef.current = null;
        return;
      }
    }
    tapDownRef.current = { x: e.clientX, y: e.clientY, time: now, pointerType: pType };
    const bookZoom = canvas.zooms?.book ?? 1;
    if (prefs.readMode === 'paged' && pType === 'mouse' && canvas.tool === 'browse' && !ink?.inkLocked && bookZoom <= 1.02) {
      swipeRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  };

  const handleReaderPointerUp = (e) => {
    const s = swipeRef.current;
    if (s && s.id === e.pointerId) {
      swipeRef.current = null;
      const guard = readerGuardRef.current;
      const bookZoom = canvas.zooms?.book ?? 1;
      if (prefs.readMode === 'paged' && canvas.tool === 'browse' && !ink?.inkLocked && bookZoom <= 1.02 && !guard.hadMultiTouch && !guard.penDown) {
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
          markGestureActivity();
          if (dx < 0) goNextPage();
          else goPrevPage();
        }
      }
    }
  };

  const handleReaderBodyClick = (e) => {
    if (e.target.closest('.w-tok, .q-tok, .ink-handle-dot, .ink-sel-popover, .canvas-tools, .reader-overlay-top, .reader-overlay-bottom, .reader-running-head, .reader-ink-popover, button, a, input, textarea, .book-para-translation')) return;
    if (ink?.selectionBox) {
      ink.closeSelection();
      return;
    }
    const down = tapDownRef.current;
    tapDownRef.current = null;
    if (!down) return;
    const now = performance.now();
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 10) return;
    if (now - down.time > 450) return;
    if (now - lastGestureAtRef.current < 450) return;
    const guard = readerGuardRef.current;
    if (guard.penDown || guard.hadMultiTouch) return;
    if (down.pointerType === 'touch' && now - guard.lastPenUpAt < 450) return;

    const bookZoom = canvas.zooms?.book ?? 1;
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    if (prefs.readMode === 'paged' && canvas.tool === 'browse' && bookZoom <= 1.02 && readerBodyRef.current) {
      const rect = readerBodyRef.current.getBoundingClientRect();
      const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
      if (ratio < 0.28) { goPrevPage(); return; }
      if (ratio > 0.72) { goNextPage(); return; }
    }
    setMenuOpen(true);
    if (readerBodyRef.current) {
      menuScrollAnchorRef.current = readerBodyRef.current.scrollTop;
    }
  };

  // ---------- 全屏沉浸式阅读器 ----------
  if (activeBook) {
    const isScrollMode = prefs.readMode === 'scroll';
    const paperOptions = [
      { id: 'auto', label: '跟随' },
      { id: 'sepia', label: '羊皮纸' },
      ...(isStudyRoom || prefs.paperTheme === 'plain' ? [{ id: 'plain', label: '素纸' }] : []),
      { id: 'sage', label: '护眼绿' },
      { id: 'ink', label: '深墨' },
    ];
    const quickPapers = isStudyRoom ? paperOptions.filter(({ id }) => id !== 'auto') : paperOptions;
    const quickPaper = isStudyRoom && prefs.paperTheme === 'auto'
      ? (document.documentElement.dataset.theme === 'dark' ? 'ink' : 'plain') : prefs.paperTheme;
    const dockPosition = isScrollMode ? `${chapterIdx + 1} / ${chapters.length}` : `${safePageIdx + 1} / ${pages.length}`;

    const scrubberPct = isScrollMode && chapters.length > 1
      ? Math.round((chapterIdx / Math.max(1, chapters.length - 1)) * 100)
      : bookPercent;

    const activeDraft = ink?.draftRange || null;
    const activeSelRange = ink?.selectionBox?.range || null;
    const activeSelAwaiting = Boolean(ink?.selectionBox?.awaitingExtend);
    const activePenStyle = ink?.penStyle || penConfig?.style || 'highlight';
    const activePenColor = ink?.penColor || penConfig?.color || 'amber';
    const inkLocked = Boolean(ink?.inkLocked);

    const renderChapterBlock = (ch, cIdx, paras, startOffset, showTitle, showDivider) => {
      return (
        <section key={cIdx} data-ch-idx={cIdx} className="reader-chapter-block">
          {showDivider && (
            <div className="reader-chapter-divider" aria-hidden="true">
              <span />
            </div>
          )}
          {showTitle && (
            <header className="reader-chapter-head" data-canvas-anchor={`ch:${cIdx}:head`}>
              <h2 className="reader-chapter-title">{ch.title}</h2>
            </header>
          )}
          {paras.map((para, offset) => {
            const pIdx = startOffset + offset;
            const tKey = `${cIdx}:${pIdx}`;
            const paraDraftSig = activeDraft && isReaderKeyInRange(tKey, activeDraft, inkOrderMap)
              ? `${activeDraft.mode}:${activeDraft.pA}:${activeDraft.iA}:${activeDraft.pB}:${activeDraft.iB}`
              : '';
            const paraSelSig = activeSelRange && isReaderKeyInRange(tKey, activeSelRange, inkOrderMap)
              ? `${activeSelRange.pA}:${activeSelRange.iA}:${activeSelRange.pB}:${activeSelRange.iB}:${activeSelAwaiting}`
              : '';
            return (
              <ReaderParaItem
                key={tKey}
                para={para}
                cIdx={cIdx}
                pIdx={pIdx}
                tKey={tKey}
                trans={paraTranslations[tKey]}
                isBusy={Boolean(paraTranslating[tKey])}
                renderTokens={ink?.renderTokens}
                useMarkLayer={useMarkLayer}
                inkLocked={inkLocked}
                paraMarks={bookMarks[tKey] || null}
                paraCanvasErase={ink?.canvasErasePreview?.[tKey] || null}
                paraFlash={ink?.eraseFlashKey?.startsWith(`${tKey}:`) ? ink.eraseFlashKey : ''}
                paraDraftSig={paraDraftSig}
                paraSelSig={paraSelSig}
                readerHighlightMap={readerHighlightMap}
                effectiveDark={effectiveDark}
                penStyle={activePenStyle}
                penColor={activePenColor}
                onTranslateRef={handleTranslateRef}
              />
            );
          })}
        </section>
      );
    };

    const windowStart = Math.min(Math.max(0, scrollWindow.startCh), Math.max(0, chapters.length - 1));
    const windowEnd = Math.min(Math.max(windowStart, scrollWindow.endCh), Math.max(0, chapters.length - 1));
    const lastChLen = chapters[windowEnd]?.paragraphs?.length || 0;
    const reachedBookEnd = windowEnd >= chapters.length - 1 && scrollWindow.endPara >= lastChLen;
    const readerCanvasLayoutKey = `${activeBook.id}:${prefs.readMode}:${chapterIdx}:${safePageIdx}:${prefs.fontSize}:${prefs.lineHeight}:${prefs.fontFamily}:${prefs.widthMode}:${prefs.indent ? 1 : 0}:${windowStart}:${scrollWindow.startPara}:${windowEnd}:${scrollWindow.endPara}`;
    const PracticeCanvasComp = window.PracticeCanvas;
    const CanvasToolbarComp = window.CanvasToolbar;
    const InkOverlaysComp = window.InkOverlays;
    const inkStyles = window.INK_STYLES || [];
    const inkColors = window.INK_COLORS || [];
    const curInkColor = ink?.curColorObj || inkColors[0] || { id: 'amber', label: '琥珀金', stroke: '#D9822B', darkStroke: '#E8A44F' };
    const curInkStyle = ink?.curStyleObj || inkStyles[0] || { id: 'highlight', label: '马克笔' };
    const bookStrokesCount = (canvas.strokes?.book || []).length;

    const hasVisibleParaTrans = !isScrollMode && currentChapter.paragraphs
      .slice(currentPage.start, currentPage.end)
      .some((_, idx) => Boolean(paraTranslations[`${chapterIdx}:${currentPage.start + idx}`]));
    const lockPagedY = !isScrollMode && curBookZoom <= 1.02 && !hasVisibleParaTrans;
    const turnCls = !isScrollMode && pageTurnAnim ? ` turn-${pageTurnAnim}` : '';

    const readerArticleEl = (
      <article
        ref={readerArticleRef}
        className={`reader-page reader-width-${prefs.widthMode} reader-font-${prefs.fontFamily}${prefs.indent ? ' reader-indent' : ''}${turnCls}`}
        style={{ '--reader-size': `${prefs.fontSize}px`, '--reader-lh': prefs.lineHeight }}
      >
        {activeBook.format === 'ai' && (activeBook.aiSummary || (Array.isArray(activeBook.targetWords) && activeBook.targetWords.length > 0)) && (
          <aside className="reader-ai-banner" onClick={(e) => e.stopPropagation()}>
            <div className="reader-ai-banner-top">
              <strong>AI 生词定制读物</strong>
              {onDiscussBookWithAI && (
                <button
                  type="button"
                  className="btn-soft reader-ai-discuss-inline"
                  onClick={() => onDiscussBookWithAI(activeBook)}
                >
                  <span>和 AI 伙伴探讨</span>
                  {window.IconArrowRight ? <window.IconArrowRight size={13} /> : null}
                </button>
              )}
            </div>
            {activeBook.aiSummary && <p className="reader-ai-banner-sum">{activeBook.aiSummary}</p>}
            {Array.isArray(activeBook.targetWords) && activeBook.targetWords.length > 0 && (
              <div className="reader-ai-words-row">
                {activeBook.targetWords.map((w) => (
                  <span key={w} className="reader-ai-word-chip">{w}</span>
                ))}
              </div>
            )}
          </aside>
        )}
        {isScrollMode ? (
          <>
            {chapters.slice(windowStart, windowEnd + 1).map((ch, idx) => {
              const realIdx = windowStart + idx;
              const fromPara = realIdx === windowStart ? Math.min(scrollWindow.startPara, ch.paragraphs.length) : 0;
              const toPara = realIdx === windowEnd ? Math.min(scrollWindow.endPara, ch.paragraphs.length) : ch.paragraphs.length;
              const sliced = ch.paragraphs.slice(fromPara, Math.max(fromPara, toPara));
              return renderChapterBlock(ch, realIdx, sliced, fromPara, fromPara === 0, realIdx > 0 && fromPara === 0);
            })}
            {reachedBookEnd && (
              <p className="reader-book-end">FIN · 全书完</p>
            )}
          </>
        ) : (
          renderChapterBlock(
            currentChapter,
            chapterIdx,
            currentChapter.paragraphs.slice(currentPage.start, currentPage.end),
            currentPage.start,
            safePageIdx === 0,
            false
          )
        )}
      </article>
    );

    return (
      <section
        ref={readerShellRef}
        className={`reader-shell${prefs.highlightSaved ? '' : ' hide-saved'}${useMarkLayer ? ' reading-mark-paper' : ''}`}
        data-paper={prefs.paperTheme}
        aria-label="书籍阅读器"
      >
        {isStudyRoom && !menuOpen && (
          <button type="button" className={`reader-running-head${headHidden ? ' is-away' : ''}`} aria-label="呼出阅读菜单"
            onClick={() => {
              menuScrollAnchorRef.current = readerBodyRef.current?.scrollTop || 0;
              setMenuOpen(true);
            }}><span>{activeBook.title}</span></button>
        )}
        <div
          ref={readerBodyRef}
          className={`reader-body${!isScrollMode ? ' is-paged' : ''}${lockPagedY ? ' paged-lock-y' : ''}${inkLocked ? ' ink-locked' : ''}`}
          onScroll={handleReaderScroll}
          onPointerDown={handleReaderPointerDown}
          onPointerUp={handleReaderPointerUp}
          onPointerCancel={() => { swipeRef.current = null; }}
          onClick={handleReaderBodyClick}
        >
          {PracticeCanvasComp && canvas.enabled ? (
            <PracticeCanvasComp canvas={canvas} surface="book" layoutKey={readerCanvasLayoutKey}>
              {readerArticleEl}
            </PracticeCanvasComp>
          ) : readerArticleEl}
        </div>

        {!isScrollMode && !menuOpen && (
          <div className="reader-paged-footer" aria-hidden="true">
            <span className="reader-paged-ch">{currentChapter.title || activeBook.title}</span>
            <span className="reader-paged-num">第 {safePageIdx + 1} / {pages.length} 页 · {bookPercent}%</span>
          </div>
        )}

        {/* 悬浮顶部胶囊控制岛：默认隐藏，轻点空白处呼出。 */}
        {menuOpen && (
          <div className="reader-overlay-top" role="region" aria-label="阅读菜单"
            onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="reader-back-btn"
              onClick={closeBookToShelf}
              aria-label="返回书架"
            >
              {window.IconChevronLeft ? <window.IconChevronLeft size={17} /> : null}
              <span>书架</span>
            </button>

            {!isStudyRoom && <span className="reader-top-sep" aria-hidden="true" />}

            <div className="reader-topbar-meta">
              <strong className="reader-topbar-title">{activeBook.title}</strong>
              <span className="reader-topbar-sub">{currentChapter.title}</span>
            </div>

            <div className="reader-topbar-actions">
              {onDiscussBookWithAI && (
                <button
                  type="button"
                  className="reader-tool-btn is-ai"
                  aria-label="共读探讨"
                  title="带着本书内容找 AI 伙伴共读思辨"
                  onClick={() => onDiscussBookWithAI(activeBook)}
                >
                  <IconSparkles size={14} />
                  <span className="reader-btn-lbl">共读</span>
                </button>
              )}
              <button
                type="button"
                className="reader-tool-btn is-vocab"
                aria-label={`本书生词 ${bookVocabs.length}`}
                title="查看本书收录的生词"
                onClick={() => setVocabDrawerOpen(true)}
              >
                <IconBookmark size={14} />
                <span className="reader-btn-lbl">生词</span>
                <em className={`reader-btn-badge${bookVocabs.length > 0 ? ' has-items' : ''}`}>{bookVocabs.length}</em>
              </button>
              <button
                type="button"
                className="reader-tool-btn"
                aria-label="目录"
                title="章节目录"
                onClick={() => setTocOpen(true)}
              >
                {window.IconListToc ? <window.IconListToc size={15} /> : null}
                <span className="reader-btn-lbl">目录</span>
              </button>
              <button
                type="button"
                className={`reader-tool-btn is-aa${aaOpen ? ' active' : ''}`}
                aria-label="排版设置"
                title="阅读排版设置"
                onClick={() => setAaOpen(true)}
              >
                <span className="reader-aa-glyph">Aa</span>
              </button>
            </div>
          </div>
        )}

        {/* 悬浮底部控制坞：默认隐藏，轻点空白处呼出。 */}
        {menuOpen && (
          <div className="reader-overlay-bottom" role="region" aria-label="阅读控制坞"
            onClick={(e) => e.stopPropagation()}>
            {!isStudyRoom && <div className="reader-bottom-head">
              <span className="reader-bottom-ch">{currentChapter.title}</span>
              <span className="reader-bottom-pct">
                {isScrollMode
                  ? (chapters.length > 1 ? `第 ${chapterIdx + 1}/${chapters.length} 章 · ${bookPercent}%` : `全书 ${bookPercent}%`)
                  : `本章 ${safePageIdx + 1}/${pages.length} · ${bookPercent}%`}
              </span>
            </div>}

            <div className="reader-overlay-nav">
              <button
                type="button"
                className="reader-nav-circle"
                disabled={!canGoPrev}
                aria-label={isScrollMode ? '上一章' : '上一页'}
                title={isScrollMode ? '上一章' : '上一页'}
                onClick={goPrevPage}
              >
                {window.IconChevronLeft ? <window.IconChevronLeft size={16} /> : null}
              </button>
              <div className="reader-progress-wrap">
                {isScrollMode && chapters.length > 1 ? (
                  <input
                    type="range"
                    className="reader-scrubber"
                    aria-label="章节进度"
                    min={0}
                    max={chapters.length - 1}
                    value={chapterIdx}
                    style={{ '--pct': `${scrubberPct}%` }}
                    onChange={(e) => jumpToChapter(Number(e.target.value), 0)}
                  />
                ) : (
                  <div className="reader-progress-track">
                    <div className="reader-progress-fill" style={{ width: `${bookPercent}%` }} />
                  </div>
                )}
              </div>
              {isStudyRoom && <span className="reader-dock-position"
                aria-label={`${isScrollMode ? '章节' : '页码'} ${dockPosition}`}
                title={`已读 ${bookPercent}%`}>{dockPosition}</span>}
              <button
                type="button"
                className="reader-nav-circle"
                disabled={!canGoNext}
                aria-label={isScrollMode ? '下一章' : '下一页'}
                title={isScrollMode ? '下一章' : '下一页'}
                onClick={goNextPage}
              >
                <IconChevronRight size={16} />
              </button>
            </div>

            {canvas.enabled && (
              <div className="reader-overlay-ink">
                <div className="reader-ink-picker-wrap" ref={inkPopoverWrapRef}>
                  <button
                    type="button"
                    className={`reader-ink-trigger${inkPopoverOpen ? ' active' : ''}`}
                    aria-expanded={inkPopoverOpen}
                    aria-label="划线样式与颜色"
                    onClick={() => setInkPopoverOpen((v) => !v)}
                  >
                    <span
                      className="reader-ink-dot"
                      style={{ background: effectiveDark ? curInkColor.darkStroke : curInkColor.stroke }}
                    />
                    <span>{curInkStyle.label}</span>
                  </button>
                  {inkPopoverOpen && (
                    <div className="reader-ink-popover" role="dialog" aria-label="划线笔设置">
                      <div className="reader-ink-pop-row" role="group" aria-label="划线样式">
                        <span>划线</span>
                        <div className="reader-ink-style-pills">
                          {inkStyles.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              className={`reader-ink-style-btn${activePenStyle === st.id ? ' active' : ''}`}
                              aria-pressed={activePenStyle === st.id}
                              onClick={() => setPenConfig?.((prev) => ({ ...prev, style: st.id }))}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="reader-ink-pop-row" role="group" aria-label="划线颜色">
                        <span>颜色</span>
                        <div className="reader-ink-color-row">
                          {inkColors.map((col) => (
                            <button
                              key={col.id}
                              type="button"
                              className={`reader-ink-color-btn${activePenColor === col.id ? ' active' : ''}`}
                              aria-label={col.label}
                              aria-pressed={activePenColor === col.id}
                              style={{ background: effectiveDark ? col.darkStroke : col.stroke }}
                              onClick={() => setPenConfig?.((prev) => ({ ...prev, color: col.id }))}
                            />
                          ))}
                        </div>
                      </div>
                      <div className="reader-ink-pop-actions">
                        <button
                          type="button"
                          className="btn-soft"
                          disabled={!ink?.hasAnyMarks}
                          onClick={() => {
                            ink?.clearSectionMarks('已清空本书划线');
                            setInkPopoverOpen(false);
                          }}
                        >
                          清空划线
                        </button>
                        <button
                          type="button"
                          className="btn-soft"
                          disabled={!bookStrokesCount}
                          onClick={() => {
                            canvas.updateStrokes('book', () => []);
                            setInkPopoverOpen(false);
                            onShowToast?.('已清空本书涂画笔迹');
                          }}
                        >
                          清空笔迹
                        </button>
                      </div>
                      <small className="reader-ink-pop-hint">手写笔横划直接标线 · 停住选句或满圆变橡皮</small>
                    </div>
                  )}
                </div>
                {CanvasToolbarComp && (
                  <CanvasToolbarComp
                    canvas={canvas}
                    singlePane={true}
                    surface="book"
                    surfaces={{ book: '正文' }}
                  />
                )}
              </div>
            )}

            <div className="reader-overlay-quick">
              <div className="reader-paper-discs" role="group" aria-label="快捷切换纸色">
                {quickPapers.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`reader-paper-disc disc-${opt.id}${quickPaper === opt.id ? ' active' : ''}`}
                    aria-label={opt.label}
                    title={opt.label}
                    aria-pressed={quickPaper === opt.id}
                    onClick={() => setPrefs((p) => ({ ...p, paperTheme: opt.id }))}
                  >
                    {quickPaper === opt.id && <IconCheck size={12} />}
                  </button>
                ))}
              </div>

              <div className="reader-quick-font" aria-label="快捷字号调整">
                <button
                  type="button"
                  disabled={prefs.fontSize <= 15}
                  aria-label="减小字号"
                  onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.max(15, p.fontSize - 1) }))}
                >
                  A-
                </button>
                <span>{prefs.fontSize}</span>
                <button
                  type="button"
                  disabled={prefs.fontSize >= 24}
                  aria-label="增大字号"
                  onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.min(24, p.fontSize + 1) }))}
                >
                  A+
                </button>
              </div>

              <div className="seg reader-quick-mode">
                {[['scroll', '上下滑动'], ['paged', '左右翻页']].map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`seg-btn${prefs.readMode === mode ? ' active' : ''}`}
                    onClick={() => switchReadMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 目录弹窗 */}
        <dialog
          ref={tocDialogRef}
          className="ql-sheet reader-toc-dialog"
          aria-label="章节目录"
          onClose={(e) => { if (!e.currentTarget.open) setTocOpen(false); }}
          onClick={(e) => window.dismissWordCardOnBackdrop?.(e, () => setTocOpen(false))}
        >
          <div className="ql-header">
            <div>
              <h3 className="reader-dialog-title">章节目录</h3>
              <div className="coach-meta">{activeBook.title} · 共 {chapters.length} 章 · {formatWordCount(activeBook.wordCount)}</div>
            </div>
            <button type="button" className="ql-icon-button" aria-label="关闭目录" onClick={() => setTocOpen(false)}>
              <IconClose size={17} />
            </button>
          </div>
          <div className="reader-toc-list">
            {chapters.map((ch, idx) => (
              <button
                key={idx}
                type="button"
                className={`reader-toc-item${idx === chapterIdx ? ' active' : ''}`}
                onClick={() => {
                  jumpToChapter(idx, 0);
                  setTocOpen(false);
                  setMenuOpen(false);
                }}
              >
                <span className="reader-toc-idx">{String(idx + 1).padStart(2, '0')}</span>
                <span className="reader-toc-name">{ch.title}</span>
                {idx === chapterIdx && <span className="reader-toc-cur">在读</span>}
                <span className="reader-toc-count">{ch.paragraphs.length} 段</span>
              </button>
            ))}
          </div>
        </dialog>

        {/* Aa 排版与翻页设置弹窗 */}
        <dialog
          ref={aaDialogRef}
          className="ql-sheet reader-aa-dialog"
          aria-label="阅读与排版设置"
          onClose={(e) => { if (!e.currentTarget.open) setAaOpen(false); }}
          onClick={(e) => window.dismissWordCardOnBackdrop?.(e, () => setAaOpen(false))}
        >
          <div className="ql-header">
            <div>
              <h3 className="reader-dialog-title">阅读排版设置</h3>
              <div className="coach-meta">调整纸色、字号、行距与翻页手势，即时保存</div>
            </div>
            <button type="button" className="ql-icon-button" aria-label="关闭设置" onClick={() => setAaOpen(false)}>
              <IconClose size={17} />
            </button>
          </div>
          <div className="reader-aa-controls">
            <div className="reader-aa-row">
              <span>字号</span>
              <div className="reader-aa-seg">
                <button
                  type="button"
                  className="btn-soft"
                  disabled={prefs.fontSize <= 15}
                  onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.max(15, p.fontSize - 1) }))}
                >
                  A-
                </button>
                <strong className="reader-aa-val">{prefs.fontSize}px</strong>
                <button
                  type="button"
                  className="btn-soft"
                  disabled={prefs.fontSize >= 24}
                  onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.min(24, p.fontSize + 1) }))}
                >
                  A+
                </button>
              </div>
            </div>

            <div className="reader-aa-row">
              <span>纸张底色</span>
              <div className="reader-aa-discs" role="group" aria-label="阅读纸张底色">
                {paperOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`reader-aa-paper-btn${prefs.paperTheme === opt.id ? ' active' : ''}`}
                    aria-pressed={prefs.paperTheme === opt.id}
                    onClick={() => setPrefs((p) => ({ ...p, paperTheme: opt.id }))}
                  >
                    <span className={`reader-paper-disc disc-${opt.id}`} aria-hidden="true">
                      {prefs.paperTheme === opt.id && <IconCheck size={11} />}
                    </span>
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="reader-aa-row">
              <span>翻页方式</span>
              <div className="seg">
                {[['scroll', '上下滑动'], ['paged', '左右翻页']].map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`seg-btn${prefs.readMode === mode ? ' active' : ''}`}
                    onClick={() => switchReadMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="reader-aa-row">
              <span>行距</span>
              <div className="seg">
                {[[1.6, '紧凑'], [1.8, '舒适'], [2.05, '宽松']].map(([lh, label]) => (
                  <button
                    key={lh}
                    type="button"
                    className={`seg-btn${prefs.lineHeight === lh ? ' active' : ''}`}
                    onClick={() => setPrefs((p) => ({ ...p, lineHeight: lh }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="reader-aa-row">
              <span>字体</span>
              <div className="seg">
                {[['serif', '衬线'], ['sans', '无衬线']].map(([ff, label]) => (
                  <button
                    key={ff}
                    type="button"
                    className={`seg-btn${prefs.fontFamily === ff ? ' active' : ''}`}
                    onClick={() => setPrefs((p) => ({ ...p, fontFamily: ff }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="reader-aa-row">
              <span>版心宽度</span>
              <div className="seg">
                {[['narrow', '适中'], ['wide', '宽屏']].map(([wm, label]) => (
                  <button
                    key={wm}
                    type="button"
                    className={`seg-btn${prefs.widthMode === wm ? ' active' : ''}`}
                    onClick={() => setPrefs((p) => ({ ...p, widthMode: wm }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="reader-aa-row">
              <span>首行缩进</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.indent}
                aria-label="切换首行缩进"
                className={`spark-switch${prefs.indent ? ' on' : ''}`}
                onClick={() => setPrefs((p) => ({ ...p, indent: !p.indent }))}
              />
            </div>

            <div className="reader-aa-row">
              <span>标出个人生词</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.highlightSaved}
                aria-label="切换标出个人生词"
                className={`spark-switch${prefs.highlightSaved ? ' on' : ''}`}
                onClick={() => setPrefs((p) => ({ ...p, highlightSaved: !p.highlightSaved }))}
              />
            </div>
          </div>
        </dialog>

        {/* 本书生词抽屉 */}
        <dialog
          ref={vocabDialogRef}
          className="ql-sheet reader-vocab-dialog"
          aria-label="本书生词"
          onClose={(e) => { if (!e.currentTarget.open) setVocabDrawerOpen(false); }}
          onClick={(e) => window.dismissWordCardOnBackdrop?.(e, () => setVocabDrawerOpen(false))}
        >
          <div className="ql-header">
            <div>
              <h3 className="reader-dialog-title">本书生词 ({bookVocabs.length})</h3>
              <div className="coach-meta">已同步到生词本记忆计划</div>
            </div>
            <button type="button" className="ql-icon-button" aria-label="关闭本书生词" onClick={() => setVocabDrawerOpen(false)}>
              <IconClose size={17} />
            </button>
          </div>
          <div className="reader-vocab-list">
            {bookVocabs.length ? bookVocabs.map((v) => (
              <div key={v.word} className="reader-vocab-item">
                <div className="reader-vocab-item-top">
                  <div className="reader-vocab-wordline">
                    <strong>{v.word}</strong>
                    {v.phonetic && <span className="vocab-phonetic">{v.phonetic}</span>}
                  </div>
                  <button
                    type="button"
                    className="ql-icon-button"
                    aria-label={`发音 ${v.word}`}
                    onClick={() => window.speakWordOrPhrase?.(v.word, accent)}
                  >
                    <IconVolume size={15} />
                  </button>
                </div>
                <div className="reader-vocab-meaning">{v.meaning}</div>
                {v.sentence && <div className="reader-vocab-quote">“{v.sentence}”</div>}
              </div>
            )) : (
              <p className="vocab-empty">阅读正文时轻点任意单词并点击「加入生词本」，就会自动汇集在这里。</p>
            )}
          </div>
        </dialog>

        {InkOverlaysComp && ink && <InkOverlaysComp ink={ink} />}
      </section>
    );
  }

  // ---------- 开源书库模式 ----------
  if (viewMode === 'library') {
    const classics = window.BookCatalog?.CURATED_CLASSICS || [];
    const magSeries = window.BookCatalog?.MAG_SERIES || {};
    const qLower = libQuery.trim().toLowerCase();

    const filteredClassics = classics.filter((b) => {
      if (classicLevel !== 'all' && b.level !== classicLevel) return false;
      if (!qLower) return true;
      return b.title.toLowerCase().includes(qLower)
        || (b.zhTitle || '').toLowerCase().includes(qLower)
        || (b.author || '').toLowerCase().includes(qLower)
        || (b.genre || '').toLowerCase().includes(qLower);
    });

    const filteredMagazines = magCatalog.items.filter((m) => {
      if (magFilter !== 'all' && m.magKey !== magFilter) return false;
      if (!qLower) return true;
      return m.title.toLowerCase().includes(qLower)
        || (m.zhTitle || '').toLowerCase().includes(qLower)
        || (m.dateStr || '').toLowerCase().includes(qLower);
    });
    const visibleMagazines = filteredMagazines.slice(0, magLimit);

    const renderCatalogCard = (item) => {
      const installed = findInstalledMeta(item);
      const dl = downloadingMap[item.catalogId];
      const badgeLabel = item.category === 'magazine'
        ? (item.author === 'The Economist' ? '经济学人' : item.author === 'The New Yorker' ? '纽约客' : item.author === 'The Atlantic' ? '大西洋' : '连线')
        : (item.level || '名著');

      return (
        <article key={item.catalogId} className={`lib-book-card${installed ? ' is-installed' : ''}`}>
          <div className="lib-book-cover book-toned" data-tone={bookTone(item.catalogId + item.title)}>
            <span className="book-format-badge">{badgeLabel}</span>
            <h4 className="book-cover-title">{item.title}</h4>
            <span className="book-cover-author">{item.author}</span>
          </div>
          <div className="lib-book-body">
            <div className="lib-book-head">
              <h4 className="lib-book-title">{item.title}</h4>
              {item.zhTitle && <span className="lib-book-zh">{item.zhTitle}</span>}
            </div>
            <div className="lib-book-meta">
              <span>{item.author}</span>
              {item.genre && <span>{item.genre}</span>}
              {item.sizeLabel && <span>{item.sizeLabel}</span>}
            </div>
            {item.blurb && <p className="lib-book-blurb">{item.blurb}</p>}
            <div className="lib-book-foot">
              {dl ? (
                <div className="lib-dl-prog">
                  <div className="lib-dl-track">
                    <div
                      className={`lib-dl-fill${dl.percent == null ? ' indeterminate' : ''}`}
                      style={dl.percent != null ? { width: `${Math.max(6, dl.percent)}%` } : undefined}
                    />
                  </div>
                  <span className="lib-dl-label">{dl.label}</span>
                </div>
              ) : installed ? (
                <button
                  type="button"
                  className="btn-soft lib-book-btn is-installed"
                  onClick={() => openBook(installed)}
                >
                  <IconCheck size={14} />
                  <span>已入书架 · 立即阅读</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-ink lib-book-btn"
                  onClick={() => handleDownloadCatalogBook(item)}
                >
                  {window.IconDownloadCloud ? <window.IconDownloadCloud size={14} /> : null}
                  <span>下载到书架</span>
                </button>
              )}
            </div>
          </div>
        </article>
      );
    };

    const magCounts = magCatalog.items.reduce((acc, item) => {
      acc[item.magKey] = (acc[item.magKey] || 0) + 1;
      return acc;
    }, {});

    return (
      <section className="bookshelf-wrap lib-wrap" aria-label="开源英文书库">
        <div className="lib-topbar">
          <div className="lib-topbar-left">
            <button
              type="button"
              className="btn-soft bookshelf-action-btn is-outlined"
              onClick={() => setViewMode('shelf')}
            >
              {window.IconChevronLeft ? <window.IconChevronLeft size={16} /> : null}
              <span>返回书架</span>
            </button>
            <div className="lib-title-block">
              <h2>开源书库</h2>
              <span>免费无 DRM · 下载即进书架精读查词</span>
            </div>
          </div>
          <button
            type="button"
            className="btn-soft bookshelf-action-btn is-outlined"
            onClick={() => setViewMode('shelf')}
          >
            {window.IconLibrary ? <window.IconLibrary size={14} /> : null}
            <span>我的书架 ({booksMeta.length})</span>
          </button>
        </div>

        <form
          className="lib-search-bar"
          onSubmit={(e) => {
            e.preventDefault();
            handleSearchStandardEbooks(libQuery);
          }}
        >
          <div className="lib-search-input-wrap">
            {window.IconSearch ? <window.IconSearch size={16} className="lib-search-ico" /> : null}
            <input
              type="search"
              className="inp lib-search-input"
              placeholder="搜书名或作者（如 Little Prince / Sherlock / Economist）…"
              value={libQuery}
              onChange={(e) => setLibQuery(e.target.value)}
            />
            {libQuery && (
              <button
                type="button"
                className="lib-search-clear"
                aria-label="清空搜索"
                onClick={() => setLibQuery('')}
              >
                <IconClose size={14} />
              </button>
            )}
          </div>
          <button type="submit" className="btn-ink lib-search-submit" disabled={seResults.loading}>
            {seResults.loading ? '搜索中…' : '全网搜书'}
          </button>
        </form>

        <div className="lib-tabs-row">
          <div className="bookshelf-filter-pills" role="tablist" aria-label="书库分类">
            {[
              { id: 'classics', label: `经典名著 (${classics.length})` },
              { id: 'magazines', label: `外刊精读 (${magCatalog.items.length || '168+'})` },
              { id: 'search', label: '全网公版书检索' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={libraryTab === tab.id}
                className={`bookshelf-filter-chip${libraryTab === tab.id ? ' active' : ''}`}
                onClick={() => setLibraryTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bookshelf-board lib-board">
          <div className="bookshelf-content lib-content">
            {libraryTab === 'classics' && (
              <>
                <div className="lib-subfilters">
                  {['all', '入门 · B1', '进阶 · B2', '高阶 · C1'].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      className={`lib-sub-pill${classicLevel === lv ? ' active' : ''}`}
                      onClick={() => setClassicLevel(lv)}
                    >
                      {lv === 'all' ? '全部难度' : lv}
                    </button>
                  ))}
                </div>
                {filteredClassics.length ? (
                  <div className="lib-grid">{filteredClassics.map(renderCatalogCard)}</div>
                ) : (
                  <div className="lib-empty-box">
                    <p>当前筛选下没有匹配的精选名著，可以点击上方「全网搜书」检索 1,000+ 公版书。</p>
                    <button type="button" className="btn-ink" onClick={() => handleSearchStandardEbooks(libQuery)}>
                      在 Standard Ebooks 中搜索「{libQuery}」
                    </button>
                  </div>
                )}
              </>
            )}

            {libraryTab === 'magazines' && (
              <>
                <div className="lib-mag-bar">
                  <div className="lib-subfilters">
                    {[
                      { id: 'all', label: `全部外刊 (${magCatalog.items.length})` },
                      { id: 'economist', label: `经济学人 (${magCounts.economist || 0})` },
                      { id: 'new_yorker', label: `纽约客 (${magCounts.new_yorker || 0})` },
                      { id: 'atlantic', label: `大西洋月刊 (${magCounts.atlantic || 0})` },
                      { id: 'wired', label: `连线 (${magCounts.wired || 0})` },
                    ].map((mf) => (
                      <button
                        key={mf.id}
                        type="button"
                        className={`lib-sub-pill${magFilter === mf.id ? ' active' : ''}`}
                        onClick={() => { setMagFilter(mf.id); setMagLimit(24); }}
                      >
                        {mf.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn-soft lib-refresh-btn"
                    disabled={magCatalog.loading}
                    onClick={() => loadMagazines(true)}
                  >
                    {window.IconRotateBack ? <window.IconRotateBack size={13} /> : null}
                    <span>{magCatalog.loading ? '同步中…' : '刷新期数'}</span>
                  </button>
                </div>

                {magCatalog.error && (
                  <div className="bookshelf-banner err" role="alert">
                    <span>{magCatalog.error}</span>
                    <button type="button" onClick={() => loadMagazines(true)}>重试</button>
                  </div>
                )}

                {magCatalog.loading && !magCatalog.items.length ? (
                  <div className="lib-empty-box">
                    <p>正在从 GitHub 同步 awesome-english-ebooks 最新外刊期数…</p>
                  </div>
                ) : visibleMagazines.length ? (
                  <>
                    <div className="lib-grid">{visibleMagazines.map(renderCatalogCard)}</div>
                    {filteredMagazines.length > visibleMagazines.length && (
                      <div className="lib-more-wrap">
                        <button
                          type="button"
                          className="btn-soft lib-more-btn"
                          onClick={() => setMagLimit((n) => n + 24)}
                        >
                          展开更多期数（还有 {filteredMagazines.length - visibleMagazines.length} 期）
                        </button>
                      </div>
                    )}
                  </>
                ) : !magCatalog.loading ? (
                  <div className="lib-empty-box">
                    <p>暂未匹配到符合条件的外刊期数。</p>
                    <button type="button" className="btn-soft" onClick={() => { setMagFilter('all'); setLibQuery(''); }}>
                      重置筛选
                    </button>
                  </div>
                ) : null}
              </>
            )}

            {libraryTab === 'search' && (
              <>
                <div className="lib-subfilters">
                  <span className="lib-quick-label">热门检索：</span>
                  {['Sherlock Holmes', 'Jane Austen', 'Oscar Wilde', 'Charles Dickens', 'Mark Twain', 'Shakespeare', 'H. G. Wells', 'Edgar Allan Poe'].map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      className={`lib-sub-pill${seResults.query === kw ? ' active' : ''}`}
                      onClick={() => {
                        setLibQuery(kw);
                        handleSearchStandardEbooks(kw);
                      }}
                    >
                      {kw}
                    </button>
                  ))}
                </div>

                {seResults.error && (
                  <div className="bookshelf-banner err" role="alert">
                    <span>{seResults.error}</span>
                    <button type="button" onClick={() => handleSearchStandardEbooks(seResults.query || libQuery)}>重试</button>
                  </div>
                )}

                {seResults.loading ? (
                  <div className="lib-empty-box">
                    <p>正在检索 Standard Ebooks 公版英文名著库…</p>
                  </div>
                ) : seResults.items.length ? (
                  <div className="lib-grid">{seResults.items.map(renderCatalogCard)}</div>
                ) : (
                  <div className="lib-empty-box">
                    <p>
                      {seResults.query
                        ? `在 Standard Ebooks 中未找到「${seResults.query}」的匹配结果，可以换个英文关键词或作家名试试。`
                        : '输入任意英文书名或作家名点击「全网搜书」，即可从 Standard Ebooks 1,000+ 精排公版书库中直接下载。'}
                    </p>
                  </div>
                )}
              </>
            )}

            <footer className="lib-source-note">
              书源来自开源社区（hehonghui/awesome-english-ebooks、smallyunet/the-little-prince）与 Standard Ebooks 开源公版库，均提供无 DRM 的公版/开源英文读物。
            </footer>
          </div>
        </div>
      </section>
    );
  }

  // ---------- 书架模式 ----------
  const heroBook = booksMeta.find((b) => (b.progress?.percent || 0) > 0) || booksMeta[0] || null;
  const heroPct = heroBook ? Math.round(heroBook.progress?.percent || 0) : 0;
  const aiCount = booksMeta.filter((b) => b.format === 'ai').length;
  const magCount = booksMeta.filter((b) => b.category === 'magazine' || b.format === '外刊').length;
  const classicCount = booksMeta.filter((b) => b.category === 'classic' || b.format === '名著').length;
  const readingCount = booksMeta.filter((b) => (b.progress?.percent || 0) > 0).length;
  const filteredBooks = booksMeta.filter((b) => {
    if (shelfFilter === 'ai') return b.format === 'ai';
    if (shelfFilter === 'reading') return (b.progress?.percent || 0) > 0;
    if (shelfFilter === 'magazine') return b.category === 'magazine' || b.format === '外刊';
    if (shelfFilter === 'classic') return b.category === 'classic' || b.format === '名著';
    return true;
  });

  const shelfFilters = [
    { id: 'all', label: `全部 ${booksMeta.length}` },
    ...(readingCount > 0 ? [{ id: 'reading', label: `在读 ${readingCount}` }] : []),
    ...(magCount > 0 ? [{ id: 'magazine', label: `外刊 ${magCount}` }] : []),
    ...(classicCount > 0 ? [{ id: 'classic', label: `名著 ${classicCount}` }] : []),
    ...(aiCount > 0 ? [{ id: 'ai', label: `AI 定制 ${aiCount}` }] : []),
  ];

  const shelfToolbar = (
      <div className="bookshelf-toolbar">
        {/* 筛选切换沿用全站统一的水滴玻璃滑块（GooTabs）；未加载时退回旧胶囊 */}
        {isStudyRoom && shelfFilters.length === 1 ? <h2 className="shelf-list-title">全部藏书</h2> : window.GooTabs ? (
          <window.GooTabs
            className="bookshelf-goo"
            ariaLabel="藏书筛选"
            value={shelfFilter}
            items={shelfFilters}
            onChange={(id) => setShelfFilter(id)}
          />
        ) : (
          <div className="bookshelf-filter-pills" role="tablist" aria-label="藏书筛选">
            {shelfFilters.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={shelfFilter === f.id}
                className={`bookshelf-filter-chip${shelfFilter === f.id ? ' active' : ''}`}
                onClick={() => setShelfFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
        <div className="bookshelf-actions">
          <button
            type="button"
            className="btn-ink bookshelf-action-btn"
            data-testid="bookshelf-library-btn"
            onClick={() => setViewMode('library')}
          >
            {window.IconDownloadCloud ? <window.IconDownloadCloud size={14} /> : null}
            <span>开源书库</span>
          </button>
          {onOpenAiArticleStudio && (
            <button
              type="button"
              className="btn-warm bookshelf-action-btn"
              data-testid="bookshelf-ai-article-btn"
              onClick={() => onOpenAiArticleStudio()}
            >
              {window.IconWand ? <window.IconWand size={14} /> : null}
              <span>AI 生词成文</span>
            </button>
          )}
          <button
            type="button"
            className="btn-soft bookshelf-action-btn is-outlined"
            disabled={Boolean(importingMsg)}
            onClick={() => setPasteOpen(true)}
          >
            {window.IconFileText ? <window.IconFileText size={14} /> : null}
            <span>粘贴文本</span>
          </button>
          <button
            type="button"
            className="btn-soft bookshelf-action-btn is-outlined"
            disabled={Boolean(importingMsg)}
            onClick={() => fileInputRef.current?.click()}
          >
            {window.IconUpload ? <window.IconUpload size={14} /> : null}
            <span>导入书籍</span>
          </button>
        </div>
      </div>
  );

  return (
    <section className="bookshelf-wrap" aria-label="书籍书架">
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.epub,.pdf,text/plain,application/epub+zip,application/pdf"
        hidden
        onChange={handleImportFile}
      />
      {(!isStudyRoom || loadingShelf || booksMeta.length === 0) && shelfToolbar}

      {importingMsg && (
        <div className="bookshelf-banner" role="status">{importingMsg}</div>
      )}
      {importError && (
        <div className="bookshelf-banner err" role="alert">
          <span>{importError}</span>
          <button type="button" onClick={() => setImportError('')}>关闭</button>
        </div>
      )}

      <div className="bookshelf-board">
        {loadingShelf ? (
          <p className="vocab-empty">正在打开书架…</p>
        ) : booksMeta.length ? (
          <div className="bookshelf-content">
            {isStudyRoom && <header className="shelf-edition-title">
              <h1>书架</h1>
              <span>{booksMeta.length} 本</span>
            </header>}
            {/* 大书常驻：切换「在读 / 外刊 / 名著 / AI 定制」筛选时不再整块消失，
                避免下方列表和顶栏跟着跳动（用户明确要求这本书始终在顶部） */}
            {heroBook && (
              <div className="bookshelf-hero" onClick={() => openBook(heroBook)}>
                <div className="bookshelf-hero-cover book-toned" data-tone={bookTone(heroBook.id + heroBook.title)} data-book={heroBook.id} data-format={heroBook.format}>
                  <span className={`book-format-badge${heroBook.format === 'ai' ? ' is-ai' : ''}`}>
                    {heroBook.format === 'ai' ? 'AI 定制' : String(heroBook.format || 'txt').toUpperCase()}
                  </span>
                  <h3 className="book-cover-title">{heroBook.title}</h3>
                  <span className="book-cover-author">{heroBook.author || '未知作者'}</span>
                </div>
                <div className="bookshelf-hero-body">
                  <div className="bookshelf-hero-status">
                    <span className="bookshelf-hero-badge">{heroPct > 0 ? '最近在读' : '精选读物'}</span>
                    {!isStudyRoom && <span className="bookshelf-hero-stats">{heroBook.chapterCount || 1} 章 · {formatWordCount(heroBook.wordCount)}</span>}
                  </div>
                  <h2 className="bookshelf-hero-title">{heroBook.title}</h2>
                  <p className="bookshelf-hero-meta">
                    {heroBook.author || '未知作者'}{!isStudyRoom && ' · 轻点正文单词即查即收，轻点空白处呼出排版菜单'}
                  </p>
                  {isStudyRoom && <dl className="bookshelf-hero-metrics">
                    <div><dt>章节</dt><dd>{heroBook.chapterCount || 1}</dd></div>
                    <div><dt>篇幅</dt><dd>{formatWordCount(heroBook.wordCount)}</dd></div>
                    <div><dt>已读</dt><dd>{heroPct}%</dd></div>
                  </dl>}
                  <div className="bookshelf-hero-prog">
                    <div className="reader-progress-track">
                      <div className="reader-progress-fill" style={{ width: `${heroPct}%` }} />
                    </div>
                    {!isStudyRoom && <span>已读 {heroPct}%</span>}
                  </div>
                  <div className="bookshelf-hero-cta-row">
                    <button type="button" className="btn-ink bookshelf-hero-btn">
                      <span>{heroPct > 0 ? '继续阅读' : '开始阅读'}</span>
                      {window.IconArrowRight ? <window.IconArrowRight size={14} /> : null}
                    </button>
                    {onDiscussBookWithAI && (
                      <button
                        type="button"
                        className="btn-soft bookshelf-hero-sec-btn"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const full = await window.SparkReadBookDB?.getBook?.(heroBook.id);
                          onDiscussBookWithAI(full || heroBook);
                        }}
                      >
                        <IconSparkles size={14} />
                        <span>AI 共读探讨</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {isStudyRoom && shelfToolbar}

            {!isStudyRoom && <div className="bookshelf-sec-head">
              <h3>{shelfFilter === 'ai' ? 'AI 定制读物' : shelfFilter === 'reading' ? '正在阅读' : '全部藏书'}</h3>
              <span>{filteredBooks.length} 本</span>
            </div>}

            <div className="bookshelf-grid">
              {filteredBooks.map((meta) => {
                const pct = Math.round(meta.progress?.percent || 0);
                const isHero = heroBook && meta.id === heroBook.id;
                return (
                  <div
                    key={meta.id}
                    role="button"
                    tabIndex={0}
                    className={`book-card${isHero && pct > 0 ? ' is-reading' : ''}`}
                    onClick={() => openBook(meta)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        openBook(meta);
                      }
                    }}
                  >
                    <div className="book-cover book-toned" data-tone={bookTone(meta.id + meta.title)} data-book={meta.id} data-format={meta.format}>
                      <span className={`book-format-badge${meta.format === 'ai' ? ' is-ai' : ''}`}>
                        {meta.format === 'ai' ? 'AI 定制' : String(meta.format || 'txt').toUpperCase()}
                      </span>
                      <button
                        type="button"
                        className="book-more-btn"
                        aria-label={`移除 ${meta.title}`}
                        title="移出书架"
                        onClick={(e) => handleRemoveBook(e, meta)}
                      >
                        {window.IconMoreHorizontal ? <window.IconMoreHorizontal size={16} /> : '···'}
                      </button>
                      <h3 className="book-cover-title">{meta.title}</h3>
                      <span className="book-cover-author">{meta.author || '未知作者'}</span>
                    </div>
                    <div className="book-card-info">
                      {isStudyRoom && <strong className="book-card-name" title={meta.title}>{meta.title}</strong>}
                      <div className="book-card-sub">
                        <span>{meta.chapterCount || 1} 章</span>
                        <span>{formatWordCount(meta.wordCount)}</span>
                      </div>
                      <div className="book-card-prog">
                        <div className="reader-progress-track">
                          <div className="reader-progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <span>{pct}%</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="bookshelf-empty">
            <div className="bookshelf-empty-icon"><IconBookOpen size={30} /></div>
            <h3>打造你的英文精读书架</h3>
            <p>支持导入 TXT、EPUB（无 DRM）与 PDF 书籍。阅读时轻点任意单词即可查看释义、发音和原句，一键收入生词本按遗忘曲线复习。</p>
            <div className="bookshelf-empty-btns">
              <button type="button" className="btn-ink" onClick={() => setViewMode('library')}>
                去开源书库挑书
              </button>
              <button type="button" className="btn-soft" onClick={() => fileInputRef.current?.click()}>
                导入书籍
              </button>
              <button type="button" className="btn-soft" onClick={() => setPasteOpen(true)}>
                粘贴英文文本
              </button>
              <button
                type="button"
                className="btn-soft"
                onClick={async () => {
                  if (!window.SparkReadBookDB?.seedStarterBooks) return;
                  await window.SparkReadBookDB.seedStarterBooks({ force: true });
                  await refreshShelf();
                  onShowToast?.('已载入精选短篇书籍');
                }}
              >
                加载示范短篇
              </button>
            </div>
          </div>
        )}
      </div>

      <dialog
        ref={pasteDialogRef}
        className="ql-sheet reader-paste-dialog"
        aria-label="粘贴英文文本"
        onClose={(e) => { if (!e.currentTarget.open) setPasteOpen(false); }}
        onClick={(e) => window.dismissWordCardOnBackdrop?.(e, () => setPasteOpen(false))}
      >
        <div className="ql-header">
          <div>
            <h3 className="reader-dialog-title">粘贴英文文本</h3>
            <div className="coach-meta">自动按章节或段落排版，支持点击查词</div>
          </div>
          <button type="button" className="ql-icon-button" aria-label="关闭" onClick={() => setPasteOpen(false)}>
            <IconClose size={17} />
          </button>
        </div>
        <form className="reader-paste-form" onSubmit={handlePasteSubmit}>
          <input
            type="text"
            className="inp"
            placeholder="书名或文章标题（如 The Old Man and the Sea）"
            value={pasteTitle}
            onChange={(e) => setPasteTitle(e.target.value)}
          />
          <textarea
            className="inp reader-paste-area"
            rows={8}
            placeholder="在此粘贴英文正文…"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="ql-actions">
            <button type="button" className="btn-soft" onClick={() => setPasteOpen(false)}>取消</button>
            <button type="submit" className="btn-ink">加入书架</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}

window.BookshelfView = BookshelfView;
