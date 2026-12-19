/* 预览版真题卷柜，与 App 共用题库和练习入口。 */
(() => {
  if (!document.documentElement.hasAttribute('data-ywd-preview')) return;

  const { useState, useRef, useCallback, useEffect } = React;
  const EMPTY_LIST = Object.freeze([]);

  const YWD_FOLDER_KEY = 'ywd-folders-v1';
  const YWD_DEFAULT_FOLDERS = [
    { id: 'f-cet4', name: '四级真题', tone: '#C9A96A' },
    { id: 'f-cet6', name: '六级真题', tone: '#9DB8A8' },
    { id: 'f-kaoyan', name: '考研冲刺', tone: '#C98F6A' },
    { id: 'f-tem', name: '专业英语', tone: '#9C8FB8' },
    { id: 'f-ielts', name: '雅思阅读', tone: '#7FA6B8' },
    { id: 'f-toefl', name: '托福精读', tone: '#B88F7F' },
    { id: 'f-gaokao', name: '高考真题', tone: '#A8B4C9' },
    { id: 'f-import', name: '用户导入', tone: '#B0A48F' }
  ];
  function ywdReadFolders() {
    try {
      const raw = (typeof localStorage !== 'undefined' && localStorage.getItem(YWD_FOLDER_KEY)) || null;
      const data = raw ? JSON.parse(raw) : null;
      if (!data || !Array.isArray(data.folders) || !data.folders.length) return null;
      const existingIds = new Set(data.folders.map((f) => f && f.id).filter(Boolean));
      const missingNew = YWD_DEFAULT_FOLDERS.filter((def) => !existingIds.has(def.id));
      let merged = data.folders;
      if (missingNew.length) {
        const importIdx = merged.findIndex((f) => f && f.id === 'f-import');
        if (importIdx >= 0) {
          merged = [...merged.slice(0, importIdx), ...missingNew, ...merged.slice(importIdx)];
        } else {
          merged = [...merged, ...missingNew];
        }
      }
      return { folders: merged, map: data.map || {} };
    } catch (e) { return null; }
  }
  function ywdWriteFolders(data) {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(YWD_FOLDER_KEY, JSON.stringify(data)); } catch (e) {}
  }
  function ywdDefaultFolderFor(group) {
    if (group === 'cet4') return 'f-cet4';
    if (group === 'cet6') return 'f-cet6';
    if (group === 'kaoyan') return 'f-kaoyan';
    if (group === 'tem') return 'f-tem';
    if (group === 'ielts') return 'f-ielts';
    if (group === 'toefl') return 'f-toefl';
    if (group === 'gaokao') return 'f-gaokao';
    return 'f-import';
  }
  const YWD_FOLDER_TONES = ['#C9A96A', '#9DB8A8', '#C98F6A', '#A8B4C9', '#B4A8C9', '#A8C0C9'];

  function describePaperSections(paperId, listeningPaper, readingPaper, listening, reading, submittedSections, progress) {
    const describe = (sections, paper) => sections.map((section) => {
      const key = paper ? coachSectionKey(paper, section) : `${paperId}::${section.id}`;
      const selections = Object.fromEntries(section.questions.map((q) =>
        [q.id, progress.answers[coachSelectionKey(paper, section, q.id, 'en')]]));
      const answered = section.questions.filter((q) => selections[q.id]).length;
      const next = section.questions.find((q) => !selections[q.id]);
      const played = progress.audioPositions[key] > (section.clipStart || 0);
      return { section, done: Boolean(submittedSections[key]), answered, selections, next, played, revision: coachRevision(paper, section) };
    });
    const listeningEntries = describe(listening, listeningPaper);
    const readingEntries = describe(reading, readingPaper);
    return {
      listeningEntries,
      readingEntries,
      allSections: [...listening, ...reading],
      doneCount: [...listeningEntries, ...readingEntries].filter((entry) => entry.done).length,
      listeningQuestionCount: listening.reduce((sum, section) => sum + (section.questions?.length || 0), 0),
      readingQuestionCount: reading.reduce((sum, section) => sum + (section.questions?.length || 0), 0)
    };
  }

  function inferExamMeta(obj) {
    const title = obj?.title || '';
    const t = obj?.examType || (/专八|tem8/i.test(title) ? 'tem8'
      : /专四|tem4/i.test(title) ? 'tem4'
        : /雅思|ielts/i.test(title) ? 'ielts'
          : /托福|toefl|tpo/i.test(title) ? 'toefl'
            : /高考|全国[ⅠⅡⅢ甲乙]卷|普通高等学校招生|新高考/.test(title) ? 'gaokao'
              : /考研|英语一|英语二|ky/.test(title) ? (/二/.test(title) ? 'kaoyan2' : 'kaoyan1')
                : (/四级|cet4/i.test(title) ? 'cet4' : 'cet6'));
    const labelMap = {
      cet4: '英语四级 CET-4', cet6: '英语六级 CET-6',
      kaoyan1: '考研英语一', kaoyan2: '考研英语二',
      tem4: '专业四级 TEM-4', tem8: '专业八级 TEM-8',
      ielts: '雅思 IELTS', toefl: '托福 TOEFL', gaokao: '高考英语'
    };
    const label = obj?.examLabel || labelMap[t] || '英语六级 CET-6';
    const group = (t === 'kaoyan1' || t === 'kaoyan2') ? 'kaoyan' : ((t === 'tem4' || t === 'tem8') ? 'tem' : t);
    return { examType: t, examLabel: label, examGroup: group };
  }

  function buildPaperCatalog(papers, rList, submittedSections, progress) {
    const listeningById = new Map(papers.map((paper) => [paper.id, paper]));

    // Merge custom downloaded papers (Kaoyan / CET-4 / custom CET-6) + built-in 18 CET-6 papers
    const mergedPapers = [];
    const seenIds = new Set();
    rList.forEach((rp) => {
      seenIds.add(rp.id);
      const lp = listeningById.get(rp.id);
      const listeningSecs = lp ? lp.sections : [];
      const readingSecs = rp.sections || [];
      const meta = inferExamMeta(rp);
      mergedPapers.push({
        id: rp.id,
        year: String(rp.year || ''),
        title: lp && !rp.isCloudOverride ? lp.title : rp.title,
        isCustomPack: Boolean(rp.isCustomPack || lp?.isCustomPack),
        sourceId: rp.sourceId || lp?.sourceId,
        isCloudOverride: Boolean(rp.isCloudOverride || lp?.isCloudOverride),
        ...meta,
        listeningSections: listeningSecs,
        readingSections: readingSecs,
        ...describePaperSections(rp.id, lp, rp, listeningSecs, readingSecs, submittedSections, progress),
      });
    });
    papers.forEach((lp) => {
      if (!seenIds.has(lp.id)) {
        const meta = inferExamMeta(lp);
        mergedPapers.push({
          id: lp.id,
          year: String(lp.year || ''),
          title: lp.title,
          isCustomPack: Boolean(lp.isCustomPack),
          sourceId: lp.sourceId,
          isCloudOverride: Boolean(lp.isCloudOverride),
          ...meta,
          listeningSections: lp.sections,
          readingSections: [],
          ...describePaperSections(lp.id, lp, null, lp.sections, [], submittedSections, progress),
        });
      }
    });

    // 统一合并并按考期年月倒序排列，保证跨年份批量入库后真题列表严格呈 2026 → 2015 顺序
    const yearSortVal = (p) => {
      const m = /^(\d{4})(?:[.-](\d{1,2}))?/.exec(String(p.year || ''));
      if (!m) return 0;
      return Number(m[1]) * 100 + Number(m[2] || 0);
    };
    const editionVal = (p) => {
      const m = /第\s*(\d+)\s*套/.exec(p.title || '');
      if (m) return Number(m[1]);
      const cn = /卷\s*([一二三四五六七八九十]+)/.exec(p.title || '');
      if (!cn) return 0;
      const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
      return map[cn[1]] || 0;
    };
    // 排序：先按考种（四级 → 六级 → 考研 → 高考 → 其它），同考种内按考期倒序、套次正序。
    // 同一考种的卷一/第1套于是严格相邻，扫读时不会在四级与六级之间来回跳。
    const groupRank = { cet4: 0, cet6: 1, kaoyan: 2, tem: 3, ielts: 4, toefl: 5, gaokao: 6 };
    return mergedPapers.sort((a, b) => (
      (groupRank[a.examGroup] ?? 9) - (groupRank[b.examGroup] ?? 9)
      || (yearSortVal(b) - yearSortVal(a))
      || (editionVal(a) - editionVal(b))
    ));
  }

  function PaperSectionButton({ paperId, entry, isReading, activeSectionId, onSelectSection }) {
    const { section: sec, done } = entry;
    const active = sec.id === activeSectionId;
    // 旧题包里可能存着带 Directions 的标题，列表页也走同一套净化
    const secTitle = window.ReadingTextHygiene ? window.ReadingTextHygiene.cleanTitle(sec.title, sec) : sec.title;
    return (
      <button
        type="button"
        onClick={() => onSelectSection(paperId, sec.id)}
        className={`sec-row${active ? ' is-active' : ''}${done ? ' is-done' : ''}`}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: '14px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span>{sec.label}</span>
            {!done && entry.answered > 0 && <span className="progress-count">已答 {entry.answered}/{sec.questions.length}</span>}
            {done && (
              <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--ok)', background: 'var(--ok-bg)', padding: '1px 7px', borderRadius: '999px' }}>
                已判卷
              </span>
            )}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {isReading ? `${sec.range} · ${secTitle}` : (sec.durationSec > 0 ? `${sec.topic} · ${formatTimeSec(sec.durationSec)}` : sec.topic)}
          </div>
        </div>
        {active && <span className="section-current">当前</span>}
        <IconChevronRight size={16} />
      </button>
    );
  }

  const PaperCabinetCard = React.memo(function PaperCabinetCard({
    paper,
    folder,
    job,
    answerProgress,
    isCurrent,
    activeSectionId,
    isExpanded,
    fullRow,
    deviceMode,
    onToggle,
    onMovePaper,
    onSelectSection,
    onFillMissingAnswers,
    onSupplement,
    onRemoveClick,
    removeArmedId
  }) {
    const panelId = React.useId();
    const isPdf = paper.sourceId === 'pdf_import';
    const totalSecs = paper.allSections.length;
    const canFillAnswers = isPdf && paper.allSections.some((section) =>
      window.pdfImportCanAnswer?.(section) && section.questions.some((question) => !question.answer));
    const importing = job?.state === 'processing';
    const importStatus = answerProgress || job?.message?.replace(/^已导入 \d+ 题(?: · |$)/, '');
    const canRemove = isExpanded && paper.isCustomPack && onRemoveClick;
    const { listeningQuestionCount, readingQuestionCount, doneCount } = paper;
    const progress = [...paper.readingEntries, ...paper.listeningEntries]
      .find((entry) => !entry.done && entry.answered);
    const listeningPartMeta = listeningQuestionCount > 0
      ? `听力 ${listeningQuestionCount} 题`
      : `精听 ${paper.listeningSections.length} 节`;
    const summaryMeta = paper.listeningSections.length > 0
      ? `${listeningPartMeta}${readingQuestionCount ? ` · 阅读 ${readingQuestionCount} 题` : ''} · ${totalSecs} 节`
      : `阅读／完形 ${readingQuestionCount} 题 · ${totalSecs} 节`;
    const coverName = { cet4: '4', cet6: '6', kaoyan1: '研一', kaoyan2: '研二', tem4: '专四', tem8: '专八', ielts: 'IELTS', toefl: 'TOEFL', gaokao: '高考' }[paper.examType];
    const progressText = progress ? `已答 ${progress.answered}/${progress.section.questions.length}`
      : doneCount ? `完成 ${doneCount}/${totalSecs} 节` : '';
    return (
      <div
        data-testid={`paper-card-${paper.id}`}
        className={`paper-card${isCurrent ? ' current' : ''}${fullRow ? ' full-row' : ''}`}
      >
        <button
          type="button"
          data-testid={`paper-toggle-${paper.id}`}
          className="paper-card-toggle"
          aria-expanded={isExpanded}
          aria-controls={isExpanded ? panelId : undefined}
          onClick={() => onToggle(paper.id)}
        >
          <span className={`exam-cover ${paper.examGroup}`} aria-hidden="true">
            {['cet4', 'cet6'].includes(paper.examGroup) && <small>CET</small>}
            <b>{coverName || <IconFileText size={22} />}</b>
          </span>
          <span className="edition-head">
            <strong>{studyLabel(paper)}</strong>
            <span className="edition-info">
              {progressText && <span>{progressText}</span>}
              <small>{summaryMeta}</small>
            </span>
          </span>
          <span className={`chev-pill ${isExpanded ? 'open' : ''}`} aria-hidden="true">
            <span className={`chev-ic ${isExpanded ? 'open' : ''}`}>
              {window.IconChevronDown ? <window.IconChevronDown size={15} /> : null}
            </span>
          </span>
        </button>

        {(isExpanded || importStatus) && <div className="paper-card-footer">
          <div className="paper-card-details">
            <div className="paper-card-meta">
              <button
                type="button"
                className="folder-chip"
                data-testid={`paper-folder-${paper.id}`}
                title="移动到其他分类"
                onClick={() => onMovePaper(paper)}
              >
                <span className="folder-dot" style={{ '--fdot': folder.tone }} />
                {folder.name}
                {paper.isCustomPack ? ' · 用户导入' : ''}
              </button>
            </div>
            {(isCurrent || doneCount > 0 || paper.isCloudOverride || importStatus) && (
              <div className="paper-card-status">
                {isCurrent && <span className="paper-card-tag active">当前在练</span>}
                {doneCount > 0 && <span className="paper-card-tag done">已判 {doneCount}/{totalSecs}</span>}
                {paper.isCloudOverride && <span className="paper-card-tag done">云端更新版</span>}
                {importStatus && <span role="status">{importStatus}</span>}
              </div>
            )}
          </div>
          {(isPdf || canRemove) && (
            <div className="paper-card-actions">
              {(canFillAnswers || answerProgress) && (
                <button type="button" className="btn-ink" data-testid={`ai-answer-import-${paper.id}`}
                  disabled={Boolean(importing || answerProgress)} onClick={() => onFillMissingAnswers?.(paper.id)}>
                  AI 补答案
                </button>
              )}
              {isPdf && (
                <button type="button" className="btn-soft" data-testid={`supplement-import-${paper.id}`}
                  disabled={Boolean(importing || answerProgress)} onClick={() => onSupplement?.(paper)}>
                  加传材料
                </button>
              )}
              {canRemove && (
                <button type="button" className={`paper-card-remove${removeArmedId === paper.id ? ' armed' : ''}`}
                  data-testid={`library-remove-${paper.id}`} onClick={() => onRemoveClick(paper.id)}>
                  {removeArmedId === paper.id ? '再点一次确认移除' : (paper.isCloudOverride ? '还原内置版' : '移除本地包')}
                </button>
              )}
            </div>
          )}
        </div>}

        {isExpanded && (
          <div id={panelId} data-testid={`paper-sections-${paper.id}`} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
            {paper.listeningSections.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--muted)', paddingLeft: '2px' }}>
                  听力精听
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: deviceMode === 'tablet' ? 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' : 'minmax(0, 1fr)',
                  gap: '7px'
                }}>
                  {paper.listeningEntries.map((entry) => (
                    <PaperSectionButton key={entry.section.id} paperId={paper.id} entry={entry}
                      isReading={false} activeSectionId={activeSectionId} onSelectSection={onSelectSection} />
                  ))}
                </div>
              </div>
            )}
            {paper.readingSections.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--accent)', paddingLeft: '2px' }}>
                  {paper.examGroup === 'kaoyan'
                    ? '考研完形与阅读'
                    : '阅读精读'}
                </div>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: deviceMode === 'tablet' ? 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' : 'minmax(0, 1fr)',
                  gap: '7px'
                }}>
                  {paper.readingEntries.map((entry) => (
                    <PaperSectionButton key={entry.section.id} paperId={paper.id} entry={entry}
                      isReading={true} activeSectionId={activeSectionId} onSelectSection={onSelectSection} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  });

  function studyLabel(paper) {
    if (paper.isCustomPack) {
      // 导入器可能在原卷名之前重复拼接了考期与考种。其他自定义题名保持原样。
      const match = /^(\d{4})[.-]0?(\d{1,2})\s*(四级|六级)真题\s*·\s*\1年0?\2月真题\s*·\s*(第\d+套)$/.exec(paper.title);
      if (!match) return paper.title;
      return `英语${match[3]} · ${match[1]} 年 ${match[2]} 月 · ${match[4]}`;
    }
    const edition = /(第\s*\d+\s*套|卷\s*[一二三四五六七八九十\d]+)/.exec(paper.title)?.[1] || '';
    const date = paper.year.replace(/^(\d{4})[.-]0?(\d+)$/, '$1 年 $2 月');
    return [paper.examLabel.replace(/\s*CET-?[46]/i, ''), date, edition].filter(Boolean).join(' · ');
  }

  function StudyResumeContent({ papers, activePaperId, activeSectionId, onSelectSection, memories, children }) {
    const entries = papers.flatMap((paper) => [...paper.readingEntries, ...paper.listeningEntries]
      .map((entry) => ({ ...entry, paper })));
    const active = entries.find((e) => e.paper.id === activePaperId && e.section.id === activeSectionId);
    const unfinished = entries.find((entry) => !entry.done && (entry.answered || entry.played));
    const current = active && (active.done || active.answered || active.played)
      ? active : unfinished || entries.find((entry) => entry.done);
    const select = (entry) => onSelectSection(entry.paper.id, entry.section.id);
    const startOptions = [];
    for (const paper of papers) {
      if (startOptions.some((e) => e.paper.examGroup === paper.examGroup)) continue;
      const first = paper.readingEntries.find((e) => e.section.type === 'reading_choice')
        || paper.readingEntries[0] || paper.listeningEntries[0];
      if (first) startOptions.push({ ...first, paper });
    }
    if (!startOptions.length) return children;
    const { paper, section, answered, done, next, selections, revision } = current || startOptions[0];
    const total = section.questions.length;
    const pending = done ? section.questions.filter((q) => selections[q.id] !== q.answer && memories.some((m) =>
      m.paperId === paper.id && m.sectionId === section.id && (m.revision || '') === revision
      && Number(m.qNumber) === q.number && !m.masteredAt && m.language !== 'zh')).length : 0;
    const samePaper = entries.filter((e) => e.paper.id === paper.id);
    const nextSection = done && !pending && (samePaper.slice(samePaper.indexOf(current) + 1).find((e) => !e.done)
      || samePaper.find((e) => !e.done));
    const title = !current ? (section.type === 'reading_choice' ? '从一篇阅读开始' : '开始今天的练习')
      : pending ? <><em>{pending}</em> 道错题待复盘</>
      : done ? '本节已完成'
      : next ? <>从第 <em>{next.number}</em> 题继续</>
      : total ? '本节已答完' : '继续精听';
    return (
      <>
        {current && <span className="resume-context">
          {paper.listeningEntries.some((e) => e.section === section) ? <IconHeadphones size={16} /> : <IconBookOpen size={16} />}
          {section.label}
        </span>}
        <h1>{title}</h1>
        <p>{current ? studyLabel(paper) : startOptions.length === 1 ? `${studyLabel(paper)} · ${section.label}` : '选择考试，打开第一篇阅读真题。'}</p>
        <div className="study-actions">
          {current ? <>
            <button type="button" className="study-primary" data-testid="library-resume" onClick={() => select(current)}>
              {pending ? '复盘错题' : done ? '查看答卷' : total ? '继续作答' : '继续精听'} <IconArrowRight size={18} />
            </button>
            {nextSection && <button type="button" onClick={() => select(nextSection)}>练习下一节</button>}
            {!done && !!total && <span className="study-progress">
              <span aria-hidden="true">{section.questions.map((q) => <i key={q.id} className={selections[q.id] ? 'filled' : ''} />)}</span>
              已答 {answered} / {total}
            </span>}
          </> : startOptions.slice(0, 3).map((entry) => (
            <button key={entry.paper.id} type="button" data-testid={`start-${entry.paper.examGroup}`} onClick={() => select(entry)}>
              {({ cet4: '四级', cet6: '六级', kaoyan: '考研' })[entry.paper.examGroup] || entry.paper.examLabel}
              <IconArrowRight size={16} />
            </button>
          ))}
        </div>
      </>
    );
  }


  function PreviewPaperCabinet({
    answers,
    audioPositions,
    libraryState,
    papers,
    readingPapers,
    activePaperId,
    activeSectionId,
    submittedSections,
    memories,
    deviceMode,
    onSelectSection,
    onOpenPackHub,
    importJobs = EMPTY_LIST,
    answerJobs = {},
    onImportPaper,
    onSupplement,
    onFillMissingAnswers,
    onRemoveCustomPack
  }) {
    const restored = libraryState ? libraryState.current : {};
    const scrollRef = useRef(null);
    const [yearFilter, setYearFilter] = useState(restored.year || 'ALL');
    const [search, setSearch] = useState(restored.search || '');
    const terms = React.useMemo(() => search.trim().toLowerCase().split(/\s+/).filter(Boolean), [search]);
    const [expandedIds, setExpandedIds] = useState(() => restored.expanded || new Set());

    const rList = readingPapers || window.CET6_READING_PAPERS || EMPTY_LIST;
    const mergedPapers = React.useMemo(
      () => buildPaperCatalog(papers, rList, submittedSections, { answers, audioPositions }),
      [papers, rList, submittedSections, answers, audioPositions]
    );

    // ===== 卷柜状态：null=卷柜首页，folderId=分类内 =====
    const [initialFolders] = useState(ywdReadFolders);
    const [folders, setFolders] = useState(() => (initialFolders ? initialFolders.folders : YWD_DEFAULT_FOLDERS));
    const [folderMap, setFolderMap] = useState(() => (initialFolders ? initialFolders.map : {}));
    const [cabinetFolder, setCabinetFolder] = useState(restored.folder || null);
    const [showEmpty, setShowEmpty] = useState(false);
    const [tool, setTool] = useState('');
    const toolsRef = useRef(null);
    const searchRef = useRef(null);
    const toolButton = useRef(null);
    const chooseTool = (event, name) => {
      toolButton.current = event.currentTarget;
      setTool((active) => active === name ? '' : name);
      if (name === 'search') searchRef.current?.focus({ preventScroll: true });
    };
    useEffect(() => {
      if (!tool) return;
      const close = (event) => {
        if (event.type === 'keydown' && event.key !== 'Escape') return;
        if (event.type === 'pointerdown' || event.type === 'focusin') {
          if (toolsRef.current?.contains(event.target)) return;
        } else {
          event.preventDefault();
          event.stopImmediatePropagation();
          toolButton.current?.focus({ preventScroll: true });
        }
        setTool('');
      };
      document.addEventListener('pointerdown', close, true);
      document.addEventListener('focusin', close);
      document.addEventListener('keydown', close, true);
      window.addEventListener('sparkread-back', close, true);
      return () => {
        document.removeEventListener('pointerdown', close, true);
        document.removeEventListener('focusin', close);
        document.removeEventListener('keydown', close, true);
        window.removeEventListener('sparkread-back', close, true);
      };
    }, [tool]);
    React.useLayoutEffect(() => {
      if (!libraryState) return;
      const node = scrollRef.current;
      node.scrollTop = libraryState.current.scroll || 0;
      return () => { libraryState.current.scroll = node.scrollTop; };
    }, [libraryState]);
    useEffect(() => {
      if (libraryState) Object.assign(libraryState.current, { year: yearFilter, folder: cabinetFolder, search, expanded: expandedIds });
    }, [libraryState, search, yearFilter, cabinetFolder, expandedIds]);
    const [folderDialog, setFolderDialog] = useState(null);
    useEffect(() => {
      if (!folderDialog && !search && yearFilter === 'ALL' && !cabinetFolder) return;
      const back = (event) => {
        if (event.defaultPrevented) return;
        event.preventDefault();
        if (folderDialog) setFolderDialog(null);
        else if (search) setSearch('');
        else if (yearFilter !== 'ALL') setYearFilter('ALL');
        else setCabinetFolder(null);
      };
      window.addEventListener('sparkread-back', back);
      return () => window.removeEventListener('sparkread-back', back);
    }, [folderDialog, search, yearFilter, cabinetFolder]);
    const [newFolderName, setNewFolderName] = useState('');
    const [newFolderTone, setNewFolderTone] = useState(YWD_FOLDER_TONES[0]);
    const persistFolders = (nextFolders, nextMap) => {
      setFolders(nextFolders);
      setFolderMap(nextMap);
      ywdWriteFolders({ folders: nextFolders, map: nextMap });
    };
    const jobsById = React.useMemo(() => new Map(importJobs.map((job) => [job.id, job])), [importJobs]);
    const foldersById = React.useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders]);
    const jobsFolder = useCallback((job) => foldersById.has(job?.folderId) ? job.folderId : null, [foldersById]);
    const folderFor = useCallback((paper) => folderMap[paper.id]
      || (paper.sourceId === 'pdf_import' && jobsFolder(jobsById.get(paper.id)))
      || ywdDefaultFolderFor(paper.examGroup), [folderMap, jobsFolder, jobsById]);
    const folderById = (id) => foldersById.get(id) || folders[folders.length - 1];
    const papersByFolder = React.useMemo(() => {
      const groups = new Map(folders.map((folder) => [folder.id, []]));
      for (const paper of mergedPapers) groups.get(folderFor(paper))?.push(paper);
      return groups;
    }, [mergedPapers, folders, folderFor]);
    const folderCountOf = (id) => papersByFolder.get(id)?.length || 0;
    const scopePapers = cabinetFolder ? papersByFolder.get(cabinetFolder) || EMPTY_LIST : mergedPapers;
    const { years, filtered } = React.useMemo(() => {
      const availableYears = new Set(scopePapers.map((paper) => paper.year.slice(0, 4)).filter(Boolean));
      return {
        years: ['ALL', ...Array.from(availableYears).sort((a, b) => Number(b) - Number(a))],
        filtered: scopePapers.filter((paper) => {
          if (yearFilter !== 'ALL' && !paper.year.startsWith(yearFilter)) return false;
          if (!terms.length) return true;
          const title = [paper.title, paper.year, paper.examLabel, paper.examType, paper.id].join(' ').toLowerCase();
          return terms.every((term) => title.includes(term));
        })
      };
    }, [scopePapers, yearFilter, terms]);
    const anyVisibleExpanded = filtered.some((paper) => expandedIds.has(paper.id));

    // 目录是双列的；展开右列时让卷标从手指下移动到新位置，而不是跳到下一行。
    const oldPositions = useRef(null);
    React.useLayoutEffect(() => {
      if (!oldPositions.current) return;
      const positions = oldPositions.current;
      oldPositions.current = null;
      const moved = [];
      for (const [node, from] of positions) {
        if (!node.isConnected) continue;
        const to = node.getBoundingClientRect();
        const dx = from.left - to.left;
        const dy = from.top - to.top;
        if ((dx || dy) && Math.abs(dy) < window.innerHeight) moved.push({ node, dx, dy });
      }
      for (const { node, dx, dy } of moved) {
        node.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }],
          { duration: 320, easing: 'cubic-bezier(.22,.84,.26,1)' });
      }
    }, [expandedIds]);
    const togglePaperExpand = useCallback((paperId) => {
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const rows = scrollRef.current.querySelectorAll('.paper-card-toggle');
        oldPositions.current = new Map(Array.from(rows, (node) => [node, node.getBoundingClientRect()]));
      }
      setExpandedIds((previous) => {
        const next = new Set(previous);
        if (next.has(paperId)) next.delete(paperId);
        else next.add(paperId);
        return next;
      });
    }, []);

    // 移除扩展包为破坏性操作且热区较小：第一次点按仅进入确认态（3 秒后自动复位），第二次点按才真正移除
    const [removeArmedId, setRemoveArmedId] = useState(null);
    const removeArmTimer = useRef(null);
    const handleRemoveClick = useCallback((pid) => {
      if (removeArmedId === pid) {
        if (removeArmTimer.current) clearTimeout(removeArmTimer.current);
        removeArmTimer.current = null;
        setRemoveArmedId(null);
        onRemoveCustomPack(pid);
        return;
      }
      setRemoveArmedId(pid);
      if (removeArmTimer.current) clearTimeout(removeArmTimer.current);
      removeArmTimer.current = setTimeout(() => setRemoveArmedId(null), 3000);
    }, [removeArmedId, onRemoveCustomPack]);
    useEffect(() => () => clearTimeout(removeArmTimer.current), []);
    const movePaper = useCallback((paper) => setFolderDialog({ mode: 'move', paper }), []);
    const handleToggleAllVisible = () => {
      setExpandedIds((previous) => {
        const next = new Set(previous);
        const shouldCollapse = filtered.some((paper) => previous.has(paper.id));
        for (const { id } of filtered) {
          if (shouldCollapse) next.delete(id);
          else next.add(id);
        }
        return next;
      });
    };

    const isHubLocked = Boolean(window.YWD_BUILD?.lockHub);
    const paperIds = React.useMemo(() => new Set(mergedPapers.map((paper) => paper.id)), [mergedPapers]);
    const pendingImports = importJobs.filter((job) => !paperIds.has(job.id)
      && terms.every((term) => String(job.title || '').toLowerCase().includes(term))
      && (!cabinetFolder || (jobsFolder(job) || 'f-import') === cabinetFolder));

    let startsPaperRow = true;

    /* ---------- 首页信息 ---------- */
    const currentPaper = mergedPapers.find((paper) => paper.id === activePaperId) || null;
    const currentEntry = currentPaper
      ? [...currentPaper.listeningEntries, ...currentPaper.readingEntries].find((entry) => entry.section.id === activeSectionId)
      : null;
    const openNewFolder = () => { setNewFolderName(''); setNewFolderTone(YWD_FOLDER_TONES[0]); setFolderDialog({ mode: 'new' }); };

    const emptyFolder = !terms.length && !filtered.some((paper) => paper.allSections.length);
    const uploadButton = (
      <button type="button" className={emptyFolder ? 'study-primary' : undefined} data-testid="library-pdf-import"
        onClick={() => onImportPaper({ folderId: cabinetFolder || 'f-import' })}>
        <IconUpload size={18} /> 上传试卷
      </button>
    );

    const folderTabs = folders.filter((f) => showEmpty || f.id === cabinetFolder
      || folderCountOf(f.id) || !YWD_DEFAULT_FOLDERS.some((def) => def.id === f.id));
    // 滑块使用选中项的实际宽度，用户自建的长分类名称也能对齐。
    const stripRef = useRef(null);
    React.useLayoutEffect(() => {
      const strip = stripRef.current;
      const active = strip?.querySelector('[aria-selected="true"]');
      if (!active) return;
      const align = () => {
        strip.style.setProperty('--tab-start', `${active.offsetLeft}px`);
        strip.style.setProperty('--tab-width', `${active.offsetWidth}px`);
        if (active.offsetLeft < strip.scrollLeft || active.offsetLeft + active.offsetWidth > strip.scrollLeft + strip.clientWidth) {
          strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
        }
      };
      align();
      const observer = new ResizeObserver(align);
      observer.observe(strip);
      observer.observe(active);
      return () => observer.disconnect();
    }, [cabinetFolder, showEmpty, folders, mergedPapers]);
    const folderStrip = (
      <div className="lib-folders" ref={stripRef} role="tablist" aria-label="按分类筛选">
        <button
          type="button"
          role="tab"
          aria-selected={cabinetFolder === null}
          className={`lib-folder${cabinetFolder === null ? ' on' : ''}`}
          onClick={() => { setCabinetFolder(null); setYearFilter('ALL'); }}
        >
          <span className="lib-folder-name">全部</span>
          <em>{mergedPapers.length}</em>
        </button>
        {folderTabs.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            data-testid={`cabinet-folder-${f.id}`}
            aria-selected={cabinetFolder === f.id}
            className={`lib-folder${cabinetFolder === f.id ? ' on' : ''}${folderCountOf(f.id) ? '' : ' is-empty'}`}
            onClick={() => { setCabinetFolder(f.id); setYearFilter('ALL'); }}
          >
            <span className="lib-folder-name">{f.name}</span>
            <em>{folderCountOf(f.id)}</em>
          </button>
        ))}
        {(showEmpty || folderTabs.length < folders.length) && (
          <button type="button" className="lib-folder" aria-expanded={showEmpty} onClick={() => setShowEmpty(!showEmpty)}>
            {showEmpty ? '收起' : '更多分类'}
          </button>
        )}
      </div>
    );

    const toggleAll = (
      <button type="button" className="lib-bulk" data-testid="toggle-all-papers"
        disabled={!filtered.length} onClick={() => { handleToggleAllVisible(); setTool(''); }}>
        {anyVisibleExpanded ? '收起全部' : '展开全部'}
      </button>
    );
    const controls = (
      <div className="library-tools" ref={toolsRef} data-tool={tool}>
        <div className="glass-strip" role="group" aria-label="试卷工具">
          <button type="button" aria-label="搜索" aria-expanded={tool === 'search'} className="tool-search"
            onClick={(event) => chooseTool(event, 'search')}><IconSearch size={20} /></button>
          <input ref={searchRef} type="search" aria-label="搜索试卷" placeholder="试卷或年份"
            tabIndex={tool === 'search' ? 0 : -1} aria-hidden={tool !== 'search'}
            value={search} onChange={(event) => setSearch(event.target.value)} />
          <button type="button" aria-label="筛选与展开" data-testid="catalog-options" aria-expanded={tool === 'filter'}
            onClick={(event) => chooseTool(event, 'filter')}><svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" aria-hidden="true">
              <path d="M3 7h4m5 0h9M3 17h10m5 0h3" /><circle cx="9.5" cy="7" r="2.5" /><circle cx="15.5" cy="17" r="2.5" />
            </svg></button>
          <button type="button" aria-label="添加试卷或分类" data-testid="catalog-add" aria-expanded={tool === 'add'}
            onClick={(event) => chooseTool(event, 'add')}><IconPlus size={23} /></button>
        </div>
        <div className="tool-pane" inert={tool === 'add' ? undefined : ''} data-open={tool === 'add'}
          onClick={(event) => { if (event.target.closest('button')) setTool(''); }}>
          {!emptyFolder && uploadButton}
          {onOpenPackHub && !isHubLocked && (
            <button type="button" data-testid="open-pack-hub" onClick={onOpenPackHub}>
              <IconDownloadCloud size={18} /> 题库市场
            </button>
          )}
          <button type="button" data-testid="cabinet-new-folder" onClick={openNewFolder}>
            <IconPlus size={18} /> 新建分类
          </button>
        </div>
        <div className="tool-pane" inert={tool === 'filter' ? undefined : ''} data-open={tool === 'filter'}>
          <label>年份
            <select value={yearFilter} aria-label="按年份筛选" onChange={(event) => { setYearFilter(event.target.value); setTool(''); }}>
              {years.map((year) => <option key={year} value={year}>{year === 'ALL' ? '全部年份' : year + ' 年'}</option>)}
            </select>
          </label>
          {toggleAll}
        </div>
      </div>
    );
    const catalog = (
      <div className="lib-page">
          <section className="study-resume" aria-label="本次练习">
            <div className="river-art" aria-hidden="true">
              <img className="study-scene" src="assets/study-river.webp" alt="" />
            </div>
            <div className="resume-copy">
              <StudyResumeContent papers={filtered} activePaperId={activePaperId} activeSectionId={activeSectionId}
                memories={memories} onSelectSection={onSelectSection}>
                <h1>{cabinetFolder ? folderById(cabinetFolder).name : '真题库'}</h1>
                {terms.length ? <>
                  <p>没有匹配的试卷，试试其他卷名、考种或年份。</p>
                  <div className="study-actions">
                    <button type="button" onClick={() => setSearch('')}>清除搜索</button>
                  </div>
                </> : <>
                  <p>{pendingImports.length ? '试卷导入进度见下方。' : '上传第一套试卷，开始练习。'}</p>
                  <div className="study-actions">{uploadButton}</div>
                </>}
              </StudyResumeContent>
            </div>
            {controls}
          </section>
        <header className="lib-bar">
          <div className="lib-heading"><h2>真题库</h2><span className="lib-bar-stats">{filtered.length} 套</span></div>
          {terms.length > 0 && <button type="button" className="active-query" onClick={() => setSearch('')}>
            <span>{search}</span><IconClose size={15} /></button>}
          {yearFilter !== 'ALL' && <button type="button" className="active-query" onClick={() => setYearFilter('ALL')}>
            {yearFilter} 年 <IconClose size={15} /></button>}
          <div className="catalog-filters">{folderStrip}</div>
        </header>

        {pendingImports.map((job) => (
          <div key={job.id} className="coach-card lib-pending" data-testid={`pending-import-${job.id}`}>
            <strong>{job.title}</strong>
            <span className="coach-meta">{job.message}</span>
            <button type="button" className="btn-soft" disabled={job.state === 'processing'}
              data-testid={`supplement-import-${job.id}`} onClick={() => onSupplement?.(job)}>
              加传材料
            </button>
          </div>
        ))}

        <div data-testid="paper-list-grid" className={`paper-list lib-grid${deviceMode === 'tablet' ? ' tablet' : ''}`}>
          {emptyFolder && cabinetFolder && !pendingImports.length && mergedPapers.length > 0 && (
            <div className="folder-empty-hint">
              <IconBookOpen size={18} />
              也可以在「全部」中展开试卷，点击分类标签，把已有试卷移到这里。
            </div>
          )}
          {filtered.map((paper, index) => {
            const isExpanded = expandedIds.has(paper.id);
            const nextPaper = filtered[index + 1];
            const fullRow = isExpanded || (startsPaperRow && (!nextPaper || expandedIds.has(nextPaper.id)));
            startsPaperRow = fullRow || !startsPaperRow;
            const isCurrent = paper.id === activePaperId && (currentEntry?.answered > 0 || currentEntry?.played || currentEntry?.done);
            return (
              <PaperCabinetCard
                key={paper.id}
                paper={paper}
                folder={folderById(folderFor(paper))}
                job={jobsById.get(paper.id)}
                answerProgress={answerJobs[paper.id]}
                isCurrent={isCurrent}
                activeSectionId={isCurrent ? activeSectionId : undefined}
                isExpanded={isExpanded}
                fullRow={fullRow}
                deviceMode={deviceMode}
                onToggle={togglePaperExpand}
                onMovePaper={movePaper}
                onSelectSection={onSelectSection}
                onFillMissingAnswers={onFillMissingAnswers}
                onSupplement={onSupplement}
                onRemoveClick={onRemoveCustomPack ? handleRemoveClick : undefined}
                removeArmedId={removeArmedId === paper.id ? removeArmedId : null}
              />
            );
          })}
        </div>

        {/* 移动分类 / 新建分类 弹窗（原生 dialog，平板居中） */}
        {folderDialog ? (
          <dialog
            className="ql-sheet folder-dialog"
            aria-label={folderDialog.mode === 'new' ? '新建分类' : '移动试卷'}
            ref={(el) => { if (el && !el.open) { try { el.showModal(); } catch (e) {} } }}
            onCancel={() => setFolderDialog(null)}
            onClick={(e) => { if (e.target === e.currentTarget) setFolderDialog(null); }}
          >
            {folderDialog.mode === 'new' ? (
              <div className="folder-dialog-body">
                <strong className="folder-dialog-title">新建分类</strong>
                <div className="folder-dialog-sub">像文件夹一样收纳你的试卷</div>
                <input
                  className="folder-name-input"
                  aria-label="分类名称"
                  maxLength={32}
                  autoFocus
                  placeholder="分类名称，如：寒假刷题计划"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newFolderName.trim()) {
                      persistFolders([...folders, { id: `f-${Date.now()}`, name: newFolderName.trim(), tone: newFolderTone }], folderMap);
                      setFolderDialog(null);
                    }
                  }}
                />
                <div className="folder-tone-row">
                  {YWD_FOLDER_TONES.map((t, index) => (
                    <button key={t} type="button" aria-label={['麦穗黄', '苔绿', '赤陶棕', '灰蓝', '灰紫', '湖蓝'][index]}
                      aria-pressed={newFolderTone === t} className={`folder-tone${newFolderTone === t ? ' sel' : ''}`} style={{ '--tone': t }} onClick={() => setNewFolderTone(t)} />
                  ))}
                </div>
                <div className="folder-dialog-actions">
                  <button type="button" className="btn-soft" onClick={() => setFolderDialog(null)}>取消</button>
                  <button
                    type="button"
                    className="btn-ink"
                    onClick={() => {
                      if (!newFolderName.trim()) return;
                      persistFolders([...folders, { id: `f-${Date.now()}`, name: newFolderName.trim(), tone: newFolderTone }], folderMap);
                      setFolderDialog(null);
                    }}
                  >
                    创建分类
                  </button>
                </div>
              </div>
            ) : (
              <div className="folder-dialog-body">
                <strong className="folder-dialog-title">移动试卷</strong>
                <div className="folder-dialog-sub">{(folderDialog.paper.title || '').slice(0, 24)} · 当前在「{folderById(folderFor(folderDialog.paper)).name}」</div>
                <div className="folder-pick-list">
                  {folders.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`folder-pick${folderFor(folderDialog.paper) === f.id ? ' cur' : ''}`}
                      onClick={() => { persistFolders(folders, { ...folderMap, [folderDialog.paper.id]: f.id }); setFolderDialog(null); }}
                    >
                      <span className="folder-dot" style={{ '--fdot': f.tone }} />
                      <span className="folder-pick-name">{f.name}</span>
                      <span className="folder-pick-count">{folderCountOf(f.id)} 卷</span>
                      {folderFor(folderDialog.paper) === f.id && <span className="folder-pick-cur">当前</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </dialog>
        ) : null}
      </div>
    );
    return <div ref={scrollRef} className="scroller preview-paper-cabinet">{catalog}</div>;
  }

  window.PreviewPaperCabinet = PreviewPaperCabinet;
})();
