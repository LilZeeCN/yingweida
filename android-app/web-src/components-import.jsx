/* PDF 试卷导入：选文件 → 本地解析 → 复核校正 → 入库。
 * 解析和 OCR 全部在设备上完成，PDF 与页面图片不会上传服务器。 */

const PDF_IMPORT_TYPE_OPTIONS = [
  { value: 'reading_banked', label: '选词填空' },
  { value: 'reading_matching', label: '长篇阅读 / 段落匹配' },
  { value: 'reading_choice', label: '仔细阅读' },
  { value: 'reading_cloze_mc', label: '完形填空' },
  { value: 'listening', label: '听力' },
];

const PDF_IMPORT_EXAM_LABELS = {
  cet4: '英语四级 CET-4',
  cet6: '英语六级 CET-6',
  kaoyan1: '考研英语一',
  kaoyan2: '考研英语二',
  gaokao: '高考英语',
};

function pdfImportProbeDuration(url) {
  return new Promise((resolve) => {
    const audio = new Audio();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      audio.removeAttribute('src');
      audio.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(0), 6000);
    audio.preload = 'metadata';
    audio.addEventListener('loadedmetadata', () => {
      clearTimeout(timer);
      finish(Number.isFinite(audio.duration) ? Math.round(audio.duration * 100) / 100 : 0);
    }, { once: true });
    audio.addEventListener('error', () => { clearTimeout(timer); finish(0); }, { once: true });
    audio.src = url;
  });
}

function pdfImportAnswerKeys(section, question) {
  if (section.type === 'reading_banked') return (section.wordBank || []).map((entry) => entry.key);
  if (section.type === 'reading_matching') return (section.paragraphs || []).map((entry) => entry.label);
  return (question.options || []).map((option) => option.key);
}

function pdfImportBytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

// DeepSeek OCR 返回带 <|ref|>/<|det|> 标记的分页文本；去掉标记后按行/句还原
function pdfImportOcrLines(text) {
  const clean = String(text || '')
    .replace(/<\|[^|]*\|>/g, ' ')
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  let rows = clean.split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  if (rows.length <= 1 && clean.length > 120) {
    rows = (clean.match(/[^.!?。！？]+[.!?。！？]?/g) || []).map((row) => row.trim()).filter(Boolean);
  }
  return rows;
}

function pdfImportDocWithOcr(doc, pages) {
  const byIndex = new Map();
  for (const page of pages || []) byIndex.set(Number(page.index), page);
  return {
    ...doc,
    pages: doc.pages.map((page, index) => {
      const row = byIndex.get(Number(page.index)) || byIndex.get(index);
      if (!row || !row.text) return page;
      const lines = pdfImportOcrLines(row.text).map((text, lineIndex) => ({
        id: 'ocr' + (index + 1) + '-' + (lineIndex + 1),
        text,
        x0: 40,
        x1: 520,
        y: 40 + lineIndex * 18,
        height: 12,
        column: 0,
        confidence: 0.85,
      }));
      return { ...page, mode: 'ocr', lines, blocks: [] };
    }),
  };
}

const PdfImportQuestionRow = React.memo(function PdfImportQuestionRow({ section, question, onChange }) {
  const keys = pdfImportAnswerKeys(section, question);
  const patchOption = (key, value) => {
    const options = (question.options || []).map((option) => option.key === key ? { ...option, text: value } : option);
    onChange({ options });
  };
  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <strong style={{ fontSize: '12.5px', color: 'var(--accent)' }}>Q{question.number}</strong>
        {question.confidence === 'low' && <span style={{ fontSize: '10.5px', color: 'var(--err)' }}>低置信</span>}
        <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{question.answerSource === 'inline' ? '答案来自题内' : question.answerSource === 'answer-key' ? '答案来自答案表' : '缺答案'}</span>
        <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: question.answer ? 'var(--muted)' : 'var(--err)' }}>
          答案
          {keys.length ? (
            <select
              className="inp"
              style={{ width: '72px', padding: '5px 8px', minHeight: '30px' }}
              value={question.answer || ''}
              onChange={(event) => onChange({ answer: event.target.value, answerSource: 'manual' })}
            >
              <option value="">—</option>
              {keys.map((key) => <option key={key} value={key}>{key}</option>)}
            </select>
          ) : (
            <input
              className="inp"
              style={{ width: '72px', padding: '5px 8px', minHeight: '30px', textAlign: 'center' }}
              value={question.answer || ''}
              placeholder="A"
              onChange={(event) => onChange({ answer: event.target.value.toUpperCase().slice(0, 2), answerSource: 'manual' })}
            />
          )}
        </label>
      </div>
      {section.type !== 'reading_banked' && (
        <textarea
          className="inp"
          rows={2}
          style={{ resize: 'vertical', lineHeight: 1.45 }}
          value={question.stem || ''}
          placeholder="题干"
          onChange={(event) => onChange({ stem: event.target.value, prompt: event.target.value })}
        />
      )}
      {section.type !== 'reading_banked' && section.type !== 'reading_matching' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '6px' }}>
          {(question.options || []).map((option) => (
            <label key={option.key} style={{ display: 'flex', gap: '6px', alignItems: 'flex-start', fontSize: '12px' }}>
              <span style={{ fontWeight: 700, color: 'var(--muted)', paddingTop: '7px' }}>{option.key}</span>
              <textarea
                className="inp"
                rows={2}
                style={{ resize: 'vertical', lineHeight: 1.45, fontSize: '12.5px' }}
                value={option.text}
                onChange={(event) => patchOption(option.key, event.target.value)}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
});

const PdfImportSectionCard = React.memo(function PdfImportSectionCard({
  section, index, onPatch, onTypeChange, onPickAudio, onShowToast,
}) {
  const [open, setOpen] = React.useState(true);
  const missing = section.questions.filter((question) => !question.answer).length;
  const patchParagraph = (paraIndex, value) => {
    const paragraphs = section.paragraphs.map((paragraph, i) => {
      if (i !== paraIndex) return paragraph;
      return typeof paragraph === 'string' ? value : { ...paragraph, text: value };
    });
    onPatch({ paragraphs });
  };
  const patchWord = (wordIndex, key, value) => {
    const wordBank = section.wordBank.map((entry, i) => i === wordIndex ? { ...entry, [key]: value } : entry);
    onPatch({ wordBank });
  };
  const patchQuestion = (questionIndex, patch) => {
    const questions = section.questions.map((question, i) => i === questionIndex ? { ...question, ...patch } : question);
    onPatch({ questions });
  };
  return (
    <section className="coach-card" style={{ gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" className="btn-soft" style={{ minHeight: '28px', padding: '2px 9px', fontSize: '11.5px' }} onClick={() => setOpen((value) => !value)}>
          {open ? '收起' : '展开'}
        </button>
        <strong style={{ fontSize: '13.5px' }}>{section.label || '未命名题组'}</strong>
        <span className="coach-meta">{section.questions.length} 题{missing ? ` · 缺 ${missing} 个答案` : ''}</span>
        <span style={{
          fontSize: '10.5px', fontWeight: 600, padding: '1px 7px', borderRadius: '999px',
          background: section.confidence === 'high' ? 'var(--ok-bg)' : 'var(--accent-bg)',
          color: section.confidence === 'high' ? 'var(--ok)' : 'var(--accent)',
        }}>
          {section.confidence === 'high' ? '高置信' : section.confidence === 'heading' ? '标题识别' : '需复核'}
        </span>
        <select
          className="inp"
          style={{ marginLeft: 'auto', width: 'auto', minHeight: '32px', padding: '4px 8px', fontSize: '12px' }}
          value={section.type}
          onChange={(event) => onTypeChange(section.sourceKey, event.target.value)}
          aria-label="题组类型"
        >
          {PDF_IMPORT_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>

      {open && (
        <>
          {section.type === 'reading_banked' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>词库（{section.wordBank.length} 项）</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '6px' }}>
                {section.wordBank.map((entry, wordIndex) => (
                  <label key={wordIndex} style={{ display: 'flex', gap: '5px', alignItems: 'center', fontSize: '12px' }}>
                    <span style={{ fontWeight: 700, color: 'var(--muted)' }}>{entry.key}</span>
                    <input className="inp" style={{ padding: '5px 7px', fontSize: '12px' }} value={entry.word} onChange={(event) => patchWord(wordIndex, 'word', event.target.value)} />
                  </label>
                ))}
              </div>
            </div>
          )}
          {section.type !== 'listening' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>{section.type === 'reading_matching' ? '原文段落（A–G）' : '原文 / 材料'}</div>
            {(section.paragraphs || []).map((paragraph, paraIndex) => (
              <div key={paraIndex} style={{ display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
                {typeof paragraph === 'object' && (
                  <input
                    className="inp"
                    style={{ width: '46px', padding: '5px 6px', textAlign: 'center', fontWeight: 700 }}
                    value={paragraph.label}
                    aria-label="段落标签"
                    onChange={(event) => {
                      const paragraphs = section.paragraphs.map((row, i) => i === paraIndex ? { ...row, label: event.target.value.toUpperCase().slice(0, 2) } : row);
                      onPatch({ paragraphs });
                    }}
                  />
                )}
                <textarea
                  className="inp"
                  rows={3}
                  style={{ resize: 'vertical', lineHeight: 1.5, fontSize: '13px' }}
                  value={typeof paragraph === 'string' ? paragraph : paragraph.text}
                  onChange={(event) => patchParagraph(paraIndex, event.target.value)}
                />
              </div>
            ))}
            {!(section.paragraphs || []).length && (
              <div style={{ fontSize: '12px', color: 'var(--err)' }}>没有识别到原文段落，请检查题型或回原 PDF 复制粘贴。</div>
            )}
          </div>
          )}

          {section.type === 'listening' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '9px 11px', borderRadius: '10px', background: 'var(--soft)' }}>
              <div style={{ fontSize: '12px' }}>
                {section.audio && section.audio.url
                  ? `已导入音频${section.audio.duration ? ` · ${Math.round(section.audio.duration)} 秒` : ''}`
                  : '还没有上传听力音频：题目和答案仍可保存，练习页会提示补传。'}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-soft"
                  style={{ minHeight: '32px', fontSize: '12px' }}
                  onClick={() => onPickAudio(section)}
                >
                  {section.audio && section.audio.url ? '更换音频' : '上传这一节的音频'}
                </button>
                {section.audio && section.audio.url && (
                  <button
                    type="button"
                    className="btn-soft"
                    style={{ minHeight: '32px', fontSize: '12px' }}
                    onClick={() => onPatch({ audio: null })}
                  >
                    移除音频
                  </button>
                )}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>题目与答案</div>
            {section.questions.map((question, questionIndex) => (
              <PdfImportQuestionRow
                key={question.number}
                section={section}
                question={question}
                onChange={(patch) => patchQuestion(questionIndex, patch)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
});

function PdfImportView({ onClose, onInstalled, onShowToast, deviceMode }) {
  const [phase, setPhase] = React.useState('pick');
  const [fileName, setFileName] = React.useState('');
  const [progress, setProgress] = React.useState(null);
  const [answersText, setAnswersText] = React.useState('');
  const [draft, setDraft] = React.useState(null);
  const [error, setError] = React.useState('');
  const [installing, setInstalling] = React.useState(false);
  const [installed, setInstalled] = React.useState(null);
  const [typeOverrides, setTypeOverrides] = React.useState({});
  const [ocrBusy, setOcrBusy] = React.useState(false);
  const docRef = React.useRef(null);
  const pdfFileRef = React.useRef(null);
  const abortRef = React.useRef(null);
  const pdfInputRef = React.useRef(null);
  const answerInputRef = React.useRef(null);

  React.useEffect(() => () => { abortRef.current?.abort(); }, []);

  React.useEffect(() => {
    const back = (event) => {
      if (phase === 'pick') return;
      event.preventDefault();
      if (installed) { onClose?.(); return; }
      if (!window.confirm('退出会丢失本次解析和手动修改，确定退出？')) return;
      abortRef.current?.abort();
      onClose?.();
    };
    window.addEventListener('sparkread-back', back);
    return () => window.removeEventListener('sparkread-back', back);
  }, [phase, installed, onClose]);

  React.useEffect(() => {
    const onAudio = (event) => {
      const detail = event.detail || {};
      if (!detail.sectionKey) return;
      if (!detail.ok) {
        setError('音频导入失败，请重试');
        return;
      }
      setError('');
      setDraft((current) => {
        if (!current) return current;
        const sections = current.sections.map((section) => section.key === detail.sectionKey
          ? { ...section, audio: { url: detail.url, duration: 0 } } : section);
        return { ...current, sections };
      });
      pdfImportProbeDuration(detail.url).then((duration) => {
        if (!duration) return;
        setDraft((current) => {
          if (!current) return current;
          const sections = current.sections.map((section) => section.key === detail.sectionKey
            ? { ...section, audio: { url: detail.url, duration } } : section);
          return { ...current, sections };
        });
      });
    };
    window.addEventListener('sparkread-import-audio', onAudio);
    return () => window.removeEventListener('sparkread-import-audio', onAudio);
  }, []);

  const runAnalyze = (doc, overrides = typeOverrides) => {
    setPhase('analyzing');
    setError('');
    try {
      const result = window.PdfImportAgent.analyze(doc, {
        answersText,
        typeOverrides: overrides,
        meta: draft?.meta ? {
          examType: draft.meta.examType,
          year: draft.meta.year,
          title: draft.meta.title,
        } : {},
      });
      setDraft(result);
      setPhase('review');
    } catch (analyzeError) {
      setError(analyzeError.message || '解析失败');
      setPhase('review');
    }
  };

  const handlePdfFile = async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    pdfFileRef.current = file;
    setFileName(file.name || '试卷.pdf');
    setInstalled(null);
    setDraft(null);
    setTypeOverrides({});
    setError('');
    setPhase('reading');
    abortRef.current = new AbortController();
    try {
      const doc = await window.PdfSource.readPdfDocument(file, {
        signal: abortRef.current.signal,
        onProgress: (value) => setProgress(value),
      });
      docRef.current = doc;
      setProgress(null);
      runAnalyze(doc, {});
    } catch (readError) {
      setError(readError.message || 'PDF 读取失败');
      setPhase('pick');
      setProgress(null);
    }
  };

  const handleAnswerFile = async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (/\.pdf$/i.test(file.name || '') || file.type === 'application/pdf') {
        const doc = await window.PdfSource.readPdfDocument(file, { thumbnails: false });
        const text = doc.pages.flatMap((page) => page.lines.map((line) => line.text)).join('\n');
        setAnswersText((current) => [current, text].filter(Boolean).join('\n'));
        onShowToast?.('答案文件已读取，点“重新解析”应用');
      } else {
        const text = await file.text();
        setAnswersText((current) => [current, text].filter(Boolean).join('\n'));
        onShowToast?.('答案文本已载入，点“重新解析”应用');
      }
    } catch (answerError) {
      setError('答案文件读取失败：' + answerError.message);
    }
  };

  const updateSection = React.useCallback((index, patch) => {
    setDraft((current) => {
      if (!current) return current;
      const sections = current.sections.map((section, sectionIndex) => sectionIndex === index
        ? { ...section, ...patch } : section);
      return { ...current, sections };
    });
  }, []);

  const handleTypeChange = (sourceKey, type) => {
    const overrides = { ...typeOverrides, [sourceKey]: type };
    setTypeOverrides(overrides);
    if (docRef.current) runAnalyze(docRef.current, overrides);
  };

  const handlePickAudio = (section) => {
    if (window.AndroidApp?.pickImportAudio) {
      window.AndroidApp.pickImportAudio(section.key);
      return;
    }
    onShowToast?.('网页版暂不支持导入音频，请在 App 内操作');
  };

  const handleReparse = () => {
    if (!docRef.current) return;
    if (!window.confirm('重新解析会覆盖当前的手动修改，继续？')) return;
    runAnalyze(docRef.current, typeOverrides);
  };

  const handleCloudOcr = async () => {
    if (!pdfFileRef.current || !docRef.current || ocrBusy) return;
    if (!window.useCloudProxyMode?.() || !window.cloudAiImportOcr) {
      onShowToast?.('DeepSeek OCR 需要内测云端模式；离线时请用本地解析');
      return;
    }
    if (!window.confirm('会把整份 PDF 上传到英味达云端并转交 DeepSeek 做 OCR，按页消耗积分。仅本次有效，继续？')) return;
    setOcrBusy(true);
    setError('');
    try {
      const buffer = await pdfFileRef.current.arrayBuffer();
      const result = await window.cloudAiImportOcr(pdfImportBytesToBase64(buffer), pdfFileRef.current.name);
      const nextDoc = pdfImportDocWithOcr(docRef.current, result.pages);
      docRef.current = nextDoc;
      runAnalyze(nextDoc, typeOverrides);
      onShowToast?.(`DeepSeek OCR 完成：${result.pageCount} 页${result.cost ? ` · 扣 ${result.cost} 积分` : ''}`);
    } catch (ocrError) {
      setError('DeepSeek OCR 失败：' + (ocrError.message || '未知错误'));
    } finally {
      setOcrBusy(false);
    }
  };

  const handleInstall = async () => {
    if (!draft || installing) return;
    const compiled = window.PdfImportAgent.compile(draft);
    if (!compiled.validation.ok) {
      setError('入库校验未通过：' + compiled.validation.error);
      return;
    }
    setInstalling(true);
    setError('');
    try {
      const installedPack = await window.SparkReadExamAPI.installPackObject(compiled.pack);
      setInstalled(compiled.pack);
      onShowToast?.('已导入「' + compiled.pack.title + '」');
      onInstalled?.(compiled.pack, installedPack);
    } catch (installError) {
      setError('入库失败：' + (installError.message || '未知错误'));
    } finally {
      setInstalling(false);
    }
  };

  const closeButton = (
    <button type="button" className="btn-soft" style={{ minHeight: '34px' }} onClick={() => {
      if (phase !== 'pick' && !installed && !window.confirm('退出会丢失本次解析和手动修改，确定退出？')) return;
      abortRef.current?.abort();
      onClose?.();
    }}>
      关闭
    </button>
  );

  const metaCard = draft && (
    <section className="coach-card" style={{ gap: '10px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--muted)' }}>
          试卷名称
          <input className="inp" value={draft.meta.title} onChange={(event) => setDraft({ ...draft, meta: { ...draft.meta, title: event.target.value } })} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--muted)' }}>
          考种
          <select className="inp" value={draft.meta.examType} onChange={(event) => setDraft({
            ...draft,
            meta: {
              ...draft.meta,
              examType: event.target.value,
              examLabel: PDF_IMPORT_EXAM_LABELS[event.target.value] || draft.meta.examLabel,
            },
          })}>
            <option value="cet4">英语四级</option>
            <option value="cet6">英语六级</option>
            <option value="kaoyan1">考研英语一</option>
            <option value="kaoyan2">考研英语二</option>
            <option value="gaokao">高考英语</option>
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: 'var(--muted)' }}>
          年月（如 2026.06）
          <input className="inp" value={draft.meta.year} onChange={(event) => setDraft({ ...draft, meta: { ...draft.meta, year: event.target.value } })} />
        </label>
      </div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--muted)' }}>
        <span>{draft.stats.pages} 页</span>
        <span>{draft.stats.sections} 个题组</span>
        <span>{draft.stats.questions} 题</span>
        <span style={{ color: draft.missingAnswers ? 'var(--err)' : 'var(--ok)' }}>已对齐答案 {draft.stats.answered}/{draft.stats.questions}</span>
        {draft.stats.ocrPages > 0 && <span>OCR 页 {draft.stats.ocrPages}</span>}
      </div>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" className="btn-soft" style={{ minHeight: '32px', fontSize: '12px' }} onClick={handleReparse}>重新解析</button>
        <button type="button" className="btn-soft" style={{ minHeight: '32px', fontSize: '12px' }} onClick={() => answerInputRef.current?.click()}>读取答案文件</button>
        <input ref={answerInputRef} type="file" accept=".pdf,.txt,application/pdf,text/plain" style={{ display: 'none' }} onChange={handleAnswerFile} />
        {window.useCloudProxyMode?.() && (
          <button type="button" className="btn-soft" style={{ minHeight: '32px', fontSize: '12px' }} disabled={ocrBusy} onClick={handleCloudOcr}>
            {ocrBusy ? 'DeepSeek 识别中…' : 'DeepSeek 重新识别'}
          </button>
        )}
        <span style={{ fontSize: '11.5px', color: 'var(--muted)', alignSelf: 'center' }}>改题型或答案后请点“重新解析”</span>
      </div>
      {window.useCloudProxyMode?.() && (
        <div style={{ fontSize: '11px', color: 'var(--muted)', lineHeight: 1.45 }}>
          扫描件或版式复杂时可用 DeepSeek OCR：会把整份 PDF 上传到云端并转交 DeepSeek，按页扣积分；离线时请用本地解析。
        </div>
      )}
    </section>
  );

  return (
    <div className="scroller" style={{ gap: '14px', paddingBottom: '40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: '16px', fontWeight: 700 }}>PDF 试卷导入</h2>
          <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
            本地解析，试卷不会上传；请仅处理你拥有使用权的材料。
          </div>
        </div>
        <div style={{ marginLeft: 'auto' }}>{closeButton}</div>
      </div>

      {error && (
        <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--err-bg)', color: 'var(--err)', fontSize: '12.5px', lineHeight: 1.5 }}>
          {error}
        </div>
      )}

      {phase === 'pick' && (
        <>
          <section className="coach-card" style={{ gap: '10px' }}>
            <h3 style={{ fontSize: '14px' }}>1. 选择试卷 PDF</h3>
            <div style={{ fontSize: '12px', color: 'var(--muted)', lineHeight: 1.55 }}>
              支持文字版 PDF（Word 导出即可）；拍照/影印页会用本地 OCR 兜底，识别质量取决于清晰度。
            </div>
            <input ref={pdfInputRef} type="file" accept=".pdf,application/pdf" style={{ display: 'none' }} onChange={handlePdfFile} />
            <button type="button" className="btn-ink" style={{ minHeight: '42px' }} onClick={() => pdfInputRef.current?.click()}>
              选择 PDF 开始解析
            </button>
          </section>
          <section className="coach-card" style={{ gap: '9px' }}>
            <h3 style={{ fontSize: '14px' }}>2. 答案（可选，也可以稍后在复核页粘贴）</h3>
            <textarea
              className="inp"
              rows={3}
              placeholder="支持 1-5 ABCDA、26.A 27.B、或整段答案表粘贴"
              value={answersText}
              onChange={(event) => setAnswersText(event.target.value)}
            />
            <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>PDF 自带的答案页会被自动识别；单独答案文件在解析完成后也可以补。</div>
          </section>
        </>
      )}

      {phase === 'reading' && (
        <section className="coach-card" style={{ gap: '10px' }}>
          <h3 style={{ fontSize: '14px' }}>正在读取「{fileName}」</h3>
          <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>
            {progress ? `第 ${progress.page}/${progress.total} 页${progress.mode === 'ocr' ? ' · OCR 识别中' : ''}` : '准备中…'}
          </div>
          <div style={{ height: '6px', borderRadius: '999px', background: 'var(--soft)', overflow: 'hidden' }}>
            <div style={{
              height: '100%', width: (progress ? Math.round(progress.page / progress.total * 100) : 5) + '%',
              background: 'var(--accent)', transition: 'width 0.2s ease',
            }} />
          </div>
          <button type="button" className="btn-soft" style={{ alignSelf: 'flex-start', minHeight: '32px' }} onClick={() => abortRef.current?.abort()}>
            取消
          </button>
        </section>
      )}

      {phase === 'analyzing' && (
        <section className="coach-card" style={{ gap: '8px' }}>
          <h3 style={{ fontSize: '14px' }}>正在分节、拆题并对答案…</h3>
          <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>规则优先；识别不了的题组会标成“需复核”。</div>
        </section>
      )}

      {phase === 'review' && draft && (
        <>
          {metaCard}
          {!!draft.warnings.length && (
            <section className="coach-card" style={{ gap: '6px', borderColor: 'color-mix(in srgb, var(--accent) 40%, var(--line))' }}>
              <h3 style={{ fontSize: '13px' }}>解析提示（{draft.warnings.length}）</h3>
              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.55, color: 'var(--muted)' }}>
                {draft.warnings.slice(0, 12).map((warning, index) => <li key={index}>{warning}</li>)}
              </ul>
              {draft.warnings.length > 12 && <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>还有 {draft.warnings.length - 12} 条…</div>}
            </section>
          )}
          {draft.sections.map((section, index) => (
            <PdfImportSectionCard
              key={section.key}
              section={section}
              index={index}
              onPatch={(patch) => updateSection(index, patch)}
              onTypeChange={handleTypeChange}
              onPickAudio={handlePickAudio}
              onShowToast={onShowToast}
            />
          ))}
          {!!draft.ignored.length && (
            <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
              已跳过：{draft.ignored.map((item) => item.type === 'writing' ? '写作' : item.type === 'translation' ? '翻译' : item.type).join('、')}
            </div>
          )}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingBottom: '12px' }}>
            <button type="button" className="btn-ink" style={{ minHeight: '42px', flex: 1 }} disabled={installing || Boolean(installed)} onClick={handleInstall}>
              {installing ? '正在入库…' : installed ? '已入库' : '校验并入库'}
            </button>
            <button type="button" className="btn-soft" style={{ minHeight: '42px' }} onClick={handleReparse}>重新解析</button>
          </div>
          {installed && (
            <section className="coach-card" style={{ gap: '8px' }}>
              <h3 style={{ fontSize: '14px', color: 'var(--ok)' }}>已导入「{installed.title}」</h3>
              <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>现在可以在真题库里打开，也可以继续导入下一套。</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn-ink" style={{ minHeight: '38px' }} onClick={() => onClose?.()}>回到真题库</button>
                <button type="button" className="btn-soft" style={{ minHeight: '38px' }} onClick={() => {
                  setInstalled(null);
                  setDraft(null);
                  setPhase('pick');
                  setAnswersText('');
                }}>继续导入</button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

window.PdfImportView = PdfImportView;