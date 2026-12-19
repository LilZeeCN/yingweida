/* ==========================================================================
   无框书房 · Shell（2026-11-30 重构）
   --------------------------------------------------------------------------
   旧版：左侧 96px 常驻导航 + 顶部常驻栏（标题 / 内测剩余 / 积分 / 主题）。
   新版：框架退场，只留三样东西——
     1. 左上角书房索引按钮（唯一常驻入口）；
     2. 按需展开的「书房索引」抽屉（导航 / 今日状态 / 主题都在里面）；
     3. 属于内容的 editorial masthead（大衬线标题 + 副题 + 右侧动作）。
   阅读 / 精听 / 原版书这三个专注页干脆没有框架，只在页内留极小的索引与换卷。
   ========================================================================== */

function SparkReadMark({ className, label }) {
  return (
    <span className={`brand-mark ${className}`} role={label ? 'img' : undefined}
      aria-label={label} aria-hidden={label ? undefined : true}>
      <span className="brand-pages" />
      <span className="brand-wave"><i /><i /><i /></span>
    </span>
  );
}

/** 手势说明气泡：取代过去横在正文上方的长提示条。 */
function GestureHelp({ label = '手势与划线说明' }) {
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef(null);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    };
    const dismiss = (event) => {
      if (event.type !== 'sparkread-back' && event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      wrapRef.current?.querySelector('button')?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', dismiss);
    window.addEventListener('sparkread-back', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', dismiss);
      window.removeEventListener('sparkread-back', dismiss, true);
    };
  }, [open]);
  return (
    <span ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button type="button" className="gh-pill" aria-label={label} aria-expanded={open}
        onClick={() => setOpen((v) => !v)}>?</button>
      {open && (
        <div className="gh-pop" role="dialog" aria-label={label}>
          <h4>手势与划线</h4>
          <dl>
            <dt>轻点单词</dt><dd>查词；在正文里轻点是查词，不是选中。</dd>
            <dt>手写笔横划</dt><dd>给句子划重点线；竖划翻到下一节。</dd>
            <dt>长按后拖动</dt><dd>未满环＝选句翻译；等满圆环＝切到橡皮，划哪擦哪。</dd>
            <dt>双指</dt><dd>缩放与平移画布，点上方比例可复位。</dd>
          </dl>
          <p style={{ margin: '10px 0 0', color: 'var(--muted)', fontSize: '11.5px' }}>
            划线样式、颜色与橡皮长按时长都在「设置 › 划线与手势」里调整。
          </p>
        </div>
      )}
    </span>
  );
}

function AndroidShell({
  isNativeApp,
  deviceMode,
  setDeviceMode,
  theme,
  setTheme,
  themeMode,
  setThemeMode,
  activeTab,
  setActiveTab,
  activeDomain,
  unresolvedCount,
  reviewCount,
  vocabCount = 0,
  pageTitle,
  pageSubtitle,
  headerActions,
  showMasthead = true,
  hideChrome = false,
  children,
  overlaySheet,
  toastMsg
}) {
  const isBeta = Boolean(window.isBetaEdition?.());
  const useCloud = Boolean(window.useCloudProxyMode?.());
  const isHubLocked = Boolean(window.YWD_BUILD?.lockHub);
  const isStudyRoom = document.documentElement.hasAttribute('data-ywd-preview');
  const [navOpen, setNavOpen] = React.useState(false);
  const [headerPoints, setHeaderPoints] = React.useState(() => window.__ywdCloudStatus?.totalAvailable ?? null);
  const [cloudStatus, setCloudStatus] = React.useState(() => window.__ywdCloudStatus || null);
  const [updateState, setUpdateState] = React.useState(() => window.getInAppUpdateState?.() || { phase: 'idle' });
  const [dismissedUpdateVer, setDismissedUpdateVer] = React.useState(() => {
    try { return localStorage.getItem('ywd_dismissed_update_ver') || ''; } catch { return ''; }
  });
  const sheetRef = React.useRef(null);
  const sealRef = React.useRef(null);

  React.useEffect(() => {
    const onUpd = (ev) => {
      if (ev?.detail && typeof ev.detail === 'object') {
        setUpdateState(ev.detail);
      }
    };
    window.addEventListener('ywd-update-state', onUpd);
    if (!useCloud) return () => window.removeEventListener('ywd-update-state', onUpd);
    const onStatus = (ev) => {
      if (ev?.detail && typeof ev.detail.totalAvailable === 'number') {
        setHeaderPoints(ev.detail.totalAvailable);
        setCloudStatus(ev.detail);
      }
    };
    window.addEventListener('ywd-cloud-status', onStatus);
    if (!window.__ywdCloudStatus) {
      window.fetchCloudStatus?.().then((st) => {
        if (st && typeof st.totalAvailable === 'number') {
          setHeaderPoints(st.totalAvailable);
          setCloudStatus(st);
        }
      }).catch(() => {});
    }
    return () => {
      window.removeEventListener('ywd-update-state', onUpd);
      window.removeEventListener('ywd-cloud-status', onStatus);
    };
  }, [useCloud]);

  const updateUi = window.getUpdateUiModel
    ? window.getUpdateUiModel(cloudStatus, updateState)
    : { visible: false };
  const hasUpdate = Boolean(updateUi.visible);

  const dismissUpdateRibbon = (ver) => {
    const clean = String(ver || updateUi.targetVersion || cloudStatus?.latestApp?.version || '').trim();
    if (!clean) return;
    setDismissedUpdateVer(clean);
    try { localStorage.setItem('ywd_dismissed_update_ver', clean); } catch {}
  };

  // 抽屉打开时：Esc 关闭、焦点收进抽屉、锁住背景滚动
  React.useEffect(() => {
    if (!navOpen) return;
    const close = () => {
      sealRef.current?.focus({ preventScroll: true });
      setNavOpen(false);
    };
    const back = (e) => { e.preventDefault(); e.stopImmediatePropagation(); close(); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key !== 'Tab') return;
      const buttons = sheetRef.current?.querySelectorAll('button:not(:disabled):not([tabindex="-1"])');
      if (!buttons?.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('sparkread-back', back, true);
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => {
      const first = sheetRef.current?.querySelector('button');
      first?.focus?.({ preventScroll: true });
    }, 60);
    return () => {
      window.removeEventListener('sparkread-back', back, true);
      document.removeEventListener('keydown', onKey);
      clearTimeout(t);
    };
  }, [navOpen]);

  // 左缘轻扫唤出索引：只在最左 22px 起手，避免和正文划线/翻页冲突
  React.useEffect(() => {
    if (hideChrome) return;
    const root = document.querySelector('.app-col');
    if (!root) return;
    let tracking = false;
    let startX = 0;
    let startY = 0;
    const onStart = (e) => {
      const touch = e.touches?.[0];
      if (!touch) return;
      tracking = touch.clientX <= 22;
      startX = touch.clientX;
      startY = touch.clientY;
    };
    const onEnd = (e) => {
      if (!tracking) return;
      tracking = false;
      const touch = e.changedTouches?.[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = Math.abs(touch.clientY - startY);
      if (dx > 64 && dy < 56) setNavOpen(true);
    };
    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchend', onEnd);
    };
  }, [hideChrome]);

  /* 滚动条只在滚动时露出：scroll 不冒泡，用捕获阶段一次挂全局；
     滑动停止 900ms 后收起，轨迹槽位保留，宽度不跳。 */
  React.useEffect(() => {
    let timer = 0;
    const onScroll = () => {
      const root = document.body;
      if (!root) return;
      if (!root.classList.contains('is-scrolling')) root.classList.add('is-scrolling');
      clearTimeout(timer);
      timer = setTimeout(() => root.classList.remove('is-scrolling'), 900);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      clearTimeout(timer);
    };
  }, []);

  const betaDays = window.getBetaDaysLeft ? window.getBetaDaysLeft() : null;
  const navItems = [
    { id: 'library', label: '真题库', icon: IconLibrary, meta: '' },
    { id: 'books', label: '书架', icon: window.IconBookshelf || IconBookOpen, meta: '' },
    {
      id: 'practice',
      label: activeDomain === 'reading' ? '阅读' : '精听',
      icon: activeDomain === 'reading' ? IconBookOpen : IconHeadphones,
      dot: unresolvedCount > 0
    },
    { id: 'vocab', label: '生词本', icon: IconVocabulary, meta: vocabCount ? `${vocabCount}` : '' },
    { id: 'mistakes', label: '错题本', icon: window.IconMistakes || IconAlert, meta: reviewCount ? `${reviewCount}` : '', dot: isStudyRoom && reviewCount > 0 },
    ...(!isHubLocked ? [{ id: 'hub', label: '题库市场', icon: window.IconDownloadCloud || IconLibrary }] : []),
    { id: 'ai', label: 'AI 伙伴', icon: IconBrain },
    { id: 'plan', label: '成长计划', icon: IconTrainingPlan },
    ...(isStudyRoom && useCloud ? [{ id: 'credits', label: '积分中心', icon: IconSparkles }] : []),
    { id: 'settings', label: '设置', icon: window.IconSettings || IconSliders }
  ];

  const onToggleIndex = () => setNavOpen((value) => !value);
  const closeIndex = () => {
    sealRef.current?.focus({ preventScroll: true });
    setNavOpen(false);
  };

  const go = (id) => {
    setActiveTab(id);
    setNavOpen(false);
  };

  const drawer = (
    <>
      <button
        type="button"
        className="nav-veil"
        data-open={navOpen ? 'true' : 'false'}
        aria-hidden={navOpen ? undefined : 'true'}
        tabIndex={navOpen ? 0 : -1}
        aria-label="关闭书房索引"
        onClick={closeIndex}
      />
      <aside
        ref={sheetRef}
        id="study-navigation"
        role="dialog"
        aria-modal={navOpen || undefined}
        inert={navOpen ? undefined : ''}
        className="nav-sheet"
        data-open={navOpen ? 'true' : 'false'}
        aria-hidden={navOpen ? undefined : 'true'}
        aria-label="书房索引"
      >
        <div className="nav-sheet-head">
          <SparkReadMark className="brand-dot" label="英味达" />
          <div className="nav-sheet-id">
            <b>英味达</b>
          </div>
          <button type="button" className="nav-sheet-close" aria-label="关闭" onClick={closeIndex}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="nav-quiet">
          {useCloud && <span><b>{headerPoints !== null ? headerPoints : '—'}</b>积分</span>}
          {isBeta && betaDays !== null && <span>内测剩 <b>{betaDays}</b>天</span>}
          {hasUpdate && <button type="button" onClick={() => go(isStudyRoom ? 'credits' : 'settings')}>有新版本</button>}
        </div>

        <nav className="nav-list" aria-label="书房导航">
          {navItems.map((item) => {
            const IconComp = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                className="nav-row"
                aria-current={activeTab === item.id ? 'page' : undefined}
                onClick={() => go(item.id)}
              >
                <span className="nr-ic"><IconComp size={20} /></span>
                <span className="nr-label">{item.label}</span>
                {item.dot && !item.meta && <span className="nr-dot" aria-hidden="true" />}
                {item.meta ? <span className="nr-meta">{item.meta}</span> : null}
              </button>
            );
          })}
        </nav>

        <div className="nav-sheet-foot">
          <span className="nsf-label">主题</span>
          {window.GooTabs ? (
            <window.GooTabs
              className="nav-goo is-equal is-icon"
              ariaLabel="外观主题"
              items={[
                {
                  id: 'light',
                  label: '',
                  ariaLabel: '浅色主题',
                  title: '浅色 · 纸白',
                  icon: (
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <circle cx="10" cy="10" r="3.6" fill="currentColor" />
                      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M10 1.6v2.1M10 16.3v2.1M1.6 10h2.1M16.3 10h2.1M4.1 4.1l1.5 1.5M14.4 14.4l1.5 1.5M15.9 4.1l-1.5 1.5M5.6 14.4l-1.5 1.5" />
                      </g>
                    </svg>
                  )
                },
                {
                  id: 'dark',
                  label: '',
                  ariaLabel: '深色主题',
                  title: '深色 · 墨底',
                  icon: (
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M16.2 12.6A6.8 6.8 0 0 1 7.4 3.8a6.8 6.8 0 1 0 8.8 8.8Z" fill="currentColor" />
                    </svg>
                  )
                },
                {
                  id: 'system',
                  label: '',
                  ariaLabel: '跟随系统',
                  title: '跟随系统',
                  icon: (
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
                      <path d="M10 3a7 7 0 0 1 0 14Z" fill="currentColor" />
                    </svg>
                  )
                }
              ]}
              value={themeMode || theme || 'light'}
              onChange={(mode) => (setThemeMode ? setThemeMode(mode) : setTheme(mode))}
            />
          ) : (
            <div className="seg" role="group" aria-label="外观主题">
              {[['light', '浅'], ['dark', '深'], ['system', '随系统']].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`seg-btn${(themeMode || theme) === mode ? ' active' : ''}`}
                  onClick={() => (setThemeMode ? setThemeMode(mode) : setTheme(mode))}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </>
  );

  return (
    <div className={`stage-wrap ${isNativeApp ? 'native' : ''}`}>
      {!isNativeApp && (
        <div className="stage-bar">
          <div className="stage-title">
            <SparkReadMark className="brand-dot" />
            <span>英味达 · 考研 / 四级 / 六级</span>
          </div>

          <div className="stage-actions">
            <div className="pill-switch" role="group" aria-label="设备切换">
              <button
                type="button"
                className={`pill-opt ${deviceMode === 'phone' ? 'active' : ''}`}
                onClick={() => setDeviceMode('phone')}
              >
                <IconSmartphone size={14} />
                <span>手机</span>
              </button>
              <button
                type="button"
                className={`pill-opt ${deviceMode === 'tablet' ? 'active' : ''}`}
                onClick={() => setDeviceMode('tablet')}
              >
                <IconTablet size={14} />
                <span>平板横屏</span>
              </button>
            </div>

            <button
              type="button"
              className="mode-btn"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label="切换深浅主题"
            >
              {theme === 'light' ? <IconMoon size={14} /> : <IconSun size={14} />}
              <span>{theme === 'light' ? '暖纸' : '深墨'}</span>
            </button>
          </div>
        </div>
      )}

      <main className="stage-center">
        <div className={`device-surface ${deviceMode}`}>
          <div
            className={`app-col${hideChrome ? ' is-fullscreen' : ''}${activeTab === 'practice' || hideChrome ? ' is-immersive' : ''}`}
            data-page={activeTab}
          >
            {!hideChrome && (
              <button
                ref={sealRef}
                type="button"
                className={`nav-seal${navOpen ? ' is-open' : ''}`}
                data-testid="nav-seal"
                aria-controls="study-navigation"
                aria-label="打开书房索引"
                aria-expanded={navOpen}
                onClick={onToggleIndex}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <rect x="2.5" y="4" width="19" height="16" rx="4" />
                  <path d="M9 4v16M5.8 8h.1M5.8 11h.1M5.8 14h.1" />
                </svg>
                {(unresolvedCount > 0 || (isStudyRoom && reviewCount > 0) || hasUpdate) && <span className="seal-alert" aria-hidden="true" />}
              </button>
            )}

            {!hideChrome && hasUpdate && (updateState?.phase === 'ready' || updateUi.busy || !updateUi.targetVersion || dismissedUpdateVer !== updateUi.targetVersion) && (
              <div className="update-ribbon" role="status" aria-live="polite">
                <div className="ur-copy">
                  <strong>{updateUi.title}</strong>
                  <span>{updateUi.subtitle}</span>
                </div>
                {updateUi.primaryLabel && updateUi.primaryAction && (
                  <button type="button" className="ur-go" onClick={() => updateUi.primaryAction()}>{updateUi.primaryLabel}</button>
                )}
                {updateUi.secondaryLabel && updateUi.secondaryAction && (
                  <button type="button" className="ur-go" onClick={() => updateUi.secondaryAction()}>{updateUi.secondaryLabel}</button>
                )}
                {!updateUi.busy && (
                  <button type="button" className="ur-close" aria-label="暂不提醒当前版本" onClick={() => dismissUpdateRibbon(updateUi.targetVersion)}>
                    <IconClose size={14} />
                  </button>
                )}
              </div>
            )}

            {!hideChrome && showMasthead && (pageTitle || headerActions) && (
              <header className="mast">
                <div className="mast-copy">
                  <span className="mast-kicker">{isStudyRoom ? 'YINGWEIDA · STUDY' : 'YINGWEIDA'}</span>
                  <h1 className="mast-title">
                    {pageTitle}
                    {isBeta && <span className="mast-tag">内测</span>}
                  </h1>
                  {pageSubtitle && <p className="mast-sub">{pageSubtitle}</p>}
                </div>
                {headerActions && <div className="mast-actions">{headerActions}</div>}
              </header>
            )}

            {children}
            {overlaySheet}
            {toastMsg && <div className="toast-pill" role="status">{toastMsg}</div>}

            {!hideChrome && drawer}
          </div>
        </div>
      </main>
    </div>
  );
}

window.AndroidShell = AndroidShell;
window.GestureHelp = GestureHelp;
window.SparkReadMark = SparkReadMark;
