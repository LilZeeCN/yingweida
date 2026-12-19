const { useState, useRef: useRefEx, useEffect: useEffectEx } = React;

function initialPracticeQuestion(questions, answers, submitted, memories = []) {
  if (!submitted) return questions.find((q) => !answers[q.id]) || questions[0];
  const wrong = questions.filter((q) => answers[q.id] !== q.answer);
  return wrong.find((q) => !memories.some((m) => m.questionId === q.id && m.masteredAt)) || wrong[0] || questions[0];
}

function scrollPracticeQuestion(pane, item, behavior = 'smooth') {
  const bar = pane.querySelector('.question-rail');
  const top = (bar || pane).getBoundingClientRect()[bar ? 'bottom' : 'top'];
  pane.scrollBy({ top: item.getBoundingClientRect().top - top - 12, behavior });
}

function QuestionRail({ questions, answers, submitted, active, onFocus, children, scoreLabel, pending }) {
  const count = questions.filter((q) => submitted ? answers[q.id] === q.answer : Boolean(answers[q.id])).length;
  const railRef = useRefEx(null);
  const index = questions.findIndex((q) => active === q.number);
  React.useLayoutEffect(() => {
    const rail = railRef.current;
    const target = rail?.querySelector('[aria-pressed=true]');
    if (!target || rail.scrollWidth <= rail.clientWidth) return;
    const left = target.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    if (left < 0 || left + target.offsetWidth > rail.clientWidth) {
      rail.scrollBy({ left: left + (target.offsetWidth - rail.clientWidth) / 2,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }, [index, questions.length]);
  return (
    <header className="question-rail" data-review={submitted}>
      <div className="rail-status">
        <strong className="rail-result" key={submitted ? 'review' : 'practice'}>
          <svg width="24" height="24" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="11" />
            <circle cx="14" cy="14" r="11" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - count / Math.max(1, questions.length)} />
          </svg>
          {submitted ? (scoreLabel || '本节答对') : '已答'} {count} / {questions.length} 题
        </strong>
        {submitted && pending > 0 && <span>{pending} 道待复盘</span>}
        {children}
      </div>
      <div ref={railRef} className={questions.length > 10 ? 'rail-numbers dense' : 'rail-numbers'} role="group" aria-label="题号导航"
        style={{ '--slots': Math.max(1, questions.length) }}>
        <span className="rail-lens" aria-hidden="true" style={{ '--position': index, opacity: index < 0 ? 0 : 1 }} />
        {questions.map((q) => {
          const selected = answers[q.id];
          const state = submitted ? (selected === q.answer ? 'right' : 'wrong') : selected ? 'filled' : '';
          const label = submitted ? (state === 'right' ? '正确' : '错误') : selected ? '已答' : '未答';
          return (
            <button key={q.id} type="button" className={state} aria-pressed={active === q.number}
              aria-label={`第 ${q.number} 题，${label}`} onClick={() => onFocus(q)}>
              {q.number}
              {submitted && <small aria-hidden="true">{state === 'right' ? '✓' : '×'}</small>}
            </button>
          );
        })}
      </div>
    </header>
  );
}


function PaperSelectorView({
  papers,
  readingPapers,
  activePaperId,
  activeSectionId,
  submittedSections,
  memories,
  deviceMode,
  onSelectSection,
  onOpenPackHub,
  onRemoveCustomPack
}) {
  const [examFilter, setExamFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [expandedIds, setExpandedIds] = useState(() => {
    if (window.isBetaEdition?.()) {
      const ids = Array.from(new Set([...(readingPapers || []).map((p) => p.id), ...(papers || []).map((p) => p.id)]));
      if (ids.length) return ids;
    }
    const firstId = activePaperId || (papers[0] && papers[0].id);
    return firstId ? [firstId] : [];
  });

  const rList = readingPapers || window.CET6_READING_PAPERS || [];
  const rById = {};
  rList.forEach((rp) => { rById[rp.id] = rp; });
  const lById = {};
  papers.forEach((lp) => { lById[lp.id] = lp; });

  const inferExamMeta = (obj) => {
    const title = obj?.title || '';
    const t = obj?.examType || (/专八|tem8/i.test(title) ? 'tem8'
      : /专四|tem4/i.test(title) ? 'tem4'
        : /雅思|ielts/i.test(title) ? 'ielts'
          : /托福|toefl|tpo/i.test(title) ? 'toefl'
            : /高考|全国[ⅠⅡⅢ甲乙]卷|新高考/.test(title) ? 'gaokao'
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
  };

  // Merge custom downloaded papers (Kaoyan / CET-4 / custom CET-6) + built-in 18 CET-6 papers
  const mergedPapers = [];
  const seenIds = new Set();
  rList.forEach((rp) => {
    seenIds.add(rp.id);
    const lp = lById[rp.id];
    const listeningSecs = lp ? lp.sections : [];
    const readingSecs = rp.sections || [];
    const meta = inferExamMeta(rp);
    mergedPapers.push({
      id: rp.id,
      year: String(rp.year || ''),
      title: lp && !rp.isCloudOverride ? lp.title : rp.title,
      isCustomPack: Boolean(rp.isCustomPack || lp?.isCustomPack),
      isCloudOverride: Boolean(rp.isCloudOverride || lp?.isCloudOverride),
      ...meta,
      listeningSections: listeningSecs,
      readingSections: readingSecs,
      allSections: [...listeningSecs, ...readingSecs],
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
        isCloudOverride: Boolean(lp.isCloudOverride),
        ...meta,
        listeningSections: lp.sections,
        readingSections: [],
        allSections: lp.sections,
      });
    }
  });

  // 统一合并并按考期年月倒序排列，保证跨年份批量入库后真题列表严格呈 2026 → 2015 顺序
  const yearSortVal = (p) => {
    const m = /^(\d{4})(?:[.-](\d{1,2}))?/.exec(String(p.year || ''));
    if (!m) return 0;
    return Number(m[1]) * 100 + Number(m[2] || 0);
  };
  mergedPapers.sort((a, b) => yearSortVal(b) - yearSortVal(a));

  const baseByExam = mergedPapers.filter((p) => examFilter === 'ALL' || p.examGroup === examFilter);
  const availYears = Array.from(new Set(baseByExam.map((p) => String(p.year || '').slice(0, 4)).filter(Boolean))).sort((a, b) => Number(b) - Number(a));
  const years = ['ALL', ...availYears];

  const filtered = baseByExam.filter((p) => yearFilter === 'ALL' || p.year.startsWith(yearFilter));

  const anyVisibleExpanded = filtered.some((p) => expandedIds.includes(p.id));
  const togglePaperExpand = (paperId) => {
    setExpandedIds((prev) => (prev.includes(paperId) ? prev.filter((id) => id !== paperId) : [...prev, paperId]));
  };

  // 移除扩展包为破坏性操作且热区较小：第一次点按仅进入确认态（3 秒后自动复位），第二次点按才真正移除
  const [removeArmedId, setRemoveArmedId] = useState(null);
  const removeArmTimer = useRefEx(null);
  const handleRemoveClick = (pid) => {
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
  };
  const handleToggleAllVisible = () => {
    const visIds = filtered.map((p) => p.id);
    if (anyVisibleExpanded) {
      setExpandedIds((prev) => prev.filter((id) => !visIds.includes(id)));
    } else {
      setExpandedIds((prev) => Array.from(new Set([...prev, ...visIds])));
    }
  };

  const renderSecButton = (paper, sec, isReading) => {
    const active = paper.id === activePaperId && sec.id === activeSectionId;
    const sourcePaper = isReading ? rById[paper.id] : lById[paper.id];
    const sectionKey = sourcePaper ? coachSectionKey(sourcePaper, sec) : null;
    // 中文练习的判卷键带 zh: 前缀，任一语言判过即算已判
    const done = Boolean(sectionKey && (submittedSections?.[sectionKey] || submittedSections?.[`zh:${sectionKey}`]));
    // 旧题包里可能存着带 Directions 的标题，列表页也走同一套净化
    const secTitle = window.ReadingTextHygiene ? window.ReadingTextHygiene.cleanTitle(sec.title, sec) : sec.title;
    return (
      <button
        key={`${paper.id}-${sec.id}`}
        type="button"
        onClick={() => onSelectSection(paper.id, sec.id)}
        style={{
          width: '100%',
          minHeight: '50px',
          padding: '10px 14px',
          borderRadius: '12px',
          background: active ? 'var(--accent-bg)' : 'var(--surface)',
          border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          textAlign: 'left'
        }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: '14px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span>{sec.label}</span>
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
        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent)', flexShrink: 0 }}>
          {active ? '当前 →' : '进入 →'}
        </span>
      </button>
    );
  };

  const isHubLocked = Boolean(window.YWD_BUILD?.lockHub);
  const presentGroups = new Set(mergedPapers.map((p) => p.examGroup));
  const examTabs = [
    { id: 'ALL', label: '全部真题' },
    { id: 'kaoyan', label: '考研英语' },
    { id: 'cet4', label: '英语四级' },
    { id: 'cet6', label: '英语六级' },
    { id: 'tem', label: '专业英语' },
    { id: 'ielts', label: '雅思阅读' },
    { id: 'toefl', label: '托福' },
    { id: 'gaokao', label: '高考英语' }
  ].filter((ex) => ex.id === 'ALL' || !isHubLocked || presentGroups.has(ex.id));

  const catalog = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* 考种切换 + 题库市场入口 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {examTabs.map((ex) => (
            <button
              key={ex.id}
              type="button"
              data-testid={`exam-filter-${ex.id}`}
              onClick={() => { setExamFilter(ex.id); setYearFilter('ALL'); }}
              style={{
                minHeight: '34px',
                padding: '5px 12px',
                borderRadius: '999px',
                fontSize: '12.5px',
                fontWeight: examFilter === ex.id ? 600 : 500,
                border: `1px solid ${examFilter === ex.id ? 'var(--accent)' : 'var(--line)'}`,
                background: examFilter === ex.id ? 'var(--accent-bg)' : 'var(--surface)',
                color: examFilter === ex.id ? 'var(--accent)' : 'var(--muted)'
              }}
            >
              {ex.label}
            </button>
          ))}
        </div>

        {onOpenPackHub && !isHubLocked && (
          <button
            type="button"
            className="btn-warm"
            data-testid="open-pack-hub"
            style={{ minHeight: '34px', padding: '5px 13px', borderRadius: '999px', fontSize: '12.5px' }}
            onClick={onOpenPackHub}
          >
            题库市场 →
          </button>
        )}
      </div>

      {/* 年份筛选 + 一键全展开/全收起 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYearFilter(y)}
              style={{
                minHeight: '32px',
                padding: '4px 11px',
                borderRadius: '999px',
                fontSize: '12px',
                border: '1px solid var(--line)',
                background: yearFilter === y ? 'var(--text)' : 'var(--surface)',
                color: yearFilter === y ? 'var(--bg)' : 'var(--muted)'
              }}
            >
              {y === 'ALL' ? '全部年份' : `${y}`}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn-soft"
          data-testid="toggle-all-papers"
          style={{ minHeight: '32px', padding: '4px 12px', borderRadius: '999px', fontSize: '12px' }}
          onClick={handleToggleAllVisible}
        >
          {anyVisibleExpanded ? '全部收起' : '全部展开'}
        </button>
      </div>

      {filtered.length === 0 && (
        <div style={{
          padding: '22px 16px', borderRadius: '14px', background: 'var(--soft)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', textAlign: 'center'
        }}>
          <div style={{ fontSize: '14px', fontWeight: 600 }}>当前分类下暂未导入本地试卷</div>
          <div style={{ fontSize: '12.5px', color: 'var(--muted)', maxWidth: '380px', lineHeight: 1.6 }}>
            点击下方直接从在线真题源（1998–2025 考研英语 / 2015–2026 四级与六级全量库 / 自建商业接口）一键下载或批量补齐，免 OCR 解析，毫秒进入真题库。
          </div>
          {onOpenPackHub && (
            <button type="button" className="btn-ink" style={{ minHeight: '38px', fontSize: '13px' }} onClick={onOpenPackHub}>
              打开真题扩展下载中心
            </button>
          )}
        </div>
      )}

      <div
        data-testid="paper-list-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: deviceMode === 'tablet' ? 'repeat(auto-fill, minmax(380px, 1fr))' : '1fr',
          gridAutoFlow: 'row dense',
          gap: '12px',
          alignItems: 'start'
        }}
      >
        {filtered.map((paper) => {
          const isCurrent = paper.id === activePaperId;
          const isExpanded = expandedIds.includes(paper.id);
          const totalSecs = paper.allSections.length;
          const readQTotal = paper.readingSections.reduce((s, sec) => s + (sec.questions?.length || 0), 0);
          const listQTotal = paper.listeningSections.reduce((s, sec) => s + (sec.questions?.length || 0), 0);
          const doneCount = paper.allSections.filter((sec) => {
            // 判卷写入用 coachSectionKey（云控卷带 revision 时是 JSON 数组格式），卡片头必须同口径；zh 练习另带前缀
            const sourcePaper = paper.listeningSections.length > 0 ? lById[paper.id] : rById[paper.id];
            const key = sourcePaper ? coachSectionKey(sourcePaper, sec) : `${paper.id}::${sec.id}`;
            return !!submittedSections?.[key] || !!submittedSections?.[`zh:${key}`];
          }).length;
          const summaryMeta = paper.listeningSections.length > 0
            ? `听力 ${listQTotal || 25} 题 + 阅读 ${readQTotal} 题 · ${totalSecs} 节`
            : `${paper.examLabel} · 阅读/完形 ${readQTotal} 题（${paper.readingSections.length} 节）`;
          return (
            <div
              key={paper.id}
              data-testid={`paper-card-${paper.id}`}
              style={{
                gridColumn: (deviceMode === 'tablet' && isExpanded) ? '1 / -1' : undefined,
                padding: '13px 15px',
                borderRadius: '14px',
                background: 'var(--surface)',
                border: `1px solid ${isCurrent ? 'var(--accent)' : 'var(--line)'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <button
                type="button"
                data-testid={`paper-toggle-${paper.id}`}
                aria-expanded={isExpanded}
                onClick={() => togglePaperExpand(paper.id)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  textAlign: 'left',
                  padding: '4px 0'
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '10.5px', fontWeight: 600, padding: '1px 7px', borderRadius: '999px', background: 'var(--soft)', color: 'var(--muted)' }}>
                      {paper.examLabel}
                    </span>
                    <strong style={{ fontSize: '15.5px' }}>{paper.title}</strong>
                    {isCurrent && (
                      <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent)', background: 'var(--accent-bg)', padding: '1px 7px', borderRadius: '999px' }}>
                        当前在练
                      </span>
                    )}
                    {paper.isCloudOverride ? (
                      <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--ok)', background: 'var(--ok-bg)', padding: '1px 7px', borderRadius: '999px' }}>
                        云端更新版
                      </span>
                    ) : paper.isCustomPack && (
                      <span style={{ fontSize: '10.5px', fontWeight: 500, color: 'var(--sand-ink)', background: 'var(--sand)', padding: '1px 7px', borderRadius: '999px' }}>
                        已下载扩展
                      </span>
                    )}
                    {doneCount > 0 && (
                      <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--ok)', background: 'var(--ok-bg)', padding: '1px 7px', borderRadius: '999px' }}>
                        已判 {doneCount}/{totalSecs}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span>{paper.year} · {summaryMeta}</span>
                    {paper.isCustomPack && onRemoveCustomPack && (
                      <span
                        role="button"
                        data-testid={`library-remove-${paper.id}`}
                        onClick={(e) => { e.stopPropagation(); handleRemoveClick(paper.id); }}
                        style={{
                          color: 'var(--err)', fontSize: '11.5px', fontWeight: removeArmedId === paper.id ? 600 : 500, cursor: 'pointer',
                          background: removeArmedId === paper.id ? 'var(--err-bg)' : 'transparent', borderRadius: '6px', padding: '1px 6px', margin: '-1px -6px'
                        }}
                      >
                        {removeArmedId === paper.id ? '再点一次确认移除' : (paper.isCloudOverride ? '还原内置版' : '移除本地包')}
                      </span>
                    )}
                  </div>
                </div>
                <span className={`chev-pill ${isExpanded ? 'open' : ''}`} aria-hidden="true">
                  <span className={`chev-ic ${isExpanded ? 'open' : ''}`}>
                    {window.IconChevronDown ? <window.IconChevronDown size={15} /> : null}
                  </span>
                </span>
              </button>

              {isExpanded && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                  {paper.listeningSections.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--muted)', paddingLeft: '2px' }}>
                        听力精听（Q1–Q25）
                      </div>
                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: deviceMode === 'tablet' ? 'repeat(auto-fill, minmax(280px, 1fr))' : '1fr',
                        gap: '7px'
                      }}>
                        {paper.listeningSections.map((sec) => renderSecButton(paper, sec, false))}
                      </div>
                    </div>
                  )}
                  {paper.readingSections.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--accent)', paddingLeft: '2px' }}>
                        {paper.examGroup === 'kaoyan'
                          ? '考研完形与阅读精读（Use of English / Part A / Part B）'
                          : '阅读精读（选词 / 匹配 / 仔细阅读）'}
                      </div>
                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: deviceMode === 'tablet' ? 'repeat(auto-fill, minmax(280px, 1fr))' : '1fr',
                        gap: '7px'
                      }}>
                        {paper.readingSections.map((sec) => renderSecButton(paper, sec, true))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return <div className="scroller">{catalog}</div>;
}

function SkipFiveIcon({ forward }) {
  return (
    <svg width="27" height="27" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform={forward ? 'translate(28 0) scale(-1 1)' : undefined}>
        <path d="M13 5a10 10 0 1 1-8.8 8M16.4 1.8 12.6 5l3.8 3.2" />
      </g>
      <path d="M16 11.5h-3.6l-.5 3.6a2.5 2.5 0 1 1-.4 3.5" strokeWidth="1.6" />
    </svg>
  );
}

function ExamAudioDeck({
  showCover = false,
  section,
  stage,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  hasStartedExamAudio,
  loopSentenceId,
  activeSentenceIndex,
  onTogglePlay,
  onSeek,
  onSkipBy,
  onChangeRate,
  onToggleLoopCurrent,
  onSupplement
}) {
  const clipStart = Number(section.clipStart || 0);
  const clipEnd = section.clipEnd != null ? Number(section.clipEnd) : (duration || section.durationSec || 180);
  const relDuration = Math.max(1, clipEnd - clipStart);
  const clampedAbs = Math.max(clipStart, Math.min(currentTime, clipEnd));
  const relCurrent = Math.max(0, clampedAbs - clipStart);

  const [folded, setFolded] = useState(false);
  const [ratesOpen, setRatesOpen] = useState(false);
  const rateRef = useRefEx(null);
  const expanded = showCover && !folded;
  useEffectEx(() => {
    if (!ratesOpen) return;
    const close = (ev) => {
      if (ev.type === 'pointerdown' && rateRef.current?.contains(ev.target)) return;
      if (ev.type === 'keydown' && ev.key !== 'Escape') return;
      if (ev.type !== 'pointerdown') {
        ev.preventDefault();
        rateRef.current?.querySelector('button')?.focus({ preventScroll: true });
      }
      setRatesOpen(false);
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', close);
    window.addEventListener('sparkread-back', close, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', close);
      window.removeEventListener('sparkread-back', close, true);
    };
  }, [ratesOpen]);

  // Android WebView 下手写笔轻点圆形/小按钮时微小滑动易导致合成 click 被吞；
  // 通过 pointerup(pen) 直接响应 + 400ms 防重锁，确保手指与手写笔均 100% 灵敏且不双重触发。
  const penDownRef = useRefEx(null);
  const lastPenFireRef = useRefEx(null);
  const makePenTapProps = (handler) => ({
    onPointerDown: (e) => {
      if (e.pointerType === 'pen') {
        penDownRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
    },
    onPointerUp: (e) => {
      const start = penDownRef.current;
      if (e.pointerType === 'pen' && start && start.id === e.pointerId) {
        penDownRef.current = null;
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 18) {
          lastPenFireRef.current = { target: e.currentTarget, at: performance.now() };
          e.preventDefault();
          handler?.();
        }
      }
    },
    onPointerCancel: () => { penDownRef.current = null; },
    onClick: (e) => {
      const pen = lastPenFireRef.current;
      if (pen && pen.target === e.currentTarget && e.detail && performance.now() - pen.at < 400) return;
      handler?.();
    }
  });

  if (section.transcriptOnly) {
    return <div className="player coach-meta">这个发布包未含该卷音频。可在设置中允许提前看稿，把本节作为文本辅助练习。</div>;
  }
  if (section.audioMissing || !section.audioUrl) {
    return <div className="player coach-meta">
      <span>本节还没有听力音频，可先查看选项和作答。</span>
      {onSupplement && <button type="button" className="btn-soft" onClick={onSupplement}>补传听力音频</button>}
    </div>;
  }

  const progress = `${Math.min(100, relCurrent / relDuration * 100)}%`;
  const sentence = stage === 'intensive' && activeSentenceIndex >= 0 ? `第 ${activeSentenceIndex + 1} 句` : '';
  return (
    <div className="player coast-player" data-expanded={expanded} data-compact={!showCover} data-playing={isPlaying}>
      <div className="coast-art" aria-hidden="true" />
      {showCover && <button type="button" className="coast-fold" aria-expanded={expanded}
        aria-label={expanded ? '收起播放器' : '展开播放器'} {...makePenTapProps(() => setFolded(!folded))}>
        <IconChevronDown size={19} />
      </button>}
      <div className="coast-dock">
        <div className="coast-info">
          <div className="coast-label">
            <strong>{section.label}</strong>
            <small>{sentence || (hasStartedExamAudio ? section.topic : '先读选项，再听原声')}</small>
          </div>
          <span className="coast-live" aria-hidden="true"><i /><i /><i /><i /><i /></span>
        </div>
        <div className="coast-timeline">
          <time>{formatTimeSec(relCurrent)}</time>
          {/* 使用非 <input> 自定义进度条，防止荣耀/安卓系统全局手写无障碍服务把 <input type="range"> 误识别为文本输入框并覆写透明拦截窗遮挡播放键 */}
          <div
            role="slider"
            tabIndex={0}
            className="scrubber-bar"
            aria-label="音频进度条"
            aria-valuemin={0}
            aria-valuemax={Math.round(relDuration)}
            aria-valuenow={Math.round(relCurrent)}
            aria-valuetext={`${formatTimeSec(relCurrent)} / ${formatTimeSec(relDuration)}`}
            onPointerDown={(e) => {
              // 手写笔在真机上恒上报 isPrimary=false，不能拿它做互斥，否则笔点进度条没反应
              if (e.isPrimary === false && e.pointerType !== 'pen') return;
              const el = e.currentTarget;
              try { el.setPointerCapture(e.pointerId); } catch {}
              const seekFromX = (clientX) => {
                const rect = el.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
                onSeek(clipStart + ratio * relDuration);
              };
              seekFromX(e.clientX);
              const onMove = (me) => {
                if (me.pointerId === e.pointerId) seekFromX(me.clientX);
              };
              const onEnd = (ue) => {
                if (ue.pointerId !== e.pointerId) return;
                try { if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId); } catch {}
                el.removeEventListener('pointermove', onMove);
                el.removeEventListener('pointerup', onEnd);
                el.removeEventListener('pointercancel', onEnd);
              };
              el.addEventListener('pointermove', onMove);
              el.addEventListener('pointerup', onEnd);
              el.addEventListener('pointercancel', onEnd);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') { e.preventDefault(); onSkipBy(-5); }
              else if (e.key === 'ArrowRight') { e.preventDefault(); onSkipBy(5); }
            }}
          >
            <div className="scrubber-rail">
              <div className="scrubber-fill" style={{ width: progress }} />
              <div className="scrubber-thumb" style={{ left: progress }} />
            </div>
          </div>
          <time>{formatTimeSec(relDuration)}</time>
        </div>
        <div className="coast-transport">
          <div className="coast-rate" ref={rateRef}>
            <button type="button" aria-label={`播放速度 ${playbackRate} 倍`} aria-expanded={ratesOpen}
              {...makePenTapProps(() => setRatesOpen(!ratesOpen))}>{playbackRate}×</button>
            {ratesOpen && <div className="coast-speeds" role="group" aria-label="播放速度">
              {[0.85, 1, 1.15, 1.3].map((rate) => (
                <button key={rate} type="button" aria-pressed={rate === playbackRate}
                  {...makePenTapProps(() => {
                    onChangeRate(rate);
                    setRatesOpen(false);
                    rateRef.current?.querySelector('button')?.focus({ preventScroll: true });
                  })}>{rate}×</button>
              ))}
            </div>}
          </div>
          <button type="button" aria-label="后退 5 秒" {...makePenTapProps(() => onSkipBy(-5))}><SkipFiveIcon /></button>
          <button type="button" className={`play-circle ${isPlaying ? 'active' : ''}`}
            {...makePenTapProps(onTogglePlay)} aria-label={isPlaying ? '暂停播放' : '播放听力'}>
            {isPlaying ? <IconPause size={32} /> : <IconPlay size={32} />}
          </button>
          <button type="button" aria-label="前进 5 秒" {...makePenTapProps(() => onSkipBy(5))}><SkipFiveIcon forward /></button>
          {stage === 'intensive' ? (
            <button type="button" className="coast-loop" aria-label="单句循环" aria-pressed={Boolean(loopSentenceId)}
              {...makePenTapProps(onToggleLoopCurrent)}><IconRepeat size={21} /></button>
          ) : <span className="coast-end" aria-hidden="true"><IconHeadphones size={19} /></span>}
        </div>
      </div>
    </div>
  );
}

function WordTokens({ text, vocabMap, dictData, onWordTap }) {
  const tokens = String(text || '').split(/([A-Za-z]+(?:'[A-Za-z]+)?)/g);
  return tokens.map((part, i) => {
    if (/^[A-Za-z]+(?:'[A-Za-z]+)?$/.test(part)) {
      const hit = typeof lookupOfflineDict === 'function' ? lookupOfflineDict(part, dictData) : null;
      const isSaved = vocabMap && (vocabMap[part.toLowerCase()] || (hit && vocabMap[hit.word]));
      return (
        <span
          key={i}
          className={`w-tok ${hit ? 'dict' : ''} ${isSaved ? 'saved' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            if (onWordTap) onWordTap(part, text);
          }}
        >
          {part}
        </span>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

// 空划线集合的稳定空对象：app 侧 `readingMarks[key] || {}` 每次渲染会产生新空对象，
// 会击穿 memo 子组件的 props 比较；用模块级常量做稳定空标识（marks 对象全程不可变使用）
const INK_EMPTY_MARKS = {};

/** 听力稿单行（React.memo）：播放期间每 0.3s 的 currentTime 更新只重渲染新旧两个 active 行；
 *  划线/选区/闪除预览经 inkSig 字符串只落到受影响行，其余行整行跳过渲染。 */
const TranscriptRow = React.memo(function TranscriptRow({
  s,
  idx,
  isActive,
  blurred,
  untimed,
  showZh,
  clipStart,
  inkLocked,
  marks,
  inkSig,
  vocabMap,
  dictData,
  renderTokens,
  onSelectLine,
  registerSentNode
}) {
  const isQLine = Boolean(s.isQuestion);
  const isQIntro = Boolean(s.isQuestionIntro);
  const spLabel = isQLine ? '提问' : isQIntro ? '导语' : s.speaker === 'M' ? '男声' : s.speaker === 'W' ? '女声' : '';
  const time = formatTimeSec(Math.max(0, Number(s.start || 0) - Number(clipStart || 0)));
  const note = s.qRef ? `Q${s.qRef} ${isQLine ? '提问' : '考点'}` : spLabel;
  return (
    <div
      ref={(el) => registerSentNode(idx, el)}
      data-canvas-anchor={`sentence:${s.id}`}
      data-testid={`transcript-line-${idx}`}
      className={`t-line${isActive ? ' active' : ''}`}
      aria-current={isActive ? 'true' : undefined}
      onClick={blurred && !untimed ? () => onSelectLine(s, idx) : undefined}
    >
      <button type="button" className="t-meta" data-testid={`transcript-seek-${idx}`}
        aria-label={`${untimed ? '' : '跳到 ' + time + '，'}第 ${idx + 1} 句 ${note}`}
        disabled={untimed}
        onClick={(e) => {
          e.stopPropagation();
          onSelectLine(s, idx);
        }}>
        <span className="t-position">
          {isActive && <span className="t-meter" aria-hidden="true"><i /><i /><i /></span>}
          {untimed ? idx + 1 : time}
        </span>
        {note && <small>{note}</small>}
      </button>
      <div className="t-words">
        <div className={blurred ? 't-en' : `t-en r-para-ink${inkLocked ? ' ink-locked' : ''}`}
          lang="en" data-testid={`transcript-text-${idx}`}
          data-para-key={blurred ? undefined : `tr_${s.id}`}
          onContextMenu={(e) => e.preventDefault()}>
          {blurred ? <span className="t-mask" aria-hidden="true" /> : renderTokens(`tr_${s.id}`)}
        </div>
        {!blurred && showZh && s.zh && <div className="t-zh">{s.zh}</div>}
      </div>
    </div>
  );
});

/** 单题卡片（React.memo）：作答/交卷/错因只重渲染对应题；划线预览经 inkSig 落到受影响题；
 *  错因输入为本地 state（失焦/保存时才同步全局草稿），逐键不再触发整树重渲染。 */
const ExamQuestionItem = React.memo(function ExamQuestionItem({
  q,
  picked,
  submitted,
  saved,
  requireReasons,
  isGateCleared,
  externalDraft,
  inkSig,
  marks,
  vocabMap,
  dictData,
  renderTokens,
  shouldConsumeClick,
  onOptBadgeDown,
  onSelectAnswer,
  onUpdateDraft,
  onSaveReason
}) {
  const [draftText, setDraftText] = useState(() => externalDraft || '');
  const lastPushedRef = useRefEx(null);
  useEffectEx(() => {
    // 外部草稿被外部改变（重做本节清空、换卷）时回灌本地输入；自身推送产生的回声不回灌
    if ((externalDraft || '') !== (lastPushedRef.current || '')) {
      setDraftText(externalDraft || '');
    }
  }, [externalDraft]);

  const ok = submitted && picked === q.answer;
  const wrong = submitted && picked !== q.answer;

  return (
    <div className="q-item" data-q-num={q.number} data-canvas-anchor={`q:${q.id}`}>
      <div className="q-top">
        <strong style={{ color: 'var(--text)' }}>Question {q.number}</strong>
        <span style={{ color: !submitted ? 'var(--muted)' : ok ? 'var(--ok)' : 'var(--err)' }}>
          {!submitted ? (picked ? `已选 ${picked}` : '待选') : ok ? '正确' : `误选 ${picked || '未选'} · 正解 ${q.answer}`}
        </span>
      </div>

      {submitted && q.stem && (
        <div className="q-stem r-para-ink" data-para-key={`q_${q.id}`} onContextMenu={(e) => e.preventDefault()}>
          {renderTokens(`q_${q.id}`)}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        {Object.entries(q.options).map(([letter, text]) => {
          const optKey = `opt_${q.id}_${letter}`;
          const sel = !submitted && picked === letter;
          let cls = 'opt listening-opt';
          if (sel) cls += ' selected';
          if (submitted) {
            if (letter === q.answer) cls += ' ok';
            else if (picked === letter) cls += ' err';
          }
          return (
            <button
              key={letter}
              type="button"
              aria-disabled={submitted || undefined}
              aria-pressed={picked === letter}
              data-canvas-anchor={optKey}
              className={cls}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => {
                if (shouldConsumeClick(optKey)) return;
                if (submitted) return;
                onSelectAnswer(q.id, letter);
              }}
            >
              <span
                className="opt-k"
                onPointerDown={(e) => onOptBadgeDown(e, optKey, letter)}
                title="短按选此项 · 长按 0.28s 选中整句翻译或转划线"
              >
                {letter}
              </span>
              <span className="opt-t r-para-ink" data-para-key={optKey} onContextMenu={(e) => e.preventDefault()}>
                {renderTokens(optKey)}
              </span>
            </button>
          );
        })}
      </div>

      {wrong && (
        <div className={`err-box ${saved ? 'done' : ''}`}>
          <div style={{ fontSize: '12.5px', fontWeight: 600, color: saved ? 'var(--ok)' : 'var(--err)' }}>
            {saved ? '已保存错因' : requireReasons ? '保存错因后解锁解析' : '记录错因（选填）'}
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              type="text"
              className="inp"
              aria-label={`第 ${q.number} 题错因`}
              placeholder="例如：没听清否定词 / 词义没反应过来…"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onBlur={() => {
                if ((draftText || '') !== (externalDraft || '')) {
                  lastPushedRef.current = draftText;
                  onUpdateDraft(q.id, { tags: [], text: draftText });
                }
              }}
            />
            <button
              type="button"
              className="btn-ink"
              style={{ minHeight: '40px', padding: '0 14px', fontSize: '13px', whiteSpace: 'nowrap', flexShrink: 0 }}
              disabled={!draftText.trim()}
              onClick={() => onSaveReason(q, draftText)}
            >
              {saved ? '更新' : '保存'}
            </button>
          </div>
        </div>
      )}

      {submitted && (ok || isGateCleared || saved) && (
        <div style={{ fontSize: '12.5px', color: 'var(--muted)', lineHeight: 1.6 }}>
          {q.officialAnalysis}
        </div>
      )}
    </div>
  );
});

function PracticeWorkspace({
  focusQuestionNumber,
  onClearFocusTarget,
  errorMemories = [],
  section,
  theme,
  deviceMode,
  stage,
  setStage,
  canShowTranscript,
  requireReasons,
  onRevealTranscript,
  answers,
  onSelectAnswer,
  submitted,
  onSubmitExam,
  onFillMissingAnswers,
  answerProgress,
  onSupplement,
  onNextSection,
  reasonDrafts,
  onUpdateDraft,
  onSaveQuestionReason,
  savedReasonIds,
  unresolvedWrongIds,
  isGateCleared,
  hasStartedExamAudio,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  loopSentenceId,
  onTogglePlay,
  onSeek,
  onSkipBy,
  onChangeRate,
  onToggleLoopCurrent,
  onSeekToSentence,
  showZhSubtitles,
  setShowZhSubtitles,
  vocabMap,
  dictData,
  apiConfig,
  canvasSettings,
  penConfig,
  onUpdatePenConfig,
  sectionMarks,
  onUpdateSectionMarks,
  onWordTap,
  onNavigateTab,
  onGoAICoach,
  onResetAttempt,
  onShowToast
}) {
  const leftPaneRef = useRefEx(null);
  const rightPaneRef = useRefEx(null);
  const canvas = window.usePracticeCanvas(canvasSettings);
  const workspaceRef = useRefEx(null);
  const useMarkLayer = canvas.enabled && document.documentElement.hasAttribute('data-ywd-preview');
  const { PracticeCanvas, CanvasToolbar } = window;

  const isListenOnly = Boolean(section.listenOnly || !(section.questions && section.questions.length));
  // 右侧英语听力稿模糊/显示状态与音乐软件式居中自动跟随滚动控制
  const [transcriptHidden, setTranscriptHidden] = useState(!isListenOnly);
  const transcriptBlurred = (!canShowTranscript && !isListenOnly) || transcriptHidden;
  const [userScrolledAway, setUserScrolledAway] = useState(false);
  const [feedPadPx, setFeedPadPx] = useState(160);
  const transcriptFeedRef = useRefEx(null);
  const sentNodeRefs = useRefEx({});
  const autoFollowRef = useRefEx(true);
  const programmaticScrollRef = useRefEx(false);
  const progTimerRef = useRefEx(null);
  const resumeFollowTimerRef = useRefEx(null);

  useEffectEx(() => {
    setTranscriptHidden(!isListenOnly);
    setUserScrolledAway(false);
    autoFollowRef.current = true;
  }, [section.id, isListenOnly]);

  useEffectEx(() => {
    if (isListenOnly && deviceMode === 'phone' && stage !== 'intensive') {
      setStage('intensive');
    }
  }, [isListenOnly, deviceMode, section.id]);

  useEffectEx(() => { if (!canShowTranscript && !isListenOnly) setTranscriptHidden(true); }, [canShowTranscript, isListenOnly]);

  useEffectEx(() => {
    const el = transcriptFeedRef.current;
    if (!el) return;
    const updatePad = () => {
      const h = el.clientHeight || 0;
      if (h <= 40) return;
      // 开头从首句排起；仅在末尾留出跟随滚动需要的余量。
      setFeedPadPx(Math.round(h / 2));
    };
    updatePad();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(updatePad);
    ro.observe(el);
    return () => ro.disconnect();
  }, [deviceMode, stage, section.id, transcriptBlurred]);

  const sents = section.sentences || [];
  const inkEntries = React.useMemo(() => {
    const entries = [];
    sents.forEach((s) => {
      if (s && s.id && s.en) entries.push({ key: `tr_${s.id}`, text: s.en });
    });
    section.questions.forEach((q) => {
      if (q.stem) entries.push({ key: `q_${q.id}`, text: q.stem });
      if (q.options && typeof q.options === 'object') {
        Object.entries(q.options).forEach(([letter, text]) => {
          if (text) entries.push({ key: `opt_${q.id}_${letter}`, text });
        });
      }
    });
    return entries;
  }, [section]);

  const isListeningQuestionSide = (pk) => {
    const s = String(pk || '');
    return s.startsWith('q_') || s.startsWith('opt_');
  };

  const ink = window.useInkSurface({
    entries: inkEntries,
    resetKey: section?.id || '',
    sectionMarks,
    onUpdateSectionMarks,
    penConfig,
    externalEraser: canvas.enabled,
    readingMarkRoot: useMarkLayer ? workspaceRef : null,
    readingMarkZooms: canvas.zooms,
    readingMarkLayoutKey: `${deviceMode}:${stage}:${transcriptBlurred}:${showZhSubtitles}`,
    onUpdatePenConfig,
    submitted,
    theme,
    dictData,
    vocabMap,
    apiConfig,
    onWordTap,
    onShowToast,
    getPaneBoundsForKey: (pk) => {
      const el = isListeningQuestionSide(pk)
        ? (leftPaneRef.current || rightPaneRef.current)
        : (rightPaneRef.current || transcriptFeedRef.current);
      const rect = el ? el.getBoundingClientRect() : null;
      return {
        boundLeft: rect ? rect.left + 12 : 14,
        boundRight: rect ? rect.right - 12 : (window.innerWidth - 14)
      };
    }
  });

  canvas.textInkRef.current = ink;
  const renderMarkedTokens = React.useCallback((key) => (
    <>
      {useMarkLayer && <span className="reading-mark-layer" data-reading-mark-layer={key} aria-hidden="true" />}
      {ink.renderTokens(key)}
    </>
  ), [useMarkLayer, ink.renderTokens]);
  const InkOverlaysComp = window.InkOverlays;
  // 一句话结束、下一句一旦开始即刻无延迟切到下一句（不再额外延迟 0.35s 停在上一句）
  let activeSentenceIndex = -1;
  if (sents.length > 0 && section.timingAccuracy !== 'untimed') {
    if (currentTime < sents[0].start) {
      activeSentenceIndex = 0;
    } else {
      for (let i = sents.length - 1; i >= 0; i--) {
        if (currentTime >= sents[i].start - 0.05) {
          activeSentenceIndex = i;
          break;
        }
      }
      if (activeSentenceIndex < 0) activeSentenceIndex = 0;
    }
  }

  const scrollTranscriptToIdx = (idx, smooth = true) => {
    const container = transcriptFeedRef.current;
    const row = sentNodeRefs.current[idx];
    if (!container || !row) return;
    const cRect = container.getBoundingClientRect();
    const rRect = row.getBoundingClientRect();
    const containerCenterY = cRect.top + container.clientHeight / 2;
    const rowCenterY = rRect.top + rRect.height / 2;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const targetTop = Math.max(
      0,
      Math.min(maxScroll, container.scrollTop + (rowCenterY - containerCenterY))
    );
    if (Math.abs(container.scrollTop - targetTop) <= 1.5) return;
    programmaticScrollRef.current = true;
    if (progTimerRef.current) clearTimeout(progTimerRef.current);
    try {
      container.scrollTo({ top: targetTop, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
    } catch (e) {
      container.scrollTop = targetTop;
    }
    progTimerRef.current = setTimeout(() => { programmaticScrollRef.current = false; }, smooth ? 520 : 80);
  };

  useEffectEx(() => {
    if (activeSentenceIndex < 0 || !autoFollowRef.current) return;
    const raf = requestAnimationFrame(() => scrollTranscriptToIdx(activeSentenceIndex, true));
    return () => cancelAnimationFrame(raf);
  }, [activeSentenceIndex, transcriptBlurred, showZhSubtitles, feedPadPx, stage]);

  useEffectEx(() => {
    const raf = requestAnimationFrame(() => {
      if (autoFollowRef.current && activeSentenceIndex >= 0) {
        scrollTranscriptToIdx(activeSentenceIndex, false);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [section.id, feedPadPx]);

  const pauseAutoFollowFromUser = (forceManual = false) => {
    if (forceManual) {
      if (programmaticScrollRef.current && transcriptFeedRef.current) {
        try {
          transcriptFeedRef.current.scrollTo({ top: transcriptFeedRef.current.scrollTop, behavior: 'auto' });
        } catch (e) {}
      }
      programmaticScrollRef.current = false;
      if (progTimerRef.current) clearTimeout(progTimerRef.current);
    } else if (programmaticScrollRef.current) {
      return;
    }
    autoFollowRef.current = false;
    setUserScrolledAway(true);
    if (resumeFollowTimerRef.current) clearTimeout(resumeFollowTimerRef.current);
    resumeFollowTimerRef.current = setTimeout(() => {
      autoFollowRef.current = true;
      setUserScrolledAway(false);
    }, 4500);
  };

  const handleSelectTranscriptLine = (sentence, idx) => {
    if (resumeFollowTimerRef.current) clearTimeout(resumeFollowTimerRef.current);
    const sameIdx = idx === activeSentenceIndex && !userScrolledAway;
    autoFollowRef.current = true;
    setUserScrolledAway(false);
    onSeekToSentence(sentence, true);
    if (sameIdx || userScrolledAway) {
      requestAnimationFrame(() => scrollTranscriptToIdx(idx, true));
    }
  };

  // memo 子组件（TranscriptRow / ExamQuestionItem）的稳定回调与派生触发量：
  // 最新 props 闭包经 dispatchRef 转发，useCallback 身份恒定，播放/划线期间子组件不会因回调换引用而重渲染
  const dispatchRef = useRefEx(null);
  dispatchRef.current = {
    handleSelectTranscriptLine,
    onSelectAnswer,
    onUpdateDraft,
    onSaveQuestionReason
  };
  const stableSelectLine = React.useCallback((s, idx) => dispatchRef.current.handleSelectTranscriptLine(s, idx), []);
  const stableRegisterSent = React.useCallback((idx, el) => {
    if (el) sentNodeRefs.current[idx] = el;
    else delete sentNodeRefs.current[idx];
  }, []);
  const stableSelectAnswer = React.useCallback((qId, letter) => dispatchRef.current.onSelectAnswer(qId, letter), []);
  const stableUpdateDraft = React.useCallback((qId, val) => dispatchRef.current.onUpdateDraft(qId, val), []);
  const stableSaveReason = React.useCallback((q, text) => dispatchRef.current.onSaveQuestionReason(q, text), []);

  // 每个记忆单元（听力稿行 / 题目卡片）的 ink 预览签名：草稿预览、选区句柄、闪除涉及该单元时
  // 签名变化触发其重渲染（保留实时预览），无关单元签名恒为 '' 直接跳过
  const inkSigFor = (pKeys) => {
    let sig = '';
    const d = ink.draftRange;
    if (d && (pKeys.includes(d.pA) || pKeys.includes(d.pB))) {
      sig += `${d.mode}|${d.pA}|${d.iA}|${d.pB}|${d.iB}`;
    }
    const sr = d && d.mode === 'select' ? d : (ink.selectionBox && ink.selectionBox.range);
    if (sr && (pKeys.includes(sr.pA) || pKeys.includes(sr.pB))) {
      sig += `s|${sr.pA}|${sr.iA}|${sr.pB}|${sr.iB}`;
    }
    if (ink.eraseFlashKey) {
      for (let i = 0; i < pKeys.length; i++) {
        if (ink.eraseFlashKey.startsWith(pKeys[i] + ':')) {
          sig += `f|${ink.eraseFlashKey}`;
          break;
        }
      }
    }
    return sig;
  };
  const stableMarks = sectionMarks && Object.keys(sectionMarks).length ? sectionMarks : INK_EMPTY_MARKS;
  const isTablet = deviceMode === 'tablet';
  const [focusedNumber, setFocusedNumber] = useState(null);
  const focusQuestion = (q, behavior = 'smooth') => {
    if (!q) return;
    setFocusedNumber(q.number);
    requestAnimationFrame(() => {
      const pane = leftPaneRef.current;
      const item = pane?.querySelector(`[data-q-num="${q.number}"]`);
      if (item) scrollPracticeQuestion(pane, item, behavior);
    });
  };
  useEffectEx(() => {
    if (!isTablet || isListenOnly) return;
    const target = section.questions.find((q) => Number(q.number) === Number(focusQuestionNumber))
      || initialPracticeQuestion(section.questions, answers, submitted, errorMemories);
    if (focusQuestionNumber) onClearFocusTarget?.();
    focusQuestion(target, 'auto');
  }, [section.id, submitted, isTablet]);

  const untimedSection = section.timingAccuracy === 'untimed';
  const missingAnswers = section.questions.filter((q) => !q.answer).length;
  const handleSubmit = () => {
    onSubmitExam();
    const firstMissing = section.questions.find((q) => !answers[q.id]);
    if (firstMissing) {
      if (isTablet) return focusQuestion(firstMissing);
      leftPaneRef.current?.querySelector(`[data-q-num="${firstMissing.number}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const wrongQuestions = React.useMemo(
    () => (submitted ? section.questions.filter((q) => answers[q.id] !== q.answer) : []),
    [submitted, section, answers]
  );
  const correctCount = React.useMemo(
    () => (submitted ? section.questions.filter((q) => answers[q.id] === q.answer).length : 0),
    [submitted, section, answers]
  );
  const canEnterIntensive = submitted && isGateCleared;
  const cueTime = (s) => formatTimeSec(Math.max(0, s.start - Number(section.clipStart || 0)));

  const focused = section.questions.find((q) => q.number === focusedNumber);
  const cueIndex = isTablet && canEnterIntensive && focused?.evidenceSentenceId != null && !untimedSection
    && section.timingAccuracy !== 'section' && section.audioUrl
    ? sents.findIndex((s) => s.id === focused.evidenceSentenceId && Number.isFinite(s.start)) : -1;
  const questionsColumn = (
    <>
      {deviceMode === 'phone' && (
        <ExamAudioDeck
          section={section}
          stage={stage}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          playbackRate={playbackRate}
          hasStartedExamAudio={hasStartedExamAudio}
          loopSentenceId={loopSentenceId}
          activeSentenceIndex={activeSentenceIndex}
          onTogglePlay={onTogglePlay}
          onSeek={onSeek}
          onSkipBy={onSkipBy}
          onChangeRate={onChangeRate}
          onToggleLoopCurrent={onToggleLoopCurrent}
          onSupplement={onSupplement}
        />
      )}

      {deviceMode === 'phone' && (
        <div className="seg" role="tablist">
          <button type="button" className={`seg-btn ${stage === 'exam' ? 'active' : ''}`} onClick={() => setStage('exam')}>
            {submitted ? '答题与错因' : '做题与选项'}
          </button>
          <button
            type="button"
            className={`seg-btn ${stage === 'intensive' ? 'active' : ''}`}
            disabled={!canShowTranscript}
            title={canShowTranscript ? undefined : submitted ? '保存错因后可查看听力稿' : '交卷后可查看听力稿'}
            onClick={() => setStage('intensive')}
          >
            英语听力稿
          </button>
        </div>
      )}

      {isTablet && !isListenOnly && (
        <QuestionRail questions={section.questions} answers={answers} submitted={submitted} active={focusedNumber} onFocus={focusQuestion}>
          {submitted ? <>
            <button type="button" className="btn-soft" onClick={onResetAttempt}>重做本节</button>
            {onNextSection && <button type="button" className="btn-ink" onClick={onNextSection}>下一节</button>}
          </> : !missingAnswers && <button type="button" className="btn-ink" onClick={handleSubmit}>交卷并核对</button>}
          {submitted && !isGateCleared && <span>还有 {unresolvedWrongIds.length} 题待填错因</span>}
        </QuestionRail>
      )}
      <PracticeCanvas canvas={canvas} surface="questions" layoutKey={submitted}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {!isTablet && submitted && (
        <div className={`err-box ${isGateCleared ? 'done' : ''}`} style={{ color: isGateCleared ? 'var(--ok)' : 'var(--err)' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 600 }}>
            {isGateCleared
              ? wrongQuestions.length === 0
                ? `全部答对 (${correctCount}/${section.questions.length})`
                : `得分 ${correctCount}/${section.questions.length}${requireReasons ? ' · 错因已全部保存' : ' · 错因可按需记录'}`
              : `得分 ${correctCount}/${section.questions.length} · 还剩 ${unresolvedWrongIds.length} 道错题待填原因`}
          </div>
          <div style={{ fontSize: '12.5px', lineHeight: 1.55, opacity: 0.9 }}>
            {isGateCleared
              ? '可以看解析、重听音频，或向 AI 讲师复盘。'
              : '保存本节错因后可查看解析与听力稿。'}
          </div>
          {isGateCleared && (
            <div style={{ display: 'flex', gap: '8px', marginTop: '2px' }}>
              {deviceMode === 'phone' && stage !== 'intensive' && (
                <button type="button" className="btn-warm" style={{ minHeight: '36px', fontSize: '12.5px', padding: '5px 12px' }} onClick={() => setStage('intensive')}>
                  再听一遍
                </button>
              )}
              <button type="button" className="btn-soft" style={{ minHeight: '36px', fontSize: '12.5px' }} onClick={onGoAICoach}>
                问问 AI 助教
              </button>
            </div>
          )}
        </div>
      )}

      {isListenOnly ? (
        <section className="coach-card" data-testid="listening-intensive-guide">
          <h3>精听与听写训练</h3>
          <p style={{ margin: '6px 0', lineHeight: 1.65 }}>
            {section.topic || section.label} · 音频时长 {formatTimeSec(duration || section.durationSec || 180)} · 共 {sents.length} 句同步听力稿
          </p>
          <p style={{ margin: '0 0 12px', fontSize: '12.5px', color: 'var(--muted)', lineHeight: 1.6 }}>
            {untimedSection ? '音频和原文可以分开练习。' : '轻点句子左侧的时间，跳到对应原声。打开单句循环，可以反复听这一句。'}轻点单词即可查词。
          </p>
          <div className="coach-actions">
            <button
              type="button"
              className="btn-warm"
              onClick={() => {
                if (transcriptBlurred) onRevealTranscript?.();
                setTranscriptHidden((prev) => !prev);
              }}
            >
              {transcriptBlurred ? '显示听力稿' : '隐藏听力稿'}
            </button>
            <button type="button" className="btn-soft" onClick={onGoAICoach}>
              问问 AI 助教
            </button>
          </div>
        </section>
      ) : (
        <>
          {section.questions.map((q) => (
            <ExamQuestionItem
              key={q.id}
              q={q}
              picked={answers[q.id]}
              submitted={submitted}
              saved={savedReasonIds.includes(q.id)}
              requireReasons={requireReasons}
              isGateCleared={isGateCleared}
              externalDraft={reasonDrafts[q.id]?.text ?? (isTablet ? errorMemories.find((m) => m.questionId === q.id)?.userReason : undefined)}
              inkSig={inkSigFor([`q_${q.id}`, ...Object.keys(q.options).map((letter) => `opt_${q.id}_${letter}`)])}
              marks={stableMarks}
              vocabMap={vocabMap}
              dictData={dictData}
              renderTokens={renderMarkedTokens}
              shouldConsumeClick={ink.shouldConsumeSuppressedClick}
              onOptBadgeDown={ink.handleOptBadgePointerDown}
              onSelectAnswer={stableSelectAnswer}
              onUpdateDraft={stableUpdateDraft}
              onSaveReason={stableSaveReason}
            />
          ))}

          {(!isTablet || (missingAnswers > 0 && !submitted)) && (submitted ? (
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" className="btn-soft" onClick={onResetAttempt}>重做本节</button>
              {onNextSection && <button type="button" className="btn-ink" onClick={onNextSection}>下一节</button>}
            </div>
          ) : missingAnswers ? (
            <div className="coach-card">
              <p className="coach-meta" role="status">{answerProgress || `${missingAnswers} 题暂无参考答案，可先作答。`}</p>
              <div className="coach-actions">
                {onSupplement && <button type="button" className="btn-soft" onClick={onSupplement}>补传答案</button>}
                {onFillMissingAnswers && <button type="button" className="btn-ink" disabled={Boolean(answerProgress)} onClick={onFillMissingAnswers}>AI 补答案</button>}
              </div>
            </div>
          ) : (
            <button type="button" className="btn-ink" style={{ width: '100%' }} onClick={handleSubmit}>
              提交答案并立即校验
            </button>
          ))}
        </>
      )}
      </div>
      </PracticeCanvas>
    </>
  );

  const hasTranslations = React.useMemo(() => section.sentences?.some((s) => s.zh), [section]);

  const intensiveColumn = (
    <div className="listening-studio" data-gated={!canShowTranscript} data-playing={isPlaying} data-hidden={transcriptBlurred} style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%', minHeight: 0 }}>
      {deviceMode === 'tablet' && (
        <div style={{ flexShrink: 0 }}>
          <ExamAudioDeck
            showCover={!canShowTranscript}
            section={section}
            stage={canShowTranscript && (!section.timingAccuracy || section.timingAccuracy === 'sentence') ? 'intensive' : 'exam'}
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={duration}
            playbackRate={playbackRate}
            hasStartedExamAudio={hasStartedExamAudio}
            loopSentenceId={loopSentenceId}
            activeSentenceIndex={activeSentenceIndex}
            onTogglePlay={onTogglePlay}
            onSeek={onSeek}
            onSkipBy={onSkipBy}
            onChangeRate={onChangeRate}
            onToggleLoopCurrent={onToggleLoopCurrent}
            onSupplement={onSupplement}
          />
        </div>
      )}

      {!canShowTranscript ? (
        <p role="status" className="coast-gate"><IconLock size={15} />{submitted ? '保存必填错因后可查看听力稿' : '交卷后开放听力稿，可在设置中允许提前查看'}</p>
      ) : <>
      {section.timingAccuracy === 'untimed' && <p className="coach-meta">上游没有逐句时间戳。音轨和原文可分别练习。</p>}
      {section.timingAccuracy === 'section' && <p className="coach-meta">此题源有整段音频，尚无逐句对齐的原文。</p>}
      <div className="transcript-controls">
        <div className="t-display" role="group" aria-label="听力稿显示">
          <button type="button" data-testid="toggle-transcript-blur"
            aria-pressed={!transcriptBlurred} aria-label={transcriptBlurred ? '显示听力稿' : '隐藏听力稿'}
            onClick={() => {
              if (transcriptBlurred) onRevealTranscript?.();
              setTranscriptHidden((prev) => !prev);
            }}>
            <IconEye size={17} /><span>{transcriptBlurred ? '显示听力稿' : '听力稿'}</span>
          </button>
          {!transcriptBlurred && hasTranslations && (
            <button type="button" data-testid="toggle-transcript-zh" aria-pressed={showZhSubtitles}
              aria-label={showZhSubtitles ? '隐藏译文' : '显示译文'} onClick={() => setShowZhSubtitles(!showZhSubtitles)}>
              <IconTranslate size={17} /><span>译文</span>
            </button>
          )}
        </div>
        {userScrolledAway && activeSentenceIndex >= 0 && (
          <button type="button" className="t-sync" data-testid="sync-scroll-btn"
            aria-label={`回到当前句（第 ${activeSentenceIndex + 1} 句）`}
            onClick={() => {
              autoFollowRef.current = true;
              setUserScrolledAway(false);
              scrollTranscriptToIdx(activeSentenceIndex, true);
            }}>
            <IconRotateBack size={17} /><span>回到当前句</span>
          </button>
        )}
        {isTablet && canEnterIntensive && (
          <div className="cue-actions">
            {cueIndex >= 0 && <button type="button" data-testid="replay-question"
              aria-label={`重听第 ${focusedNumber} 题 · ${cueTime(sents[cueIndex])}`}
              onClick={() => {
                setTranscriptHidden(false);
                handleSelectTranscriptLine(sents[cueIndex], cueIndex);
              }}>
              <IconHeadphones size={17} /><span>重听 Q{focusedNumber}</span>
            </button>}
            <button type="button" title="错题本" aria-label="错题本" onClick={() => onNavigateTab('mistakes')}><IconBookOpen size={18} /></button>
            <button type="button" title="问 AI 助教" aria-label="问 AI 助教" onClick={onGoAICoach}><IconSparkles size={18} /></button>
          </div>
        )}
      </div>
      {!isTablet && canEnterIntensive && wrongQuestions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', flexShrink: 0 }}>
          {wrongQuestions.map((q) => {
            const sIdx = sents.findIndex((item) => item.id === q.evidenceSentenceId);
            const s = sIdx >= 0 ? sents[sIdx] : null;
            if (!s || untimedSection || !Number.isFinite(s.start) || !section.audioUrl) return null;
            return (
              <button
                key={q.id}
                type="button"
                className="btn-warm"
                style={{ minHeight: '30px', fontSize: '12px', padding: '4px 10px' }}
                onClick={() => handleSelectTranscriptLine(s, sIdx)}
              >
                重听 Q{q.number} ({cueTime(s)})
              </button>
            );
          })}
        </div>
      )}


      {transcriptBlurred && !untimedSection && section.audioUrl && sents.length > 0 && (
        <p className="t-hint">轻点时间，跳到对应原声</p>
      )}

      {/* 音乐软件式自动追踪 + 手动自由上下滚动歌词/听力稿流 */}
      <div
        ref={transcriptFeedRef}
        data-testid="transcript-feed"
        onPointerDownCapture={() => canvas.setSurface('transcript')}
        className={`t-feed${ink.inkLocked ? ' ink-locked' : ''}`}
        onScroll={() => pauseAutoFollowFromUser(false)}
        onWheel={() => pauseAutoFollowFromUser(true)}
        onTouchMove={() => pauseAutoFollowFromUser(true)}
      >
        <PracticeCanvas canvas={canvas} surface="transcript" drawing={!transcriptBlurred} layoutKey={showZhSubtitles}>
        {sents.length === 0 ? (
          <div style={{ padding: '32px 14px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>
            当前听力节暂无逐句文本记录，可直接使用上方播放器和进度条精听。
          </div>
        ) : (
          <>
            {sents.map((s, idx) => (
              <TranscriptRow
                key={s.id}
                s={s}
                idx={idx}
                isActive={idx === activeSentenceIndex}
                blurred={transcriptBlurred}
                untimed={untimedSection || !section.audioUrl || !Number.isFinite(s.start)}
                showZh={showZhSubtitles}
                clipStart={section.clipStart || 0}
                inkLocked={ink.inkLocked}
                marks={stableMarks}
                inkSig={inkSigFor([`tr_${s.id}`])}
                vocabMap={vocabMap}
                dictData={dictData}
                renderTokens={renderMarkedTokens}
                onSelectLine={stableSelectLine}
                registerSentNode={stableRegisterSent}
              />
            ))}
            <div aria-hidden="true" style={{ height: `${feedPadPx}px`, flexShrink: 0 }} />
          </>
        )}
        </PracticeCanvas>
      </div>
      </>}
    </div>
  );

  const toolbar = (
    <CanvasToolbar canvas={canvas} singlePane={!isTablet}
      surface={!isTablet && stage === 'intensive' ? 'transcript' : 'questions'}
      surfaces={canShowTranscript ? { questions: '题目', transcript: '听力稿' } : { questions: '题目' }} />
  );
  if (isTablet) {
    return (
      <div ref={workspaceRef} className={useMarkLayer ? 'practice-shell reading-mark-paper' : 'practice-shell'}>
        <div className="practice-top">
          <nav className="practice-crumb" aria-label="当前位置">
            <button type="button" className="practice-crumb-root" onClick={() => onNavigateTab && onNavigateTab('library')}
              title="返回真题库">
              <span className="practice-crumb-chev" aria-hidden="true"><IconChevronLeft size={14} /></span>
              <span>真题库</span>
            </button>
            <span className="practice-crumb-sep" aria-hidden="true">/</span>
            <span className="practice-crumb-now">
              {section.label}
              {section.range ? <em>{section.range}</em> : null}
            </span>
          </nav>
          <span className="practice-top-sp" />
          <GestureHelp />
          {toolbar}
        </div>
        <div className="split">
          <div ref={leftPaneRef} className={`pane listening-question-pane${ink.inkLocked ? ' ink-locked' : ''}`}
            onPointerDownCapture={(event) => {
              canvas.setSurface('questions');
              const number = event.target.closest('[data-q-num]')?.dataset.qNum;
              if (number) setFocusedNumber(Number(number));
            }}>{questionsColumn}</div>
          <div ref={rightPaneRef} className={`pane${ink.inkLocked ? ' ink-locked' : ''}${transcriptBlurred ? ' is-locked' : ''}`} style={{ overflow: 'hidden' }}>{intensiveColumn}</div>
        </div>
        {InkOverlaysComp && <InkOverlaysComp ink={ink} />}
      </div>
    );
  }

  return (
    <div ref={workspaceRef} className={useMarkLayer ? 'practice-shell reading-mark-paper' : 'practice-shell'}>
    <div className="practice-top">{toolbar}<GestureHelp /></div>
    <div ref={stage === 'exam' ? leftPaneRef : rightPaneRef} className={`scroller${ink.inkLocked ? ' ink-locked' : ''}`} style={stage === 'intensive' ? { overflow: 'hidden' } : undefined}>
      {stage === 'exam' ? questionsColumn : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%', minHeight: 0 }}>
          <div style={{ flexShrink: 0 }}>
            <ExamAudioDeck
              section={section}
              stage={canShowTranscript && (!section.timingAccuracy || section.timingAccuracy === 'sentence') ? 'intensive' : 'exam'}
              isPlaying={isPlaying}
              currentTime={currentTime}
              duration={duration}
              playbackRate={playbackRate}
              hasStartedExamAudio={hasStartedExamAudio}
              loopSentenceId={loopSentenceId}
              activeSentenceIndex={activeSentenceIndex}
              onTogglePlay={onTogglePlay}
              onSeek={onSeek}
              onSkipBy={onSkipBy}
              onChangeRate={onChangeRate}
              onToggleLoopCurrent={onToggleLoopCurrent}
              onSupplement={onSupplement}
            />
          </div>
          <div className="seg" role="tablist" style={{ flexShrink: 0 }}>
            <button type="button" className="seg-btn" onClick={() => setStage('exam')}>
              {submitted ? '答题与错因' : '做题与选项'}
            </button>
            <button type="button" className="seg-btn active">英语听力稿</button>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {intensiveColumn}
          </div>
        </div>
      )}
      {InkOverlaysComp && <InkOverlaysComp ink={ink} />}
    </div>
    </div>
  );
}

Object.assign(window, { PaperSelectorView, PracticeWorkspace, WordTokens });
