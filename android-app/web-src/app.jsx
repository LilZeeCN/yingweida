const { useState: useAppState, useEffect, useRef } = React;

const STORAGE_KEY = 'sparkread_cet6_app_v2';
const PEN_STORAGE_KEY = 'sparkread_pen_config_v1';
const MARKS_STORAGE_KEY = 'sparkread_reading_marks_v1';
// 会话记录单独落一个键。它常占状态体积的 98%（实测 1.99MB / 2.02MB），
// 而 loadKv 是一次同步 JNI 字符串搬运，读取成本只跟体积有关：实测这 2MB 要 ~29ms，
// 首帧却完全用不到它。拆出去后，首帧只读 ~28KB，AI 会话在首帧之后再补进来。
const CHAT_STORAGE_KEY = 'sparkread_chat_sessions_v1';
const CANVAS_STORAGE_KEY = 'sparkread_practice_canvas_v1';
const EMPTY_PRACTICE_MAP = Object.freeze({});

const COACH_STORAGE_KEY = 'sparkread_coach_attempts_v1';
/* 中文实验（旧版阅读双语对照）已下线；仅在读取历史记录时按语言过滤，避免老数据回流。 */

// 最近一次确认已落盘的内容：同内容重复写会走一次同步跨端调用（saveKv 是阻塞的 JNI），
// 而挂载时的「读出来 → setState → 再写回去」正是在白白付这笔钱（MARKS 越大越贵）。
const persistedKv = new Map();

function readKvRaw(key) {
  let local = '';
  try { local = localStorage.getItem(key) || ''; } catch {}
  try {
    const raw = local || window.AndroidApp?.loadKv?.(key) || '';
    if (raw) persistedKv.set(key, raw);
    return raw;
  } catch { return local; }
}

function writeKvRaw(key, json, skipNative) {
  // 内容与上次落盘完全一致时不重复写：省掉一次同步 saveKv 往返（首帧最容易撞上这种情况）
  if (persistedKv.get(key) === json) return true;
  try {
    let nativeStored = false;
    if (!skipNative && window.AndroidApp?.saveKv) {
      try { nativeStored = window.AndroidApp.saveKv(key, json) !== false; } catch {}
    }
    if (nativeStored) localStorage.removeItem(key);
    else localStorage.setItem(key, json);
    persistedKv.set(key, json);
    return true;
  } catch (error) {
    persistedKv.delete(key);
    window.dispatchEvent(new Event('sparkread-storage-error'));
    return false;
  }
}

function scheduleKvSave(key, serialize) {
  let pending = true;
  const flush = () => {
    if (pending) pending = !writeKvRaw(key, serialize());
  };
  const onHidden = () => { if (document.hidden) flush(); };
  const timer = setTimeout(flush, 400);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', onHidden);
  return () => {
    clearTimeout(timer);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', onHidden);
  };
}

function loadJsonKey(key, fallback) {
  try {
    const raw = readKvRaw(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function updatePracticeSectionMarks(previous, key, update) {
  const current = previous[key] || EMPTY_PRACTICE_MAP;
  const next = typeof update === 'function' ? update(current) : update;
  if (!next || Object.keys(next).length === 0) {
    if (!Object.prototype.hasOwnProperty.call(previous, key)) return previous;
    const remaining = { ...previous };
    delete remaining[key];
    return remaining;
  }
  return next === current ? previous : { ...previous, [key]: next };
}

function detectIsNativeApp() {
  return Boolean(
    window.YWD_BUILD?.webFullscreen ||
    (window.AndroidApp && window.AndroidApp.isAndroidApp && window.AndroidApp.isAndroidApp())
  );
}

function getViewportDeviceMode() {
  return window.innerWidth >= 720 ? 'tablet' : 'phone';
}

function loadSavedState() {
  try {
    const raw = readKvRaw(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') return {};
    if (parsed && (parsed.chatSessions || parsed.chatMessages)) {
      // 新键写入成功后才允许下一次主状态保存删除旧会话。
      if (!Array.isArray(loadJsonKey(CHAT_STORAGE_KEY, null))) {
        const sessions = normalizeCoachSessions(parsed.chatSessions, parsed.chatMessages);
        if (!writeKvRaw(CHAT_STORAGE_KEY, JSON.stringify(pruneSessionsForStorage(sessions)))) return parsed;
      }
      delete parsed.chatSessions;
      delete parsed.chatMessages;
    }
    return parsed;
  } catch (e) {
    return {};
  }
}

function App() {
  const isNativeApp = detectIsNativeApp();
  const isStudyRoom = document.documentElement.hasAttribute('data-ywd-preview');
  const [saved] = useAppState(loadSavedState);

  const [deviceMode, setDeviceMode] = useAppState(
    isNativeApp ? getViewportDeviceMode() : (saved.deviceMode || 'phone')
  );
  const isTablet = deviceMode === 'tablet';
  const libraryState = React.useRef({});
  const [themeMode, setThemeMode] = useAppState(() => {
    try {
      if (localStorage.getItem('sparkread-color-scheme-mode') === 'system') return 'system';
    } catch {}
    return document.documentElement.dataset.theme || saved.theme || 'light';
  });
  const [systemDark, setSystemDark] = useAppState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const theme = themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;

  useEffect(() => {
    try { window.AndroidApp?.markOtaHealthy?.(); } catch {}
  }, []);

  useEffect(() => {
    if (themeMode !== 'system') return;
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(systemTheme.matches);
    update();
    systemTheme.addEventListener('change', update);
    return () => systemTheme.removeEventListener('change', update);
  }, [themeMode]);

  useEffect(() => {
    if (!isNativeApp) return;
    const onResize = () => setDeviceMode(getViewportDeviceMode());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [isNativeApp]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', theme);
    try {
      localStorage.setItem('sparkread-color-scheme', theme);
      localStorage.setItem('sparkread-color-scheme-mode', themeMode);
    } catch (e) {}
    if (window.AndroidApp && window.AndroidApp.setSystemTheme) {
      try {
        window.AndroidApp.setSystemTheme(theme);
      } catch (e) {}
    }
  }, [theme, themeMode]);

  const [activeTab, setActiveTab] = useAppState('library');
  const [readerFullscreen, setReaderFullscreen] = useAppState(false);
  const [activePaperId, setActivePaperId] = useAppState(saved.activePaperId || '2026-06-set1');
  const [activeSectionId, setActiveSectionId] = useAppState(saved.activeSectionId || 'banked');

  const [stage, setStage] = useAppState('exam');
  const [showZhSubtitles, setShowZhSubtitles] = useAppState(saved.showZhSubtitles !== false);
  const [allowEarlyTranscript, setAllowEarlyTranscript] = useAppState(saved.allowEarlyTranscript === true);
  const [yolo, setYolo] = useAppState(saved.yolo !== false);
  const [strictReasons, setRequireReasons] = useAppState(saved.requireReasons !== false);
  const requireReasons = !yolo && strictReasons;
  const [canvasEnabled, setCanvasEnabled] = useAppState(saved.canvasEnabled !== false);
  const [canvasZooms, setCanvasZooms] = useAppState({});
  const [transcriptExposures, setTranscriptExposures] = useAppState(saved.transcriptExposures || {});
  const [answerExposures, setAnswerExposures] = useAppState(saved.answerExposures || {});
  const [audioPositions, setAudioPositions] = useAppState(saved.audioPositions || {
    [saved.activePaperId + '::' + saved.activeSectionId]: saved.lastAudioTime || 0,
  });
  const [attempts, setAttempts] = useAppState(() => {
    const history = saved.attempts ?? loadJsonKey(COACH_STORAGE_KEY, []);
    return Array.isArray(history) ? history.filter((item) => item?.key && Array.isArray(item.results)) : [];
  });

  const [answers, setAnswers] = useAppState(saved.answers || {});
  const [submittedSections, setSubmittedSections] = useAppState(saved.submittedSections || {});
  const [reasonDrafts, setReasonDrafts] = useAppState(saved.reasonDrafts || {});
  const [savedReasonIds, setSavedReasonIds] = useAppState(saved.savedReasonIds || []);
  const [storedMemories, setMemories] = useAppState((saved.memories || []).filter((entry) => !INITIAL_ERROR_MEMORIES.some((seed) => seed.id === entry.id && seed.userReason === entry.userReason && seed.createdAt === entry.createdAt)));

  const [dictData, setDictData] = useAppState({});
  const [vocabList, setVocabList] = useAppState(() => {
    const now = Date.now();
    const raw = (saved.vocabList || []).filter((entry) => !INITIAL_VOCAB.some((seed) => seed.word === entry.word && seed.sentence === entry.sentence && seed.addedAt === entry.addedAt && seed.status === entry.status));
    return raw.map((entry, idx) => {
      const srs = window.SrsEngine ? window.SrsEngine.migrateEntry(entry, now) : entry.srs;
      return {
        ...entry,
        srs,
        status: window.SrsEngine ? window.SrsEngine.deriveStatus(srs) : (entry.status || 'learning'),
        addedAtMs: Number(entry.addedAtMs) || (now - idx * 1000),
      };
    });
  });
  const vocabListRef = useRef(vocabList);
  vocabListRef.current = vocabList;
  const [vocabReviewLog, setVocabReviewLog] = useAppState(() => (Array.isArray(saved.vocabReviewLog) ? saved.vocabReviewLog : []));
  const [vocabPrefs, setVocabPrefs] = useAppState(() => ({
    newPerDay: 20,
    reviewPerDay: 200,
    newOrder: 'oldest',
    autoPlay: true,
    mode: 'card',
    ...(saved.vocabPrefs || {}),
  }));
  const [installedWordbooks, setInstalledWordbooks] = useAppState(() =>
    Array.isArray(saved.installedWordbooks) && saved.installedWordbooks.length ? saved.installedWordbooks : ['reading-notes']
  );
  const [activeDeckId, setActiveDeckId] = useAppState(() => saved.activeDeckId || 'reading-notes');
  const [customGrowthPlan, setCustomGrowthPlan] = useAppState(() =>
    Array.isArray(saved.customGrowthPlan) ? saved.customGrowthPlan : []
  );
  const [wordbookCatalog, setWordbookCatalog] = useAppState([]);
  const [importingWordbookId, setImportingWordbookId] = useAppState('');
  const [readingSnapshot, setReadingSnapshot] = useAppState(null);
  const [pinnedSkill, setPinnedSkill] = useAppState('');
  const [aiArticleModalWords, setAiArticleModalWords] = useAppState(null);
  const [autoOpenBookId, setAutoOpenBookId] = useAppState('');
  const [vocabularyColumns, setVocabularyColumns] = useAppState(
    [1, 2, 3, 4].includes(saved.vocabularyColumns) ? saved.vocabularyColumns : isStudyRoom ? 1 : 4
  );
  const WORD_CARD_STYLE_IDS = ['postcard', 'envelope', 'specimen', 'ticket', 'classic'];
  const [wordCardStyle, setWordCardStyle] = useAppState(() =>
    WORD_CARD_STYLE_IDS.includes(saved.wordCardStyle) ? saved.wordCardStyle : 'postcard'
  );
  const [accent, setAccent] = useAppState(saved.accent || 'US');
  const [lookupState, setLookupState] = useAppState(null);

  const [penConfig, setPenConfig] = useAppState(() => ({
    style: 'highlight',
    color: 'amber',
    eraserHoldMs: 1500,
    eraserMode: 'brush',
    canvasColor: 'black',
    canvasWidth: 3,
    canvasTool: 'browse',
    canvasEraserRadius: 12,
  }));
  const [penConfigHydrated, setPenConfigHydrated] = useAppState(false);
  const [readingMarks, setReadingMarks] = useAppState({});
  const [marksHydrated, setMarksHydrated] = useAppState(false);
  const [canvasNotes, setCanvasNotes] = useAppState(() => loadJsonKey(CANVAS_STORAGE_KEY, {}) || {});
  const canvasPersistReadyRef = useRef(false);

  useEffect(() => {
    if (!canvasPersistReadyRef.current) {
      canvasPersistReadyRef.current = true;
      if (!Object.keys(canvasNotes).length) return;
    }
    writeKvRaw(CANVAS_STORAGE_KEY, JSON.stringify(canvasNotes), false);
  }, [canvasNotes]);

  // 笔配置/阅读标注/中文译文均非首帧渲染必需：首帧后再读 KV，削减渲染前的同步 JSON.parse
  useEffect(() => {
    const savedPen = loadJsonKey(PEN_STORAGE_KEY, {}) || {};
    // 旧版笔配置里 coral 只是出厂默认色（当时没有墨黑可选），迁到墨黑；用户自选的其他色不动
    if (savedPen.canvasColor === 'coral') savedPen.canvasColor = 'black';
    setPenConfig((prev) => ({ ...prev, ...savedPen }));
    setPenConfigHydrated(true);
  }, []);

  useEffect(() => {
    setReadingMarks(loadJsonKey(MARKS_STORAGE_KEY, {}) || {});
    setMarksHydrated(true);
  }, []);

  useEffect(() => {
    if (!penConfigHydrated) return;
    writeKvRaw(PEN_STORAGE_KEY, JSON.stringify(penConfig), false);
  }, [penConfig, penConfigHydrated]);

  useEffect(() => {
    if (!marksHydrated) return;
    writeKvRaw(MARKS_STORAGE_KEY, JSON.stringify(readingMarks), false);
  }, [readingMarks, marksHydrated]);

  const [apiConfig, setApiConfig] = useAppState(() => {
    const config = { apiUrl: 'https://api.deepseek.com', model: 'deepseek-flash', ...saved.apiConfig };
    if (String(config.apiUrl || '').replace(/\/+$/, '') === 'https://api.deepseek.com' && (!config.model || config.model === 'deepseek-chat')) {
      config.model = 'deepseek-flash';
    }
    if (config.apiKey && window.AndroidApp?.storeSecret) {
      const migrated = window.AndroidApp.storeSecret('llm', config.apiUrl, config.apiKey);
      config.migrationFailed = !migrated;
      config.apiKey = '';
    }
    return { ...config, hasKey: Boolean(window.AndroidApp?.hasSecret?.('llm', config.apiUrl)) };
  });
  const [chatSessions, setChatSessions] = useAppState(() => normalizeCoachSessions(null, null));
  const [chatHydrated, setChatHydrated] = useAppState(false);
  const bootChats = useRef(null);
  const [activeSessionId, setActiveSessionId] = useAppState(() => String(saved.activeSessionId || 'main'));
  const activeSession = chatSessions.find((s) => s.id === activeSessionId) || chatSessions[0];
  const chatMessages = activeSession?.messages || [];
  const [sendingChat, setSendingChat] = useAppState(false);
  const chatBusy = useRef(false);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  // Audio Engine State
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useAppState(false);
  const [currentTime, setCurrentTime] = useAppState(saved.lastAudioTime || 0);
  const [duration, setDuration] = useAppState(192);
  const [playbackRate, setPlaybackRate] = useAppState(1.0);
  const [hasStartedExamAudio, setHasStartedExamAudio] = useAppState(saved.hasStartedExamAudio || false);
  const [loopSentenceId, setLoopSentenceId] = useAppState(null);
  const [audioUseFallback, setAudioUseFallback] = useAppState(false);

  // Clip player for AI chat audio cards
  const clipAudioRef = useRef(null);
  const [activeClipKey, setActiveClipKey] = useAppState(null);
  const [clipPlaying, setClipPlaying] = useAppState(false);
  const [clipTime, setClipTime] = useAppState(0);

  // Tutor multimodal voice, engine & drill stats
  const tutorAudioRef = useRef(null);
  // 朗读请求代际：云 TTS 返回慢，用户连点两条回复时用它丢弃过期结果
  const tutorSpeechSeq = useRef(0);
  const [activeTutorAudioKey, setActiveTutorAudioKey] = useAppState(null);
  const [tutorAudioLoadingKey, setTutorAudioLoadingKey] = useAppState(null);
  const tutorTtsNoticeShown = useRef(false);
  const [coachEngine, setCoachEngine] = useAppState(() => {
    try {
      return localStorage.getItem('sparkread_coach_engine_v1') === 'pro' ? 'pro' : 'standard';
    } catch { return 'standard'; }
  });
  const [drillStats, setDrillStats] = useAppState(() => {
    try {
      const raw = localStorage.getItem('sparkread_coach_drills_v1');
      return raw ? JSON.parse(raw) : { completed: 0, firstTryCorrect: 0 };
    } catch {
      return { completed: 0, firstTryCorrect: 0 };
    }
  });

  function handleSelectCoachEngine(nextEngine) {
    const clean = nextEngine === 'pro' ? 'pro' : 'standard';
    setCoachEngine(clean);
    try { localStorage.setItem('sparkread_coach_engine_v1', clean); } catch {}
  }

  function updateSessionMessages(sessionId, updater, titleHint = '') {
    const now = Date.now();
    setChatSessions((prev) => prev.map((s) => {
      if (s.id !== sessionId) return s;
      const nextMsgs = updater(s.messages || []).slice(-80);
      const nextTitle = !s.isMain && (s.title === '新会话' || !s.title) && titleHint
        ? String(titleHint).replace(/\s+/g, ' ').trim().slice(0, 16) || '新会话'
        : s.title;
      return { ...s, title: nextTitle, updatedAt: now, messages: nextMsgs };
    }));
  }

  function handleSelectSession(sessionId) {
    if (chatSessions.some((s) => s.id === sessionId)) {
      setActiveSessionId(sessionId);
    }
  }

  function handleNewSession() {
    const existingEmpty = chatSessions.find((s) => !s.isMain && (!s.messages || s.messages.length === 0));
    if (existingEmpty) {
      setActiveSessionId(existingEmpty.id);
      return;
    }
    const now = Date.now();
    const newId = 'chat-' + now + '-' + Math.random().toString(36).slice(2, 6);
    const created = { id: newId, title: '新会话', isMain: false, createdAt: now, updatedAt: now, messages: [] };
    setChatSessions((prev) => {
      const main = prev.find((s) => s.id === 'main') || { id: 'main', title: '主对话', isMain: true, createdAt: now, updatedAt: now, messages: [] };
      const others = prev.filter((s) => s.id !== 'main').slice(0, 18);
      return [main, created, ...others];
    });
    setActiveSessionId(newId);
  }

  function handleDeleteSession(sessionId) {
    if (!sessionId || sessionId === 'main') return;
    setChatSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId('main');
    }
  }

  const [toastMsg, setToastMsg] = useAppState('');
  const [focusReadingTarget, setFocusReadingTarget] = useAppState(null);
  const [installedPacks, setInstalledPacks] = useAppState([]);
  const [importOpen, setImportOpen] = useAppState(null);
  const [importJobs, setImportJobs] = useAppState([]);
  const [answerJobs, setAnswerJobs] = useAppState({});
  const installedPacksRef = useRef(installedPacks);
  installedPacksRef.current = installedPacks;
  const toastTimer = useRef(null);

  const showToast = (msg) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 2400);
  };

  const refreshInstalledPacks = async () => {
    if (!window.SparkReadPackDB) return;
    const list = await window.SparkReadPackDB.getAll();
    list.sort((a, b) => Number(String(b.year || '').slice(0, 4)) - Number(String(a.year || '').slice(0, 4)));
    setInstalledPacks(list);
  };
  const refreshImportJobs = async () => {
    if (window.PdfImportJobs) setImportJobs(await window.PdfImportJobs.summaries());
  };

  const openPaperUpload = (target = {}) => {
    pauseAudio();
    setImportOpen(target);
  };

  const fillMissingAnswers = async (id) => {
    const update = (message) => setAnswerJobs((jobs) => ({ ...jobs, [id]: message }));
    if (answerJobs[id]) return;
    update('正在准备题面');
    try {
      const { answered, missing } = await window.PdfImportJobs.answer(id, {
        apiConfig, onProgress: update, onChange: refreshImportJobs,
      });
      showToast(`已补 ${answered} 题 AI 参考答案${missing ? `，还有 ${missing} 题待补` : ''}`);
    } catch (error) { showToast(error.message || 'AI 答题暂未完成'); }
    finally { update(''); }
  };

  useEffect(() => {
    if (window.createSparkReadExamAPI) {
      window.SparkReadExamAPI = window.createSparkReadExamAPI({
        getPacks: () => installedPacksRef.current,
        onPacksChanged: refreshInstalledPacks
      });
    }
    refreshInstalledPacks().catch((error) => showToast('题库加载失败：' + error.message));
    refreshImportJobs().then(() => window.PdfImportJobs?.resume({ apiConfig, onChange: refreshImportJobs }))
      .catch((error) => showToast('导入任务读取失败：' + error.message));
    // Migrate the two old source secrets even if the user never opens the download center.
    for (const id of ['custom_manifest', 'cet6_official_api']) readSourceConfig(id);
    if (apiConfig.migrationFailed) showToast('旧 AI Key 无法绑定到 HTTPS 来源，请在设置中重新配置');
    const onStorageError = () => showToast('设备未能保存最近的更改');
    const onSparkToast = (e) => {
      if (e?.detail) showToast(String(e.detail));
    };
    window.addEventListener('sparkread-storage-error', onStorageError);
    window.addEventListener('sparkread-toast', onSparkToast);
    return () => {
      window.removeEventListener('sparkread-storage-error', onStorageError);
      window.removeEventListener('sparkread-toast', onSparkToast);
    };
  }, []);

  useEffect(() => {
    const openImport = () => openPaperUpload();
    window.addEventListener('sparkread-open-import', openImport);
    return () => window.removeEventListener('sparkread-open-import', openImport);
  }, []);

  const allPapers = React.useMemo(() => {
    // 内测版锁的是「扩展源下载中心」，不是用户自己导入的 PDF 试卷
    const activePacks = window.YWD_BUILD?.lockHub
      ? installedPacks.filter((pack) => pack.sourceId === 'pdf_import')
      : installedPacks;
    function merge(builtIn, field) {
      const map = new Map(builtIn.map((paper) => [paper.id, paper]));
      for (const pack of activePacks) {
        const incoming = pack[field];
        if (!incoming) continue;
        const baseline = map.get(incoming.id);
        const sectionIds = new Set(incoming.sections.map((section) => section.id));
        const inherited = (baseline?.sections || [])
          .filter((section) => !sectionIds.has(section.id))
          .map((section) => ({ ...section, usesBaselineState: true }));
        map.set(incoming.id, { ...incoming, sections: [...incoming.sections, ...inherited],
          isCustomPack: true, isCloudOverride: Boolean(baseline), sourceId: pack.sourceId });
      }
      return [...map.values()];
    }
    return {
      allReadingPapers: merge(isTablet ? tabletReadingPapers(window.CET6_READING_PAPERS || []) : window.CET6_READING_PAPERS || [], 'readingPaper'),
      allListeningPapers: merge(CET6_PAPERS, 'listeningPaper')
    };
  }, [installedPacks, isTablet]);
  const { allReadingPapers, allListeningPapers } = allPapers;

  // 在装入题包后按题组版本补录历史，选择选项和标记掌握时无需扫描历史。
  useEffect(() => {
    if (!isTablet) return;
    setMemories((previous) => recoverMistakes(previous, {
      reading: allReadingPapers, listening: allListeningPapers,
    }, attempts, answers, submittedSections));
  }, [allPapers, isTablet]);
  // 旧判卷有误的题仍保留原笔记，单列展示，不能算作用户做错。
  const correctedNotes = React.useMemo(() => {
    if (!isTablet) return [];
    const corrections = new Map();
    for (const paper of allReadingPapers) {
      for (const section of paper.sections) {
        for (const q of section.questions) {
          if (q.previousAnswer) corrections.set(JSON.stringify([coachSectionKey(paper, section), q.id]), q.answer);
        }
      }
    }
    return storedMemories.filter((m) => corrections.has(m.id) && corrections.get(m.id) === m.chosen);
  }, [isTablet, storedMemories, allReadingPapers]);
  const memories = React.useMemo(() => correctedNotes.length
    ? storedMemories.filter((m) => !correctedNotes.includes(m)) : storedMemories, [storedMemories, correctedNotes]);
  const reviewCount = memories.filter((m) => !m.masteredAt).length;


  // Android physical/gesture back integration
  useEffect(() => {
    window.__handleAndroidBack = () => {
      if (importOpen) {
        setImportOpen(null);
        return true;
      }
      if (lookupState) {
        setLookupState(null);
        return true;
      }
      if (!window.dispatchEvent(new Event('sparkread-back', { cancelable: true }))) return true;
      if (activeTab === 'practice' && stage === 'intensive' && deviceMode === 'phone') {
        setStage('exam');
        return true;
      }
      if (activeTab !== 'library') {
        changeTab('library');
        return true;
      }
      return false;
    };
    return () => {
      window.__handleAndroidBack = null;
    };
  }, [lookupState, activeTab, stage, deviceMode, importOpen]);

  // Load full 5,248-word SentiaRead offline dictionary + free etymology roots + wordbook catalog
  useEffect(() => {
    fetch('assets/dict-core.json')
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => setDictData(d))
      .catch(() => {});
    window.WordbookEngine?.loadEtymologyDb?.().catch(() => {});
    window.WordbookEngine?.loadCatalog?.().then((cat) => {
      if (Array.isArray(cat?.books)) setWordbookCatalog(cat.books);
    }).catch(() => {});
  }, []);

  const refreshReadingSnapshot = () => {
    if (!window.CoachSkills?.loadReadingLibrarySnapshot || !window.SparkReadBookDB) return;
    window.CoachSkills.loadReadingLibrarySnapshot(window.SparkReadBookDB, vocabListRef.current, '')
      .then((snap) => setReadingSnapshot(snap))
      .catch(() => {});
  };

  useEffect(() => {
    if (activeTab === 'ai' || activeTab === 'plan') {
      refreshReadingSnapshot();
    }
  }, [activeTab]);

  useEffect(() => {
    const state = {
      ...(saved.chatSessions ? { chatSessions: saved.chatSessions } : {}),
      ...(saved.chatMessages ? { chatMessages: saved.chatMessages } : {}),
      deviceMode, theme, activePaperId, activeSectionId, allowEarlyTranscript, requireReasons: strictReasons, yolo, canvasEnabled,
      showZhSubtitles, answers, submittedSections, reasonDrafts, savedReasonIds, memories: storedMemories,
      vocabList, vocabReviewLog, vocabPrefs, vocabularyColumns, wordCardStyle, installedWordbooks, activeDeckId, customGrowthPlan,
      accent, apiConfig: { apiUrl: apiConfig.apiUrl, model: apiConfig.model },
      activeSessionId, attempts, transcriptExposures, answerExposures, audioPositions,
    };
    return scheduleKvSave(STORAGE_KEY, () => JSON.stringify(state));
  }, [
    deviceMode, theme, activePaperId, activeSectionId, allowEarlyTranscript, strictReasons, yolo, canvasEnabled, showZhSubtitles,
    answers, submittedSections, reasonDrafts, savedReasonIds, storedMemories, vocabList, vocabReviewLog, vocabPrefs, vocabularyColumns,
    wordCardStyle, installedWordbooks, activeDeckId, customGrowthPlan, accent,
    apiConfig.apiUrl, apiConfig.model, activeSessionId, attempts, transcriptExposures, answerExposures, audioPositions
  ]);

  // 会话单独落键：主键从此只有 ~28KB，每次答题/翻页的同步 JNI 写入不再拖着 2MB 会话走
  useEffect(() => {
    if (!chatHydrated) return undefined;
    return scheduleKvSave(CHAT_STORAGE_KEY, () => JSON.stringify(pruneSessionsForStorage(chatSessions)));
  }, [chatSessions, chatHydrated]);

  // 首帧看不到会话列表，但首帧要为 2MB 的同步 JNI 搬运付 ~29ms：改成首次空闲时再读
  function ensureChatSessions() {
    if (chatHydrated) return chatSessions;
    if (bootChats.current) return bootChats.current;
    const sessions = loadJsonKey(CHAT_STORAGE_KEY, null);
    const norm = Array.isArray(sessions)
      ? normalizeCoachSessions(sessions)
      : normalizeCoachSessions(saved.chatSessions, saved.chatMessages);
    bootChats.current = norm;
    setChatSessions(norm);
    setActiveSessionId((prev) => (norm.some((s) => s.id === prev) ? prev : 'main'));
    setChatHydrated(true);
    return norm;
  }
  useEffect(() => {
    if (chatHydrated) { bootChats.current = null; return; }
    let cancelled = false;
    const hydrate = () => {
      if (!cancelled) ensureChatSessions();
    };
    if (activeTab === 'ai') { hydrate(); return; }
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(hydrate, { timeout: 1500 })
      : setTimeout(hydrate, 0);
    return () => {
      cancelled = true;
      if (window.requestIdleCallback && window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else clearTimeout(idle);
    };
  }, [chatHydrated, activeTab, saved]);

  const findExact = (paperId, sectionId, domain, revision) => {
    for (const [name, papers] of [['reading', allReadingPapers], ['listening', allListeningPapers]]) {
      if (domain && name !== domain) continue;
      const paper = papers.find((p) => p.id === paperId);
      const section = paper?.sections.find((s) => s.id === sectionId && (revision === undefined || revision === coachRevision(paper, s)));
      if (section) return { domain: name, paper, section };
    }
    return null;
  };

  const fallbackListening = allListeningPapers[0] || CET6_PAPERS[0];
  const EMPTY_PAPER = {
    id: '__empty__', title: '暂无试卷', year: '', examType: 'cet6', examGroup: 'cet6',
    sections: [{ id: '__empty__', label: '暂无试卷', title: '暂无试卷', questions: [], sentences: [] }]
  };
  const fallbackSelected = allReadingPapers[0]
    ? { domain: 'reading', paper: allReadingPapers[0], section: allReadingPapers[0].sections[0] }
    : fallbackListening
      ? { domain: 'listening', paper: fallbackListening, section: fallbackListening.sections[0] }
      : { domain: 'reading', paper: EMPTY_PAPER, section: EMPTY_PAPER.sections[0] };
  const selected = findExact(activePaperId, activeSectionId) || fallbackSelected;
  const { domain: activeDomain, paper: activePaper, section: activeSection } = selected;
  const activeSecKey = coachSectionKey(activePaper, activeSection);
  const isChinese = false; // 中文实验已下线，作答语言恒为英文
  const practiceLanguage = 'en';
  const practiceKey = coachPracticeKey(activeSecKey, practiceLanguage);
  const marksKey = activeDomain === 'reading' ? practiceKey : activeSecKey;
  const updateActiveMarks = React.useCallback((update) => {
    setReadingMarks((previous) => updatePracticeSectionMarks(previous, marksKey, update));
  }, [marksKey]);
  const canvasKey = `${activeDomain}:${practiceKey}`;
  const canvasSettings = {
    enabled: canvasEnabled, zooms: canvasZooms[activeDomain] || EMPTY_PRACTICE_MAP,
    setZoom: (surface, zoom) => setCanvasZooms((previous) => ({
      ...previous, [activeDomain]: { ...previous[activeDomain], [surface]: zoom },
    })),
    color: penConfig.canvasColor, width: penConfig.canvasWidth,
    tool: penConfig.canvasTool,
    setTool: (canvasTool) => setPenConfig((previous) => ({ ...previous, canvasTool })),
    eraserRadius: penConfig.canvasEraserRadius,
    setEraserRadius: (canvasEraserRadius) => setPenConfig((previous) => ({ ...previous, canvasEraserRadius })),
    holdMs: Math.max(400, Math.min(4000, Number(penConfig.eraserHoldMs) || 1500)),
    setColor: (canvasColor) => setPenConfig((previous) => ({ ...previous, canvasColor })),
    setWidth: (canvasWidth) => setPenConfig((previous) => ({ ...previous, canvasWidth })),
    strokes: canvasNotes[canvasKey] || EMPTY_PRACTICE_MAP,
    updateStrokes: (surface, update) => setCanvasNotes((previous) => {
      const notes = previous[canvasKey] || {};
      return { ...previous, [canvasKey]: { ...notes, [surface]: update(notes[surface] || []) } };
    }),
  };
  const nextSection = activePaper.sections[activePaper.sections.indexOf(activeSection) + 1];
  const onNextSection = yolo && nextSection ? () => handleSelectSection(activePaper.id, nextSection.id) : undefined;
  const outcomeKey = (qid) => coachAnswerKey(activePaper, activeSection, qid, practiceLanguage);
  const selectionKey = (qid) => coachSelectionKey(activePaper, activeSection, qid, practiceLanguage);
  const shownReadingSection = activeSection;
  const activeAnswers = {};
  const activeDrafts = {};
  for (const q of activeSection.questions) {
    activeAnswers[q.id] = answers[selectionKey(q.id)];
    activeDrafts[q.id] = reasonDrafts[outcomeKey(q.id)];
  }
  const activeSavedReasons = activeSection.questions.filter((q) => savedReasonIds.includes(outcomeKey(q.id))).map((q) => q.id);
  const submitted = Boolean(submittedSections[practiceKey]);
  const hasAiAnswers = activeSection.questions.some((q) => q.answerSource === 'ai');
  const fillActivePaperAnswers = activePaper.sourceId === 'pdf_import' && window.pdfImportCanAnswer?.(activeSection)
    ? () => fillMissingAnswers(activePaper.id) : undefined;
  const wrongQuestions = submitted ? activeSection.questions.filter((q) => activeAnswers[q.id] !== q.answer) : [];
  const unresolvedWrongIds = wrongQuestions.filter((q) => !activeSavedReasons.includes(q.id)).map((q) => q.id);
  const isListenOnlySection = Boolean(activeDomain === 'listening' && (activeSection.listenOnly || !activeSection.questions?.length));
  const isGateCleared = submitted && (!requireReasons || unresolvedWrongIds.length === 0);
  const canShowTranscript = isListenOnlySection || (submitted ? isGateCleared : allowEarlyTranscript);
  const coachProfile = React.useMemo(() => createCoachProfile(attempts, memories), [attempts, memories]);
  const coachPracticeSummary = React.useMemo(() => {
    if (activeTab !== 'ai') return null;
    const records = coachPracticeRecords(attempts, {
      listening: [...allListeningPapers, ...CET6_PAPERS],
      reading: [...allReadingPapers, ...(window.CET6_READING_PAPERS || [])],
    }, answers, submittedSections);
    let mistakeCount = 0;
    const seen = new Set();
    for (const r of records) {
      if (!r.submitted || r.language === 'zh') continue;
      for (const q of r.results || []) {
        if (q.correct === false) {
          seen.add(`${r.paperId}::${r.sectionId}::${q.number}`);
        }
      }
    }
    for (const m of memories || []) {
      if (!m.masteredAt && m.language !== 'zh') {
        seen.add(`${m.paperId}::${m.sectionId}::${Number(m.qNumber)}`);
      }
    }
    mistakeCount = isTablet ? reviewCount : seen.size;
    return {
      submittedCount: records.filter((r) => r.submitted).length,
      mistakeCount,
      completedDrills: drillStats.completed || 0,
    };
  }, [activeTab, attempts, memories, answers, submittedSections, allListeningPapers, allReadingPapers, drillStats, reviewCount, isTablet]);
  const coachPlan = React.useMemo(() => activeTab !== 'plan' ? [] : [
    recommendCoachPractice(coachProfile, 'listening', allListeningPapers, activePaper.examType || 'cet6'),
    recommendCoachPractice(coachProfile, 'reading', allReadingPapers, activePaper.examType || 'cet6')
  ].filter(Boolean), [activeTab, coachProfile, allListeningPapers, allReadingPapers, activePaper.examType]);

  const audioStart = Number(activeSection.clipStart || 0);
  const sectionEnd = activeSection.clipEnd;
  const audioEffectRef = useRef({ key: '', intent: false, fallback: false, pending: null });
  const pendingJumpRef = useRef(null);
  const clipRequestRef = useRef(null);
  // 片段播放的代际计数：异步解析/URL 切换期间用来自查是否已过期
  const clipRequestSeq = useRef(0);
  const lastPaintedTimeRef = useRef(0);
  const lastClipPaintRef = useRef(0);
  // 统一进度落笔入口：同步节流基准，避免 seek/循环跳转后节流窗口吞掉后续更新
  const paintTime = (t) => {
    lastPaintedTimeRef.current = t;
    setCurrentTime(t);
  };
  const lastPositionRef = useRef(audioPositions);
  lastPositionRef.current = audioPositions;
  const rawSourceUrl = activeDomain === 'listening'
    ? (audioUseFallback && activeSection.audioFallbackUrl ? activeSection.audioFallbackUrl : activeSection.audioUrl || undefined) : undefined;
  const [resolvedWebAudio, setResolvedWebAudio] = useState({ key: '', url: '' });
  useEffect(() => {
    let alive = true;
    if (!rawSourceUrl || !rawSourceUrl.startsWith('web-audio/')) return undefined;
    window.WebAudioStore?.resolveUrl?.(rawSourceUrl).then((blobUrl) => {
      if (alive && blobUrl) setResolvedWebAudio({ key: rawSourceUrl, url: blobUrl });
    }).catch(() => {});
    return () => { alive = false; };
  }, [rawSourceUrl]);
  const resolvePlayableAudioUrl = (raw) => {
    if (!raw) return undefined;
    if (raw.startsWith('web-audio/')) {
      return resolvedWebAudio.key === raw ? resolvedWebAudio.url || undefined : undefined;
    }
    if (/^https:\/\/(?:gh-proxy\.com|ghfast\.top|raw\.githubusercontent\.com)\//i.test(raw)
        && typeof window.AndroidApp?.sessionToken === 'function') {
      const token = window.AndroidApp.sessionToken();
      if (token) {
        return `${location.origin}/proxy-audio?t=${encodeURIComponent(token)}&url=${encodeURIComponent(raw)}`;
      }
    }
    return raw;
  };
  const sourceUrl = resolvePlayableAudioUrl(rawSourceUrl);

  function storeAudioPosition(value) {
    if (activeDomain !== 'listening' || !Number.isFinite(value)) return;
    const rounded = Math.round(value * 10) / 10;
    setAudioPositions((prev) => prev[activeSecKey] === rounded ? prev : { ...prev, [activeSecKey]: rounded });
  }

  function seekMedia(audio, time) {
    audioEffectRef.current.pending = time;
    if (audio?.readyState >= 1) {
      audio.currentTime = time;
      audioEffectRef.current.pending = null;
    }
    paintTime(time);
  }

  function playMedia(audio) {
    audioEffectRef.current.intent = true;
    audio.play().catch((error) => {
      if (error.name === 'AbortError') return;
      if (audio.error && activeSection.audioFallbackUrl && !audioEffectRef.current.fallback) return;
      audioEffectRef.current.intent = false;
      showToast('音频未能播放，请检查线路后重试');
    });
  }

  function applyAudioMetadata() {
    const audio = audioRef.current;
    const engine = audioEffectRef.current;
    if (!audio || !sourceUrl || activeDomain !== 'listening' || engine.key !== activeSecKey) return;
    if (audio.currentSrc && audio.currentSrc !== new URL(sourceUrl, location.href).href) return;
    const end = Math.min(sectionEnd ?? Infinity, Number.isFinite(audio.duration) ? audio.duration : Infinity);
    if (Number.isFinite(end)) setDuration(end);
    if (engine.pending != null) seekMedia(audio, Math.max(audioStart, Math.min(end, engine.pending)));
    audio.playbackRate = playbackRate;
    if (engine.intent && audio.paused) playMedia(audio);
  }

  React.useLayoutEffect(() => {
    const previous = audioEffectRef.current;
    const jump = pendingJumpRef.current?.key === activeSecKey ? pendingJumpRef.current : null;
    const position = jump ? jump.start : lastPositionRef.current[activeSecKey] ?? audioStart;
    audioEffectRef.current = { key: activeSecKey, intent: Boolean(jump?.play), fallback: false, pending: position };
    pendingJumpRef.current = null;
    if (previous.key !== activeSecKey) {
      setAudioUseFallback(false);
      setLoopSentenceId(null);
      setIsPlaying(false);
    }
    paintTime(position);
    setDuration(sectionEnd ?? activeSection.durationSec ?? 180);
    applyAudioMetadata();
  }, [activeSecKey]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate, sourceUrl]);

  function stopClipAudio() {
    clipRequestSeq.current += 1;
    clipRequestRef.current = null;
    clipAudioRef.current?.pause();
    setClipPlaying(false);
  }

  function pauseAudio() {
    audioEffectRef.current.intent = false;
    audioRef.current?.pause();
    stopClipAudio();
    stopTutorSpeech();
    window.stopPronunciation?.();
  }

  useEffect(() => {
    const pauseIfHidden = () => { if (document.hidden) pauseAudio(); };
    window.__pauseSparkReadAudio = pauseAudio;
    document.addEventListener('visibilitychange', pauseIfHidden);
    return () => {
      document.removeEventListener('visibilitychange', pauseIfHidden);
      delete window.__pauseSparkReadAudio;
    };
  }, []);

  function changeTab(tab) {
    if (tab !== activeTab || tab !== 'practice') pauseAudio();
    if (tab !== 'books') setReaderFullscreen(false);
    setActiveTab(tab);
  }

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio || activeDomain !== 'listening' || !sourceUrl) return;
    stopClipAudio();
    if (!audio.paused) { pauseAudio(); return; }
    const end = Math.min(sectionEnd ?? Infinity, Number.isFinite(audio.duration) ? audio.duration : Infinity);
    if (audio.ended || audio.currentTime < audioStart || audio.currentTime >= end - 0.1) seekMedia(audio, audioStart);
    audio.playbackRate = playbackRate;
    playMedia(audio);
  };

  function handleSeek(time) {
    const clamped = Math.max(audioStart, Math.min(duration || Infinity, time));
    seekMedia(audioRef.current, clamped);
    storeAudioPosition(clamped);
  }
  const handleSkipBy = (delta) => handleSeek((audioRef.current?.currentTime ?? currentTime) + delta);

  const handleSeekToSentence = (sentence, autoPlay = true) => {
    if (!audioRef.current) return;
    stopClipAudio();
    handleSeek(sentence.start);
    if (loopSentenceId && loopSentenceId !== sentence.id) setLoopSentenceId(sentence.id);
    if (autoPlay) playMedia(audioRef.current);
  };

  const handleToggleLoopCurrent = () => {
    if (loopSentenceId) { setLoopSentenceId(null); return; }
    if ((activeSection.timingAccuracy && activeSection.timingAccuracy !== 'sentence') || !canShowTranscript) return;
    const target = activeSection.sentences.find((s) => currentTime >= s.start && currentTime < s.end)
      || activeSection.sentences.find((s) => s.start >= currentTime) || activeSection.sentences[0];
    if (target) {
      setLoopSentenceId(target.id);
      handleSeekToSentence(target);
    }
  };

  function onMainTimeUpdate(event) {
    const audio = event.currentTarget;
    if (audioEffectRef.current.pending != null) return;
    const time = audio.currentTime;
    const loop = loopSentenceId && activeSection.sentences?.find((s) => s.id === loopSentenceId);
    if (!audio.paused && loop && time >= loop.end) {
      audio.currentTime = loop.start;
      paintTime(loop.start);
      return;
    }
    if (!audio.paused && sectionEnd != null && time >= sectionEnd) {
      audioEffectRef.current.intent = false;
      audio.pause();
      audio.currentTime = sectionEnd;
      paintTime(sectionEnd);
      return;
    }
    if (!audio.paused) {
      // timeupdate ~250ms 一次，逐次落 state 会拖动整棵组件树重渲染：0.3s 节流；字幕句切换时立即落笔避免延迟
      const prevTime = lastPaintedTimeRef.current;
      let sentenceChanged = false;
      const sentences = activeSection.sentences;
      if (sentences?.length) {
        const prevIdx = sentences.findIndex((s) => prevTime >= s.start && prevTime < s.end);
        const nextIdx = sentences.findIndex((s) => time >= s.start && time < s.end);
        sentenceChanged = prevIdx !== nextIdx;
      }
      if (sentenceChanged || time - prevTime >= 0.3 || time < prevTime) paintTime(time);
    } else {
      paintTime(time);
    }
  }

  function handleSourceError() {
    const engine = audioEffectRef.current;
    if (activeDomain !== 'listening') return;
    if (activeSection.audioFallbackUrl && !engine.fallback) {
      engine.fallback = true;
      engine.pending = engine.pending ?? currentTime;
      setAudioUseFallback(true);
      showToast('主音频不可用，正在切换备用线路');
    } else {
      engine.intent = false;
      setIsPlaying(false);
      showToast('音频暂不可用，请检查网络或切换到有离线音频的真题');
    }
  }

  function handleSelectSection(paperId, sectionId) {
    const found = findExact(paperId, sectionId);
    if (!found) { showToast('该题组已移除或更新，请从真题库重新打开'); return; }
    const key = coachSectionKey(found.paper, found.section);
    pauseAudio();
    setActivePaperId(paperId);
    setActiveSectionId(sectionId);
    setActiveTab('practice');
    setHasStartedExamAudio(Boolean(audioPositions[key] > (found.section.clipStart || 0)));
    setStage('exam');
    setFocusReadingTarget(null);
  }

  const handleSelectAnswer = (qId, letter) => {
    if (submitted) return;
    const key = selectionKey(qId);
    setAnswers((previous) => previous[key] === letter ? previous : { ...previous, [key]: letter });
  };

  const handleSubmitExam = () => {
    if (submitted) return;
    if (activeSection.questions.some((q) => !q.answer)) { showToast('作答已保留，参考答案补齐后可以核对'); return; }
    const unanswered = activeSection.questions.filter((q) => !activeAnswers[q.id]);
    if (unanswered.length) { showToast('还有 ' + unanswered.length + ' 题未选'); return; }
    setSubmittedSections((prev) => ({ ...prev, [practiceKey]: true }));
    const lastIndependent = attempts.slice().reverse().find((entry) => entry.key === activeSecKey && !entry.exposed && entry.language !== 'zh');
    const immediateRetry = lastIndependent && Date.now() - lastIndependent.at < COACH_DAY;
    const exposed = Boolean(hasAiAnswers || transcriptExposures[activeSecKey] || answerExposures[activeSecKey]
      || activeSection.transcriptOnly || immediateRetry);
    const attempt = { ...coachAttempt(activePaper, activeSection, activeDomain, activeAnswers, exposed),
      language: practiceLanguage };
    setAttempts((prev) => [...prev, attempt].slice(-500));
    const misses = attempt.results.filter((q) => !q.correct).length;
    if (isTablet && misses) {
      const entries = collectMistakes(activePaper, activeSection, activeDomain, activeAnswers, attempt.at);
      setMemories((prev) => mergeMistakes(prev, entries, 'submit'));
    }
    showToast(misses
      ? (requireReasons ? '有 ' + misses + ' 道错题，保存错因后解锁复盘' : '有 ' + misses + (isTablet ? ' 道错题，已收进错题本' : ' 道错题，可直接查看解析'))
      : '全部答对，已更新学习记录');
  };

  function saveQuestionReason(q, reason) {
    const clean = String(reason || '').trim();
    if (!submitted || !clean) { showToast('先填写一句错因'); return; }
    const qKey = outcomeKey(q.id);
    const entry = coachMistake(activePaper, activeSection, activeDomain, q, activeAnswers[q.id], Date.now(), clean);
    setMemories((prev) => mergeMistakes(prev, [entry], 'note'));
    setSavedReasonIds((prev) => prev.includes(qKey) ? prev : [...prev, qKey]);
    showToast('已保存 Q' + q.number + ' 的错因');
  }

  function toggleMastered(memId) {
    const mastered = Boolean(memories.find((item) => item.id === memId)?.masteredAt);
    setMemories((prev) => prev.map((item) => item.id === memId ? { ...item, masteredAt: mastered ? null : Date.now() } : item));
    showToast(mastered ? '已恢复待复盘' : '已标记掌握，历史学习记录已保留');
  }

  function clearAttempt(target = selected) {
    const { paper, section, domain } = target;
    const sectionKey = coachSectionKey(paper, section);
    const language = 'en';
    const key = coachPracticeKey(sectionKey, language);
    const ids = new Set(section.questions.map((q) => coachAnswerKey(paper, section, q.id, language)));
    const selectionIds = new Set(section.questions.map((q) => coachSelectionKey(paper, section, q.id, language)));
    setAnswers((state) => Object.fromEntries(Object.entries(state).filter(([id]) => !selectionIds.has(id))));
    setReasonDrafts((state) => Object.fromEntries(Object.entries(state).filter(([id]) => !ids.has(id))));
    setSavedReasonIds((prev) => prev.filter((id) => !ids.has(id)));
    setSubmittedSections((prev) => ({ ...prev, [key]: false }));
    setTranscriptExposures((prev) => ({ ...prev, [key]: false }));
    setAnswerExposures((prev) => ({ ...prev, [key]: false }));
    setAudioPositions((prev) => ({ ...prev, [key]: section.clipStart || 0 }));
    setStage('exam');
    setLoopSentenceId(null);
    setHasStartedExamAudio(false);
    pauseAudio();
    if (domain === 'listening' && key === activeSecKey) seekMedia(audioRef.current, audioStart);
  }

  const handleResetAttempt = () => {
    clearAttempt(selected);
    showToast('已重置本次作答，历次练习记录已保留');
  };

  const handleWordTap = (wordText, text, wordOffset, source, inkKey) => {
    const offline = lookupOfflineDict(wordText, dictData);
    const sentence = wordContextSentence(text, wordText, wordOffset).replace(/\[\[BLANK:(\d+)\]\]/g, '(__$1__)');
    let cardSide;
    if (isTablet && activeTab === 'practice' && inkKey != null) {
      const inQuestions = /^(q_|opt_)/.test(inkKey);
      const onLeft = activeDomain === 'reading' ? !inQuestions : inQuestions;
      cardSide = onLeft ? 'right' : 'left';
    }
    setLookupState({ wordText, sentence, offline, source: source || null, cardSide });
    if (isStudyRoom && vocabPrefs.autoCollectLookup && offline) {
      handleSaveVocab(wordText, offline, sentence, '', { source, keepOpen: true });
    }
    if (isStudyRoom && vocabPrefs.autoSpeakLookup) speakWordOrPhrase(wordText, accent);
  };

  const handleSaveVocab = (wordText, offline, sentence, aiMeaning, options = {}) => {
    const key = (offline?.word || wordText).toLowerCase();
    const { phonetic, meaning } = splitWordDefinition(key,
      offline?.phonetic || offline?.pronunciation, offline?.meaning || aiMeaning);
    const now = Date.now();
    const readingBookId = window.WordbookEngine?.READING_WORDBOOK_ID || 'reading-notes';
    const readingBookName = window.WordbookEngine?.READING_WORDBOOK_NAME || '拾词手札';
    const srs = window.SrsEngine ? window.SrsEngine.newCard() : { state: 'new', due: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, step: 0, lastReview: 0 };
    const source = options.keepOpen ? options.source : lookupState?.source;
    const entry = {
      word: key,
      pos: offline?.pos || '',
      phonetic,
      meaning: meaning || '（暂未获取到释义，可在设置配置 AI 后自动直译）',
      status: 'learning',
      srs,
      source: source?.label || `${activePaper.year} ${activeSection.label}`,
      wordbooks: [readingBookId],
      bookId: source?.bookId || null,
      sentence,
      addedAt: '刚刚',
      addedAtMs: now,
    };
    setVocabList((prev) => {
      const idx = prev.findIndex((v) => v.word.toLowerCase() === key);
      if (idx < 0) return [entry, ...prev];
      const existing = prev[idx];
      const curBooks = window.WordbookEngine ? window.WordbookEngine.normalizeEntryWordbooks(existing) : [readingBookId];
      if (curBooks.includes(readingBookId)) return prev;
      const copy = prev.slice();
      copy[idx] = { ...existing, wordbooks: [...curBooks, readingBookId], sentence: existing.sentence || sentence, bookId: existing.bookId || entry.bookId };
      return copy;
    });
    if (!options.keepOpen) {
      setLookupState(null);
      showToast(`已收入「${readingBookName}」：${key}`);
    }
  };

  const handleImportWordbook = async (bookMeta) => {
    if (!bookMeta?.id || !window.WordbookEngine) return false;
    setImportingWordbookId(bookMeta.id);
    try {
      const entries = await window.WordbookEngine.loadWordbookEntries(bookMeta.id, dictData);
      const { nextList, addedCount, taggedCount } = window.WordbookEngine.mergeEntriesIntoVocab(
        vocabListRef.current,
        entries,
        bookMeta.id
      );
      setVocabList(nextList);
      setInstalledWordbooks((prev) => (prev.includes(bookMeta.id) ? prev : [...prev, bookMeta.id]));
      setActiveDeckId(`book:${bookMeta.id}`);
      showToast(`已导入《${bookMeta.name}》：新增 ${addedCount} 词${taggedCount ? `，关联 ${taggedCount} 个已有词` : ''}`);
      return true;
    } catch (err) {
      showToast(err?.message || '导入词本失败');
      return false;
    } finally {
      setImportingWordbookId('');
    }
  };

  const handleRemoveWordbook = (bookId) => {
    if (!bookId || bookId === 'reading-notes') return;
    setInstalledWordbooks((prev) => prev.filter((id) => id !== bookId));
    setVocabList((prev) => prev.flatMap((v) => {
      const books = window.WordbookEngine ? window.WordbookEngine.normalizeEntryWordbooks(v) : ['reading-notes'];
      if (!books.includes(bookId)) return [v];
      const rest = books.filter((b) => b !== bookId);
      const hasProgress = Boolean(v?.srs && (v.srs.reps > 0 || v.srs.state !== 'new')) || Boolean(v.starred) || Boolean(v.note);
      if (!rest.length && !hasProgress) return [];
      return [{ ...v, wordbooks: rest.length ? rest : ['reading-notes'] }];
    }));
    if (activeDeckId === `book:${bookId}`) setActiveDeckId('reading-notes');
    showToast('已移出该考试词本（已学和拾词手札生词已保留）');
  };

  const toggleGrowthPlanItem = (id) => {
    setCustomGrowthPlan((prev) => prev.map((it) => (it.id === id ? { ...it, done: !it.done } : it)));
  };
  const addGrowthPlanItem = (item) => {
    const cleanTitle = String(item?.title || '').trim().slice(0, 80);
    if (!cleanTitle) return;
    setCustomGrowthPlan((prev) => [{
      id: item.id || `plan-${Date.now().toString(36)}`,
      title: cleanTitle,
      category: item.category || 'cognitive',
      durationMin: Number(item.durationMin || 15),
      note: String(item.note || '').trim(),
      done: false,
      source: item.source || 'user',
      createdAt: Date.now(),
    }, ...prev]);
  };
  const deleteGrowthPlanItem = (id) => {
    setCustomGrowthPlan((prev) => prev.filter((it) => it.id !== id));
  };

  const handleRemoveVocab = (word) => {
    const key = word.toLowerCase();
    setVocabList((prev) => prev.filter((entry) => entry.word.toLowerCase() !== key));
    setLookupState(null);
    showToast(`已将「${key}」移出生词本`);
  };

  const handleSetMastery = (word, status) => {
    setVocabList((prev) =>
      prev.map((v) => (v.word.toLowerCase() === word.toLowerCase() ? { ...v, status } : v))
    );
    showToast('掌握程度已更新');
  };

  const handleGradeWord = (word, grade, mode = 'card', addedEntry) => {
    const key = String(word || '').toLowerCase();
    const prevEntry = vocabListRef.current.find((v) => v.word.toLowerCase() === key) || addedEntry;
    if (!prevEntry || !window.SrsEngine) return null;
    const now = Date.now();
    const prevSrs = prevEntry.srs && prevEntry.srs.state ? prevEntry.srs : window.SrsEngine.migrateEntry(prevEntry, now);
    const nextSrs = window.SrsEngine.scheduleCard(prevSrs, grade, now);
    const nextStatus = window.SrsEngine.deriveStatus(nextSrs);
    setVocabList((prev) =>
      prev.map((v) => (v.word.toLowerCase() === key ? { ...v, srs: nextSrs, status: nextStatus } : v))
    );
    const logItem = {
      w: prevEntry.word,
      t: now,
      g: grade,
      m: mode,
      n: prevSrs.state === 'new' ? 1 : 0,
      r: prevSrs.state === 'review' ? 1 : 0,
    };
    setVocabReviewLog((prev) => [...prev, logItem].slice(-window.SrsEngine.MAX_LOG_ENTRIES));
    return { word: key, prevSrs, nextSrs, logItem };
  };

  const handleUndoGrade = ({ word, prevSrs, nextSrs, logItem }) => {
    const current = vocabListRef.current.find((v) => v.word.toLowerCase() === word);
    if (current?.srs !== nextSrs) return false;
    const status = window.SrsEngine.deriveStatus(prevSrs);
    setVocabList((prev) => prev.map((v) => v.word.toLowerCase() === word ? { ...v, srs: prevSrs, status } : v));
    setVocabReviewLog((prev) => prev.filter((row) => row !== logItem));
    return true;
  };

  const handleUpdateVocab = (words, patch) => {
    const keys = new Set((Array.isArray(words) ? words : [words]).map((w) => String(w || '').toLowerCase()));
    setVocabList((prev) => prev.map((v) => {
      if (!keys.has(v.word.toLowerCase())) return v;
      const next = { ...v, ...patch };
      if (patch?.srs && window.SrsEngine) {
        next.status = window.SrsEngine.deriveStatus(patch.srs);
      }
      return next;
    }));
  };

  const handleRemoveVocabMany = (words) => {
    const keys = new Set((words || []).map((w) => String(w || '').toLowerCase()));
    if (!keys.size) return;
    setVocabList((prev) => prev.filter((v) => !keys.has(v.word.toLowerCase())));
    showToast(`已移出 ${keys.size} 个单词`);
  };

  const handleAddVocabEntries = (entries) => {
    const existing = new Set(vocabListRef.current.map((v) => v.word.toLowerCase()));
    const now = Date.now();
    const toAdd = [];
    for (let i = 0; i < (entries || []).length; i += 1) {
      const item = entries[i];
      const key = String(item?.word || '').trim().toLowerCase();
      if (!key || existing.has(key)) continue;
      existing.add(key);
      const srs = item.srs || (window.SrsEngine ? window.SrsEngine.newCard() : { state: 'new', due: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, step: 0, lastReview: 0 });
      toAdd.push({
        word: key,
        pos: item.pos || '',
        phonetic: item.phonetic || '',
        meaning: item.meaning || '',
        status: window.SrsEngine ? window.SrsEngine.deriveStatus(srs) : 'learning',
        srs,
        source: item.source || '手动添加',
        bookId: item.bookId || null,
        sentence: item.sentence || '',
        starred: Boolean(item.starred),
        aiNote: item.aiNote || '',
        addedAt: '刚刚',
        addedAtMs: item.addedAtMs || (now - i),
      });
    }
    if (toAdd.length) {
      setVocabList((prev) => [...toAdd, ...prev]);
    }
    return toAdd.length;
  };

  async function handlePlayClip(clip) {
    const audio = clipAudioRef.current;
    const target = findExact(clip.paperId, clip.sectionId, 'listening', clip.revision || '');
    const cue = target?.section.sentences.find((row) => row.id === clip.sentenceId);
    if (!audio || !target?.section.audioUrl || !cue || cue.end <= cue.start) {
      showToast('该片段的题源已变化或没有可靠的时码');
      return;
    }
    const submittedTarget = Boolean(submittedSections[coachSectionKey(target.paper, target.section)]);
    if (!submittedTarget && !allowEarlyTranscript) { showToast('请先交卷再查看或播放证据片段'); return; }
    if (activeClipKey === clip.key && !audio.paused) { stopClipAudio(); return; }
    if (!submittedTarget) markTranscriptExposure(coachSectionKey(target.paper, target.section));
    audioEffectRef.current.intent = false;
    audioRef.current?.pause();
    let initialUrl = target.section.audioUrl;
    // 代际标记：web-audio 解析是异步的，用户可能在解析期间又点了别的片段。
    // 解析回来后若不是最新那次请求，就直接放弃，否则会把用户刚点的片段顶掉。
    const requestToken = (clipRequestSeq.current += 1);
    if (initialUrl.startsWith('web-audio/')) {
      initialUrl = (await window.WebAudioStore?.resolveUrl?.(initialUrl)) || '';
      if (clipRequestSeq.current !== requestToken) return;
      if (!initialUrl) { showToast('网页端音频读取失败，请重新导入音频'); return; }
    }
    clipRequestRef.current = { start: cue.start, end: cue.end, fallback: target.section.audioFallbackUrl, triedFallback: false };
    setActiveClipKey(clip.key);
    setClipTime(cue.start);
    if (audio.getAttribute('src') === initialUrl && audio.readyState >= 1) startRequestedClip(audio);
    else audio.src = initialUrl;
  }

  function startRequestedClip(audio) {
    const request = clipRequestRef.current;
    if (!request) return;
    audio.currentTime = request.start;
    audio.playbackRate = 0.9;
    audio.play().catch((error) => {
      if (error.name !== 'AbortError' && audio.error) onClipError();
    });
  }

  function onClipError() {
    const request = clipRequestRef.current;
    if (!request) return;
    if (request.fallback && !request.triedFallback) {
      request.triedFallback = true;
      clipAudioRef.current.src = request.fallback;
      return;
    }
    stopClipAudio();
    showToast('证据片段暂不可用');
  }

  function markTranscriptExposure(key = activeSecKey) {
    setTranscriptExposures((prev) => prev[key] ? prev : { ...prev, [key]: true });
  }

  function handleJumpToTranscriptFromClip(clip) {
    const target = findExact(clip.paperId, clip.sectionId, 'listening', clip.revision || '');
    const cue = target?.section.sentences.find((s) => s.id === clip.sentenceId);
    if (!target || !cue) { showToast('原题组已更新或卸载'); return; }
    const key = coachSectionKey(target.paper, target.section);
    const didSubmit = Boolean(submittedSections[key]);
    if (!didSubmit && !allowEarlyTranscript) { showToast('请先交卷再查看听力稿'); return; }
    if (!didSubmit) markTranscriptExposure(key);
    handleSelectSection(clip.paperId, clip.sectionId);
    setStage('intensive');
    if (key === activeSecKey) {
      handleSeek(cue.start);
    } else {
      pendingJumpRef.current = { key, start: cue.start, play: false };
    }
  }

  function handleJumpToReadingFromCard(jump) {
    if (!jump || !findExact(jump.paperId, jump.sectionId, 'reading', jump.revision || '')) {
      showToast('原题组已更新或卸载');
      return;
    }
    handleSelectSection(jump.paperId, jump.sectionId);
    setFocusReadingTarget(jump);
  }

  function reviewInfo(m) {
    const target = findExact(m.paperId, m.sectionId, m.type, m.revision || '');
    const question = target?.section.questions.find((q) => Number(q.number) === Number(m.qNumber));
    if (!question) return {};
    const { paper, section } = target;
    const needsReason = (q) => answers[coachSelectionKey(paper, section, q.id, 'en')] !== q.answer
      && !savedReasonIds.includes(coachAnswerKey(paper, section, q.id, 'en'));
    const locked = requireReasons && submittedSections[coachSectionKey(paper, section)]
      && (m.type === 'listening' ? section.questions.some(needsReason) : needsReason(question));
    return { question, locked, revised: correctedNotes.includes(m) };
  }

  function openReviewQuestion(m) {
    if (!reviewInfo(m).question) { showToast('原题组已更新或卸载'); return; }
    handleSelectSection(m.paperId, m.sectionId);
    setFocusReadingTarget({ paperId: m.paperId, sectionId: m.sectionId, questionNumber: m.qNumber });
  }

  function openCoachPractice(item) {
    const target = findExact(item.paperId, item.sectionId, item.domain, item.revision);
    if (!target) { showToast('题组已更新，请刷新训练计划'); return; }
    if (item.hasAttempt && submittedSections[coachSectionKey(target.paper, target.section)]) clearAttempt(target);
    handleSelectSection(item.paperId, item.sectionId);
  }

  async function handleSendChat(rawPrompt, exactMemory, options = {}) {
    const prompt = String(rawPrompt || '').trim().slice(0, 2000);
    if (!prompt || chatBusy.current) return;
    chatBusy.current = true;
    setSendingChat(true);
    const skipAppendUser = Boolean(options?.skipAppendUser);
    const replaceAiMsgId = String(options?.replaceAiMsgId || '').trim();
    const sessions = ensureChatSessions();
    const targetSession = sessions.find((session) => session.id === activeSessionId) || sessions[0];
    const targetSessionId = targetSession.id;
    const rawMessages = targetSession.messages || [];
    let histSourceMessages = rawMessages;
    if (replaceAiMsgId) {
      const targetIdx = rawMessages.findIndex((m) => m && m.id === replaceAiMsgId);
      if (targetIdx >= 0) {
        let prevUserIdx = -1;
        for (let j = targetIdx - 1; j >= 0; j -= 1) {
          if (rawMessages[j]?.role === 'user') {
            prevUserIdx = j;
            break;
          }
        }
        histSourceMessages = prevUserIdx >= 0 ? rawMessages.slice(0, prevUserIdx) : rawMessages.slice(0, targetIdx);
      }
    }
    const crossMem = buildCrossSessionMemoryPayload(sessions, targetSessionId);
    const msgId = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 7);
    const aiMsgId = 'a-' + msgId;
    if (!skipAppendUser) {
      updateSessionMessages(targetSessionId, (prev) => [...prev, { id: 'u-' + msgId, role: 'user', text: prompt }], prompt);
    }
    const upsertAiMessage = (prev, nextAiMsg) => {
      if (replaceAiMsgId) {
        const at = prev.findIndex((m) => m && m.id === replaceAiMsgId);
        if (at >= 0) {
          const copy = [...prev];
          copy[at] = nextAiMsg;
          return copy;
        }
      }
      return [...prev, nextAiMsg];
    };
    let target = null;
    let clips = [];
    let readingRefs = [];
    let diagnosis = null;
    let drills = [];
    let voiceBrief = '';
    let visualAidPrompt = '';
    let provider = '';
    let response = '';
    try {
      const practice = coachPracticeRecords(attempts, {
        listening: [...allListeningPapers, ...CET6_PAPERS],
        reading: [...allReadingPapers, ...(window.CET6_READING_PAPERS || [])],
      }, answers, submittedSections);
      if (!exactMemory && isCoachPracticeQuestion(prompt)) {
        response = coachPracticeReply(practice, prompt);
        return;
      }
      const recentTarget = [...histSourceMessages].reverse().find((m) => m.target)?.target;
      const forced = exactMemory && findExact(exactMemory.paperId, exactMemory.sectionId,
        exactMemory.type === 'reading' ? 'reading' : 'listening', exactMemory.revision || '');
      if (exactMemory && !forced) {
        response = '这条错因属于已卸载或已换版的试题，可以在错题本查看原记录。';
        return;
      }
      const onDemand = resolveOnDemandQuestionContext(forced ? 'Q' + exactMemory.qNumber : prompt,
        memories, forced?.paper.id || activePaper.id, forced?.section.id || activeSection.id, answers,
        { readingPapers: allReadingPapers, listeningPapers: allListeningPapers, recentTarget: forced ? null : recentTarget });
      if (onDemand.requested && !onDemand.matched) {
        response = onDemand.ambiguous
          ? '找到多道可能的题。请再写清楚考种、考期和第几套。'
          : '当前题库里没找到完全匹配的题。请检查考种、年月、卷号和题号。';
        return;
      }
      if (onDemand.matched) {
        target = { paperId: onDemand.paperId, sectionId: onDemand.sectionId, revision: onDemand.revision, questionNumber: onDemand.questionNumber };
        const match = findExact(target.paperId, target.sectionId, onDemand.domain, target.revision);
        const key = coachSectionKey(match.paper, match.section);
        if (onDemand.domain === 'listening' && !submittedSections[key] && !allowEarlyTranscript) {
          response = '这个听力题组还没交卷。按当前考试设置，交卷后可打开原文、答案和证据音频。现在可以先练抓关键词或转折信号。';
          return;
        }
        if (requireReasons && submittedSections[key] && onDemand.userChosen && onDemand.userChosen !== onDemand.correctAnswer
            && !savedReasonIds.includes(coachOutcomeKey(match.paper, match.section, onDemand.questionId))) {
          response = '这道错题还没有保存错因。按当前设置，写下你选错的原因后即可复盘。';
          return;
        }
        if (!submittedSections[key]) setAnswerExposures((prev) => ({ ...prev, [key]: true }));
        if (onDemand.listeningClip) clips = [onDemand.listeningClip];
        if (onDemand.readingJump) readingRefs = [{ ...onDemand.readingJump, preferPassage: true, quote: onDemand.evidenceQuote?.slice(0, 180) || '' }];
        response = [
          onDemand.paperTitle + ' · ' + onDemand.sectionLabel + ' Q' + onDemand.questionNumber,
          onDemand.wordBankHint || '标准答案 ' + onDemand.correctAnswer + (onDemand.userChosen ? ' · 你选 ' + onDemand.userChosen : ''),
          onDemand.userReason ? '你的记录「' + onDemand.userReason + '」' : '',
          onDemand.evidenceQuote ? '原文证据\n' + onDemand.evidenceQuote : '题源没有提供确认的证据文本。',
          onDemand.officialAnalysis || '',
        ].filter(Boolean).join('\n\n');
      } else {
        const observed = coachProfile.skills.filter((item) => item.misses > 0).slice(0, 4);
        const asksAboutAbility = /弱点|薄弱|水平|能力|掌握|哪[里些].{0,5}不行/.test(prompt);
        if (asksAboutAbility) {
          response = observed.length
            ? observed.map((item) => item.label + '错 ' + item.misses + '/' + item.tested + ' 题（' + item.confidence + '）').join('；') + '。'
            : '目前没有足够的独立作答证据来判断薄弱点。';
          if (practice.length) response += '\n\n' + coachPracticeReply(practice, '刚刚做了哪些题');
        } else {
          response = '这条问题需要在线模型来回答。你也可以直接问我做过哪些题，或点名试卷和题号查本地记录。';
        }
      }

      if (!hasLlmCredentials(apiConfig)) return;
      const workspace = buildCoachAgentWorkspace(practice, {
        listening: allListeningPapers,
        reading: allReadingPapers,
      }, memories, coachProfile, prompt, {
        activePaperId: forced?.paper.id || activePaper.id,
        activeSectionId: forced?.section.id || activeSection.id,
        allowEarlyTranscript,
        submittedSections,
        recentTarget: forced ? null : recentTarget,
      });
      if (onDemand.matched) {
        workspace.focusedQuestion = {
          paperId: onDemand.paperId,
          sectionId: onDemand.sectionId,
          title: onDemand.paperTitle,
          section: onDemand.sectionLabel,
          number: onDemand.questionNumber,
          question: onDemand.questionStem,
          options: onDemand.options,
          answer: onDemand.correctAnswer,
          selected: onDemand.userChosen,
          learnerNote: onDemand.userReason.slice(0, 500),
          quote: (onDemand.evidenceQuote || onDemand.fullPassagePreview || '').slice(0, 3500),
          analysis: onDemand.officialAnalysis.slice(0, 1800),
        };
      }
      if (crossMem.otherSessionsIndex.length > 0) {
        workspace.otherSessionsIndex = crossMem.otherSessionsIndex;
      }
      // 热加载书架在读书目原文节选、拾词手札/顽固词画像与成长计划
      const readingSnap = await (window.CoachSkills?.loadReadingLibrarySnapshot
        ? window.CoachSkills.loadReadingLibrarySnapshot(window.SparkReadBookDB, vocabListRef.current, prompt)
        : Promise.resolve(null));
      if (readingSnap) {
        workspace.readingLibrary = readingSnap;
        setReadingSnapshot(readingSnap);
      }
      if (window.CoachSkills?.buildVocabProfileSnapshot) {
        workspace.vocabProfile = window.CoachSkills.buildVocabProfileSnapshot(vocabListRef.current, vocabReviewLog, activeDeckId);
      }
      workspace.growthPlan = (customGrowthPlan || []).slice(0, 12).map((p) => ({
        title: p.title,
        category: p.category,
        done: Boolean(p.done),
        durationMin: p.durationMin || 15,
      }));
      const effectivePinnedSkill = String(options?.pinnedSkill || pinnedSkill || '').trim();
      const activeSkills = window.CoachSkills?.detectSkillsForPrompt
        ? window.CoachSkills.detectSkillsForPrompt(prompt, effectivePinnedSkill, {
          bookTitles: (readingSnap?.books || []).map((b) => b.title),
        })
        : [];
      if (activeSkills.length) {
        workspace.skillContext = {
          activeSkillIds: activeSkills.map((s) => s.id),
          activeSkillNames: activeSkills.map((s) => s.name),
          directives: activeSkills.map((s) => s.directive).join('\n\n'),
        };
      }
      const chatHist = histSourceMessages.filter((m) => !m.isDrillOnly).slice(-6).map((m) => ({
        role: m.role === 'ai' ? 'assistant' : 'user',
        content: String(m.text || '').slice(0, 500),
      }));
      let streamInserted = false;
      let legacyResponse = null;
      const updateStreamMsg = (updater) => {
        updateSessionMessages(targetSessionId, (prev) => prev.map((m) => (m.id === aiMsgId ? updater(m) : m)));
      };
      try {
        if (window.useCloudProxyMode?.() && window.cloudAiCoachStream) {
          const effectiveEngine = coachEngine === 'pro' && window.__ywdCloudStatus?.isProUnlocked ? 'pro' : 'standard';
          const initialMsg = {
            id: aiMsgId,
            role: 'ai',
            text: '',
            streaming: true,
            toolSteps: [],
            loadedSkills: activeSkills.map((s) => ({ id: s.id, name: s.name })),
            planUpdates: [],
            visualImages: [],
            tutorAudios: [],
            target,
            clips: [...clips],
            readingRefs: [...readingRefs],
            diagnosis: null,
            drills: [],
            voiceBrief: '',
            visualAidPrompt: '',
            provider: effectiveEngine === 'pro' ? 'gemini:streaming' : 'deepseek:streaming'
          };
          streamInserted = true;
          updateSessionMessages(targetSessionId, (prev) => upsertAiMessage(prev, initialMsg));

          const streamRes = await window.cloudAiCoachStream(prompt, workspace, {
            history: chatHist,
            sessionMemory: crossMem.sessionMemory,
            mode: onDemand.matched ? 'question' : 'review',
            pinnedSkill: effectivePinnedSkill || (activeSkills[0]?.id || ''),
            engine: effectiveEngine,
            onEvent: (evtName, evData) => {
              if (!evData || typeof evData !== 'object') return;
              if (evtName === 'delta' && typeof evData.text === 'string' && evData.text) {
                updateStreamMsg((m) => ({ ...m, text: (m.text || '') + evData.text }));
              } else if (evtName === 'tool_start') {
                updateStreamMsg((m) => {
                  const steps = Array.isArray(m.toolSteps) ? [...m.toolSteps] : [];
                  const idx = steps.findIndex((s) => s.id === evData.id);
                  const entry = { id: evData.id, name: evData.name, label: evData.label || evData.name, status: 'running' };
                  if (idx >= 0) steps[idx] = entry;
                  else steps.push(entry);
                  return { ...m, toolSteps: steps };
                });
              } else if (evtName === 'tool_result') {
                const verifiedCites = Array.isArray(evData.citations) && evData.citations.length
                  ? verifyAndResolveCoachCitations(evData.citations, {
                    reading: allReadingPapers,
                    listening: allListeningPapers,
                  }, { submittedSections, allowEarlyTranscript })
                  : null;
                const cleanDrills = Array.isArray(evData.drills) && evData.drills.length
                  ? normalizeCoachDrills(evData.drills)
                  : [];

                updateStreamMsg((m) => {
                  const next = { ...m };
                  const steps = Array.isArray(m.toolSteps) ? [...m.toolSteps] : [];
                  const stepIdx = steps.findIndex((s) => s.id === evData.id);
                  const stepEntry = {
                    id: evData.id || `tool-${steps.length}`,
                    name: evData.name,
                    label: evData.summary || steps[stepIdx]?.label || evData.name,
                    status: evData.status === 'ok' ? 'done' : 'error'
                  };
                  if (stepIdx >= 0) steps[stepIdx] = stepEntry;
                  else steps.push(stepEntry);
                  next.toolSteps = steps;

                  if (verifiedCites) {
                    const mergedRefs = [...(m.readingRefs || [])];
                    const seenR = new Set(mergedRefs.map((r) => `${r.paperId}::${r.sectionId}::${r.targetPara}::${r.questionNumber || ''}`));
                    for (const r of verifiedCites.readingRefs) {
                      const dk = `${r.paperId}::${r.sectionId}::${r.targetPara}::${r.questionNumber || ''}`;
                      if (!seenR.has(dk)) { seenR.add(dk); mergedRefs.push(r); }
                    }
                    const mergedClips = [...(m.clips || [])];
                    const seenC = new Set(mergedClips.map((c) => c.key));
                    for (const c of verifiedCites.clips) {
                      if (!seenC.has(c.key)) { seenC.add(c.key); mergedClips.push(c); }
                    }
                    next.readingRefs = mergedRefs;
                    next.clips = mergedClips;
                    if (!next.target && mergedRefs[0]) {
                      next.target = {
                        paperId: mergedRefs[0].paperId,
                        sectionId: mergedRefs[0].sectionId,
                        revision: mergedRefs[0].revision,
                        questionNumber: mergedRefs[0].questionNumber
                      };
                    }
                  }
                  if (cleanDrills.length) {
                    next.drills = [...(m.drills || []), ...cleanDrills].slice(0, 6);
                  }
                  if (evData.imageDataUrl) {
                    next.visualImages = [...(m.visualImages || []), {
                      id: evData.id || `img-${Date.now()}`,
                      url: evData.imageDataUrl,
                      concept: evData.concept || '',
                      cost: Number(evData.cost || 0)
                    }];
                  }
                  if (evData.name === 'load_skill' && evData.skillName) {
                    const existingSkills = Array.isArray(m.loadedSkills) ? [...m.loadedSkills] : [];
                    if (!existingSkills.some((s) => s.id === evData.skillId)) {
                      existingSkills.push({ id: evData.skillId, name: evData.skillName });
                    }
                    next.loadedSkills = existingSkills;
                  }
                  if (evData.name === 'update_growth_plan' && Array.isArray(evData.planItems) && evData.planItems.length) {
                    next.planUpdates = evData.planItems;
                    setCustomGrowthPlan((prev) => {
                      const merged = evData.planMode === 'replace' ? [...evData.planItems] : [...evData.planItems, ...prev];
                      return merged.slice(0, 40);
                    });
                    showToast(`已同步 ${evData.planItems.length} 项任务到「成长计划」`);
                  }
                  if (evData.audioDataUrl) {
                    next.tutorAudios = [...(m.tutorAudios || []), {
                      id: evData.id || `aud-${Date.now()}`,
                      url: evData.audioDataUrl,
                      durationSec: Number(evData.durationSec || 0),
                      cached: Boolean(evData.cached),
                      cost: Number(evData.cost || 0),
                      text: evData.text || '',
                      voice: evData.voice || 'Kore'
                    }];
                  }
                  return next;
                });
              } else if (evtName === 'error') {
                updateStreamMsg((m) => ({
                  ...m,
                  streaming: false,
                  toolSteps: (Array.isArray(m.toolSteps) ? m.toolSteps : []).map((s) =>
                    s.status === 'running' ? { ...s, status: 'error', label: s.label || '连接中断，未扣积分，请重试' } : s
                  ),
                  text: m.text ? `${m.text}\n\n${evData.error || '响应中断'}` : (evData.error || '云端 AI 响应失败')
                }));
              } else if (evtName === 'done') {
                updateStreamMsg((m) => ({
                  ...m,
                  streaming: false,
                  provider: evData.provider || m.provider
                }));
              }
            }
          });
          legacyResponse = streamRes?.legacyResponse;
          if (!legacyResponse) {
            updateStreamMsg((m) => {
              const fixedSteps = (Array.isArray(m.toolSteps) ? m.toolSteps : []).map((s) =>
                s.status === 'running' ? { ...s, status: 'error', label: '连接中断，未扣积分，请重试' } : s
              );
              if (streamRes?.truncated) {
                const errMsg = streamRes.error || '流式连接意外中断（未扣积分），请重新发送重试';
                return {
                  ...m,
                  streaming: false,
                  toolSteps: fixedSteps,
                  provider: streamRes?.provider || m.provider,
                  text: m.text ? `${m.text}\n\n${errMsg}` : errMsg
                };
              }
              return {
                ...m,
                streaming: false,
                toolSteps: fixedSteps,
                provider: streamRes?.provider || m.provider
              };
            });
            return;
          }
        }
        if (legacyResponse || (window.useCloudProxyMode?.() && window.cloudAiCoachAgent)) {
          const effectiveEngine = coachEngine === 'pro' && window.__ywdCloudStatus?.isProUnlocked ? 'pro' : 'standard';
          const res = legacyResponse || await window.cloudAiCoachAgent(prompt, workspace, {
            history: chatHist,
            mode: onDemand.matched ? 'question' : 'review',
            engine: effectiveEngine,
            pinnedSkill: effectivePinnedSkill || activeSkills[0]?.id,
          });
          if (!res.reply) throw new Error('回复为空');
          response = res.reply;
          provider = res.provider || '';
          if (res.structured) {
            diagnosis = res.structured.diagnosis || null;
            voiceBrief = res.structured.voiceBrief || '';
            visualAidPrompt = res.structured.visualAidPrompt || '';
            drills = normalizeCoachDrills(res.structured.drills);
            const verified = verifyAndResolveCoachCitations(res.structured.citations, {
              reading: allReadingPapers,
              listening: allListeningPapers,
            }, { submittedSections, allowEarlyTranscript });
            const seenR = new Set(readingRefs.map((r) => `${r.paperId}::${r.sectionId}::${r.targetPara}::${r.questionNumber || ''}`));
            for (const r of verified.readingRefs) {
              const dk = `${r.paperId}::${r.sectionId}::${r.targetPara}::${r.questionNumber || ''}`;
              if (!seenR.has(dk)) {
                seenR.add(dk);
                readingRefs.push(r);
              }
            }
            const seenC = new Set(clips.map((c) => c.key));
            for (const c of verified.clips) {
              if (!seenC.has(c.key)) {
                seenC.add(c.key);
                clips.push(c);
              }
            }
            if (!target && readingRefs[0]) {
              target = { paperId: readingRefs[0].paperId, sectionId: readingRefs[0].sectionId, revision: readingRefs[0].revision, questionNumber: readingRefs[0].questionNumber };
            }
          }
          if (streamInserted) {
            updateStreamMsg((m) => ({ ...m, text: response, streaming: false, target, clips, readingRefs,
              diagnosis, drills, voiceBrief, visualAidPrompt, provider }));
          }
        } else {
          const res = await smartLlmFetch(apiConfig, {
            model: apiConfig.model,
            messages: [
              { role: 'system', content: [
                '你是「英味达」个人成长、共读与语言认知伙伴 Agent（用简体中文回复，富有人文温度与启发力）。',
                '你会收到工作区里的 readingLibrary（书架读物与原文节选）、vocabProfile（拾词手札与顽固词）、growthPlan（成长计划）、ledger 与 groundedSections（真题原文）。',
                workspace.skillContext?.directives || '',
                '复盘真题时严禁编造题号/段落号/引文；探讨书籍、心理情绪或认知成长问题时真诚共情、循循启发，帮助用户步步攀升。'
              ].filter(Boolean).join('\n') },
              ...chatHist.slice(-3).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
              { role: 'user', content: JSON.stringify({ question: prompt, workspace }) },
            ],
            temperature: 0.45,
          });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          const reply = data.choices?.[0]?.message?.content;
          if (typeof reply !== 'string' || !reply.trim()) throw new Error('回复格式不受支持');
          response = reply.trim();
        }
      } catch (error) {
        const errText = window.useCloudProxyMode?.() && error?.message
          ? error.message
          : (response.startsWith('这条问题需要在线模型') ? '这次没连上模型。你可以重试，也可以直接问我做过哪些题。' : response);
        if (streamInserted) {
          updateStreamMsg((m) => ({
            ...m,
            streaming: false,
            toolSteps: (Array.isArray(m.toolSteps) ? m.toolSteps : []).map((s) =>
              s.status === 'running' ? { ...s, status: 'error', label: '连接中断，未扣积分，请重试' } : s
            ),
            text: m.text ? `${m.text}\n\n${errText}` : errText
          }));
          return;
        }
        response = errText;
      }
    } catch (error) {
      response = '这次没有完成题目定位，请回原题组再试。';
    } finally {
      updateSessionMessages(targetSessionId, (prev) => {
        const exists = prev.some((m) => m.id === aiMsgId);
        if (exists) {
          return prev.map((m) => (m.id === aiMsgId ? { ...m, streaming: false } : m));
        }
        return upsertAiMessage(prev, {
          id: aiMsgId, role: 'ai', text: response, target, clips, readingRefs,
          diagnosis, drills, voiceBrief, visualAidPrompt, provider
        });
      });
      chatBusy.current = false;
      setSendingChat(false);
    }
  }

  function handleRetryChat(aiMsgId) {
    if (!aiMsgId || chatBusy.current) return;
    const msgs = activeSession?.messages || [];
    const idx = msgs.findIndex((m) => m && m.id === aiMsgId);
    if (idx <= 0) return;
    let prevUser = null;
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (msgs[i]?.role === 'user' && String(msgs[i].text || '').trim()) {
        prevUser = msgs[i];
        break;
      }
    }
    if (!prevUser) return;
    handleSendChat(prevUser.text, null, { skipAppendUser: true, replaceAiMsgId: aiMsgId });
  }

  async function handleRequestDrills(focusSkill = '') {
    if (chatBusy.current) return;
    chatBusy.current = true;
    setSendingChat(true);
    const sessions = ensureChatSessions();
    const targetSessionId = (sessions.find((session) => session.id === activeSessionId) || sessions[0]).id;
    const label = String(focusSkill || '').trim();
    const userMsgText = label
      ? `请针对我的薄弱项「${label}」生成 3 道苏格拉底式靶向微练。`
      : '请结合我做过的所有题目和错题，针对最薄弱维度生成 3 道靶向微练。';
    const msgId = String(Date.now()) + '-drill-' + Math.random().toString(36).slice(2, 6);
    updateSessionMessages(targetSessionId, (prev) => [...prev, { id: 'u-' + msgId, role: 'user', text: userMsgText }], label ? `${label}专项` : '弱点专项微练');
    try {
      const practice = coachPracticeRecords(attempts, {
        listening: [...allListeningPapers, ...CET6_PAPERS],
        reading: [...allReadingPapers, ...(window.CET6_READING_PAPERS || [])],
      }, answers, submittedSections);
      const workspace = buildCoachAgentWorkspace(practice, {
        listening: allListeningPapers,
        reading: allReadingPapers,
      }, memories, coachProfile, label || '弱点专项出题', {
        activePaperId: activePaper.id,
        activeSectionId: activeSection.id,
        allowEarlyTranscript,
        submittedSections,
      });

      let drills = [];
      let summary = '';
      let targetSkill = label;
      let provider = '';
      if (window.useCloudProxyMode?.() && window.cloudAiDrill) {
        const effectiveEngine = coachEngine === 'pro' && window.__ywdCloudStatus?.isProUnlocked ? 'pro' : 'standard';
        const res = await window.cloudAiDrill(workspace, { focusSkill: label, count: 3, engine: effectiveEngine });
        drills = normalizeCoachDrills(res.drills);
        summary = res.summary || `已为你生成「${res.title || '弱点靶向微练'}」。试着先独立选出答案，首次答错时我会先给你思考线索，不直接剧透。`;
        targetSkill = res.focusSkill || label || '综合弱点强化';
        provider = res.provider || '';
      } else if (hasLlmCredentials(apiConfig)) {
        const res = await smartLlmFetch(apiConfig, {
          model: apiConfig.model,
          messages: [
            { role: 'system', content: '返回合法 JSON {"title":"","focusSkill":"","summary":"","drills":[{"skill":"","prompt":"","excerpt":"","question":"","options":["A. ...","B. ...","C. ...","D. ..."],"answer":"A","hint":"","explanation":"","ttsText":""}]}，围绕学生错题和薄弱维度生成 3 道微练。' },
            { role: 'user', content: JSON.stringify({ focusSkill: label, workspace }) }
          ],
          temperature: 0.45,
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const raw = String(data.choices?.[0]?.message?.content || '').replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
        const parsed = JSON.parse(raw);
        drills = normalizeCoachDrills(parsed.drills);
        summary = parsed.summary || '已为你生成 3 道靶向微练：';
        targetSkill = parsed.focusSkill || label;
      } else {
        throw new Error('请先配置或连接云端 AI 服务后再生成微练');
      }

      if (!drills.length) throw new Error('暂未生成有效题目，请稍后重试');
      updateSessionMessages(targetSessionId, (prev) => [...prev, {
        id: 'a-' + msgId,
        role: 'ai',
        isDrillOnly: true,
        text: summary,
        diagnosis: targetSkill ? { rootCause: `本次专项训练重点：${targetSkill}`, weakSkills: [targetSkill] } : null,
        drills,
        voiceBrief: summary,
        provider,
      }]);
    } catch (error) {
      updateSessionMessages(targetSessionId, (prev) => [...prev, {
        id: 'a-' + msgId,
        role: 'ai',
        text: error?.message || '生成专项微练失败，请重试。',
      }]);
    } finally {
      chatBusy.current = false;
      setSendingChat(false);
    }
  }

  function stopTutorSpeech() {
    tutorSpeechSeq.current += 1;
    if (tutorAudioRef.current) {
      try {
        tutorAudioRef.current.onerror = null;
        tutorAudioRef.current.onended = null;
        tutorAudioRef.current.pause();
        tutorAudioRef.current.removeAttribute('src');
        tutorAudioRef.current.load();
      } catch {}
      tutorAudioRef.current = null;
    }
    try { window.speechSynthesis?.cancel(); } catch {}
    setActiveTutorAudioKey(null);
    setTutorAudioLoadingKey(null);
  }

  async function handlePlayTutorAudio(audioKey, rawText, defaultLang = 'en-US', prebuiltDataUrl = '') {
    const cleanText = String(rawText || '').replace(/[*#`>\[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 750);
    if (!cleanText && !prebuiltDataUrl) return;
    if (activeTutorAudioKey === audioKey || tutorAudioLoadingKey === audioKey) {
      stopTutorSpeech();
      return;
    }
    stopTutorSpeech();
    const speechToken = tutorSpeechSeq.current;
    const finishPlayback = () => {
      if (tutorSpeechSeq.current === speechToken) setActiveTutorAudioKey(null);
    };

    if (prebuiltDataUrl) {
      try {
        const audio = new Audio(prebuiltDataUrl);
        tutorAudioRef.current = audio;
        setActiveTutorAudioKey(audioKey);
        audio.onended = finishPlayback;
        audio.onerror = finishPlayback;
        await audio.play();
        return;
      } catch {
        if (tutorSpeechSeq.current !== speechToken) return;
        const audio = tutorAudioRef.current;
        if (audio) {
          audio.onended = null;
          audio.onerror = null;
        }
        finishPlayback();
        if (!cleanText) { showToast('该条语音播放失败'); return; }
      }
    }

    let fallbackStarted = false;
    const speakViaBrowser = (noticeMsg = '') => {
      if (tutorSpeechSeq.current !== speechToken || fallbackStarted) return;
      fallbackStarted = true;
      if (noticeMsg && !tutorTtsNoticeShown.current) {
        tutorTtsNoticeShown.current = true;
        showToast(noticeMsg);
      }
      const hasChinese = /[\u4e00-\u9fff]{3,}/.test(cleanText);
      const targetLang = hasChinese ? 'zh-CN' : defaultLang;
      const voices = typeof window.speechSynthesis?.getVoices === 'function' ? (window.speechSynthesis.getVoices() || []) : [];

      if (voices.length === 0 && typeof window.AndroidApp?.sessionToken === 'function') {
        const token = window.AndroidApp.sessionToken();
        if (token) {
          const effAccent = hasChinese ? 'ZH' : (String(defaultLang).toLowerCase().includes('gb') ? 'UK' : 'US');
          const proxyUrl = `${location.origin}/proxy-voice?text=${encodeURIComponent(cleanText.slice(0, 320))}&accent=${effAccent}&kind=sentence&t=${encodeURIComponent(token)}`;
          try {
            const audio = new Audio(proxyUrl);
            tutorAudioRef.current = audio;
            setActiveTutorAudioKey(audioKey);
            audio.onended = finishPlayback;
            audio.onerror = () => {
              if (tutorSpeechSeq.current !== speechToken) return;
              finishPlayback();
              showToast('在线语音播放失败，请检查网络连接');
            };
            audio.play()?.catch(finishPlayback);
            return;
          } catch {}
        }
      }

      if (!window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function') {
        showToast('当前环境不支持语音合成');
        setActiveTutorAudioKey(null);
        return;
      }
      try {
        const u = new SpeechSynthesisUtterance(cleanText);
        u.lang = targetLang;
        u.rate = hasChinese ? 1.02 : 0.94;
        const bestVoice = window.pickNaturalSpeechVoice?.(u.lang, voices);
        if (bestVoice) u.voice = bestVoice;
        else if (voices.length > 0 && window.AndroidApp?.isAndroidApp?.()) {
          showToast('当前设备未安装系统语音包');
          setActiveTutorAudioKey(null);
          return;
        }
        u.onend = finishPlayback;
        u.onerror = finishPlayback;
        setActiveTutorAudioKey(audioKey);
        window.speechSynthesis.speak(u);
      } catch {
        setActiveTutorAudioKey(null);
      }
    };

    const isUsingProModel = coachEngine === 'pro' && Boolean(window.__ywdCloudStatus?.isProUnlocked);
    if (window.useCloudProxyMode?.() && window.cloudAiTts && isUsingProModel) {
      setTutorAudioLoadingKey(audioKey);
      // 代际标记：cloudAiTts 最长要等 45s，期间用户可能点了另一条回复的朗读。
      // 旧请求晚回来时不能再抢播放器、也不能再改高亮，否则界面与声音对不上。
      try {
        const res = await window.cloudAiTts(cleanText, { voice: 'Kore' });
        if (tutorSpeechSeq.current !== speechToken) return;
        setTutorAudioLoadingKey(null);
        if (res.ok && res.audioDataUrl) {
          const audio = new Audio(res.audioDataUrl);
          tutorAudioRef.current = audio;
          setActiveTutorAudioKey(audioKey);
          audio.onended = finishPlayback;
          const fallback = () => {
            audio.onended = null;
            audio.onerror = null;
            speakViaBrowser();
          };
          audio.onerror = fallback;
          if (res.cached) showToast(`Gemini 3.8 播音 · ${res.durationSec || ''}s（缓存命中 0 积分）`);
          else if (res.cost > 0) showToast(`Gemini 3.8 播音 · ${res.durationSec || ''}s（扣除 ${res.cost} 永久积分）`);
          await audio.play().catch(fallback);
          return;
        }
        speakViaBrowser(res.fallbackClientTts ? res.error : '');
        return;
      } catch {
        if (tutorSpeechSeq.current !== speechToken) return;
        setTutorAudioLoadingKey(null);
        speakViaBrowser();
        return;
      }
    }
    speakViaBrowser();
  }

  async function handleGenerateVisualAid(msgId, prompt, concept = '') {
    if (!window.useCloudProxyMode?.() || !window.cloudAiImage) {
      showToast('仅云端模式支持 AI 图解记忆卡生成');
      return { ok: false };
    }
    if (!window.__ywdCloudStatus?.isProUnlocked || coachEngine !== 'pro') {
      return { needsPro: true };
    }
    // 旧实现这里写的是 setChatMessages(...)，但该函数在迁移到 chatSessions 后就删掉了，
    // 一旦被调用必然 ReferenceError。改走会话消息更新器。
    const patchMsg = (patch) => updateSessionMessages(activeSessionId, (prev) => prev.map(
      (m) => (m.id === msgId ? { ...m, ...patch } : m)
    ));
    patchMsg({ visualImageLoading: true });
    try {
      const res = await window.cloudAiImage(prompt, { concept });
      if (res.ok && res.imageDataUrl) {
        patchMsg({ visualImageLoading: false, visualImageUrl: res.imageDataUrl });
        return { ok: true };
      } else {
        patchMsg({ visualImageLoading: false });
        if (res.code === 'PRO_REQUIRED' || res.code === 'INSUFFICIENT_PERMANENT_POINTS') {
          return { needsPro: true, error: res.error };
        }
        if (res.error) showToast(res.error);
        return { ok: false };
      }
    } catch (error) {
      patchMsg({ visualImageLoading: false });
      showToast(error?.message || '生成图解记忆卡失败');
      return { ok: false };
    }
  }

  function handleDrillComplete(drill, firstTryCorrect) {
    setDrillStats((prev) => {
      const next = {
        completed: (prev.completed || 0) + 1,
        firstTryCorrect: (prev.firstTryCorrect || 0) + (firstTryCorrect ? 1 : 0),
      };
      try { localStorage.setItem('sparkread_coach_drills_v1', JSON.stringify(next)); } catch {}
      return next;
    });
  }

  async function handleTestApi(config) {
    const apiUrl = String(config?.apiUrl || '').trim();
    const model = String(config?.model || '').trim() || 'deepseek-flash';
    if (!apiUrl) return { ok: false, message: '请填写 API URL' };
    if (!hasLlmCredentials({ ...config, apiUrl })) return { ok: false, message: '请填写 API Key' };
    try {
      resolveChatEndpoint(apiUrl);
    } catch (error) {
      return { ok: false, message: error?.message || 'API URL 无效' };
    }
    const startedAt = Date.now();
    try {
      const res = await smartLlmFetch({ ...config, apiUrl, model }, {
        model,
        messages: [{ role: 'user', content: 'Reply OK.' }],
        max_tokens: 16,
      }, { timeout: 15000 });
      if (!res.ok) {
        let detail = '';
        try {
          const raw = await res.text();
          try {
            const data = JSON.parse(raw);
            detail = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || data?.message || '';
          } catch (e) { detail = raw; }
        } catch (e) {}
        const clean = String(detail || '').replace(/\s+/g, ' ').trim().slice(0, 140);
        return { ok: false, message: `连接失败：HTTP ${res.status}${clean ? ' · ' + clean : ''}` };
      }
      let data = null;
      try { data = await res.json(); } catch (e) {}
      const reply = data?.choices?.[0]?.message?.content;
      if (typeof reply !== 'string') return { ok: false, message: '接口响应不是 OpenAI Chat Completions 格式，请检查 API URL 与模型名' };
      return { ok: true, message: `连接成功：${model} 已返回响应（${Date.now() - startedAt} ms）` };
    } catch (error) {
      if (error?.name === 'AbortError') return { ok: false, message: '连接超时：请检查网络或 API URL 是否可访问' };
      const msg = String(error?.message || '').trim();
      return { ok: false, message: `连接失败：${msg && msg !== 'Failed to fetch' ? msg : '请核对 API URL、API Key 与网络'}` };
    }
  }

  const vocabMap = React.useMemo(() =>
    Object.fromEntries(vocabList.map((item) => [item.word.toLowerCase(), item])), [vocabList]);

  /* 正文标记只反映「用户在阅读里亲手标过的词」。
     词本广场导入的四六级 / 考研 / 专四词表只进入复习队列，不再把真题正文刷成满屏标记。
     —— 与书架 readerHighlightMap 使用同一条判定：必须命中「拾词手札」这本个人本。 */
  const markedVocabMap = React.useMemo(() => {
    const Wb = window.WordbookEngine;
    const out = Object.create(null);
    for (const item of vocabList) {
      if (!item?.word) continue;
      const inPersonal = Wb ? Wb.matchEntryInDeck(item, Wb.READING_WORDBOOK_ID || 'reading-notes') : Boolean(item.wordbooks?.includes?.('reading-notes'));
      if (!inPersonal) continue;
      out[item.word.toLowerCase()] = item;
    }
    return out;
  }, [vocabList]);

  const PackHubPage = window.ExamPackHubView;
  const MistakeBookPage = window.MistakeBookView;
  const PaperLibrary = window.PreviewPaperCabinet || PaperSelectorView;
  const isBeta = Boolean(window.isBetaEdition?.());
  const isHubLocked = Boolean(window.YWD_BUILD?.lockHub);
  const ImportLayer = isStudyRoom ? 'dialog' : 'div';
  const headerMeta = {
    library: {
      title: isStudyRoom ? '真题库' : isBeta ? '英味达 · 内测真题库' : '英味达 · 真题库',
      subtitle: isStudyRoom ? '' : isBeta
        ? `内测体验版（剩余 ${window.getBetaDaysLeft ? window.getBetaDaysLeft() : 14} 天）· 四级 / 六级 / 考研各 3 套精选全真题（含 6 套逐句精听）· 新人赠 100 积分 + 每日 30 免费积分`
        : `已收录 ${allReadingPapers.length} 套阅读/完形 + ${allListeningPapers.length} 套精听真题（支持开源与商业 Manifest 接口扩展）`
    },
    mistakes: {
      title: '错题本',
      subtitle: `共收录 ${memories.length} 条错因笔记 · 支持原文定位、原声重听与一键 AI 复盘`
    },
    hub: {
      title: isHubLocked ? '英味达 · 题库说明' : '题库市场',
      subtitle: isHubLocked
        ? '已内置四级 / 六级 / 考研精选全真题'
        : '四六级 · 考研 · 专四专八 · 雅思 · 托福 · 高考 · 自动清洗按需下载'
    },
    practice: {
      title: activeSection.label,
      subtitle: `${activePaper.year} · ${activePaper.title.split('·').pop().trim()} · ${activeSection.topic || activeSection.range || (window.ReadingTextHygiene ? window.ReadingTextHygiene.cleanTitle(activeSection.title, activeSection) : activeSection.title)}`
    },
    ai: { title: 'AI 成长伙伴', subtitle: '按需挂载共读 / 认知探索 / 心理疗愈 / 真题循证技能' },
    plan: { title: '成长计划', subtitle: '统筹每日背词、原版阅读、真题建议与 AI 共建目标' },
    books: {
      title: '书架',
      subtitle: '原版精读与 AI 定制读物 · 点词收入拾词手札'
    },
    vocab: { title: '生词本' },
    credits: { title: 'AI 积分中心', subtitle: '余额、兑换与积分包' },
    settings: {
      title: isBeta && !isStudyRoom ? 'AI 积分中心 & 设置' : '设置',
      subtitle: isStudyRoom ? '6 组设置 · 改动即时保存' : isBeta
        ? 'AI 积分余额、早鸟积分兑换与离线 5,248 词库配置'
        : 'SentiaRead 离线词库（5,248 词）与自定义 AI 接口设置'
    }
  }[activeTab] || { title: '英味达', subtitle: '' };

  if (window.isBetaExpired?.()) {
    return (
      <div
        data-testid="beta-expired-gate"
        style={{
          minHeight: '100%', width: '100%', background: 'var(--bg)', color: 'var(--text)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
        }}
      >
        <div style={{
          maxWidth: '420px', width: '100%', padding: '28px 24px', borderRadius: '20px',
          background: 'var(--surface)', border: '1px solid var(--line)',
          display: 'flex', flexDirection: 'column', gap: '14px', textAlign: 'center'
        }}>
          <div style={{ fontSize: '18px', fontWeight: 700 }}>英味达内测体验期已结束</div>
          <div style={{ fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.7 }}>
            生词本（{vocabList.length} 词）、错题笔记（{memories.length} 条）与手写标注仍保存在本机。
          </div>
          <div style={{
            padding: '12px 14px', borderRadius: '12px', background: 'var(--soft)',
            fontSize: '12.5px', color: 'var(--text)', lineHeight: 1.6
          }}>
            请联系内测群获取新版「英味达内测」安装包，覆盖安装后即可继续学习。
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <audio
        ref={audioRef}
        src={sourceUrl}
        preload={activeTab === 'practice' ? 'metadata' : 'none'}
        onLoadedMetadata={applyAudioMetadata}
        onTimeUpdate={onMainTimeUpdate}
        onPlaying={() => {
          if (activeTabRef.current !== 'practice') { pauseAudio(); return; }
          setIsPlaying(true);
          setHasStartedExamAudio(true);
        }}
        onPause={(event) => {
          setIsPlaying(false);
          const media = event.currentTarget;
          if (media.readyState >= 1 && sourceUrl && media.currentSrc === new URL(sourceUrl, location.href).href) storeAudioPosition(media.currentTime);
        }}
        onEnded={(event) => {
          audioEffectRef.current.intent = false;
          setIsPlaying(false);
          storeAudioPosition(event.currentTarget.currentTime);
        }}
        onError={handleSourceError}
      />
      <audio ref={clipAudioRef} preload="metadata"
        onLoadedMetadata={(event) => startRequestedClip(event.currentTarget)}
        onPlaying={() => setClipPlaying(true)}
        onPause={() => setClipPlaying(false)}
        onEnded={stopClipAudio}
        onError={onClipError}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          const t = audio.currentTime;
          if (t < lastClipPaintRef.current || t - lastClipPaintRef.current >= 0.3) {
            lastClipPaintRef.current = t;
            setClipTime(t);
          }
          if (clipRequestRef.current && t >= clipRequestRef.current.end) stopClipAudio();
        }}
      />

      <AndroidShell
        isNativeApp={isNativeApp}
        deviceMode={deviceMode}
        setDeviceMode={setDeviceMode}
        theme={theme}
        setTheme={setThemeMode}
        themeMode={themeMode}
        setThemeMode={setThemeMode}
        activeTab={activeTab}
        setActiveTab={changeTab}
        activeDomain={activeDomain}
        unresolvedCount={unresolvedWrongIds.length}
        reviewCount={reviewCount}
        vocabCount={vocabList.length}
        pageTitle={headerMeta.title}
        pageSubtitle={headerMeta.subtitle}
        showMasthead={false}
        hideChrome={activeTab === 'books' && readerFullscreen}
        headerActions={
          activeTab === 'hub' ? (
            <button type="button" className="btn-soft" style={{ minHeight: 36 }} onClick={() => changeTab('library')}>
              返回真题库
            </button>
          ) : null
        }
        toastMsg={toastMsg}
        overlaySheet={
          <QuickLookupSheet
            lookupState={lookupState}
            vocabList={vocabList}
            accent={accent}
            setAccent={setAccent}
            apiConfig={apiConfig}
            dictData={dictData}
            wordCardStyle={wordCardStyle}
            onClose={() => setLookupState(null)}
            onSaveVocab={handleSaveVocab}
            onRemoveVocab={handleRemoveVocab}
          />
        }
      >
        {activeTab === 'library' && (
          <PaperLibrary
            answers={answers}
            audioPositions={audioPositions}
            libraryState={libraryState}
            papers={allListeningPapers}
            readingPapers={allReadingPapers}
            activePaperId={activePaperId}
            activeSectionId={activeSectionId}
            submittedSections={submittedSections}
            memories={memories}
            deviceMode={deviceMode}
            onSelectSection={handleSelectSection}
            onOpenPackHub={() => changeTab('hub')}
            importJobs={importJobs}
            answerJobs={answerJobs}
            onImportPaper={openPaperUpload}
            onSupplement={openPaperUpload}
            onFillMissingAnswers={fillMissingAnswers}
            onRemoveCustomPack={async (pid) => {
              if (window.SparkReadExamAPI) {
                try {
                  if (importJobs.some((job) => job.id === pid)) {
                    await window.PdfImportJobs.remove(pid);
                    await refreshImportJobs();
                  }
                  await window.SparkReadExamAPI.removePack(pid);
                  showToast('已从真题库移除该扩展包');
                } catch (error) { showToast(error.message); }
              }
            }}
          />
        )}

        {activeTab === 'hub' && isHubLocked && (
          <div className="scroller">
            <div className="settings-content">
              <section className="coach-card" data-testid="beta-hub-locked">
                <h2>内测体验版示范题库</h2>
                <p>当前为英味达内测体验版，已内置 1 套四级示范卷（含离线精听原声 + 完整阅读）与 1 套考研英语一示范卷。</p>
                <p className="coach-meta">完整历年真题库（考研 / 四级 / 六级）与离线音频包将在正式版解锁，敬请期待。</p>
                <div className="coach-actions">
                  <button type="button" className="btn-ink" onClick={() => changeTab('library')}>返回真题库</button>
                  <button type="button" className="btn-warm" onClick={() => openPaperUpload()}>上传试卷</button>
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'hub' && !isHubLocked && PackHubPage && (
          <PackHubPage
            deviceMode={deviceMode}
            installedPacks={installedPacks}
            onEnterPaper={handleSelectSection}
            onBackLibrary={() => changeTab('library')}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'practice' && activeDomain === 'reading' && (
          <ReadingWorkspace
            key={practiceKey}
            paper={activePaper}
            section={shownReadingSection}
            theme={theme}
            isCompact={deviceMode === 'phone'}
            answers={activeAnswers}
            submitted={submitted}
            onToggleMastered={toggleMastered}
            onAskQuestion={(q) => {
              changeTab('ai');
              handleSendChat('请讲解这道题 Q' + q.number, coachMistake(activePaper, activeSection, activeDomain, q, activeAnswers[q.id], Date.now()));
            }}
            errorMemories={memories.filter((m) => m.paperId === activePaper.id && m.sectionId === activeSection.id && (m.revision || '') === coachRevision(activePaper, activeSection) && (m.language || 'en') === 'en')}
            requireReasons={requireReasons}
            canvasSettings={canvasSettings}
            onNextSection={onNextSection}
            savedReasonIds={activeSavedReasons}
            reasonDrafts={activeDrafts}
            onUpdateDraft={(id, text) => setReasonDrafts((prev) => ({ ...prev, [outcomeKey(id)]: { text } }))}
            vocabMap={markedVocabMap}
            dictData={dictData}
            apiConfig={apiConfig}
            penConfig={penConfig}
            sectionMarks={readingMarks[marksKey] || EMPTY_PRACTICE_MAP}
            onUpdateSectionMarks={updateActiveMarks}
            focusTarget={focusReadingTarget}
            onClearFocusTarget={() => setFocusReadingTarget(null)}
            onSelectAnswer={handleSelectAnswer}
            onSubmitSection={handleSubmitExam}
            onFillMissingAnswers={fillActivePaperAnswers}
            answerProgress={answerJobs[activePaper.id]}
            onResetSection={handleResetAttempt}
            onSaveErrorReason={(q, chosen, reason) => saveQuestionReason(q, reason)}
            onWordTap={handleWordTap}
            onNavigateTab={changeTab}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'practice' && activeDomain === 'listening' && (
          <PracticeWorkspace
            focusQuestionNumber={focusReadingTarget?.questionNumber}
            onClearFocusTarget={() => setFocusReadingTarget(null)}
            errorMemories={memories.filter((m) => m.paperId === activePaper.id && m.sectionId === activeSection.id
              && (m.revision || '') === coachRevision(activePaper, activeSection) && (m.language || 'en') === 'en')}
            key={activeSecKey}
            section={activeSection}
            theme={theme}
            deviceMode={deviceMode}
            stage={stage}
            setStage={setStage}
            canShowTranscript={canShowTranscript}
            requireReasons={requireReasons}
            yolo={yolo}
            canvasSettings={canvasSettings}
            onNextSection={onNextSection}
            onRevealTranscript={() => { if (!submitted) markTranscriptExposure(); }}
            answers={activeAnswers}
            onSelectAnswer={handleSelectAnswer}
            submitted={submitted}
            onSubmitExam={handleSubmitExam}
            onSupplement={activePaper.sourceId === 'pdf_import' ? () => openPaperUpload(activePaper) : undefined}
            onFillMissingAnswers={fillActivePaperAnswers}
            answerProgress={answerJobs[activePaper.id]}
            reasonDrafts={activeDrafts}
            onUpdateDraft={(qId, val) => setReasonDrafts((prev) => ({ ...prev, [outcomeKey(qId)]: val }))}
            onSaveQuestionReason={(q, text) => saveQuestionReason(q, text !== undefined ? text : activeDrafts[q.id]?.text)}
            savedReasonIds={activeSavedReasons}
            unresolvedWrongIds={unresolvedWrongIds}
            isGateCleared={isGateCleared}
            hasStartedExamAudio={hasStartedExamAudio}
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={duration}
            playbackRate={playbackRate}
            loopSentenceId={loopSentenceId}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onSkipBy={handleSkipBy}
            onChangeRate={setPlaybackRate}
            onToggleLoopCurrent={handleToggleLoopCurrent}
            onSeekToSentence={handleSeekToSentence}
            showZhSubtitles={showZhSubtitles}
            setShowZhSubtitles={setShowZhSubtitles}
            vocabMap={markedVocabMap}
            dictData={dictData}
            apiConfig={apiConfig}
            penConfig={penConfig}
            sectionMarks={readingMarks[marksKey] || EMPTY_PRACTICE_MAP}
            onUpdateSectionMarks={updateActiveMarks}
            onWordTap={handleWordTap}
            onNavigateTab={changeTab}
            onGoAICoach={() => changeTab('ai')}
            onResetAttempt={handleResetAttempt}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'mistakes' && MistakeBookPage && (
          <MistakeBookPage
            correctedNotes={correctedNotes}
            reviewInfo={reviewInfo}
            onOpenQuestion={openReviewQuestion}
            deviceMode={deviceMode}
            memories={memories}
            activeClipKey={activeClipKey}
            clipPlaying={clipPlaying}
            onAskAI={(m) => {
              changeTab('ai');
              handleSendChat('帮我复盘这道错题 Q' + m.qNumber, m);
            }}
            onPlayClip={handlePlayClip}
            onJumpToReading={handleJumpToReadingFromCard}
            onRemoveMemory={toggleMastered}
            onGoLibrary={() => changeTab('library')}
          />
        )}

        {activeTab === 'ai' && (
          <AICoachView
            sending={sendingChat}
            chatMessages={chatMessages}
            onSendChat={handleSendChat}
            activeClipKey={activeClipKey}
            clipPlaying={clipPlaying}
            clipTime={clipTime}
            onPlayClip={handlePlayClip}
            onJumpToTranscript={handleJumpToTranscriptFromClip}
            onJumpToReading={handleJumpToReadingFromCard}
            onOpenPointsCenter={() => changeTab(isStudyRoom ? 'credits' : 'settings')}
            profile={coachProfile}
            practiceSummary={coachPracticeSummary}
            readingSnapshot={readingSnapshot}
            vocabList={vocabList}
            pinnedSkill={pinnedSkill}
            onSelectPinnedSkill={setPinnedSkill}
            onOpenPlan={() => changeTab('plan')}
            onRequestDrills={handleRequestDrills}
            onPlayTutorAudio={handlePlayTutorAudio}
            onGenerateVisualAid={handleGenerateVisualAid}
            onDrillComplete={handleDrillComplete}
            activeTutorAudioKey={activeTutorAudioKey}
            tutorAudioLoadingKey={tutorAudioLoadingKey}
            coachEngine={coachEngine}
            onSelectCoachEngine={handleSelectCoachEngine}
            sessions={chatSessions}
            activeSession={activeSession}
            onSelectSession={handleSelectSession}
            onNewSession={handleNewSession}
            onDeleteSession={handleDeleteSession}
            onRetryMessage={handleRetryChat}
          />
        )}

        {activeTab === 'plan' && (
          <CoachPracticePlan
            profile={coachProfile}
            practicePlan={coachPlan}
            vocabSummary={{
              activeBookName: window.WordbookEngine?.READING_WORDBOOK_NAME || '拾词手札',
              totalCount: vocabList.length,
              todayCount: vocabReviewLog.filter((r) => window.SrsEngine && window.SrsEngine.dayKey(r.t) === window.SrsEngine.dayKey(Date.now())).length,
              streakDays: window.SrsEngine ? window.SrsEngine.streak(vocabReviewLog, Date.now()) : 0,
            }}
            bookSnapshot={readingSnapshot}
            customGrowthPlan={customGrowthPlan}
            onTogglePlanItem={toggleGrowthPlanItem}
            onAddPlanItem={addGrowthPlanItem}
            onDeletePlanItem={deleteGrowthPlanItem}
            onOpenPractice={openCoachPractice}
            onPlayClip={handlePlayClip}
            onGoVocab={() => changeTab('vocab')}
            onGoBooks={() => changeTab('books')}
            onOpenAiArticleStudio={() => setAiArticleModalWords([])}
            onAskAiPlan={() => {
              setPinnedSkill('growth-architect');
              changeTab('ai');
              handleSendChat(
                '请结合我书架里的读物进度、生词本现状和真题记录，为我制定一份今日与本周切实可执行的成长行动计划，并同步写入成长计划页。',
                null,
                { pinnedSkill: 'growth-architect' }
              );
            }}
          />
        )}

        {activeTab === 'books' && window.BookshelfView && (
          <window.BookshelfView
            deviceMode={deviceMode}
            theme={theme}
            dictData={dictData}
            vocabMap={vocabMap}
            vocabList={vocabList}
            accent={accent}
            apiConfig={apiConfig}
            penConfig={penConfig}
            setPenConfig={setPenConfig}
            canvasEnabled={canvasEnabled}
            readingMarks={readingMarks}
            onUpdateBookMarks={(bookId, updater) => {
              if (!bookId) return;
              const key = `book:${bookId}`;
              setReadingMarks((prev) => {
                const cur = prev[key] || {};
                const nextMarks = typeof updater === 'function' ? updater(cur) : (updater || {});
                if (!nextMarks || !Object.keys(nextMarks).length) {
                  if (!(key in prev)) return prev;
                  const next = { ...prev };
                  delete next[key];
                  return next;
                }
                return { ...prev, [key]: nextMarks };
              });
            }}
            canvasNotes={canvasNotes}
            canvasZooms={canvasZooms}
            setCanvasZooms={setCanvasZooms}
            onUpdateBookStrokes={(bookId, surface, updater) => {
              if (!bookId) return;
              const key = `book:${bookId}`;
              setCanvasNotes((prev) => {
                const bookNotes = prev[key] || {};
                const nextList = typeof updater === 'function' ? updater(bookNotes[surface] || []) : (updater || []);
                const nextBookNotes = { ...bookNotes };
                if (Array.isArray(nextList) && nextList.length) nextBookNotes[surface] = nextList;
                else delete nextBookNotes[surface];
                if (!Object.keys(nextBookNotes).length) {
                  if (!(key in prev)) return prev;
                  const next = { ...prev };
                  delete next[key];
                  return next;
                }
                return { ...prev, [key]: nextBookNotes };
              });
            }}
            onClearBookAnnotations={(bookId) => {
              if (!bookId) return;
              const key = `book:${bookId}`;
              setReadingMarks((prev) => {
                if (!(key in prev)) return prev;
                const next = { ...prev };
                delete next[key];
                return next;
              });
              setCanvasNotes((prev) => {
                if (!(key in prev)) return prev;
                const next = { ...prev };
                delete next[key];
                return next;
              });
              // 有批注的书在净化时会被跳过结构清理（保住批注坐标）。批注清空后，
              // 这本书理应能重新走一遍完整净化；把版本号抹掉，下次打开/启动即会补做。
              const DB = window.SparkReadBookDB;
              if (DB?.getBook && DB?.putBook) {
                (async () => {
                  try {
                    const book = await DB.getBook(bookId);
                    if (book && book.coordinatesPreserved) {
                      const { coordinatesPreserved, ...rest } = book;
                      await DB.putBook({ ...rest, hygieneVersion: 0 });
                    }
                  } catch (err) {}
                })();
              }
            }}
            onLookup={handleWordTap}
            onReadingChange={setReaderFullscreen}
            autoOpenBookId={autoOpenBookId}
            onAutoOpenedBook={() => setAutoOpenBookId('')}
            onOpenAiArticleStudio={(words) => setAiArticleModalWords(Array.isArray(words) ? words : [])}
            onDiscussBookWithAI={(book) => {
              setReaderFullscreen(false);
              setPinnedSkill('reading-seminar');
              changeTab('ai');
              handleSendChat(
                `我想和你一起共读探讨我书架上的《${book?.title || '这篇文章'}》${book?.chapters?.[0]?.title ? `（当前读到 ${book.chapters[0].title}）` : ''}，请结合我读到的内容和我的生词聊聊你的看法。`,
                null,
                { pinnedSkill: 'reading-seminar' }
              );
            }}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'vocab' && (
          <VocabularyHub
            vocabList={vocabList}
            vocabReviewLog={vocabReviewLog}
            vocabPrefs={vocabPrefs}
            setVocabPrefs={setVocabPrefs}
            dictData={dictData}
            wideColumns={vocabularyColumns}
            accent={accent}
            setAccent={setAccent}
            apiConfig={apiConfig}
            installedWordbooks={installedWordbooks}
            activeDeckId={activeDeckId}
            setActiveDeckId={setActiveDeckId}
            wordbookCatalog={wordbookCatalog}
            importingWordbookId={importingWordbookId}
            onImportWordbook={handleImportWordbook}
            onRemoveWordbook={handleRemoveWordbook}
            onOpenAiArticleStudio={(words) => setAiArticleModalWords(Array.isArray(words) ? words : [])}
            onWordTap={handleWordTap}
            onGrade={handleGradeWord}
            onUndoGrade={handleUndoGrade}
            onUpdateEntry={handleUpdateVocab}
            onRemoveMany={handleRemoveVocabMany}
            onAddEntries={handleAddVocabEntries}
            onSetMastery={handleSetMastery}
            onShowToast={showToast}
          />
        )}

        {(activeTab === 'settings' || activeTab === 'credits') && (
          <SettingsView
            section={isStudyRoom ? activeTab : undefined}
            theme={theme}
            themeMode={themeMode}
            setThemeMode={setThemeMode}
            vocabPrefs={vocabPrefs}
            setVocabPrefs={setVocabPrefs}
            coachEngine={coachEngine}
            onSelectCoachEngine={handleSelectCoachEngine}
            onOpenCredits={() => changeTab('credits')}
            onOpenVocabulary={() => changeTab('vocab')}
            vocabularyColumns={vocabularyColumns}
            setVocabularyColumns={setVocabularyColumns}
            wordCardStyle={wordCardStyle}
            setWordCardStyle={setWordCardStyle}
            onPreviewWordCard={(styleId) => {
              if (WORD_CARD_STYLE_IDS.includes(styleId)) setWordCardStyle(styleId);
              const sampleWord = 'ephemeral';
              const sampleSentence = 'Morning mist over the harbor is always ephemeral, yet its quiet glow lingers in memory.';
              const offline = lookupOfflineDict(sampleWord, dictData) || {
                word: 'ephemeral',
                phonetic: '/ɪˈfemərəl/',
                pos: 'adj.',
                meaning: 'adj. 短暂的，朝生暮死的；瞬息即逝的',
                examples: [{ en: 'Fashion is by nature ephemeral.', zh: '时尚本质上是转瞬即逝的。' }],
              };
              setLookupState({ wordText: sampleWord, sentence: sampleSentence, offline, source: { label: '单词卡样式预览' } });
            }}
            apiConfig={apiConfig}
            setApiConfig={setApiConfig}
            penConfig={penConfig}
            setPenConfig={setPenConfig}
            onTestApi={handleTestApi}
            allowEarlyTranscript={allowEarlyTranscript}
            setAllowEarlyTranscript={setAllowEarlyTranscript}
            yolo={yolo}
            setYolo={setYolo}
            canvasEnabled={canvasEnabled}
            setCanvasEnabled={setCanvasEnabled}
            requireReasons={strictReasons}
            setRequireReasons={setRequireReasons}
          />
        )}

        {importOpen && window.PdfImportView && (
          <ImportLayer className="paper-import-layer" aria-label={isStudyRoom ? '上传试卷材料' : undefined}
            ref={isStudyRoom ? (el) => { if (el && !el.open) el.showModal(); } : undefined}
            onCancel={isStudyRoom ? () => setImportOpen(null) : undefined}
            onClick={isStudyRoom ? (event) => { if (event.target === event.currentTarget) setImportOpen(null); } : undefined}
            style={isStudyRoom ? undefined : {
            position: 'absolute', inset: 0, zIndex: 60, background: 'var(--bg)',
            display: 'grid', placeItems: 'center', padding: '16px', overflowY: 'auto',
            }}>
            <window.PdfImportView
              target={importOpen}
              apiConfig={apiConfig}
              onClose={() => setImportOpen(null)}
              onChange={refreshImportJobs}
              onShowToast={showToast}
              onOpenPaper={(id, sectionId) => {
                setImportOpen(null);
                handleSelectSection(id, sectionId);
              }}
            />
          </ImportLayer>
        )}
      </AndroidShell>
      {window.AiArticleStudioModal && (
        <window.AiArticleStudioModal
          open={aiArticleModalWords !== null}
          onClose={() => setAiArticleModalWords(null)}
          vocabList={vocabList}
          dictData={dictData}
          initialWords={Array.isArray(aiArticleModalWords) ? aiArticleModalWords : []}
          activeDeckId={activeDeckId}
          apiConfig={apiConfig}
          onArticleCreated={(bookObj) => {
            setAiArticleModalWords(null);
            refreshReadingSnapshot();
            if (bookObj?.id) {
              setAutoOpenBookId(bookObj.id);
              changeTab('books');
            }
          }}
          onShowToast={showToast}
        />
      )}
    </>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
