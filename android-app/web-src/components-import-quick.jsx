function PdfImportFireworks({ active }) {
  const canvasRef = React.useRef(null);
  React.useEffect(() => {
    if (!active || !canvasRef.current) return undefined;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const palette = ['#C96A50', '#F4B860', '#FFFFFF', '#8FBF9F', '#7FA6C9'];
    const particles = [];
    const bursts = [
      { x: width * 0.5, y: height * 0.42, at: 0, count: 42, power: 5.2 },
      { x: width * 0.28, y: height * 0.34, at: 140, count: 26, power: 3.8 },
      { x: width * 0.72, y: height * 0.32, at: 260, count: 28, power: 4.1 },
      { x: width * 0.42, y: height * 0.55, at: 420, count: 22, power: 3.2 },
      { x: width * 0.62, y: height * 0.52, at: 520, count: 24, power: 3.5 },
    ];
    let start = 0;
    let raf = 0;

    const addBurst = (burst) => {
      for (let index = 0; index < burst.count; index += 1) {
        const angle = (Math.PI * 2 * index) / burst.count + (Math.random() - 0.5) * 0.18;
        const speed = burst.power * (0.55 + Math.random() * 0.7);
        particles.push({
          x: burst.x,
          y: burst.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          decay: 0.012 + Math.random() * 0.012,
          size: 1.4 + Math.random() * 2.2,
          color: palette[Math.floor(Math.random() * palette.length)],
          spark: Math.random() > 0.55,
        });
      }
    };

    const frame = (now) => {
      if (!start) start = now;
      const elapsed = now - start;
      for (const burst of bursts) {
        if (!burst.done && elapsed >= burst.at) {
          burst.done = true;
          addBurst(burst);
        }
      }
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      let alive = false;
      for (const particle of particles) {
        if (particle.life <= 0.01) continue;
        alive = true;
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vx *= 0.985;
        particle.vy = particle.vy * 0.985 + 0.055;
        particle.life -= particle.decay;
        ctx.globalAlpha = Math.max(0, particle.life);
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        if (particle.spark) {
          ctx.fillRect(particle.x, particle.y, particle.size * 2.2, particle.size * 0.8);
        } else {
          ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (alive && elapsed < 2200) raf = requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, width, height);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 90 }}
    />
  );
}

function PdfImportQuickView({ target, apiConfig, onClose, onChange, onShowToast, onOpenPaper }) {
  const [progress, setProgress] = React.useState('');
  const [result, setResult] = React.useState(null);
  const input = React.useRef(null);
  const currentId = React.useRef(target?.id);
  const firstSection = result?.pack?.readingPaper?.sections[0] || result?.pack?.listeningPaper?.sections[0];

  const upload = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length || progress) return;
    currentId.current ||= createPdfImportId();
    setResult(null);
    setProgress('正在保存上传材料');
    try {
      const outcome = await window.PdfImportJobs.upload(files, {
        id: currentId.current, folderId: target?.folderId, apiConfig, onProgress: setProgress, onChange,
      });
      currentId.current = outcome.id;
      setResult(outcome);
      onShowToast?.(outcome.message);
    } catch (error) {
      setResult({ state: 'needs-materials', message: error.message || '导入暂未完成' });
    } finally {
      setProgress('');
    }
  };

  return (
    <section className="coach-card" style={{ width: 'min(540px, 100%)', gap: '15px', padding: '24px', position: 'relative', overflow: 'hidden' }}>
      {result?.state === 'ready' && <PdfImportFireworks active />}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <h2 style={{ fontSize: '21px', fontFamily: 'var(--serif)' }}>{result?.title || target?.title || '上传试卷'}</h2>
        <button type="button" className="btn-soft" onClick={onClose}>{progress ? '后台处理' : '关闭'}</button>
      </div>
      <input ref={input} type="file" multiple hidden
        accept=".pdf,.txt,.md,.csv,.mp3,.m4a,.wav,.ogg,.aac,.flac,application/pdf,text/plain,audio/*"
        onChange={upload} />
      {progress ? (
        <p role="status" aria-live="polite">{progress}</p>
      ) : (
        <>
          {result?.message && <p role="status">{result.message}</p>}
          {!firstSection && <p className="coach-meta">上传试卷 PDF 就能开始导入。答案和听力音频可随试卷上传，也可之后补传。</p>}
          <div className="coach-actions">
            {firstSection && <button type="button" className="btn-ink" onClick={() => onOpenPaper?.(result.id, firstSection.id)}>开始做题</button>}
            <button type="button" className={firstSection ? 'btn-soft' : 'btn-ink'} data-testid="pdf-material-upload" onClick={() => input.current?.click()}>
              {currentId.current ? '加传材料' : '上传 PDF 或音频'}
            </button>
          </div>
          <p className="coach-meta">{window.useCloudProxyMode?.()
            ? '电子文字版 PDF 本地免费解析（0 积分）；纯扫描件先本地免费识别，识别不清时经你确认再走云端高精度 OCR（2 积分/页，6 分起，每日 30 免费积分优先抵扣）。'
            : '电子文字版 PDF 在本机解析，不联网；扫描页先在本机识别，识别不清时可在「设置 › AI 接口」配置 DeepSeek API Key 后使用高精度识别。'}</p>
        </>
      )}
    </section>
  );
}

window.PdfImportView = PdfImportQuickView;
