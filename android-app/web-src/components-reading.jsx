/* Reading Comprehension Split Workspace (Section A Banked / Section B Matching / Section C MCQ)
 * With Magic-Pencil / Pointer Ink Engine: Direct Draw, <1.5s Hold-to-Select Translation, 1.5s Bloom+Shatter Eraser
 */
const { useState: useStateR, useEffect: useEffectR, useRef: useRefR } = React;

function readingGapOptions(section) {
  if (section.type !== 'reading_cloze_mc' || (section.subtype !== 'gap_fill' && !section.label?.includes('七选五'))) return null;
  const options = section.questions[0]?.options;
  if (!options?.length) return null;
  const shared = section.questions.every((question) => question.options?.length === options.length
    && question.options.every((option, index) => option.key === options[index].key && option.text === options[index].text));
  return shared ? options : null;
}

function DirectErrorReasonBox({ q, userAns, reasonDraft, setReasonDraft, existingMemory, requireReasons, onSaveErrorReason, onLocate, answerText, showAnalysis = true }) {
  const savedReason = existingMemory?.userReason || '';
  const hasSaved = Boolean(savedReason);
  const externalVal = reasonDraft !== undefined ? reasonDraft : savedReason;
  // 错因草稿本地化：逐键只更新本地 state，不触发整树重渲染；失焦/保存时才同步到全局草稿
  const [localVal, setLocalVal] = useStateR(() => externalVal);
  const lastPushedRef = useRefR(null);
  useEffectR(() => {
    // 外部草稿被外部改变（重做本节清空、换节、保存回读）时回灌本地输入；自身推送产生的回声不回灌
    if ((reasonDraft ?? null) !== (lastPushedRef.current ?? null)) {
      setLocalVal(externalVal);
    }
  }, [reasonDraft, externalVal]);

  const pushDraft = (val) => {
    lastPushedRef.current = val;
    setReasonDraft(val);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div className={hasSaved ? 'err-box done' : 'err-box'}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', gap: '8px' }}>
          <strong style={{ color: hasSaved ? 'var(--ok)' : 'var(--err)' }}>
            {hasSaved ? '已记录错因' : requireReasons ? '填写错因后解锁解析' : '记录错因（选填）'}
          </strong>
          {hasSaved && <span style={{ color: 'var(--ok)', fontSize: '11.5px' }}>再次提交可修改</span>}
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type="text"
            className="inp"
            value={localVal}
            onChange={(e) => setLocalVal(e.target.value)}
            onBlur={() => {
              if (localVal !== (reasonDraft ?? '')) pushDraft(localVal);
            }}
            aria-label={`第 ${q.number} 题错因`}
            placeholder="例如：没看清转折关系 / 词汇词性判断失误 / 定位段落看偏…"
            style={{ flex: 1, minWidth: 0, fontSize: '13px', padding: '8px 10px' }}
          />
          <button
            type="button"
            className="btn-ink"
            style={{ minHeight: '36px', padding: '0 14px', fontSize: '12.5px', flexShrink: 0 }}
            disabled={!localVal.trim()}
            onClick={() => {
              pushDraft(localVal);
              onSaveErrorReason(q, userAns || '', localVal);
            }}
          >
            {hasSaved ? '更新' : '保存'}
          </button>
        </div>
      </div>

      {!showAnalysis ? null : hasSaved || !requireReasons ? (
        <div style={{ padding: '10px 12px', borderRadius: '11px', background: 'var(--soft)', fontSize: '13px', lineHeight: 1.62, display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontWeight: 600, color: 'var(--text)' }}>{q.answerSource === 'ai' ? 'AI 参考答案' : '正解'} {q.answer}{answerText ? ` · ${answerText}` : ''}</span>
            {onLocate && (
              <button
                type="button"
                className="btn-soft"
                style={{ minHeight: '28px', padding: '3px 10px', fontSize: '12px', color: 'var(--accent)', background: 'var(--accent-bg)' }}
                onClick={onLocate}
              >
                原文定位
              </button>
            )}
          </div>
          <div style={{ color: 'var(--muted)' }}>{q.answerRationale || q.officialAnalysis}</div>
        </div>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: 'var(--muted)' }}>
          <span>保存一句错因后即可解锁解析与原文定位</span>
        </div>
      )}
    </div>
  );
}

function ReadingWorkspace({
  paper,
  section,
  theme,
  isCompact,
  answers,
  submitted,
  errorMemories,
  requireReasons,
  canvasSettings,
  onNextSection,
  savedReasonIds,
  reasonDrafts,
  onUpdateDraft,
  vocabMap,
  dictData,
  apiConfig,
  penConfig,
  sectionMarks,
  onUpdateSectionMarks,
  focusTarget,
  onClearFocusTarget,
  onSelectAnswer,
  onSubmitSection,
  onFillMissingAnswers,
  answerProgress,
  onResetSection,
  onSaveErrorReason,
  onWordTap,
  onNavigateTab,
  onShowToast,
  onToggleMastered,
  onAskQuestion,
}) {
  const [mobileView, setMobileView] = useStateR('passage');
  const [activeBlank, setActiveBlank] = useStateR(null);
  const [focusRequest, setFocusRequest] = useStateR(null);
  const [bankDropTarget, setBankDropTarget] = useStateR(null);
  const bankDragRef = useRefR(null);
  const bankDragCopyRef = useRefR(null);
  const bankIgnoreClickRef = useRefR(false);
  const bankLookupRef = useRefR(0);
  const lastBankBlankTapRef = useRefR(null);
  const [highlightPara, setHighlightPara] = useStateR(null);
  const [citationBanner, setCitationBanner] = useStateR(null);
  const passageScrollRef = useRefR(null);
  const questionScrollRef = useRefR(null);
  const canvas = window.usePracticeCanvas(canvasSettings);
  const readingRootRef = useRefR(null);
  const useMarkLayer = canvas.enabled && document.documentElement.hasAttribute('data-ywd-preview');
  const { PracticeCanvas, CanvasToolbar } = window;

  const gapOptions = readingGapOptions(section);
  const isGapFill = Boolean(gapOptions);
  const bankItems = isGapFill ? gapOptions.map(({ key, text }) => ({ key, word: text })) : section.wordBank;
  const hasSharedOptions = isGapFill || section.type === 'reading_banked';
  const isMcCloze = !isGapFill && section.type === 'reading_cloze_mc';
  const isMatching = section.type === 'reading_matching';
  const hasBlanks = hasSharedOptions || isMcCloze;
  const sectionFigures = Array.isArray(section.figures) ? section.figures : [];

  // 卷面指令的文字处理统一走 ReadingTextHygiene：
  // 已安装的旧题包可能还存着带 Directions 的标题/段落，这里再拦一次。
  const hygiene = window.ReadingTextHygiene;
  const sectionTitle = hygiene ? hygiene.cleanTitle(section.title, section) : section.title;
  // 纯指令段（Directions / Question 51 to 55 are based on...）不渲染，但保留下标，不影响批注寻址。
  // 段落匹配题的 A/B/C 字母是作答依据，结构不能缺号，故不参与隐藏。
  const visibleParagraphs = (section.paragraphs || []).map((para, index) => ({ para, index }))
    .filter(({ para }) => isMatching || !(hygiene && hygiene.isHiddenParagraph(para)));
  // 界面上显示的段号按可见顺序连续编号；data-para-key 与批注仍用原始下标，两套互不干扰
  const displayParaNumber = {};
  visibleParagraphs.forEach(({ index }, order) => { displayParaNumber[index] = order + 1; });
  // evidencePara 存的是原始下标，显示前换算成可见序号，避免出现「P1 缺失却写定位第 2 段」
  const displayEvidencePara = (value) => {
    const from = Number(value);
    if (!Number.isInteger(from) || from < 1) return value;
    return displayParaNumber[from - 1] || from;
  };

  const questionsByNum = {};
  section.questions.forEach((q) => {
    questionsByNum[q.number] = q;
  });

  const wordBankMap = {};
  if (bankItems) {
    bankItems.forEach((w) => {
      wordBankMap[w.key] = w.word;
    });
  }

  const inkEntries = React.useMemo(() => {
    const entries = [];
    section.paragraphs.forEach((p, idx) => {
      const pKey = isMatching ? p.label : String(idx + 1);
      const pText = isMatching ? p.text : p;
      entries.push({ key: pKey, text: pText });
    });
    section.questions.forEach((q) => {
      if (q.prompt) entries.push({ key: `q_${q.id}`, text: q.prompt });
      if (Array.isArray(q.options)) {
        q.options.forEach((opt) => {
          if (opt.text) entries.push({ key: `opt_${q.id}_${opt.key}`, text: opt.text });
        });
      }
    });
    return entries;
  }, [section, isMatching]);

  const isQuestionSideKey = (pk) => {
    const s = String(pk || '');
    return s.startsWith('q_') || s.startsWith('opt_');
  };

  const ink = window.useInkSurface({
    entries: inkEntries,
    resetKey: `${paper?.id || ''}::${section?.id || ''}`,
    sectionMarks,
    onUpdateSectionMarks,
    penConfig,
    externalEraser: canvas.enabled,
    readingMarkRoot: useMarkLayer ? readingRootRef : null,
    readingMarkZooms: canvas.zooms,
    submitted,
    theme,
    dictData,
    vocabMap,
    apiConfig,
    onWordTap,
    onShowToast,
    getPaneBoundsForKey: (pk) => {
      const el = isQuestionSideKey(pk) ? questionScrollRef.current : passageScrollRef.current;
      const rect = el ? el.getBoundingClientRect() : null;
      return {
        boundLeft: rect ? rect.left + 12 : 14,
        boundRight: rect ? rect.right - 12 : (window.innerWidth - 14)
      };
    }
  });

  canvas.textInkRef.current = ink;

  // Section switch layout reset
  useEffectR(() => {
    setHighlightPara(null);
    setCitationBanner(null);
    if (isCompact) setActiveBlank(hasSharedOptions ? null : section.questions[0]?.number ?? null);
    bankDragRef.current = null;
    bankIgnoreClickRef.current = false;
    bankLookupRef.current = 0;
    lastBankBlankTapRef.current = null;
    if (bankDragCopyRef.current) bankDragCopyRef.current.hidden = true;
    setBankDropTarget(null);
    if (passageScrollRef.current) passageScrollRef.current.scrollTop = 0;
    if (questionScrollRef.current) questionScrollRef.current.scrollTop = 0;
  }, [paper?.id, section?.id, hasSharedOptions]);


  const scrollToPassagePara = (paraKey) => {
    setHighlightPara(paraKey);
    if (isCompact) setMobileView('passage');
    setTimeout(() => {
      const container = passageScrollRef.current;
      if (!container) return;
      const el = [...container.querySelectorAll("[data-para-key]")].find((node) => node.dataset.paraKey === String(paraKey));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const scrollToQuestionNum = (qNum) => {
    if (hasSharedOptions) setActiveBlank(qNum);
    setTimeout(() => {
      const container = questionScrollRef.current;
      if (!container) return;
      const el = container.querySelector(`[data-q-num="${qNum}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  useEffectR(() => {
    const back = (event) => {
      if (!event.defaultPrevented && isCompact && mobileView === 'questions') {
        setMobileView('passage');
        event.preventDefault();
      }
    };
    window.addEventListener('sparkread-back', back);
    return () => window.removeEventListener('sparkread-back', back);
  }, [isCompact, mobileView]);

  useEffectR(() => {
    if (!focusTarget) return;
    if (focusTarget.sectionId !== section.id || (focusTarget.paperId && focusTarget.paperId !== paper.id)) return;
    if (focusTarget.quote || focusTarget.why) {
      setCitationBanner({
        questionNumber: focusTarget.questionNumber || null,
        paraKey: focusTarget.targetPara || null,
        quote: focusTarget.quote || '',
        why: focusTarget.why || '',
      });
    }
    if (focusTarget.questionNumber) {
      const qObj = questionsByNum[focusTarget.questionNumber];
      if (!isCompact && qObj && !focusTarget.quote && !focusTarget.why) {
        focusQuestion(qObj, 'auto');
        onClearFocusTarget?.();
        return;
      }
      const paraToHit = focusTarget.targetPara || qObj?.evidencePara;
      if (paraToHit != null) scrollToPassagePara(String(paraToHit));
      scrollToQuestionNum(focusTarget.questionNumber);
      if (isCompact) setMobileView(focusTarget.preferPassage ? 'passage' : 'questions');
    } else if (focusTarget.targetPara != null) {
      scrollToPassagePara(String(focusTarget.targetPara));
    }
    if (onClearFocusTarget) onClearFocusTarget();
  }, [focusTarget, paper?.id, section?.id]);

  const answeredCount = section.questions.filter((q) => Boolean(answers[q.id])).length;
  const canReview = (q) => submitted && (answers[q.id] === q.answer || !requireReasons || savedReasonIds.includes(q.id));
  const activeQuestion = questionsByNum[activeBlank];
  const evidence = !isCompact && activeQuestion && canReview(activeQuestion) ? activeQuestion : null;
  const evidenceKey = String(evidence?.evidencePara);
  const evidenceText = evidence?.evidenceQuote && inkEntries.find((e) => e.key === evidenceKey)?.text;
  const evidenceStart = evidenceText ? evidenceText.indexOf(evidence.evidenceQuote) : -1;
  const evidenceRange = evidenceStart >= 0 ? [evidenceStart, evidenceStart + evidence.evidenceQuote.length] : null;

  function focusQuestion(q, behavior = 'smooth') {
    if (!q) return;
    setActiveBlank(q.number);
    const showEvidence = canReview(q) && q.evidencePara != null;
    setHighlightPara(showEvidence ? String(q.evidencePara) : null);
    setFocusRequest({ number: q.number, showEvidence, behavior });
  }

  // 等本次题号和原文高亮一起提交，再定位；重复点当前题也能回到依据句。
  React.useLayoutEffect(() => {
    if (!focusRequest) return;
    const { number, showEvidence, behavior } = focusRequest;
    const pane = passageScrollRef.current;
    const anchor = pane?.querySelector(`[data-blank-number="${number}"]`);
    const paragraph = showEvidence && [...(pane?.querySelectorAll('[data-para-key]') || [])]
      .find((node) => node.dataset.paraKey === evidenceKey);
    const target = anchor || (paragraph && (paragraph.querySelector('.review-evidence') || paragraph));
    if (target) target.scrollIntoView({ block: 'center', behavior });
    const list = questionScrollRef.current;
    const item = list?.querySelector(`[data-q-num="${number}"]`);
    if (item) scrollPracticeQuestion(list, item, behavior);
  }, [focusRequest]);

  // 只在进入题组和交卷状态切换时自动定位，点选答案不能打断阅读。
  useEffectR(() => {
    if (isCompact || focusTarget?.questionNumber) return;
    const target = initialPracticeQuestion(section.questions, answers, submitted, errorMemories);
    if (submitted || answeredCount > 0) focusQuestion(target, 'auto');
    else setActiveBlank(section.questions[0]?.number ?? null);
  }, [paper.id, section.id, submitted, isCompact]);


  const handleSubmit = () => {
    onSubmitSection();
    const firstMissing = section.questions.find((q) => !answers[q.id]);
    if (!firstMissing) return;
    if (!isCompact) return focusQuestion(firstMissing);
    if (hasSharedOptions) {
      setActiveBlank(firstMissing.number);
      if (isCompact) setMobileView('passage');
      requestAnimationFrame(() => passageScrollRef.current
        ?.querySelector(`[data-bank-blank="${firstMissing.number}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    } else {
      scrollToQuestionNum(firstMissing.number);
    }
  };
  const missingAnswers = section.questions.filter((q) => !q.answer).length;
  const hasAiAnswers = section.questions.some((q) => q.answerSource === 'ai');
  const correctCount = submitted
    ? section.questions.filter((q) => answers[q.id] === q.answer).length
    : 0;

  const answersByNum = {};
  section.questions.forEach((q) => {
    answersByNum[q.number] = answers[q.id] || '';
  });

  const memByQuestionId = {};
  errorMemories.forEach((m) => {
    memByQuestionId[m.questionId] = m;
  });

  const handleAssignBankWord = (letter, questionNumber) => {
    if (submitted) return;
    const question = questionsByNum[questionNumber];
    if (!question) return;
    lastBankBlankTapRef.current = null;
    if (isGapFill && letter) {
      for (const other of section.questions) {
        if (other.id !== question.id && answers[other.id] === letter) onSelectAnswer(other.id, '');
      }
    }
    onSelectAnswer(question.id, letter);
    setActiveBlank(question.number);
  };

  const findBankDropTarget = (x, y) => {
    const pane = passageScrollRef.current;
    if (!pane || !pane.contains(document.elementFromPoint(x, y))) return null;
    const paneRect = pane.getBoundingClientRect();
    let target = null;
    let nearest = 22;
    for (const blank of pane.querySelectorAll('[data-bank-blank]')) {
      const rect = blank.getBoundingClientRect();
      const top = Math.max(rect.top, paneRect.top);
      const bottom = Math.min(rect.bottom, paneRect.bottom);
      if (top >= bottom) continue;
      const distance = Math.hypot(
        Math.max(rect.left - x, 0, x - rect.right),
        Math.max(top - y, 0, y - bottom)
      );
      if (distance < nearest) {
        nearest = distance;
        target = Number(blank.dataset.bankBlank);
      }
    }
    return target;
  };

  const startBankDrag = (event, item) => {
    if (submitted || event.button !== 0 || bankDragRef.current) return;
    bankIgnoreClickRef.current = false;
    bankLookupRef.current = 0;
    bankDragRef.current = {
      item, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragging: false
    };
    event.target.setPointerCapture(event.pointerId);
  };

  const moveBankDrag = (event) => {
    const drag = bankDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || bankLookupRef.current === Infinity) return;
    const { clientX, clientY } = event;
    if (!drag.dragging && Math.hypot(clientX - drag.x, clientY - drag.y) <= 14) return;

    drag.dragging = true;
    bankIgnoreClickRef.current = true;
    const copy = bankDragCopyRef.current;
    if (copy) {
      if (copy.hidden) {
        copy.textContent = isGapFill ? drag.item.key : drag.item.word;
        copy.hidden = false;
      }
      copy.style.left = `${clientX}px`;
      copy.style.top = `${clientY}px`;
    }
    setBankDropTarget(findBankDropTarget(clientX, clientY));
  };

  const finishBankDrag = (event) => {
    const drag = bankDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    bankDragRef.current = null;
    if (!drag.dragging) return;
    if (bankDragCopyRef.current) bankDragCopyRef.current.hidden = true;
    setBankDropTarget(null);
    if (event.type === 'pointerup') {
      const target = findBankDropTarget(event.clientX, event.clientY);
      if (target !== null) handleAssignBankWord(drag.item.key, target);
    }
  };

  const renderParaTokens = (pKey) => [useMarkLayer && (
    <span key="mark-layer" className="reading-mark-layer" data-reading-mark-layer={pKey} aria-hidden="true" />
  ), ...ink.renderTokens(pKey, {
    evidenceRange: pKey === evidenceKey ? evidenceRange : null,
    renderBlank: (tok) => {
      const picked = answersByNum[tok.qNum] || '';
      const questionObj = questionsByNum[tok.qNum];
      const mcOptText = isMcCloze && picked && Array.isArray(questionObj?.options)
        ? (questionObj.options.find((o) => o.key === picked)?.text || '')
        : '';
      const pickedWord = (picked && wordBankMap[picked]) || mcOptText;
      const isCorrect = submitted && questionObj && picked === questionObj.answer;
      const isWrong = submitted && questionObj && picked !== questionObj.answer;
      const isActive = activeBlank === tok.qNum;
      const cls = ['blank-slot', isGapFill ? 'sentence-blank' : '', isActive ? 'active' : '', isCorrect ? 'ok' : '', isWrong ? 'err' : '',
        hasSharedOptions && bankDropTarget === tok.qNum ? 'drop-target' : ''].filter(Boolean).join(' ');
      return (
        <button
          key={`b-${pKey}-${tok.idx}`}
          type="button"
          className={cls}
          data-blank-number={tok.qNum}
          data-bank-blank={hasSharedOptions && !submitted ? tok.qNum : undefined}
          aria-pressed={hasSharedOptions ? isActive : undefined}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!isCompact && (submitted || !hasSharedOptions)) return focusQuestion(questionObj);
            setActiveBlank(tok.qNum);
            if (hasSharedOptions) {
              const previous = lastBankBlankTapRef.current;
              const now = performance.now();
              const canClear = !submitted && picked && e.detail > 0 && e.button === 0;
              if (canClear && previous?.number === tok.qNum && now - previous.time <= 350) {
                handleAssignBankWord('', tok.qNum);
              } else {
                lastBankBlankTapRef.current = canClear ? { number: tok.qNum, time: now } : null;
              }
            } else {
              scrollToQuestionNum(tok.qNum);
              if (isCompact) setMobileView('questions');
            }
          }}
          title={`第 ${tok.qNum} 题${hasSharedOptions && picked && !submitted ? '，双击清空' : ''}`}
        >
          <span>{tok.qNum}</span>
          <span>{pickedWord ? (isGapFill ? picked : `${picked}·${pickedWord}`) : '____'}</span>
        </button>
      );
    }
  })];

  const PenToolbar = window.InkPenToolbar;
  const renderFigure = (fig, idx) => (
    <figure key={`fig-${idx}`} style={{ margin: '2px 0 6px', textAlign: 'center' }}>
      <img
        src={fig.src}
        alt={fig.alt || '试卷题图'}
        style={{
          maxWidth: '100%',
          width: fig.width ? `${Math.min(680, Math.max(160, fig.width * 1.4))}px` : '100%',
          borderRadius: '10px',
          border: '1px solid var(--line)',
          background: '#fff',
        }}
      />
    </figure>
  );

  // ---------- LEFT PANE: READING PASSAGE ----------
  const passagePane = (
    <div
      ref={passageScrollRef}
      className={`pane${ink.inkLocked ? ' ink-locked' : ''}`}
      data-testid="reading-passage-pane"
      onPointerDownCapture={() => canvas.setSurface('passage')}
      style={isCompact ? { display: mobileView === 'passage' ? 'flex' : 'none' } : undefined}
    >
      {citationBanner && (
        <div className="reading-citation-banner" data-testid="reading-citation-banner" role="status">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="reading-citation-title">
              AI 讲师原文定位
              {citationBanner.questionNumber ? ` · Q${citationBanner.questionNumber}` : ''}
              {citationBanner.paraKey ? ` · P${citationBanner.paraKey}` : ''}
            </div>
            {citationBanner.quote && <div className="reading-citation-quote">“{citationBanner.quote}”</div>}
            {citationBanner.why && <div className="reading-citation-why">{citationBanner.why}</div>}
          </div>
          <button
            type="button"
            className="reading-citation-close"
            aria-label="关闭原文定位提示"
            onClick={() => { setCitationBanner(null); setHighlightPara(null); }}
          >
            ×
          </button>
        </div>
      )}
      <PracticeCanvas canvas={canvas} surface="passage" layoutKey={submitted}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent)' }}>{section.label} · {section.range}</span>
          <h2 style={{ fontFamily: 'var(--serif)', fontSize: '18px', fontWeight: 700, lineHeight: 1.35 }}>
            {sectionTitle}
          </h2>
        </div>

      </div>

      {hasSharedOptions && !submitted && (
        <div className="bank-blank-controls">
          <span>{!isCompact && activeBlank !== null
            ? `第 ${activeBlank} 空 · ${isGapFill ? '点选或拖入句子' : '点选或拖入单词'}，双击已填空格清空`
            : activeBlank === null
            ? (isGapFill ? '点正文空格后选句，也可拖选项字母到空格旁' : '点正文空格后选词，也可把词拖到空格旁')
            : `第 ${activeBlank} 空 · 点${isGapFill ? '选项' : '备选词'}填入${answersByNum[activeBlank] ? '，双击空格清空' : ''}`}</span>
          {answersByNum[activeBlank] && (
            <button type="button" className="btn-soft" onClick={() => handleAssignBankWord('', activeBlank)}>
              清空此空
            </button>
          )}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {sectionFigures.filter((fig) => !Number.isInteger(fig.afterParagraph) || fig.afterParagraph < 0).map(renderFigure)}
        {visibleParagraphs.map(({ para: p, index: idx }, order) => {
          const pKey = isMatching ? p.label : String(idx + 1);
          const isHighlighted = !evidenceRange && String(highlightPara) === pKey;
          return (
            <React.Fragment key={pKey}>
              <div
                data-para-key={pKey}
                data-canvas-anchor={`p:${pKey}`}
                className={`r-para r-para-ink${isHighlighted ? ' active' : ''}${ink.inkLocked ? ' ink-locked' : ''}`}
              >
                {!hasBlanks && (
                  // 段落编号按可见顺序连续，隐藏指令段后不会出现 P1 缺失
                  <span className="r-para-badge">{isMatching ? p.label : `P${order + 1}`}</span>
                )}
                {renderParaTokens(pKey)}
              </div>
              {sectionFigures.filter((fig) => fig.afterParagraph === idx).map(renderFigure)}
            </React.Fragment>
          );
        })}
        {sectionFigures.filter((fig) => Number.isInteger(fig.afterParagraph) && fig.afterParagraph >= section.paragraphs.length).map(renderFigure)}
      </div>
      </PracticeCanvas>
    </div>
  );

  const wordBank = hasSharedOptions && bankItems && (isCompact || !submitted) && (
    <div className={`word-bank${isCompact ? ' compact' : ''}${isGapFill ? ' gap-options' : ''}`}>
      <span className="word-bank-label">{isGapFill ? `${bankItems.length} 个备选句` : `${bankItems.length} 词备选库`}</span>
      <div className="wb-grid">
        {bankItems.map((item) => {
          const usedBy = isGapFill && section.questions.find((q) => answers[q.id] === item.key)?.number;
          return (
            <button
              key={item.key}
              type="button"
              className="wb-chip"
              aria-disabled={submitted || undefined}
              data-bank-word={item.key}
              data-bank-used={usedBy || undefined}
              onPointerDown={(event) => startBankDrag(event, item)}
              onPointerMove={moveBankDrag}
              onPointerUp={finishBankDrag}
              onPointerCancel={finishBankDrag}
              onLostPointerCapture={finishBankDrag}
              onContextMenu={(event) => event.preventDefault()}
              onClick={(event) => {
                if (submitted || (event.detail && bankIgnoreClickRef.current)) return;
                if (bankLookupRef.current && performance.now() - bankLookupRef.current < 500) {
                  bankLookupRef.current = 0;
                  return;
                }
                if (activeBlank === null) {
                  onShowToast?.('先点正文里的空格');
                  return;
                }
                handleAssignBankWord(item.key, activeBlank);
              }}
            >
              <span className="wb-letter">{item.key}</span>
              <span className="wb-word">
                {window.InteractiveWordText ? (
                  <window.InteractiveWordText
                    text={item.word}
                    vocabMap={vocabMap}
                    dictData={dictData}
                    onWordTap={onWordTap}
                    onSelectPhrase={ink.handleSelectPhraseExternal}
                    requireHold={true}
                    suppressClickRef={bankLookupRef}
                  />
                ) : item.word}
              </span>
              {usedBy && <span className="wb-used">第 {usedBy} 空</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  // ---------- RIGHT PANE: QUESTIONS & DIRECT ERROR REASON ----------
  const validMatchLabels = isMatching
    ? (Array.isArray(section.matchChoices) && section.matchChoices.length ? section.matchChoices : section.paragraphs.map((p) => p.label))
    : [];

  function renderReview(q, mem) {
    const chosen = answers[q.id];
    const wrong = chosen !== q.answer;
    const option = (letter) => wordBankMap[letter] || q.options?.find((o) => o.key === letter)?.text
      || (isMatching && section.matchChoices && section.paragraphs.some((p) => /^P\d+$/.test(p.label))
        ? section.paragraphs.find((p) => p.label === letter)?.text : '');
    const analysis = q.answerRationale || q.officialAnalysis;
    const quote = q.evidenceQuote?.replace(/\[\[BLANK:(\d+)\]\]/g, '〔$1〕');
    const next = section.questions.find((other) => other.number > q.number && answers[other.id] !== other.answer
      && !memByQuestionId[other.id]?.masteredAt);
    return (
      <div className="answer-review">
        {wrong && <div className="review-choice missed"><b>你选 {chosen}</b><span>{option(chosen)}</span></div>}
        <div className="review-choice correct"><b>{q.answerSource === 'ai' ? 'AI 参考' : '正解'} {q.answer}</b><span>{option(q.answer)}</span></div>
        {q.evidencePara != null && (
          <button type="button" className="review-locate" onClick={() => focusQuestion(q)}>
            <IconBookOpen size={16} /> 原文定位 · 第 {displayEvidencePara(q.evidencePara)} 段
          </button>
        )}
        {quote && <blockquote>{quote}</blockquote>}
        <p>{analysis || (quote ? '可结合原文依据核对选项。' : '这道题暂时没有详细解析。')}</p>
        {wrong && q.distractors?.[chosen] && <p className="missed">{chosen} 项 · {q.distractors[chosen]}</p>}
        <div className="review-actions">
          <button type="button" onClick={() => onAskQuestion(q)}>问 AI 这题</button>
          {wrong && mem && <button type="button" onClick={() => onToggleMastered(mem.id)}>
            {mem.masteredAt ? '撤销掌握' : '标记掌握'}
          </button>}
          {wrong && next && <button type="button" onClick={() => focusQuestion(next)}>下一道错题 <IconArrowRight size={14} /></button>}
        </div>
      </div>
    );
  }


  const pending = section.questions.filter((q) => submitted && answers[q.id] !== q.answer && !memByQuestionId[q.id]?.masteredAt);
  const questionsPane = (
    <div
      ref={questionScrollRef}
      className={`pane${ink.inkLocked ? ' ink-locked' : ''}`}
      data-testid="reading-questions-pane"
      onPointerDownCapture={() => canvas.setSurface('questions')}
      style={isCompact ? { display: mobileView === 'questions' ? 'flex' : 'none' } : undefined}
    >
      {!isCompact && (
        <QuestionRail questions={section.questions} active={activeBlank} submitted={submitted} answers={answers}
          onFocus={focusQuestion} scoreLabel={hasAiAnswers ? '按参考答案答对' : undefined} pending={pending.length}>
          {submitted ? <>
            <button type="button" className="btn-soft" onClick={onResetSection}>重做本节</button>
            {onNextSection && <button type="button" className="btn-ink" onClick={onNextSection}>下一节</button>}
          </> : missingAnswers ? <>
            <span role="status">{answerProgress || `${missingAnswers} 题暂无答案`}</span>
            {onFillMissingAnswers && <button type="button" className="btn-ink" disabled={Boolean(answerProgress)} onClick={onFillMissingAnswers}>AI 补答案</button>}
          </> : <button type="button" className="btn-ink" onClick={handleSubmit}>交卷并核对</button>}
        </QuestionRail>
      )}
      <PracticeCanvas canvas={canvas} surface="questions" layoutKey={submitted}>
      {/* Top Progress / Submit Bar */}
      {isCompact && <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
        padding: '10px 12px', borderRadius: '12px', background: 'var(--surface)', border: '1px solid var(--line)', flexWrap: 'wrap',
      }}>
        <div style={{ fontSize: '13px', fontWeight: 600 }}>
          {submitted ? (
            <span>{hasAiAnswers ? '按参考答案核对' : '本节得分'} <strong style={{ color: correctCount === section.questions.length ? 'var(--ok)' : 'var(--accent)' }}>{correctCount} / {section.questions.length}</strong></span>
          ) : (
            <span>作答进度 {answeredCount} / {section.questions.length}</span>
          )}
          {!submitted && missingAnswers > 0 && (
            <div className="coach-meta" role="status">{answerProgress || `${missingAnswers} 题暂无参考答案，可先作答`}</div>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {submitted ? (
            <>
              <button type="button" className="btn-soft" onClick={onResetSection}>重做本节</button>
              {onNextSection && <button type="button" className="btn-ink" onClick={onNextSection}>下一节</button>}
            </>
          ) : missingAnswers > 0 ? (
            onFillMissingAnswers && <button type="button" className="btn-ink" disabled={Boolean(answerProgress)} onClick={onFillMissingAnswers}>AI 补答案</button>
          ) : (
            <button
              type="button"
              className="btn-ink"
              style={{ minHeight: '36px', padding: '6px 14px', fontSize: '13px' }}
              onClick={handleSubmit}
            >
              交卷并核对 ({answeredCount}/{section.questions.length})
            </button>
          )}
        </div>
      </div>}

      {!hasBlanks && hasSharedOptions && !submitted && (
        <p className="reading-micro-hint">
          轻点选项作答 · 长按单词查词 · 长按选项字母选句翻译
        </p>
      )}

      {!isCompact && wordBank}

      {/* Question Items */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {(!hasSharedOptions || submitted) && section.questions.map((q) => {
          const picked = answers[q.id] || '';
          const isCorrect = submitted && picked === q.answer;
          const isWrong = submitted && picked !== q.answer;
          const mem = memByQuestionId[q.id];
          const reviewing = !isCompact && canReview(q);
          const Options = reviewing ? 'details' : React.Fragment;

          return (
            <div key={q.id} data-q-num={q.number} data-canvas-anchor={`q:${q.id}`} className="q-item"
              onPointerDownCapture={!isCompact && !submitted ? () => setActiveBlank(q.number) : undefined}>
              <div className="q-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: '13px' }}>Q{q.number}</span>
                  {hasBlanks && !reviewing && (
                    <button
                      type="button"
                      className="btn-soft"
                      style={{
                        minHeight: '24px', padding: '2px 8px', fontSize: '11.5px',
                        color: activeBlank === q.number ? 'var(--accent)' : 'var(--muted)',
                        background: activeBlank === q.number ? 'var(--accent-bg)' : 'var(--soft)',
                      }}
                      onClick={() => {
                        setActiveBlank(q.number);
                        scrollToPassagePara(String(q.evidencePara || 1));
                      }}
                    >
                      {activeBlank === q.number ? '当前聚焦 · 看空格' : '定位空格'}
                    </button>
                  )}
                  {isCompact && !hasBlanks && submitted && isCorrect && q.evidencePara && (
                    <button
                      type="button"
                      className="btn-soft"
                      style={{ minHeight: '24px', padding: '2px 8px', fontSize: '11.5px', color: 'var(--accent)', background: 'var(--accent-bg)' }}
                      onClick={() => scrollToPassagePara(String(q.evidencePara))}
                    >
                      定位第 {displayEvidencePara(q.evidencePara)} 段
                    </button>
                  )}
                </div>
                {submitted && (
                  <span style={{ fontWeight: 600, color: isCorrect ? 'var(--ok)' : 'var(--err)' }}>
                    {isCorrect ? '✓ 正确' : `✗ 错选 (${picked || '未选'})`}
                  </span>
                )}
              </div>

              {isCompact && hasSharedOptions && picked && (
                <div className="coach-meta">已填 {wordBankMap[picked] || picked}</div>
              )}
              {!hasSharedOptions && q.prompt && (
                <div className="q-stem r-para-ink" onContextMenu={(e) => e.preventDefault()}>
                  {renderParaTokens(`q_${q.id}`)}
                </div>
              )}
              {reviewing && renderReview(q, mem)}
              {!hasSharedOptions && <Options>
                {reviewing && <summary>查看所有选项</summary>}
                {isMatching ? (
                  <div className="match-grid">
                    {validMatchLabels.map((lbl) => {
                      const isSel = picked === lbl;
                      let cls = 'match-btn';
                      if (submitted) {
                        if (lbl === q.answer) cls += ' ok';
                        else if (isSel && lbl !== q.answer) cls += ' err';
                      } else if (isSel) {
                        cls += ' selected';
                      }
                      return (
                        <button
                          key={lbl}
                          type="button"
                          className={cls}
                          aria-pressed={isSel}
                          disabled={submitted}
                          onClick={() => onSelectAnswer(q.id, lbl)}
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                    {q.options.map((opt) => {
                      const optKey = `opt_${q.id}_${opt.key}`;
                      const isSel = picked === opt.key;
                      let cls = 'opt';
                      if (submitted) {
                        if (opt.key === q.answer) cls += ' ok';
                        else if (isSel && opt.key !== q.answer) cls += ' err';
                      } else if (isSel) {
                        cls += ' selected';
                      }
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          aria-disabled={submitted || undefined}
                          aria-pressed={isSel}
                          data-canvas-anchor={optKey}
                          className={cls}
                          onContextMenu={(e) => e.preventDefault()}
                          onClick={() => {
                            if (ink.shouldConsumeSuppressedClick(optKey)) return;
                            if (submitted) return;
                            onSelectAnswer(q.id, opt.key);
                          }}
                        >
                          <span
                            className="opt-k"
                            onPointerDown={(e) => ink.handleOptBadgePointerDown(e, optKey, opt.key)}
                            title="短按选此项 · 长按 0.25s 选中整句翻译"
                          >
                            {opt.key}
                          </span>
                          <span className="opt-t r-para-ink" onContextMenu={(e) => e.preventDefault()}>
                            {renderParaTokens(optKey)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Options>}

              {isCompact && submitted && isCorrect && (q.answerSource === 'ai' || q.officialAnalysis) && (
                <div style={{ fontSize: '12.5px', lineHeight: 1.55, color: 'var(--muted)', padding: '8px 10px', borderRadius: '10px', background: 'var(--ok-bg)' }}>
                  <strong style={{ color: 'var(--ok)' }}>{q.answerSource === 'ai' ? `AI 参考答案 ${q.answer} ` : '解析：'}</strong>{q.answerRationale || q.officialAnalysis}
                </div>
              )}

              {submitted && isWrong && (
                <DirectErrorReasonBox
                  q={q}
                  showAnalysis={isCompact}
                  userAns={picked}
                  reasonDraft={reasonDrafts[q.id]?.text ?? (!isCompact ? mem?.userReason : undefined)}
                  setReasonDraft={(val) => onUpdateDraft(q.id, val)}
                  existingMemory={savedReasonIds.includes(q.id) ? mem : null}
                  requireReasons={requireReasons}
                  onSaveErrorReason={onSaveErrorReason}
                  onLocate={q.evidencePara != null ? () => scrollToPassagePara(String(q.evidencePara)) : null}
                  answerText={isGapFill ? wordBankMap[q.answer] : undefined}
                />
              )}
            </div>
          );
        })}

        {isCompact && submitted && errorMemories.some((m) => m.paperId === paper.id && m.sectionId === section.id) && (
          <button type="button" className="btn-warm" onClick={() => onNavigateTab('ai')}>
            请 AI 教练结合错因与原文复盘本节
          </button>
        )}
      </div>
      </PracticeCanvas>
    </div>
  );

  const InkOverlaysComp = window.InkOverlays;

  return (
    <div ref={readingRootRef} data-review={submitted} className={`reading-root${useMarkLayer ? ' reading-mark-paper' : ''}`} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
      <div className="reading-tools">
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
        <span className="reading-tools-sp" />
        {!isCompact && submitted && <button type="button" className="to-mistakes" onClick={() => onNavigateTab('mistakes')}>错题本</button>}
        <GestureHelp />
        <CanvasToolbar canvas={canvas} singlePane={isCompact} surface={mobileView === 'questions' ? 'questions' : 'passage'}
          surfaces={{ passage: '原文', questions: '题目' }} />
      </div>
      {isCompact && (
        <window.GooTabs className="reading-switch" ariaLabel="阅读与答题" value={mobileView}
          items={[
            { id: 'passage', label: '阅读原文' },
            { id: 'questions', label: `${hasSharedOptions && !submitted ? '交卷' : '答题与错因'} (${answeredCount}/${section.questions.length})` }
          ]}
          onChange={(view) => { canvas.setSurface(view); setMobileView(view); }} />
      )}
      <div className="split reading">
        {passagePane}
        {questionsPane}
      </div>
      {isCompact && mobileView === 'passage' && wordBank}
      {hasSharedOptions && !submitted && ReactDOM.createPortal(
        <div ref={bankDragCopyRef} className="wb-drag-copy" aria-hidden="true" hidden />,
        document.body
      )}

      {InkOverlaysComp && <InkOverlaysComp ink={ink} />}
    </div>
  );
}

window.ReadingWorkspace = ReadingWorkspace;
