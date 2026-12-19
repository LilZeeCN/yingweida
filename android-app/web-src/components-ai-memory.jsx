const { useState: useStateAI, useRef: useRefAI, useEffect: useEffectAI, useLayoutEffect: useLayoutEffectAI, useId: useIdAI } = React;

function resolveChatEndpoint(apiUrl) {
  const raw = String(apiUrl || '').trim();
  if (!raw) throw new Error('请填写 API URL');
  let url;
  try {
    url = httpsPackUrl(raw);
  } catch (e) {
    throw new Error('API URL 需要是公开可访问的 HTTPS 地址');
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(path)) url.pathname = path;
  else if (!path) url.pathname = '/v1/chat/completions';
  else if (/\/v\d+(?:\.\d+)?$/i.test(path)) url.pathname = path + '/chat/completions';
  else if (/\/openai$/i.test(path)) url.pathname = path + '/chat/completions';
  else url.pathname = path + '/v1/chat/completions';
  return url.href;
}

const API_PROVIDER_GROUPS = [
  {
    label: '其他',
    items: [
      { id: 'deepseek', name: 'DeepSeek', apiUrl: 'https://api.deepseek.com', model: 'deepseek-flash', models: ['deepseek-flash', 'deepseek-v4-pro'], mark: 'DS' },
      { id: 'custom', name: '自定义 API', custom: true, apiUrl: '', model: '', mark: '+' },
      { id: 'kimi', name: 'Kimi', apiUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k2.6', models: ['kimi-k2.6', 'kimi-k2.5', 'kimi-k2-turbo-preview'], mark: 'K' },
      { id: 'kimi-code-cn', name: 'Kimi Code（国内）', apiUrl: 'https://api.kimi.com/coding/v1', model: 'k3.1-pro', models: ['k3.1-pro', 'k3', 'k3-256k', 'kimi-for-coding'], mark: 'K' },
      { id: 'kimi-code-intl', name: 'Kimi Code（国际）', apiUrl: 'https://api.kimi.ai/coding/v1', model: 'k3.1-pro', models: ['k3.1-pro', 'k3', 'k3-256k', 'kimi-for-coding'], mark: 'K' },
      { id: 'minimax', name: 'MiniMax', apiUrl: 'https://api.minimaxi.com/v1', model: 'MiniMax-M4', models: ['MiniMax-M4', 'MiniMax-M3.1-Flash', 'MiniMax-M2.7'], mark: 'MM' },
      { id: 'qwen-cn', name: '阿里云百炼（中国）', apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3.8-max', models: ['qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-plus', 'qwen3.7-flash'], mark: '云' },
      { id: 'qwen-intl', name: '阿里云百炼（国际）', apiUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen3.8-max', models: ['qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-plus', 'qwen3.7-flash'], mark: '云' },
      { id: 'qwen-coding', name: '阿里云百炼 Coding Plan（中国）', apiUrl: 'https://coding.dashscope.aliyuncs.com/v1', model: 'qwen3.7-plus', models: ['qwen3.7-plus'], mark: '云' },
      { id: 'mimo', name: 'Xiaomi MiMo API', apiUrl: 'https://api.xiaomimimo.com/v1', model: 'mimo-v2.6-pro', models: ['mimo-v2.6-pro', 'mimo-v2.6-flash', 'mimo-v2.5-pro'], mark: 'Mi' },
      { id: 'mimo-token', name: 'Xiaomi MiMo Token Plan', apiUrl: 'https://token-plan-cn.xiaomimimo.com/v1', model: 'mimo-v2.6-pro', models: ['mimo-v2.6-pro', 'mimo-v2.6-flash'], mark: 'Mi' },
      { id: 'siliconflow', name: '硅基流动 API（中国）', apiUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V4-Flash', models: ['deepseek-ai/DeepSeek-V4-Flash', 'zai-org/GLM-5.3', 'moonshotai/Kimi-K2.7-Code'], mark: '硅' },
      { id: 'openrouter', name: 'OpenRouter', apiUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-6-astra', models: ['openai/gpt-6-astra', 'anthropic/claude-fable-5.1', 'deepseek/deepseek-v4-pro', 'z-ai/glm-5.3'], mark: 'OR' },
      { id: 'openai', name: 'OpenAI', apiUrl: 'https://api.openai.com/v1', model: 'gpt-6-astra', models: ['gpt-6-astra', 'gpt-5.6-terra', 'gpt-6.1-sol'], mark: 'OA' },
      { id: 'stepfun', name: '阶跃星辰 API', apiUrl: 'https://api.stepfun.com/v1', model: 'step-5-preview', models: ['step-5-preview', 'step-3.7-flash'], mark: '阶' }
    ]
  },
  {
    label: '智谱',
    items: [
      { id: 'bigmodel-coding', name: 'BigModel Coding Plan', apiUrl: 'https://open.bigmodel.cn/api/coding/paas/v4', model: 'GLM-5.4', models: ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash'], mark: '智' },
      { id: 'zai-coding', name: 'Z.ai Coding Plan', apiUrl: 'https://api.z.ai/api/coding/paas/v4', model: 'GLM-5.4', models: ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash'], mark: 'Z' },
      { id: 'bigmodel', name: 'BigModel API', apiUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'GLM-5.4', models: ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash', 'GLM-5V-Turbo', 'GLM-5.1', 'GLM-4.7'], mark: '智' },
      { id: 'zai', name: 'Z.ai API', apiUrl: 'https://api.z.ai/api/paas/v4', model: 'GLM-5.4', models: ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash', 'GLM-5V-Turbo', 'GLM-5.1', 'GLM-4.7'], mark: 'Z' }
    ]
  }
];

function matchApiProvider(apiUrl) {
  const clean = String(apiUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return null;
  for (const group of API_PROVIDER_GROUPS) {
    for (const item of group.items) {
      if (item.apiUrl && item.apiUrl.replace(/\/+$/, '') === clean) return item;
    }
  }
  return null;
}

function hasLlmCredentials(apiConfig) {
  if (window.useCloudProxyMode?.()) return true;
  return Boolean(apiConfig?.apiUrl?.trim() && (window.AndroidApp?.sessionToken ? apiConfig.hasKey : apiConfig.apiKey?.trim()));
}

async function smartLlmFetch(config, payload, { signal, timeout = 45000 } = {}) {
  if (!hasLlmCredentials(config)) throw new Error('MISSING_CONFIG');
  const targetUrl = resolveChatEndpoint(config.apiUrl);
  const data = { ...payload, model: String(payload.model || config.model || 'deepseek-flash').trim() || 'deepseek-flash' };
  const native = window.AndroidApp;
  if (native?.sessionToken) {
    return sparkFetch('/proxy-llm', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'X-SparkRead-Session': native.sessionToken() },
      body: JSON.stringify({ targetUrl, payload: data })
    }, timeout);
  }
  return sparkFetch(targetUrl, {
    method: 'POST', redirect: 'error',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.apiKey.trim() },
    body: JSON.stringify(data)
  }, timeout);
}

function splitWordDefinition(word, pronunciation, definition) {
  const meaning = String(definition || '').trim();
  const prefix = /^(\*\*)?(\/[^/\r\n]+\/|\[[^\]\r\n]+\])\1[ \t]*/.exec(meaning);
  const inline = prefix && /^[a-z\u00c0-\u02ff\u0300-\u036f\u03b2\u03b8\u03c7\u1d00-\u1d7f .·'’():\-]+$/i.test(prefix[2].slice(1, -1));
  const supplied = String(pronunciation || '').trim();
  const phoneticBody = supplied.replace(/^[/\[]|[/\]]$/g, '').trim();
  const phonetic = phoneticBody && phoneticBody.toLowerCase() !== word.toLowerCase()
    ? (/^[/\[]/.test(supplied) ? supplied : '/' + supplied + '/')
    : inline ? prefix[2] : '';
  return { phonetic, meaning: inline ? meaning.slice(prefix[0].length).trimStart() : meaning };
}

const lookupPartOfSpeech = {
  n: 'n.', a: 'adj.', adj: 'adj.', adv: 'adv.',
  v: 'v.', vt: 'vt.', vi: 'vi.', aux: 'aux.',
  pron: 'pron.', prep: 'prep.', conj: 'conj.', num: 'num.',
  int: 'interj.', interj: 'interj.', det: 'det.', art: 'art.', abbr: 'abbr.',
};
const lookupChinesePos = { 形容词: 'adj.', 名词: 'n.', 及物动词: 'vt.', 不及物动词: 'vi.',
  动词: 'v.', 副词: 'adv.', 代词: 'pron.', 介词: 'prep.', 连词: 'conj.', 感叹词: 'interj.', 冠词: 'art.', 数词: 'num.' };
const lookupPosCode = '(?:' + Object.keys(lookupPartOfSpeech).join('|') + ')\\.';
const lookupPosPrefix = new RegExp('^(?:\\*\\*)?(?:[（(]([a-z][a-z0-9. /&]*)[)）]|(' + lookupPosCode
  + '(?:[ \\t]*' + lookupPosCode + ')*)|(' + Object.keys(lookupChinesePos).join('|') + ')(?=\\*\\*|[ \\t:：]))(?:\\*\\*)?[：:]?[ \\t]*', 'i');

function lookupPosLabel(value) {
  return [...new Set(String(value || '').toLowerCase().trim().split(/[./&，、\s]+/)
    .map((code) => lookupPartOfSpeech[code] || lookupChinesePos[code]).filter(Boolean))].join(' ');
}

function lookupLeadingPos(text) {
  const match = lookupPosPrefix.exec(text);
  const label = match && lookupPosLabel(match[1] || match[2] || match[3]);
  if (!label) return null;
  const rest = text.slice(match[0].length);
  const glossIsBold = match[0].startsWith('**') && !match[0].slice(2).includes('**') && rest.includes('**');
  return { label, gloss: glossIsBold ? '**' + rest : rest };
}

const lookupTechnicalFields = {
  计: '计算机', 经: '经济', 法: '法律', 律: '法律', 医: '医学',
  化: '化学', 机: '机械', 电: '电子', 建: '建筑', 数: '数学',
  天: '天文', 核: '核技术', 语: '语言学', 物: '物理', 汽: '汽车', 军: '军事',
};

function lookupGlossParts(text, delimiters) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '(' || char === '（') depth += 1;
    if (char === ')' || char === '）') depth = Math.max(0, depth - 1);
    if (!depth && delimiters.includes(char)) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function wordLookupSenses(meaning, defaultPos = '') {
  const general = new Map();
  const technical = new Map();
  let pos = lookupPosLabel(defaultPos);
  let field = '';
  for (const item of lookupGlossParts(String(meaning || ''), ';；\n')) {
    let text = item.trim();
    const prefix = lookupLeadingPos(text);
    if (prefix) {
      pos = prefix.label;
      field = '';
      text = prefix.gloss;
    }
    const marker = /^[\[［【]([^\]］】]{1,8})[\]］】][ \t]*/.exec(text);
    if (marker) {
      field = lookupTechnicalFields[marker[1]] || '';
      if (field) text = text.slice(marker[0].length);
    }
    const target = field ? technical : general;
    const label = field || pos;
    const row = target.get(label) || { label, groups: [], seen: new Set() };
    const glosses = [];
    for (const part of lookupGlossParts(text, ',，、')) {
      const gloss = part.trim();
      if (!gloss || row.seen.has(gloss)) continue;
      row.seen.add(gloss);
      glosses.push(gloss);
    }
    if (glosses.length) {
      row.groups.push(glosses);
      target.set(label, row);
    }
  }

  const generalGlosses = new Set([...general.values()].flatMap((row) => row.groups.flat()));
  const rows = (entries, skip = new Set()) => [...entries.values()].map(({ label, groups }) => ({
    label,
    text: groups.map((glosses) => glosses.filter((gloss) => !skip.has(gloss)).join('、')).filter(Boolean).join('；'),
  })).filter(({ text }) => text);
  return { general: rows(general), technical: rows(technical, generalGlosses) };
}

function splitAiLookupDefinition(word, content) {
  const { meaning, phonetic } = splitWordDefinition(word, '', content);
  const [first = '', ...rest] = meaning.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const glosses = [first];
  const notes = [];
  for (const line of rest) {
    if (!notes.length && lookupLeadingPos(line)) glosses.push(line);
    else notes.push(line);
  }
  return { meaning, phonetic, senses: wordLookupSenses(glosses.join('\n')), note: notes.join('\n') };
}

function LookupSenseList({ rows, markdown = false }) {
  return (
    <ul className="ql-sense-list" aria-label="释义">
      {rows.map(({ label, text }) => (
        <li key={label} className="ql-sense-row">
          <span className="ql-sense-label" aria-hidden={!label || undefined}>{label}</span>
          <div className="ql-sense-text">{markdown ? <window.CoachMarkdown text={text} /> : text}</div>
        </li>
      ))}
    </ul>
  );
}

function dismissWordCardOnBackdrop(event, onClose) {
  const dialog = event.currentTarget;
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX >= bounds.left && event.clientX <= bounds.right
      && event.clientY >= bounds.top && event.clientY <= bounds.bottom) return;

  // 打开词卡的那次点击本身会在抬手后补发一次 click，落在遮罩上（卡片是居中矩形，
  // 点到其外的词时必中）——若不豁免，词卡闪开即关。250ms 内的遮罩点击视为这次
  // 点击的尾巴：拦下但不当作用户主动点空白关闭。
  const openedAt = Number(dialog.dataset.openedAt || 0);
  if (openedAt && performance.now() - openedAt < 250) {
    event.stopPropagation();
    event.preventDefault();
    return;
  }

  // Keep the modal up until the tap's click is received, so it cannot reach the word behind it.
  event.stopPropagation();
  event.preventDefault();
  onClose();
}

let activePronunciation = null;
let lastMutedHintAt = 0;

const NOVELTY_VOICE_RE = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|eddy|flo|fred|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b/i;

function isPronunciationSentence(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  if (/[\u4e00-\u9fff]{2,}/.test(clean)) return true;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 4) return true;
  if (/[!?,;:]/.test(clean)) return true;
  if (clean.includes('.')) {
    if (/^([A-Za-z]{1,3}\.){1,3}$/.test(clean)) return false;
    return words.length >= 2 || clean.length > 18;
  }
  return false;
}

function pickNaturalSpeechVoice(lang, voicesArg) {
  const voices = Array.isArray(voicesArg)
    ? voicesArg
    : (typeof window !== 'undefined' && typeof window.speechSynthesis?.getVoices === 'function'
      ? window.speechSynthesis.getVoices() || []
      : []);
  if (!voices.length) return null;

  const target = String(lang || 'en-US').toLowerCase();
  const base = target.split('-')[0];
  const natural = voices.filter((v) => v && v.name && !NOVELTY_VOICE_RE.test(v.name));
  if (!natural.length) return null;

  const langMatched = natural.filter((v) => {
    const vl = String(v.lang || '').toLowerCase().replace('_', '-');
    return vl === target || vl.startsWith(target + '-') || vl.startsWith(base);
  });
  const pool = langMatched.length ? langMatched : natural;

  const prefs = target.startsWith('zh')
    ? ['tingting', 'meijia', 'sinji', 'google 普通话', 'microsoft xiaoxiao', 'microsoft yunxi', 'natural', 'enhanced', 'premium']
    : (target.includes('gb')
      ? ['daniel', 'serena', 'martha', 'kate', 'google uk english', 'microsoft sonia', 'microsoft libby', 'natural', 'enhanced', 'premium']
      : ['samantha', 'ava', 'allison', 'alex', 'nicky', 'google us english', 'microsoft aria', 'microsoft jenny', 'microsoft guy', 'natural', 'enhanced', 'premium']);

  const scoreVoice = (v) => {
    const vl = String(v.lang || '').toLowerCase().replace('_', '-');
    const vn = String(v.name || '').toLowerCase();
    let score = 0;
    if (vl === target) score += 120;
    else if (vl.startsWith(base)) score += 60;
    for (let i = 0; i < prefs.length; i += 1) {
      if (vn.includes(prefs[i])) {
        score += 100 - i * 4;
        break;
      }
    }
    if (v.localService) score += 8;
    return score;
  };

  let best = pool[0];
  let bestScore = scoreVoice(best);
  for (let i = 1; i < pool.length; i += 1) {
    const s = scoreVoice(pool[i]);
    if (s > bestScore) {
      best = pool[i];
      bestScore = s;
    }
  }
  return best || null;
}

function buildPronunciationUrl(clean, accent, isSentence, isChinese) {
  const androidBridge = typeof window !== 'undefined' ? window.AndroidApp : null;
  if (typeof androidBridge?.sessionToken === 'function') {
    const token = androidBridge.sessionToken();
    if (token) {
      const effAccent = isChinese ? 'ZH' : (accent === 'UK' ? 'UK' : 'US');
      const kind = isSentence ? 'sentence' : 'word';
      const origin = typeof location !== 'undefined' && location.origin && location.origin !== 'null'
        ? location.origin
        : '';
      return {
        url: `${origin}/proxy-voice?text=${encodeURIComponent(clean)}&accent=${effAccent}&kind=${kind}&t=${encodeURIComponent(token)}`,
        timeoutMs: 7500,
      };
    }
  }
  if (isChinese) {
    return {
      url: `https://fanyi.baidu.com/gettts?lan=zh&text=${encodeURIComponent(clean)}&spd=4&source=web`,
      timeoutMs: 4500,
    };
  }
  if (isSentence) {
    const lan = accent === 'UK' ? 'uk' : 'en';
    return {
      url: `https://fanyi.baidu.com/gettts?lan=${lan}&text=${encodeURIComponent(clean)}&spd=3&source=web`,
      timeoutMs: 4500,
    };
  }
  const type = accent === 'UK' ? 1 : 2;
  return {
    url: `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(clean)}&type=${type}`,
    timeoutMs: 4500,
  };
}

function emitPronunciationToast(msg) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent('sparkread-toast', { detail: msg }));
  } catch {}
}

function releasePronunciationAudio(request) {
  clearTimeout(request.timer);
  const audio = request.audio;
  request.audio = null;
  if (!audio) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

function stopPronunciation() {
  const request = activePronunciation;
  activePronunciation = null;
  if (!request) return;
  releasePronunciationAudio(request);
  if (request.nativeTts) {
    try { window.AndroidApp?.stopNativeTts?.(); } catch {}
  }
  if (request.utterance) {
    try { window.speechSynthesis?.cancel?.(); } catch {}
  }
}

function speakWordOrPhrase(text, accent = 'US', opts = {}) {
  const clean = String(text || '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
  if (!clean) return;
  const key = accent + ':' + clean.toLowerCase();
  if (activePronunciation?.key === key) return;
  stopPronunciation();

  if (!opts?.auto && typeof window !== 'undefined' && window.AndroidApp?.isMediaMutedOrZero?.()) {
    const now = Date.now();
    if (now - lastMutedHintAt > 8000) {
      lastMutedHintAt = now;
      emitPronunciationToast('当前平板媒体音量为 0，请按侧边音量+键调大音量');
    }
  }

  const isChinese = /[\u4e00-\u9fff]{2,}/.test(clean);
  const isSentence = isChinese || isPronunciationSentence(clean);
  const targetLang = isChinese ? 'zh-CN' : (accent === 'UK' ? 'en-GB' : 'en-US');

  const request = { key, audio: null, utterance: null, nativeTts: false, timer: null, fallbackStarted: false };
  activePronunciation = request;
  const finish = () => {
    if (activePronunciation !== request) return;
    activePronunciation = null;
    releasePronunciationAudio(request);
  };
  const fallback = () => {
    if (activePronunciation !== request || request.fallbackStarted) return;
    request.fallbackStarted = true;
    // A clip interrupted after it began must not be repeated by the voice engine.
    const alreadyPlayed = request.audio?.currentTime > 0;
    releasePronunciationAudio(request);
    if (alreadyPlayed) {
      finish();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.AndroidApp?.speakNativeTts === 'function') {
      try {
        if (window.AndroidApp.speakNativeTts(clean, targetLang)) {
          request.nativeTts = true;
          request.timer = setTimeout(() => {
            if (activePronunciation === request) finish();
          }, 9000);
          return;
        }
      } catch {}
    }
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function') {
      finish();
      return;
    }
    const hasGetVoices = typeof window.speechSynthesis.getVoices === 'function';
    const voices = hasGetVoices ? (window.speechSynthesis.getVoices() || []) : null;
    if (hasGetVoices && voices.length === 0 && window.AndroidApp?.isAndroidApp?.()) {
      if (!opts?.auto) emitPronunciationToast('在线发音暂不可用，请检查网络连接');
      finish();
      return;
    }
    let chosenVoice = null;
    if (hasGetVoices && voices.length > 0) {
      chosenVoice = pickNaturalSpeechVoice(targetLang, voices);
      if (!chosenVoice) {
        finish();
        return;
      }
    }
    try {
      const utterance = new SpeechSynthesisUtterance(clean);
      request.utterance = utterance;
      utterance.lang = targetLang;
      if (chosenVoice) utterance.voice = chosenVoice;
      utterance.onend = finish;
      utterance.onerror = finish;
      request.timer = setTimeout(() => {
        if (activePronunciation === request) stopPronunciation();
      }, 12000);
      window.speechSynthesis.speak(utterance);
    } catch { finish(); }
  };

  try {
    const audio = new Audio();
    request.audio = audio;
    audio.addEventListener('playing', () => {
      if (request.audio === audio) clearTimeout(request.timer);
    }, { once: true });
    audio.addEventListener('ended', () => {
      if (request.audio === audio) finish();
    }, { once: true });
    audio.addEventListener('pause', () => {
      if (request.audio === audio && !audio.ended) finish();
    }, { once: true });
    audio.addEventListener('error', fallback, { once: true });
    const target = buildPronunciationUrl(clean, accent, isSentence, isChinese);
    audio.src = target.url;
    request.timer = setTimeout(fallback, target.timeoutMs);
    audio.play()?.catch((err) => {
      if (err?.name === 'NotAllowedError') {
        finish();
        return;
      }
      fallback();
    });
  } catch { fallback(); }
}

// 保留旧版的风格 ID，已有的选择不必迁移。
const WORD_CARD_STYLES = [
  { id: 'postcard', name: '晴湾', word: 'sail' },
  { id: 'envelope', name: '花信', word: 'bloom' },
  { id: 'specimen', name: '松湖', word: 'still' },
  { id: 'ticket', name: '星夜', word: 'dream' },
  { id: 'classic', name: '康桥', word: 'river' },
];

function QuickLookupSheet({ lookupState, vocabList, accent, setAccent, apiConfig, dictData, wordCardStyle = 'postcard', onClose, onSaveVocab, onRemoveVocab }) {
  const [aiExplain, setAiExplain] = useStateAI('');
  const [aiLoading, setAiLoading] = useStateAI(false);
  const [aiError, setAiError] = useStateAI('');
  const [sentTrans, setSentTrans] = useStateAI('');
  const [sentTransLoading, setSentTransLoading] = useStateAI(false);
  const dialogRef = useRefAI(null);
  const bodyRef = useRefAI(null);
  const reqSeqRef = useRefAI(0);
  const sentSeqRef = useRefAI(0);
  const titleId = useIdAI();

  const wordText = lookupState?.wordText || '';
  const sentence = lookupState?.sentence || '';
  const offline = lookupState?.offline || null;
  const contextual = splitAiLookupDefinition(wordText, aiExplain);
  const { phonetic, meaning } = offline
    ? splitWordDefinition(wordText, offline.phonetic || offline.pronunciation, offline.meaning)
    : contextual;
  const senses = offline ? wordLookupSenses(meaning, offline.pos) : contextual.senses;
  const hasApiCreds = hasLlmCredentials(apiConfig);
  const cacheKey = wordText ? JSON.stringify(['word', apiConfig?.apiUrl, apiConfig?.model, wordText.toLowerCase(), sentence, Boolean(offline)]) : '';

  const runAiExplain = async (forceRefresh = false) => {
    if (!wordText) return;
    if (!forceRefresh && cacheKey && contextTranslationCache.has(cacheKey)) {
      setAiExplain(contextTranslationCache.get(cacheKey));
      setAiError('');
      setAiLoading(false);
      return;
    }
    if (!hasApiCreds) {
      setAiLoading(false);
      setAiError('');
      return;
    }
    const seq = ++reqSeqRef.current;
    setAiLoading(true);
    setAiError('');
    try {
      const translated = await requestContextTranslation(cacheKey, async () => {
        if (window.useCloudProxyMode?.() && window.cloudAiLookup) {
          return await window.cloudAiLookup(wordText, sentence);
        }
        const promptTitle = sentence
          ? `单词: ${wordText}\n所在原句: ${sentence}`
          : `单词: ${wordText}`;
        const sysPrompt = offline
          ? '你是英语六级精听词典助手。用户已看到基础词义，请用1-2句简明中文补充该词在所给原句语境下的具体用法与常见同义替换，不超过65字。'
          : '你是英语精读词典助手。请结合所给语境直接给出该英文单词的精炼中文翻译：第一行写音标、词性与核心中文释义（如 /ɪˈləʊp/ v. 私奔）；第二行用一句话点明它在本句中的具体含义（25字以内）。不要输出客套话或“根据句意”等前缀。';
        const res = await smartLlmFetch(apiConfig, {
          model: apiConfig.model || 'deepseek-flash',
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: promptTitle }
          ]
        });
        if (!res.ok) return '';
        const data = await res.json();
        return (data.choices?.[0]?.message?.content || '').trim();
      });
      if (seq !== reqSeqRef.current) return;
      if (translated) {
        setAiExplain(translated);
        setAiError('');
      } else {
        setAiError('模型没有返回释义，请点击重试');
      }
    } catch (e) {
      if (seq !== reqSeqRef.current) return;
      setAiError(
        window.useCloudProxyMode?.()
          ? (e?.message || '英味达云端直译暂时不可用，请检查网络后重试')
          : '网络或接口连接失败，请检查 DeepSeek API 配置后重试'
      );
    } finally {
      if (seq === reqSeqRef.current) setAiLoading(false);
    }
  };

  useEffectAI(() => {
    reqSeqRef.current += 1;
    sentSeqRef.current += 1;
    setSentTransLoading(false);
    setSentTrans(sentence ? getCachedSentenceTranslation(sentence, apiConfig, { translationOnly: true }) : '');
    setAiError('');
    if (!lookupState || !wordText) {
      setAiExplain('');
      setAiLoading(false);
      return;
    }
    // 词库优先：有离线词条直接展示；词库未命中时若配置了 API，立即自动结合语境翻译到顶部主释义区
    const cached = contextTranslationCache.get(cacheKey);
    setAiExplain(cached || '');
    if (!cached && !offline && hasApiCreds) runAiExplain(false);
    else setAiLoading(false);
  }, [lookupState?.wordText, lookupState?.sentence, Boolean(offline), hasApiCreds, apiConfig?.model, apiConfig?.apiUrl]);

  useLayoutEffectAI(() => {
    const d = dialogRef.current;
    if (lookupState) {
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      if (!d.open) {
        d.showModal();
        d.dataset.openedAt = String(performance.now());
      }
    } else if (d.open) d.close();
  }, [lookupState]);

  const wordKey = wordText.toLowerCase();
  const targetWord = (offline?.word || wordText).toLowerCase();
  const existing = vocabList.find((v) => v.word.toLowerCase() === wordKey)
    || vocabList.find((v) => v.word.toLowerCase() === targetWord);
  const firstEx = offline?.examples?.[0];
  const freeMorph = wordText && window.SrsEngine?.analyzeMorphemes ? window.SrsEngine.analyzeMorphemes(wordText) : null;
  const hasFreeMorph = Boolean(freeMorph && (freeMorph.prefix || freeMorph.root || freeMorph.suffix));

  const runSentenceTrans = async () => {
    if (!sentence || sentTransLoading) return;
    const sequence = ++sentSeqRef.current;
    setSentTransLoading(true);
    try {
      const tr = window.translateSentenceSmart
        ? await window.translateSentenceSmart(sentence, apiConfig, dictData, Boolean(sentTrans), { translationOnly: true })
        : '请在「设置」配置 AI API Key 后开启整句在线翻译。';
      if (sequence === sentSeqRef.current) setSentTrans(tr);
    } finally {
      if (sequence === sentSeqRef.current) setSentTransLoading(false);
    }
  };

  const cardStyle = WORD_CARD_STYLES.some((s) => s.id === wordCardStyle) ? wordCardStyle : 'postcard';
  const sourceLabel = lookupState?.source?.label;

  return (
    <dialog ref={dialogRef} aria-labelledby={titleId} className="ql-sheet ql-lookup" data-card-style={cardStyle} data-card-side={lookupState?.cardSide}
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      onClick={(event) => dismissWordCardOnBackdrop(event, onClose)}>
      <button type="button" className="ql-close-btn" aria-label="关闭" autoFocus onClick={onClose}>
        <IconClose size={18} />
      </button>
      <div ref={bodyRef} className="ql-lookup-body" role="region" aria-label="释义及原句" tabIndex={0}>
        <header className="ql-header" data-long={wordText.length > 12}>
          <div className="ql-landscape" aria-hidden="true" />
          <h2 id={titleId} className="ql-headword" lang="en" style={{ '--letters': Math.max(9, wordText.length) }}>{wordText}</h2>
          <div className="ql-pronunciation">
            <button type="button" className="ql-speak" aria-label={accent === 'UK' ? '播放英式发音' : '播放美式发音'}
              onClick={() => speakWordOrPhrase(wordText, accent)}>
              <IconVolume size={18} />
              {phonetic && <span className="ql-phonetic">{phonetic}</span>}
            </button>
            <div className="ql-accent" role="group" aria-label="发音口音" data-accent={accent}>
              {['US', 'UK'].map((option) => (
                <button key={option} type="button" aria-pressed={accent === option}
                  onClick={() => { setAccent(option); speakWordOrPhrase(wordText, option); }}>{option}</button>
              ))}
            </div>
          </div>
        </header>
        <div className="ql-meaning" data-testid="ql-top-meaning">
          {offline || aiExplain ? (
            <>
              <LookupSenseList rows={senses.general.length ? senses.general : senses.technical} markdown={!offline} />
              {senses.general.length > 0 && senses.technical.length > 0 && (
                <details className="ql-technical-senses">
                  <summary>专业释义</summary>
                  <LookupSenseList rows={senses.technical} markdown={!offline} />
                </details>
              )}
              {offline && aiExplain ? (
                <div className="ql-meaning-note">
                  <span className="ql-sense-label">本句用法</span>
                  <window.CoachMarkdown text={contextual.phonetic && contextual.note ? contextual.note : contextual.meaning} />
                </div>
              ) : contextual.note && (
                <div className="ql-meaning-note"><window.CoachMarkdown text={contextual.note} /></div>
              )}
              {firstEx && (
                <div className="ql-meaning-note">
                  <span className="ql-sense-label">例句</span>
                  <div className="ql-example-en">{firstEx.en}</div>
                  {firstEx.zh && <div>{firstEx.zh}</div>}
                </div>
              )}
            </>
          ) : aiLoading ? (
            <p className="ql-lookup-hint" role="status">正在查找语境释义…</p>
          ) : !aiError ? (
            <p className="ql-lookup-hint">词库暂未收录「{wordText}」。可在设置中配置 AI 翻译。</p>
          ) : null}
          {aiError && <p className="ql-lookup-error" role="status">{aiError}</p>}
        </div>

        {hasFreeMorph && (
          <div className="ql-morph-strip" data-testid="ql-free-morph">
            <span className="ql-morph-badge">词源</span>
            {freeMorph.prefix && <span className="ql-morph-part"><b>{freeMorph.prefix.text}</b> {freeMorph.prefix.meaning.split('/')[0].trim()}</span>}
            {freeMorph.root && <span className="ql-morph-part is-root"><b>{freeMorph.root.text}</b> {freeMorph.root.meaning.split('/')[0].trim()}</span>}
            {!freeMorph.root && freeMorph.stem && <span className="ql-morph-part"><b>{freeMorph.stem}</b> 词干</span>}
            {freeMorph.suffix && <span className="ql-morph-part"><b>{freeMorph.suffix.text}</b> {freeMorph.suffix.meaning.split('（')[0].trim()}</span>}
          </div>
        )}

        {sentence && (
          <div className="ql-context">
            <div className="ql-context-heading">
              <span>原句{sourceLabel && <small> · {sourceLabel}</small>}</span>
              <button type="button" className="ql-translate-sentence" disabled={sentTransLoading} onClick={runSentenceTrans}>
                <IconTranslate size={15} />{sentTransLoading ? '翻译中…' : sentTrans ? '重新翻译' : '翻译整句'}
              </button>
            </div>
            <p className="ql-context-source">
              {tokenizeReadingParagraph(sentence).map((token) => token.type === 'word' && token.raw.toLowerCase() === wordKey
                ? <strong key={token.idx}>{token.raw}</strong> : token.raw)}
            </p>
            {sentTrans && (
              <div className="ql-context-translation" aria-live="polite"><window.CoachMarkdown text={sentTrans} /></div>
            )}
          </div>
        )}
      </div>

      <footer className="ql-actions">
        {(offline || aiExplain || aiError) && (
          <button type="button" className="ql-expand" disabled={aiLoading} onClick={() => runAiExplain(true)}>
            <IconSparkles size={17} />{aiLoading ? '释义中…' : offline ? '语境拓展' : aiError ? '重试释义' : '重新释义'}
          </button>
        )}
        {existing ? (
          <button type="button" className="ql-remove" onClick={() => onRemoveVocab(existing.word)}><IconCheck size={17} />移出生词本</button>
        ) : (
          <button type="button" className="ql-save" onClick={() => onSaveVocab(wordText, offline, sentence, aiExplain)}><IconBookmark size={17} />加入生词本</button>
        )}
      </footer>
    </dialog>
  );
}

function CoachPracticePlan({
  profile,
  practicePlan,
  vocabSummary = {},
  bookSnapshot = null,
  customGrowthPlan = [],
  onTogglePlanItem,
  onAddPlanItem,
  onDeletePlanItem,
  onOpenPractice,
  onPlayClip,
  onGoVocab,
  onGoBooks,
  onOpenAiArticleStudio,
  onAskAiPlan,
}) {
  const [newTaskTitle, setNewTaskTitle] = useStateAI('');
  const [newTaskCat, setNewTaskCat] = useStateAI('cognitive');
  const catMeta = {
    reading: { label: '原版阅读', cls: 'is-read' },
    vocab: { label: '词汇巩固', cls: 'is-vocab' },
    exam: { label: '真题专项', cls: 'is-exam' },
    cognitive: { label: '认知拓展', cls: 'is-cog' },
    mind: { label: '心境调整', cls: 'is-mind' },
  };
  const topBook = bookSnapshot?.books?.[0] || null;
  const completedCount = (customGrowthPlan || []).filter((x) => x.done).length;
  const isStudyRoom = document.documentElement.hasAttribute('data-ywd-preview');
  const completion = customGrowthPlan.length ? Math.round(completedCount * 100 / customGrowthPlan.length) : 0;

  const submitCustomTask = (e) => {
    e.preventDefault();
    const t = newTaskTitle.trim();
    if (!t) return;
    onAddPlanItem?.({ title: t, category: newTaskCat, durationMin: 15, note: '手动添加', source: 'user' });
    setNewTaskTitle('');
  };

  const summaryCards = (
      <div className="gplan-trio-grid">
        <section className="coach-card gplan-trio-card">
          <div className="gplan-card-kicker">背单词 · {vocabSummary.activeBookName || '拾词手札'}</div>
          <h3>今日已学 {vocabSummary.todayCount || 0} 词</h3>
          <p className="coach-meta">
            词库共 {vocabSummary.totalCount || 0} 词 · 连续坚持 {vocabSummary.streakDays || 0} 天
          </p>
          <div className="coach-actions">
            {onGoVocab && <button type="button" className="btn-warm" onClick={onGoVocab}>去刷词背诵 →</button>}
          </div>
        </section>

        <section className="coach-card gplan-trio-card">
          <div className="gplan-card-kicker">书架阅读 · 共 {bookSnapshot?.totalBooks || 0} 本</div>
          <h3>{topBook ? topBook.title : '开启原版精读'}</h3>
          <p className="coach-meta">
            {topBook
              ? `当前阅读进度 ${Math.round(topBook.percent || 0)}% · 可点词直接收入拾词手札`
              : '导入 TXT / EPUB / PDF 或用 AI 生词生成专属文章'}
          </p>
          <div className="coach-actions">
            {onGoBooks && <button type="button" className="btn-warm" onClick={onGoBooks}>打开书架</button>}
            {onOpenAiArticleStudio && <button type="button" className="btn-soft" onClick={onOpenAiArticleStudio}>AI 生词成文</button>}
          </div>
        </section>

        <section className="coach-card gplan-trio-card">
          <div className="gplan-card-kicker">AI 伙伴协同编排</div>
          <h3>{isStudyRoom ? '定制本周行动' : `共建成长任务 (${completedCount}/${customGrowthPlan.length})`}</h3>
          <p className="coach-meta">
            AI 伙伴可结合你的阅读、生词与心理状态，动态生成可勾选执行的微行动。
          </p>
          <div className="coach-actions">
            {onAskAiPlan && (
              <button type="button" className="btn-ink" onClick={onAskAiPlan}>
                让 AI 伙伴定制本周计划 →
              </button>
            )}
          </div>
        </section>
      </div>
  );

  const taskBoard = (
      <section className="coach-card gplan-tasks-card">
        <div className="gplan-sec-head">
          <div>
            <h3>{isStudyRoom ? '成长任务' : '我的每日成长行动'}</h3>
            <div className="coach-meta">{isStudyRoom ? `已完成 ${completedCount} / ${customGrowthPlan.length} 项` : '点击即可打卡；也可让 AI 伙伴「成长路线规划师」直接为你写入新计划'}</div>
          </div>
          {isStudyRoom && <div className="gplan-progress" role="progressbar" aria-label="成长任务完成率"
            aria-valuenow={completion} aria-valuemin={0} aria-valuemax={100} style={{ '--task-progress': `${completion}%` }}>
            <span>{completion}%</span>
          </div>}
        </div>

        <form className="gplan-add-form" onSubmit={submitCustomTask}>
          <select className="inp gplan-cat-sel" aria-label="任务分类" value={newTaskCat} onChange={(e) => setNewTaskCat(e.target.value)}>
            <option value="cognitive">认知拓展</option>
            <option value="reading">原版阅读</option>
            <option value="vocab">词汇巩固</option>
            <option value="exam">真题专项</option>
            <option value="mind">心境调整</option>
          </select>
          <input
            type="text"
            className="inp gplan-add-inp"
            aria-label="任务名称"
            placeholder="写下一个微目标（如：精读 Fog Harbor 一章并探讨收获）…"
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            maxLength={80}
          />
          <button type="submit" className="btn-ink gplan-add-btn">添加</button>
        </form>

        {customGrowthPlan.length > 0 ? (
          <div className="gplan-task-list">
            {customGrowthPlan.map((task) => {
              const meta = catMeta[task.category] || catMeta.cognitive;
              return (
                <div key={task.id} className={`gplan-task-row${task.done ? ' is-done' : ''}`}>
                  <button
                    type="button"
                    className={`gplan-check-btn${task.done ? ' checked' : ''}`}
                    aria-label={task.done ? '标为未完成' : '标为已完成'}
                    aria-pressed={Boolean(task.done)}
                    onClick={() => onTogglePlanItem?.(task.id)}
                  >
                    {task.done && <TutorSvg name="check" size={13} />}
                  </button>
                  <div className="gplan-task-body" onClick={() => onTogglePlanItem?.(task.id)}>
                    <div className="gplan-task-title-line">
                      <span className={`gplan-cat-pill ${meta.cls}`}>{meta.label}</span>
                      <strong>{task.title}</strong>
                      {task.durationMin ? <span className="gplan-dur">{task.durationMin}分钟</span> : null}
                      {task.source === 'ai' && <span className="gplan-ai-tag">AI 写入</span>}
                    </div>
                    {task.note && <div className="coach-meta">{task.note}</div>}
                  </div>
                  {onDeletePlanItem && (
                    <button type="button" className="gplan-del-btn" aria-label="删除任务" onClick={() => onDeletePlanItem(task.id)}>
                      <TutorSvg name="close" size={13} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="gplan-empty-note">
            暂未添加定制微任务 —— 点击上方「让 AI 伙伴定制本周计划」，或自己写一条 15 分钟微行动吧。
          </div>
        )}
      </section>
  );

  const examRecommendations = practicePlan.length > 0 && (
        <div className="gplan-exam-section">
          <div className="coach-meta">真题薄弱专项推荐（{profile.attempts
            ? `已记录 ${profile.attempts} 次交卷 · ${profile.assessed} 道独立作答题`
            : '完成真题作答后将按实际错因实时调优'}）</div>
          {practicePlan.map((item) => (
            <section key={item.domain} className="coach-card">
              <div className="coach-meta">{item.domain === 'listening' ? '听力真题' : '阅读真题'}</div>
              <h3>{item.title}</h3>
              <p>{item.reason}</p>
              <p>{item.strategy}</p>
              <div className="coach-actions">
                <button type="button" className="btn-warm" onClick={() => onOpenPractice(item)}>
                  {item.hasAttempt ? '开始复测' : item.domain === 'listening' ? '开始练听力' : '开始做阅读'}
                </button>
                {item.audioSnippet && (
                  <button type="button" className="btn-soft" onClick={() => onPlayClip({
                    key: 'coach-' + item.paperId + '-' + item.audioSnippet.id,
                    paperId: item.paperId, sectionId: item.sectionId, revision: item.revision,
                    sentenceId: item.audioSnippet.id,
                  })}>复听上一轮证据</button>
                )}
              </div>
            </section>
          ))}
        </div>
  );

  return (
    <div className="coach-plan growth-plan-hub" aria-label="成长与训练计划" data-testid="growth-plan-hub">
      {isStudyRoom ? (
        <div className="gplan-desk">
          <div className="gplan-main">{taskBoard}{examRecommendations}</div>
          {summaryCards}
        </div>
      ) : <>{summaryCards}{taskBoard}{examRecommendations}</>}

      {profile.skills.length > 0 && (
        <section className="coach-card">
          <h3>真题技能画像</h3>
          {['listening', 'reading'].map((domain) => {
            const items = profile.skills.filter((s) => s.domain === domain);
            if (!items.length) return null;
            return <div key={domain}>
              <strong>{domain === 'listening' ? '听力' : '阅读'}</strong>
              <ul>
                {items.map((s) => <li key={s.id}>{s.label} · 错 {s.misses}/{s.tested} 题 · {s.confidence}</li>)}
              </ul>
            </div>;
          })}
        </section>
      )}
      {profile.errorCauses.length > 0 && (
        <section className="coach-card">
          <h3>你记录过的错因</h3>
          <ul>{profile.errorCauses.slice(0, 8).map((tag) => (
            <li key={tag.domain + tag.label}>{tag.domain === 'listening' ? '听力' : '阅读'} · {tag.label} · {tag.count} 条</li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

function TutorSvg({ name, size = 14 }) {
  const props = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (name === 'sparkles') return <svg {...props}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" /><path d="M19 3v4M21 5h-4" /></svg>;
  if (name === 'lock') return <svg {...props}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>;
  if (name === 'volume') return <svg {...props}><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a9.5 9.5 0 0 1 0 14" /></svg>;
  if (name === 'play') return <svg {...props} fill="currentColor" stroke="none"><polygon points="7 5 19 12 7 19 7 5" /></svg>;
  if (name === 'stop') return <svg {...props}><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>;
  if (name === 'image') return <svg {...props}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="M21 15l-4.5-4.5L7 20" /></svg>;
  if (name === 'book') return <svg {...props}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>;
  if (name === 'target') return <svg {...props}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></svg>;
  if (name === 'compass') return <svg {...props}><circle cx="12" cy="12" r="9" /><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" /></svg>;
  if (name === 'check') return <svg {...props}><polyline points="20 6 9 17 4 12" /></svg>;
  if (name === 'chevronUp') return <svg {...props}><polyline points="18 15 12 9 6 15" /></svg>;
  if (name === 'plus') return <svg {...props}><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>;
  if (name === 'chat') return <svg {...props}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>;
  if (name === 'close') return <svg {...props}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
  if (name === 'alert') return <svg {...props}><circle cx="12" cy="12" r="9" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>;
  if (name === 'clock') return <svg {...props}><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15 14" /></svg>;
  if (name === 'zoom') return <svg {...props}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.35-4.35M11 8v6M8 11h6" /></svg>;
  if (name === 'copy') return <svg {...props}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
  if (name === 'refresh') return <svg {...props}><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>;
  if (name === 'download') return <svg {...props}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>;
  if (name === 'heart') return <svg {...props}><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>;
  if (name === 'plan') return <svg {...props}><rect x="4" y="5" width="16" height="16" rx="2" /><path d="M8 3v4m8-4v4M4 10h16m-11 5 2 2 4-4" /></svg>;
  if (name === 'layers') return <svg {...props}><polygon points="12 3 2 8.5 12 14 22 8.5 12 3" /><polyline points="2 13 12 18.5 22 13" /><polyline points="2 17.5 12 23 22 17.5" /></svg>;
  if (name === 'panel') return <svg {...props}><rect x="3" y="4" width="18" height="16" rx="2.5" /><line x1="9.5" y1="4" x2="9.5" y2="20" /></svg>;
  return <svg {...props}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}

function CoachDrillCard({
  drill,
  activeTutorAudioKey,
  tutorAudioLoadingKey,
  onPlayTutorAudio,
  onDrillComplete
}) {
  const [wrongTries, setWrongTries] = useStateAI([]);
  const [solved, setSolved] = useStateAI(false);
  const revealed = solved || wrongTries.length >= 2;
  const audioKey = `drill-${drill.id}`;
  const isPlaying = activeTutorAudioKey === audioKey;
  const isLoadingAudio = tutorAudioLoadingKey === audioKey;

  function handleChoose(optKey) {
    if (revealed || wrongTries.includes(optKey)) return;
    if (optKey === drill.answer) {
      setSolved(true);
      onDrillComplete?.(drill, wrongTries.length === 0);
      return;
    }
    const nextWrong = [...wrongTries, optKey];
    setWrongTries(nextWrong);
    if (nextWrong.length >= 2) {
      onDrillComplete?.(drill, false);
    }
  }

  return (
    <article className="tutor-drill-card" data-testid="coach-drill-card">
      <div className="tutor-drill-head">
        <span className="tutor-drill-badge"><TutorSvg name="target" size={19} />{drill.skill || '随堂微练'}</span>
        {drill.ttsText && onPlayTutorAudio && (
          <button
            type="button"
            className="tutor-ghost-btn"
            disabled={isLoadingAudio}
            onClick={() => onPlayTutorAudio(audioKey, drill.ttsText, 'en-US')}
          >
            <TutorSvg name={isPlaying ? 'stop' : 'volume'} size={13} />
            <span>{isLoadingAudio ? '准备语音…' : isPlaying ? '停止朗读' : '精听微段'}</span>
          </button>
        )}
      </div>
      <div className="drill-workspace" data-passage={Boolean(drill.excerpt)}>
        <div className="drill-source">
          {drill.prompt && <div className="tutor-drill-prompt">{drill.prompt}</div>}
          {drill.excerpt && <p className="tutor-drill-excerpt" lang="en">{drill.excerpt}</p>}
        </div>
        <div className="drill-response">
          <div className="tutor-drill-q">{drill.question}</div>
          <div className="tutor-drill-opts">
            {drill.options.map((opt) => {
              const isTriedWrong = wrongTries.includes(opt.key);
              const isRight = revealed && opt.key === drill.answer;
              const cls = [
                'tutor-drill-opt',
                isRight ? 'is-correct' : '',
                isTriedWrong ? 'is-wrong' : ''
              ].filter(Boolean).join(' ');
              return (
                <button
                  key={opt.key}
                  type="button"
                  className={cls}
                  data-testid="coach-drill-opt"
                  data-opt-key={opt.key}
                  disabled={revealed || isTriedWrong}
                  onClick={() => handleChoose(opt.key)}
                >
                  <span className="tutor-drill-opt-key">{opt.key}</span>
                  <span style={{ flex: 1 }}>{opt.text}</span>
                  {isRight && <span className="tutor-drill-mark" aria-hidden="true"><TutorSvg name="check" size={14} /></span>}
                </button>
              );
            })}
          </div>
          {!revealed && wrongTries.length === 1 && (
            <div className="tutor-drill-hint" data-testid="coach-drill-hint" role="status">
              <strong>再试一次：</strong>{drill.hint}
            </div>
          )}
          {revealed && (
            <div role="status" className={`tutor-drill-explain ${solved ? 'is-ok' : 'is-review'}`} data-testid="coach-drill-explain">
              <strong>{solved ? '回答正确 · 解析：' : `正确答案 ${drill.answer} · 解析：`}</strong>
              {drill.explanation || `本题应选 ${drill.answer}。`}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

const STUDY_SKILL_LABELS = {
  'exam-tutor': '复盘错题', 'reading-seminar': '共读一本书', 'cognitive-explorer': '探讨观点',
  'mind-companion': '聊聊心情', 'vocab-weaver': '记忆生词', 'growth-architect': '制定计划',
};

function AICoachView({
  sending,
  chatMessages,
  onSendChat,
  activeClipKey,
  clipPlaying,
  clipTime,
  onPlayClip,
  onJumpToTranscript,
  onJumpToReading,
  onOpenPointsCenter,
  profile,
  practiceSummary,
  readingSnapshot,
  vocabList = [],
  pinnedSkill = '',
  onSelectPinnedSkill,
  onOpenPlan,
  onRequestDrills,
  onPlayTutorAudio,
  onDrillComplete,
  activeTutorAudioKey,
  tutorAudioLoadingKey,
  coachEngine = 'standard',
  onSelectCoachEngine,
  sessions = [],
  activeSession,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onRetryMessage
}) {
  const [input, setInput] = useStateAI('');
  const [modelMenuOpen, setModelMenuOpen] = useStateAI(false);
  const [sessionMenuOpen, setSessionMenuOpen] = useStateAI(false);
  const [skillMenuOpen, setSkillMenuOpen] = useStateAI(false);
  const [drawerOpen, setDrawerOpen] = useStateAI(false);
  const [sessionQuery, setSessionQuery] = useStateAI('');
  const [pendingDelete, setPendingDelete] = useStateAI('');
  const [awayFromTail, setAwayFromTail] = useStateAI(false);
  const followTail = useRefAI(true);
  const [attachMenuOpen, setAttachMenuOpen] = useStateAI(false);
  const [attachments, setAttachments] = useStateAI([]);
  const [zoomImage, setZoomImage] = useStateAI(null);
  const [copiedKey, setCopiedKey] = useStateAI('');
  const [savedImgKey, setSavedImgKey] = useStateAI('');
  const copyTimerRef = useRefAI(null);
  const saveTimerRef = useRefAI(null);
  const feedRef = useRefAI(null);
  const composerRef = useRefAI(null);
  const fileInputRef = useRefAI(null);
  const modelMenuRef = useRefAI(null);
  const modelTriggerRef = useRefAI(null);
  const sessionMenuRef = useRefAI(null);
  const sessionTriggerRef = useRefAI(null);
  const skillMenuRef = useRefAI(null);
  const skillTriggerRef = useRefAI(null);
  const modelTriggerId = useIdAI();
  const sessionTriggerId = useIdAI();
  const skillTriggerId = useIdAI();
  const useCloud = Boolean(window.useCloudProxyMode?.());
  const [cloudStatus, setCloudStatus] = useStateAI(() => window.__ywdCloudStatus || null);

  useEffectAI(() => {
    if (!useCloud) return;
    const onStatus = (ev) => { if (ev?.detail) setCloudStatus(ev.detail); };
    window.addEventListener('ywd-cloud-status', onStatus);
    if (!window.__ywdCloudStatus) {
      window.fetchCloudStatus?.().then((st) => { if (st) setCloudStatus(st); }).catch(() => {});
    }
    return () => window.removeEventListener('ywd-cloud-status', onStatus);
  }, [useCloud]);

  useEffectAI(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
  }, []);

  async function handleCopyText(text, key) {
    const content = String(text || '').trim();
    if (!content) return;
    let ok = false;
    try {
      if (window.AndroidApp?.copyText) {
        ok = Boolean(window.AndroidApp.copyText(content));
      }
    } catch {}
    if (!ok && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(content);
        ok = true;
      } catch {}
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = content;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, content.length);
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }
    if (ok) {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      setCopiedKey(key);
      copyTimerRef.current = setTimeout(() => setCopiedKey(''), 1800);
    }
  }

  function handleSaveImage(url, concept, key) {
    if (!url) return;
    const cleanConcept = String(concept || 'memory_card').trim().replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '') || 'memory_card';
    let saved = false;
    if (window.AndroidApp?.saveImageToGallery) {
      try {
        const raw = window.AndroidApp.saveImageToGallery(url, cleanConcept);
        const res = raw ? JSON.parse(raw) : {};
        if (res?.ok) saved = true;
      } catch {}
    } else {
      try {
        const ext = /image\/jpe?g/i.test(url) ? 'jpg' : (/image\/webp/i.test(url) ? 'webp' : 'png');
        const link = document.createElement('a');
        link.href = url;
        link.download = `YingWeiDa_${cleanConcept}.${ext}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        saved = true;
      } catch {}
    }
    if (saved) {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setSavedImgKey(key);
      saveTimerRef.current = setTimeout(() => setSavedImgKey(''), 2000);
    }
  }

  const currentSessionId = activeSession?.id || 'main';
  const currentSessionTitle = activeSession?.title || '主对话';
  const hasMessages = chatMessages.length > 0;
  const lastMsg = chatMessages[chatMessages.length - 1];
  const query = sessionQuery.trim().toLocaleLowerCase();
  const matchingSessions = sessions.filter((entry) => !query || String(entry.title || '').toLocaleLowerCase().includes(query)
    || entry.messages?.some((message) => String(message.text || '').toLocaleLowerCase().includes(query)));

  function scrollToLatest() {
    const feed = feedRef.current;
    if (!feed) return;
    followTail.current = true;
    setAwayFromTail(false);
    feed.scrollTo({ top: feed.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  useLayoutEffectAI(() => {
    const feed = feedRef.current;
    if (!feed) return;
    followTail.current = true;
    setAwayFromTail(false);
    feed.scrollTop = hasMessages ? feed.scrollHeight : 0;
    if (!hasMessages || typeof ResizeObserver === 'undefined') return;
    // 回复、图片、微练习和输入框都能使可视区高度变化。
    const observer = new ResizeObserver(() => {
      if (followTail.current) feed.scrollTop = feed.scrollHeight;
    });
    observer.observe(feed);
    observer.observe(feed.firstElementChild);
    return () => observer.disconnect();
  }, [currentSessionId, hasMessages]);

  useLayoutEffectAI(() => {
    if (lastMsg?.role === 'user') scrollToLatest();
  }, [lastMsg?.id]);

  useEffectAI(() => {
    setSessionQuery('');
    setPendingDelete('');
  }, [drawerOpen]);

  useEffectAI(() => {
    if (!modelMenuOpen && !sessionMenuOpen && !skillMenuOpen && !drawerOpen) return;
    const onDown = (ev) => {
      if (!modelTriggerRef.current?.parentElement?.contains(ev.target)) {
        setModelMenuOpen(false);
        setSessionMenuOpen(false);
        setSkillMenuOpen(false);
      }
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape' || ev.type === 'sparkread-back') {
        ev.preventDefault();
        if (drawerOpen) {
          if (pendingDelete) { setPendingDelete(''); return; }
          setDrawerOpen(false);
          sessionTriggerRef.current?.focus({ preventScroll: true });
          return;
        }
        const wasModel = modelMenuOpen;
        const wasSkill = skillMenuOpen;
        setModelMenuOpen(false);
        setSessionMenuOpen(false);
        setSkillMenuOpen(false);
        if (wasModel) modelTriggerRef.current?.focus();
        else if (wasSkill) skillTriggerRef.current?.focus();
        else sessionTriggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('sparkread-back', onKey);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('sparkread-back', onKey);
      document.removeEventListener('keydown', onKey);
    };
  }, [modelMenuOpen, sessionMenuOpen, skillMenuOpen, drawerOpen, pendingDelete]);

  useEffectAI(() => {
    if (!zoomImage?.url) return;
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setZoomImage(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [Boolean(zoomImage?.url)]);

  function handleSend() {
    const typed = input.trim();
    const attached = attachments
      .map((f) => `【附件：${f.name}】\n${f.text}`)
      .join('\n\n');
    const question = [attached, typed].filter(Boolean).join('\n\n');
    if (!question || sending) return;
    setInput('');
    setAttachments([]);
    setModelMenuOpen(false);
    setSessionMenuOpen(false);
    setSkillMenuOpen(false);
    setAttachMenuOpen(false);
    onSendChat(question);
  }

  function handlePickFile(ev) {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    setAttachMenuOpen(false);
    if (!file) return;
    const name = file.name || '未命名文件';
    const isText = /^text\//.test(file.type || '') || /\.(txt|md|markdown|csv)$/i.test(name);
    if (!isText) {
      emitPronunciationToast('目前支持 txt / md 文本文件');
      return;
    }
    if (file.size > 1024 * 1024) {
      emitPronunciationToast('文件过大，请上传 1MB 以内的文本');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const text = raw.slice(0, 6000);
      setAttachments((list) => [...list, { id: 'f' + Date.now(), name, text, chars: text.length, truncated: raw.length > text.length }]);
    };
    reader.readAsText(file);
  }

  const skillRegistry = window.CoachSkills?.REGISTRY || [];
  const isStudyRoom = document.documentElement.hasAttribute('data-ywd-preview');
  useLayoutEffectAI(() => {
    const field = composerRef.current?.querySelector('textarea');
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(140, field.scrollHeight)}px`;
  }, [input]);
  const ComposerInput = isStudyRoom ? 'textarea' : 'input';
  const activePinnedSkillObj = pinnedSkill ? skillRegistry.find((s) => s.id === pinnedSkill) : null;
  const shelfBookCount = Number(readingSnapshot?.totalBooks || 0);
  const vocabTotalCount = (vocabList || []).length;

  const isProUnlocked = Boolean(cloudStatus?.isProUnlocked);
  const activeEngine = isProUnlocked && coachEngine === 'pro' ? 'pro' : 'standard';
  const coachCost = cloudStatus?.costs?.coach ?? 5;
  const coachProCost = cloudStatus?.costs?.coachPro ?? 15;
  const ttsBaseCost = cloudStatus?.costs?.ttsBase ?? 4;
  const imageCost = cloudStatus?.costs?.image ?? 38;
  const totalPts = cloudStatus ? cloudStatus.totalAvailable : null;
  const permPts = cloudStatus ? cloudStatus.permanentPoints : null;

  const weakSkills = (profile?.skills || []).filter((s) => s.misses > 0).slice(0, 3);
  const topWeakSkill = weakSkills[0] || null;
  const submittedCount = Number(practiceSummary?.submittedCount || 0);
  const mistakeCount = Number(practiceSummary?.mistakeCount || 0);

  const reviewPrompt = '请结合我做过的所有题目和原文，逐题复盘我最近的错题，标注每道错题的原文段落证据并给出一道针对性微练。';
  const diagnosePrompt = '请根据我所有的做题历史与错题记录，深度诊断我的核心薄弱维度、失误规律与下一步提分策略。';

  function handleEnginePick(targetEngine) {
    if (targetEngine === 'pro' && useCloud && !isProUnlocked) {
      onSelectCoachEngine?.('standard');
      return;
    }
    onSelectCoachEngine?.(targetEngine);
    setModelMenuOpen(false);
    modelTriggerRef.current?.focus();
  }

  function handleMenuKeyDown(ev, menuElRef) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) return;
    const menuEl = menuElRef?.current;
    if (!menuEl) return;
    const items = [...menuEl.querySelectorAll('button[role^="menuitem"]:not(:disabled)')];
    if (!items.length) return;
    ev.preventDefault();
    const cur = items.indexOf(document.activeElement);
    const next = ev.key === 'Home'
      ? 0
      : ev.key === 'End'
        ? items.length - 1
        : (cur + (ev.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  }

  return (
    <div className="coach-chat tutor-studio" data-welcome={!hasMessages}>
      <div className="tutor-chat-head" inert={drawerOpen ? '' : undefined}>
        {/* 会话名本身就是入口：点它开历史列表，不再额外放一个方按钮挤在印章旁边 */}
        <button
          type="button"
          ref={sessionTriggerRef}
          className={`tutor-session-pill${drawerOpen ? ' is-open' : ''}`}
          aria-expanded={drawerOpen}
          aria-label={drawerOpen ? '收起对话列表' : '展开对话列表'}
          title="对话列表 · 新建或切换"
          onClick={() => setDrawerOpen((v) => !v)}
        >
          <span className="tutor-session-pill-ic" aria-hidden="true"><TutorSvg name="panel" size={14} /></span>
          <span className="tutor-chat-title">{currentSessionTitle}</span>
          {window.IconChevronDown ? <window.IconChevronDown size={12} /> : null}
        </button>
        <span className="tutor-chat-head-fill" />
        <button
          type="button"
          className="tutor-head-new"
          aria-label="新建对话"
          title="新建对话"
          onClick={() => {
            onNewSession?.();
            setDrawerOpen(false);
          }}
        >
          <TutorSvg name="plus" size={15} />
        </button>
      </div>

      {drawerOpen && (
        <>
          <div className="tutor-drawer-scrim" onClick={() => setDrawerOpen(false)} />
          <aside className="tutor-drawer" role="dialog" aria-modal="true" aria-label="对话列表">
            <div className="tutor-drawer-head">
              <SparkReadMark className="brand-dot" label="英味达" />
              <span className="tutor-drawer-title">对话</span>
              <span className="tutor-drawer-head-sp" />
              <button
                type="button"
                className="tutor-drawer-new"
                onClick={() => {
                  onNewSession?.();
                  setDrawerOpen(false);
                }}
              >
                <TutorSvg name="plus" size={13} />
                <span>新建对话</span>
              </button>
              <button className="tutor-head-new" type="button" aria-label="关闭对话列表" autoFocus onClick={() => {
                setDrawerOpen(false);
                sessionTriggerRef.current?.focus({ preventScroll: true });
              }}><TutorSvg name="close" size={16} /></button>
            </div>
            <label className="tutor-find">
              <IconSearch size={18} />
              <input type="search" value={sessionQuery} aria-label="搜索对话" placeholder="搜索标题或对话内容"
                onChange={(event) => { setSessionQuery(event.target.value); setPendingDelete(''); }} />
            </label>
            <div className="tutor-drawer-list">
              {!matchingSessions.length && <p className="tutor-empty" role="status">没有找到相关对话</p>}
              {matchingSessions.map((sx) => {
                const selected = sx.id === currentSessionId;
                const count = sx.messages?.length || 0;
                const preview = sx.messages?.slice().reverse().find((msg) => msg.role === 'user' && msg.text)?.text;
                return (
                  <div key={sx.id} className={`tutor-drawer-row${selected ? ' is-active' : ''}`}>
                    <button
                      type="button"
                      className="tutor-drawer-pick" aria-current={selected ? 'true' : undefined}
                      onClick={() => {
                        onSelectSession?.(sx.id);
                        setDrawerOpen(false);
                      }}
                    >
                      <span className="tutor-drawer-name">
                        {sx.title || '新对话'}
                        {sx.isMain && <em className="tutor-drawer-main-tag">主</em>}
                      </span>
                      <span className="tutor-drawer-count">{count ? `${count} 条` : '空白'}</span>
                      {preview && <span className="tutor-drawer-preview">{String(preview).slice(0, 96)}</span>}
                    </button>
                    {pendingDelete === sx.id ? (
                      <div className="tutor-delete-prompt">
                        <button type="button" onClick={() => setPendingDelete('')}>取消</button>
                        <button type="button" onClick={() => { onDeleteSession?.(sx.id); setPendingDelete(''); }}>确认删除</button>
                      </div>
                    ) : !sx.isMain && (
                      <button
                        type="button"
                        className="tutor-drawer-del"
                        aria-label={`删除对话 ${sx.title || ''}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setPendingDelete(sx.id);
                        }}
                      >
                        <IconTrash size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="tutor-drawer-foot">各对话上下文独立 · 提及「主对话」可跨会话检索</div>
          </aside>
        </>
      )}

      <div ref={feedRef} onScroll={(event) => {
        const el = event.currentTarget;
        const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
        followTail.current = gap < 36;
        setAwayFromTail(gap > 104);
      }} inert={drawerOpen ? '' : undefined} className="chat-feed tutor-feed" role="log" aria-label="讲师对话">
        <div className="chat-thread tutor-thread">
          {!chatMessages.length ? (
            <div className="tutor-welcome" data-testid="coach-welcome">
              <div className="tutor-welcome-emblem" aria-hidden="true">
                {isStudyRoom ? <span className="voice-waves">{[16, 31, 47, 27, 38, 23, 13].map((height, i) => (
                  <i key={i} style={{ height, animationDelay: `${i * -0.21}s` }} />
                ))}</span> : <TutorSvg name={activeSession?.isMain === false ? 'chat' : 'sparkles'} size={24} />}
              </div>
              <h2 className="tutor-welcome-title">
                {isStudyRoom ? '今天想聊点什么？' : activeSession?.isMain === false ? '独立新会话 · 干净上下文' : '英味达成长与认知伙伴'}
              </h2>
              <p className="tutor-welcome-sub">
                {isStudyRoom
                  ? (activeSession?.isMain === false ? '新的独立对话，不沿用其他对话的上下文。'
                    : (mistakeCount ? `有 ${mistakeCount} 道错题待复盘。要一起看看吗？` : '聊聊刚读过的段落，或从一个单词开始。'))
                  : activeSession?.isMain === false
                  ? '本会话独立隔离，可自由探索任何新话题；需要跨会话回顾时提一句「主对话」即可按需检索。'
                  : `已热同步书架读物 ${shelfBookCount} 本 · 生词档案 ${vocabTotalCount} 词 · 作答 ${submittedCount} 节${
                      mistakeCount > 0 ? `（待复盘错题 ${mistakeCount} 道）` : ''
                    }。按需挂载下方专业技能，陪你共读、思辨、疗愈与规划成长。`}
              </p>

              <div className="tutor-welcome-grid tutor-skills-grid">
                {skillRegistry.length ? skillRegistry.map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    className={`tutor-welcome-card${pinnedSkill === sk.id ? ' is-primary' : ''}`}
                    data-testid={`coach-skill-card-${sk.id}`}
                    aria-pressed={pinnedSkill === sk.id}
                    title={sk.tagline}
                    data-skill-category={sk.category}
                    disabled={sending}
                    onClick={() => {
                      const unpin = isStudyRoom && pinnedSkill === sk.id;
                      onSelectPinnedSkill?.(unpin ? '' : sk.id);
                      if (isStudyRoom) {
                        setInput((draft) => {
                          if (draft.trim() && !skillRegistry.some((skill) => skill.quickPrompt === draft)) return draft;
                          return unpin ? '' : sk.quickPrompt;
                        });
                        composerRef.current?.querySelector('textarea')?.focus();
                      } else onSendChat(sk.quickPrompt, null, { pinnedSkill: sk.id });
                    }}
                  >
                    <span className="tutor-card-icon"><TutorSvg name={sk.icon || 'sparkles'} size={18} /></span>
                    <span className="tutor-card-body">
                      {isStudyRoom ? <strong>{STUDY_SKILL_LABELS[sk.id] || sk.shortName || sk.name}</strong> : <>
                        <strong>{sk.name} <em className="tutor-skill-cat">{sk.category}</em></strong>
                        <span>{sk.tagline}</span>
                      </>}
                    </span>
                  </button>
                )) : (
                  <>
                    <button
                      type="button"
                      className="tutor-welcome-card is-primary"
                      data-testid="coach-quick-review"
                      disabled={sending}
                      onClick={() => onSendChat(reviewPrompt)}
                    >
                      <span className="tutor-card-icon"><TutorSvg name="book" size={18} /></span>
                      <span className="tutor-card-body">
                        <strong>复盘全部错题</strong>
                        <span>逐题对照原文段落，标出答案证据与干扰项陷阱</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="tutor-welcome-card"
                      data-testid="coach-quick-drill"
                      disabled={sending}
                      onClick={() => onRequestDrills?.(topWeakSkill?.label || '')}
                    >
                      <span className="tutor-card-icon"><TutorSvg name="target" size={18} /></span>
                      <span className="tutor-card-body">
                        <strong>弱点靶向出题</strong>
                        <span>{topWeakSkill ? `针对「${topWeakSkill.label}」现出 3 道微练` : '结合错因现场出 3 道苏格拉底微练'}</span>
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            chatMessages.map((msg, msgIdx) => {
              if (msg.role === 'user') {
                const copyKey = `u-${msg.id}`;
                const isCopied = copiedKey === copyKey;
                return (
                  <div key={msg.id} className="tutor-turn-user" data-testid="coach-turn-user">
                    <button
                      type="button"
                      className={`tutor-icon-action ${isCopied ? 'is-ok' : ''}`}
                      data-testid="coach-copy-user"
                      aria-label="复制提示词"
                      title={isCopied ? '已复制' : '复制提示词'}
                      onClick={() => handleCopyText(msg.text, copyKey)}
                    >
                      <TutorSvg name={isCopied ? 'check' : 'copy'} size={14} />
                    </button>
                    <div className="tutor-user-note">
                      <div className="coach-user-text">{msg.text}</div>
                    </div>
                  </div>
                );
              }

              const isGeminiMsg = /gemini/i.test(msg.provider || '');
              const visualList = Array.isArray(msg.visualImages) && msg.visualImages.length > 0
                ? msg.visualImages
                : (msg.visualImageUrl ? [{ id: 'legacy-img', url: msg.visualImageUrl, concept: '' }] : []);
              const audioList = Array.isArray(msg.tutorAudios) ? msg.tutorAudios : [];
              const stepList = Array.isArray(msg.toolSteps) ? msg.toolSteps : [];
              const hasPrevUser = chatMessages.slice(0, msgIdx).some((m) => m?.role === 'user' && String(m.text || '').trim());
              const canRetry = !msg.streaming && hasPrevUser && Boolean(onRetryMessage);
              const hasStepError = stepList.some((s) => s.status === 'error');
              const aiCopyKey = `a-${msg.id}`;
              const isAiCopied = copiedKey === aiCopyKey;

              return (
                <article key={msg.id} data-streaming={Boolean(msg.streaming)} className="tutor-turn-ai" data-testid="coach-turn-ai">
                  <header className="tutor-sheet-head">
                    <div className="tutor-sheet-byline">
                      {isStudyRoom && <span className="reply-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
                      <strong>{isStudyRoom ? '英味达' : '英味达成长伙伴'}</strong>
                      <span className={`tutor-engine-tag ${isGeminiMsg ? 'is-pro' : ''}`}>
                        {isGeminiMsg ? 'Gemini 4 Pro' : 'DeepSeek'}
                      </span>
                      {Array.isArray(msg.loadedSkills) && msg.loadedSkills.map((sk) => (
                        <span key={sk.id || sk.name} className="tutor-skill-pill">
                          {sk.name}
                        </span>
                      ))}
                    </div>
                  </header>

                  <div className="tutor-sheet-body">
                    {msg.diagnosis && (msg.diagnosis.rootCause || msg.diagnosis.weakSkills?.length > 0) && (
                      <div className="tutor-diag-box" data-testid="coach-diagnosis-strip">
                        {msg.diagnosis.rootCause && (
                          <div><strong>核心诊断：</strong>{msg.diagnosis.rootCause}</div>
                        )}
                        {msg.diagnosis.weakSkills?.length > 0 && (
                          <div className="tutor-diag-tags">
                            {msg.diagnosis.weakSkills.map((sk) => (
                              <span key={sk} className="tutor-diag-tag">{sk}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {stepList.length > 0 && (
                      <div className="tutor-tool-steps" data-testid="coach-tool-steps">
                        {stepList.map((step) => {
                          if (step.status === 'error' && canRetry) {
                            const rawLabel = String(step.label || '生成被中断');
                            const retryLabel = /重试/.test(rawLabel)
                              ? rawLabel.replace(/[，,]?\s*(?:请|点击)?重试$/, '') + ' · 点击重试'
                              : `${rawLabel} · 点击重试`;
                            return (
                              <button
                                key={step.id}
                                type="button"
                                className="tutor-tool-pill is-error is-retryable"
                                data-testid="coach-retry-pill"
                                disabled={sending}
                                onClick={() => onRetryMessage?.(msg.id)}
                                title="点击直接重试"
                              >
                                <TutorSvg name="refresh" size={12} />
                                <span>{retryLabel}</span>
                              </button>
                            );
                          }
                          return (
                            <div key={step.id} className={`tutor-tool-pill is-${step.status}`}>
                              <TutorSvg name={step.status === 'running' ? 'clock' : step.status === 'error' ? 'alert' : 'check'} size={12} />
                              <span>{step.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {msg.streaming && !msg.text && !stepList.length && (
                      <div className="tutor-stream-pending">
                        <TutorSvg name="clock" size={14} />
                        <span>正在思考与检索…</span>
                      </div>
                    )}

                    {msg.text && (
                      <div className={msg.streaming ? 'tutor-stream-prose is-streaming' : 'tutor-stream-prose'}>
                        <window.CoachMarkdown text={msg.text} />
                        {msg.streaming && <span className="tutor-stream-caret" aria-hidden="true" />}
                      </div>
                    )}

                    {msg.readingRefs && msg.readingRefs.length > 0 && (
                      <div className="tutor-citations-list">
                        {msg.readingRefs.map((ref) => (
                          <article key={ref.key} className="tutor-cite-card">
                            <div className="tutor-cite-content">
                              <div className="tutor-cite-title-row">
                                {ref.targetPara && <span className="tutor-para-pill">P{ref.targetPara}</span>}
                                <span className="tutor-cite-title">{ref.title}</span>
                              </div>
                              {ref.quote && <p className="tutor-cite-quote">“{ref.quote}”</p>}
                              {ref.note && <p className="tutor-cite-note">{ref.note}</p>}
                            </div>
                            <button
                              type="button"
                              className="btn-warm tutor-cite-jump"
                              data-testid="coach-jump-reading"
                              onClick={() => onJumpToReading && onJumpToReading(ref)}
                            >
                              <span>定位原文 {ref.targetPara ? `P${ref.targetPara}` : ''}</span>
                              <TutorSvg name="arrowRight" size={13} />
                            </button>
                          </article>
                        ))}
                      </div>
                    )}

                    {msg.clips && msg.clips.length > 0 && msg.clips.map((clip) => {
                      const isAct = activeClipKey === clip.key;
                      const isPl = isAct && clipPlaying;
                      const len = Math.max(1, clip.end - clip.start);
                      const pct = isAct ? Math.min(100, Math.round(((clipTime - clip.start) / len) * 100)) : 0;
                      return (
                        <div key={clip.key} className="clip-box tutor-clip-box">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%' }}>
                            <button
                              type="button"
                              className={`play-circle ${isPl ? 'active' : ''}`}
                              style={{ width: '36px', height: '36px' }}
                              onClick={() => onPlayClip(clip)}
                              aria-label={isPl ? '暂停片段' : '重听片段'}
                            >
                              {isPl ? <IconPause size={14} /> : <IconPlay size={14} />}
                            </button>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '13px', fontWeight: 600 }}>{clip.title}</div>
                              <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                                {formatTimeSec(clip.start)} – {formatTimeSec(clip.end)} · 0.9x 原声切片
                              </div>
                              {clip.quote && <div className="tutor-cite-quote">“{clip.quote}”</div>}
                            </div>
                            <button type="button" className="btn-soft" style={{ minHeight: '36px', padding: '4px 10px', fontSize: '12px', flexShrink: 0 }} onClick={() => onJumpToTranscript(clip)}>
                              看原句
                            </button>
                          </div>
                          <div style={{ width: '100%', height: '3px', borderRadius: '99px', background: 'var(--line)', overflow: 'hidden' }}>
                            <div style={{ width: `${Math.max(0, pct)}%`, height: '100%', background: 'var(--accent)' }} />
                          </div>
                        </div>
                      );
                    })}

                    {audioList.map((aud, aIdx) => {
                      const aKey = `tool-aud-${msg.id}-${aud.id || aIdx}`;
                      const isPl = activeTutorAudioKey === aKey;
                      return (
                        <div key={aud.id || aIdx} className="tutor-audio-card" data-testid="coach-tool-audio">
                          <button
                            type="button"
                            className={`tutor-audio-play ${isPl ? 'is-playing' : ''}`}
                            aria-label={isPl ? '停止播音' : '播放讲师真人语音'}
                            onClick={() => onPlayTutorAudio?.(aKey, aud.text || '', 'en-US', aud.url)}
                          >
                            <TutorSvg name={isPl ? 'stop' : 'play'} size={14} />
                          </button>
                          <div className="tutor-audio-meta">
                            <div className="tutor-audio-title">
                              <strong>Gemini 3.8 真人播音 · {aud.durationSec}s</strong>
                              {window.useCloudProxyMode?.() && <span className="tutor-audio-badge">{aud.cached ? '0分缓存' : `${aud.cost || ttsBaseCost}永久分`}</span>}
                            </div>
                            {aud.text && <div className="tutor-audio-text">{aud.text}</div>}
                          </div>
                        </div>
                      );
                    })}

                    {visualList.map((vis, vIdx) => {
                      const imgKey = `img-${msg.id}-${vis.id || vIdx}`;
                      const isSaved = savedImgKey === imgKey;
                      return (
                        <figure key={vis.id || vIdx} className="tutor-visual-figure" data-testid="coach-visual-figure">
                          <button
                            type="button"
                            className="tutor-visual-zoom-btn"
                            onClick={() => setZoomImage({ url: vis.url, concept: vis.concept || '' })}
                            aria-label="放大查看图解记忆卡"
                          >
                            <img className="tutor-visual-img" src={vis.url} alt={vis.concept ? `${vis.concept} 图解记忆卡` : 'AI 讲师图解记忆卡'} />
                            <span className="tutor-visual-zoom-tag"><TutorSvg name="zoom" size={13} /></span>
                          </button>
                          <figcaption className="tutor-visual-bar">
                            <span>{vis.concept ? `图解记忆卡 · ${vis.concept}` : 'Nano Banana 2.1 图解记忆卡'}</span>
                            <button
                              type="button"
                              className={`tutor-inline-save ${isSaved ? 'is-ok' : ''}`}
                              data-testid="coach-save-image"
                              onClick={() => handleSaveImage(vis.url, vis.concept, imgKey)}
                            >
                              <TutorSvg name={isSaved ? 'check' : 'download'} size={13} />
                              <span>{isSaved ? '已保存' : '保存图片'}</span>
                            </button>
                          </figcaption>
                        </figure>
                      );
                    })}

                    {Array.isArray(msg.planUpdates) && msg.planUpdates.length > 0 && (
                      <div className="tutor-plan-sync-card" data-testid="coach-plan-sync">
                        <div className="tutor-plan-sync-head">
                          <strong>已同步 {msg.planUpdates.length} 项任务至「成长计划」</strong>
                          {onOpenPlan && (
                            <button type="button" className="btn-soft" style={{ minHeight: '28px', padding: '2px 10px', fontSize: '12px' }} onClick={onOpenPlan}>
                              查看计划 →
                            </button>
                          )}
                        </div>
                        <ul>
                          {msg.planUpdates.map((it) => (
                            <li key={it.id || it.title}>{it.title}{it.durationMin ? ` (${it.durationMin}分钟)` : ''}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {msg.drills && msg.drills.length > 0 && msg.drills.map((drill) => (
                      <CoachDrillCard
                        key={drill.id}
                        drill={drill}
                        activeTutorAudioKey={activeTutorAudioKey}
                        tutorAudioLoadingKey={tutorAudioLoadingKey}
                        onPlayTutorAudio={onPlayTutorAudio}
                        onDrillComplete={onDrillComplete}
                      />
                    ))}

                    {!msg.streaming && (Boolean(msg.text) || (canRetry && !hasStepError)) && (
                      <footer className="tutor-sheet-footer">
                        {Boolean(msg.text) && (
                          <button
                            type="button"
                            className={`tutor-icon-action ${isAiCopied ? 'is-ok' : ''}`}
                            data-testid="coach-copy-ai"
                            aria-label="复制回答"
                            title={isAiCopied ? '已复制' : '复制回答'}
                            onClick={() => handleCopyText(msg.text, aiCopyKey)}
                          >
                            <TutorSvg name={isAiCopied ? 'check' : 'copy'} size={14} />
                            {isAiCopied && <span className="tutor-icon-action-tip">已复制</span>}
                          </button>
                        )}
                        {canRetry && (!hasStepError || Boolean(msg.text)) && (
                          <button
                            type="button"
                            className="tutor-icon-action"
                            data-testid="coach-retry-btn"
                            aria-label="重新生成"
                            title="重新生成"
                            disabled={sending}
                            onClick={() => onRetryMessage?.(msg.id)}
                          >
                            <TutorSvg name="refresh" size={14} />
                          </button>
                        )}
                      </footer>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      <div className="tutor-composer-wrap" inert={drawerOpen ? '' : undefined}>
        {awayFromTail && hasMessages && !modelMenuOpen && (
          <button className="tutor-latest" type="button" onClick={scrollToLatest} aria-label="回到最新消息">
            <IconChevronDown size={19} />{lastMsg?.streaming ? '正在回复' : '最新消息'}
          </button>
        )}
        {isStudyRoom && chatMessages.length > 0 && input.trim() && !sending && skillRegistry.length > 0 && (
          <div className="tutor-skill-hints" data-testid="coach-skill-hints">
            {skillRegistry.map((sk) => (
              <button
                key={sk.id}
                type="button"
                className={`tutor-skill-hint${pinnedSkill === sk.id ? ' is-on' : ''}`}
                onClick={() => onSelectPinnedSkill?.(pinnedSkill === sk.id ? '' : sk.id)}
              >
                {STUDY_SKILL_LABELS[sk.id] || sk.shortName || sk.name}
              </button>
            ))}
            <button
              type="button"
              className={`tutor-skill-hint tutor-skill-hint-auto${!pinnedSkill ? ' is-on' : ''}`}
              onClick={() => onSelectPinnedSkill?.('')}
            >
              自动
            </button>
          </div>
        )}
        <div className="tutor-composer" ref={composerRef}>
          {attachments.length > 0 && (
            <div className="tutor-attach-chips">
              {attachments.map((f) => (
                <span key={f.id} className="tutor-attach-chip">
                  <span className="tutor-attach-name">{f.name}</span>
                  <button
                    type="button"
                    className="tutor-attach-drop"
                    aria-label={`移除附件 ${f.name}`}
                    onClick={() => setAttachments((list) => list.filter((x) => x.id !== f.id))}
                  >
                    <TutorSvg name="close" size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="tutor-composer-main">
            <div className="tutor-attach-anchor">
              <button
                type="button"
                className="tutor-attach-btn"
                aria-label="上传文件"
                title="上传文件（txt / md）"
                disabled={sending}
                onClick={() => fileInputRef.current?.click()}
              >
                <TutorSvg name="plus" size={17} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="text/plain,text/markdown,.txt,.md,.markdown,.csv"
                className="tutor-attach-input"
                onChange={handlePickFile}
              />
            </div>
            <ComposerInput
              className="tutor-composer-inp"
              rows={isStudyRoom ? 1 : undefined}
              placeholder={activeEngine === 'pro' ? '问点什么… 可画图 / 播音' : '问点什么…'}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="给讲师的问题"
              maxLength={2000}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || (isStudyRoom && e.shiftKey)) return;
                if (isStudyRoom) e.preventDefault();
                handleSend();
              }}
            />
              {useCloud ? (
                <div className="tutor-model-anchor">
                  <button
                    ref={modelTriggerRef}
                    id={modelTriggerId}
                    type="button"
                    className={`tutor-model-trigger ${activeEngine === 'pro' ? 'is-pro' : ''}`}
                    data-testid="coach-model-trigger"
                    aria-haspopup="menu"
                    aria-expanded={modelMenuOpen}
                    disabled={sending}
                    onClick={() => {
                      setModelMenuOpen((v) => !v);
                      setSessionMenuOpen(false);
                    }}
                  >
                    <TutorSvg name={activeEngine === 'pro' ? 'sparkles' : 'book'} size={13} />
                    <span>{activeEngine === 'pro' ? 'Gemini 4 Pro' : 'DeepSeek'}</span>
                    <TutorSvg name="chevronUp" size={12} />
                  </button>

                  {modelMenuOpen && (
                    <div
                      ref={modelMenuRef}
                      role="menu"
                      aria-labelledby={modelTriggerId}
                      className="tutor-model-menu is-compact"
                      data-testid="coach-model-menu"
                      onKeyDown={(ev) => handleMenuKeyDown(ev, modelMenuRef)}
                    >
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={activeEngine === 'standard'}
                        className={`tutor-model-option${activeEngine === 'standard' ? ' is-active' : ''}`}
                        data-testid="coach-model-opt-standard"
                        onClick={() => handleEnginePick('standard')}
                      >
                        <span className="tutor-model-option-body">
                          <span className="tutor-model-option-name">DeepSeek</span>
                          {cloudStatus?.costs?.coach != null && <span className="tutor-model-option-note">{coachCost} 积分 / 次</span>}
                        </span>
                        {activeEngine === 'standard' && <TutorSvg name="check" size={14} />}
                      </button>

                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={activeEngine === 'pro'}
                        disabled={!isProUnlocked}
                        className={`tutor-model-option${activeEngine === 'pro' ? ' is-active' : ''}${!isProUnlocked ? ' is-locked' : ''}`}
                        data-testid="coach-model-opt-pro"
                        onClick={() => handleEnginePick('pro')}
                      >
                        <span className="tutor-model-option-body">
                          <span className="tutor-model-option-name">Gemini 4 Pro</span>
                          {!isProUnlocked ? <span className="tutor-model-option-note">需付费才可使用</span>
                            : cloudStatus?.costs?.coachPro != null && <span className="tutor-model-option-note">{coachProCost} 积分 / 次</span>}
                        </span>
                        {isProUnlocked
                          ? (activeEngine === 'pro' && <TutorSvg name="check" size={14} />)
                          : <TutorSvg name="lock" size={13} />}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <span className="tutor-local-pill">本机模型</span>
              )}
            <button
              type="button"
              className="btn-ink tutor-send-btn"
              data-testid="coach-send-btn"
              aria-label={sending ? '正在生成回复' : '发送'}
              title={sending ? '正在生成回复' : '发送（Enter）'}
              disabled={sending || (!input.trim() && !attachments.length)}
              onClick={() => handleSend()}
            >
              {sending
                ? <span className="tutor-send-dot" aria-hidden="true" />
                : <TutorSvg name="arrowRight" size={16} />}
            </button>
          </div>
        </div>
      </div>

      {zoomImage?.url && (
        <div
          className="tutor-lightbox-backdrop"
          data-testid="coach-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="图解记忆卡大图"
          onClick={() => setZoomImage(null)}
        >
          <div className="tutor-lightbox-stage">
            <img
              className="tutor-lightbox-img"
              src={zoomImage.url}
              alt={zoomImage.concept ? `${zoomImage.concept} 图解记忆卡大图` : '图解记忆卡大图'}
              onClick={(ev) => ev.stopPropagation()}
            />
            <button
              type="button"
              className={`tutor-lightbox-save ${savedImgKey === 'lightbox' ? 'is-ok' : ''}`}
              data-testid="coach-lightbox-save"
              onClick={(ev) => {
                ev.stopPropagation();
                handleSaveImage(zoomImage.url, zoomImage.concept, 'lightbox');
              }}
            >
              <TutorSvg name={savedImgKey === 'lightbox' ? 'check' : 'download'} size={15} />
              <span>{savedImgKey === 'lightbox' ? '已保存' : '保存图片'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 独立「错题本」页面：集中回顾听力与阅读错因、原文定位、原声复听与一键 AI 复盘 */
function MistakeBookView({
  correctedNotes = [],
  reviewInfo,
  onOpenQuestion,
  deviceMode,
  memories,
  activeClipKey,
  clipPlaying,
  onAskAI,
  onPlayClip,
  onJumpToReading,
  onRemoveMemory,
  onGoLibrary
}) {
  const [typeFilter, setTypeFilter] = useStateAI('ALL'); // ALL | listening | reading
  const [kw, setKw] = useStateAI('');
  const [showMastered, setShowMastered] = useStateAI(false);

  const [showCorrections, setShowCorrections] = useStateAI(false);
  const openMemories = showCorrections ? correctedNotes : (memories || []).filter((m) => showMastered ? Boolean(m.masteredAt) : !m.masteredAt);
  const filtered = openMemories.filter((m) => {
    const kind = m.type === 'reading' ? 'reading' : 'listening';
    if (typeFilter !== 'ALL' && kind !== typeFilter) return false;
    if (kw.trim()) {
      const k = kw.trim().toLowerCase();
      return `${m.paperTitle || ''} ${m.sectionLabel || ''} Q${m.qNumber} ${m.userReason || ''}`.toLowerCase().includes(k);
    }
    return true;
  });

  const readingCnt = openMemories.filter((m) => m.type === 'reading').length;
  const listeningCnt = openMemories.length - readingCnt;
  const isStudyRoom = document.documentElement.hasAttribute('data-ywd-preview');
  const hasMemories = (memories || []).length + correctedNotes.length > 0;
  const masteredCount = (memories || []).filter((m) => m.masteredAt).length;

  return (
    <div className="scroller" data-testid="mistake-book-view">
      {(deviceMode === 'tablet' || isStudyRoom) && <header className="review-heading">
        <h1>错题本</h1>
        <strong>{memories.length - masteredCount} 道待复盘</strong>
        {correctedNotes.length > 0 && <button type="button" onClick={() => setShowCorrections(!showCorrections)}>
          {showCorrections ? '返回错题' : `答案已更正 ${correctedNotes.length}`}
        </button>}
      </header>}
      {(!isStudyRoom || hasMemories) && <div className="mistake-toolbar" style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
        padding: '10px 12px', borderRadius: '14px', background: 'var(--surface)', border: '1px solid var(--line)'
      }}>
        <div className="mistake-filters" role="group" aria-label="错题类型" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', l: `全部 (${openMemories.length})` },
            { id: 'reading', l: `阅读 / 完形 (${readingCnt})` },
            { id: 'listening', l: `听力精听 (${listeningCnt})` }
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              data-testid={`mistakes-filter-${f.id}`}
              aria-pressed={typeFilter === f.id}
              onClick={() => setTypeFilter(f.id)}
              style={{
                minHeight: '34px', padding: '4px 12px', borderRadius: '999px', fontSize: '12.5px', fontWeight: 500,
                border: `1px solid ${typeFilter === f.id ? 'var(--accent)' : 'var(--line)'}`,
                background: typeFilter === f.id ? 'var(--accent-bg)' : 'var(--surface)',
                color: typeFilter === f.id ? 'var(--accent)' : 'var(--muted)'
              }}
            >{f.l}</button>
          ))}
        </div>
        <button type="button" className="btn-soft mistake-mastered" aria-pressed={showMastered}
          onClick={() => { setShowCorrections(false); setShowMastered(!showMastered); }}>{showMastered ? '返回待复盘' : `查看已掌握${isStudyRoom ? ` ${masteredCount}` : ''}`}</button>
        <input
          type="text"
          className="inp mistake-search"
          aria-label="搜索错题"
          style={{ flex: 1, minWidth: '180px', maxWidth: '340px', minHeight: '36px', fontSize: '13px' }}
          placeholder="搜索试卷、题号或错因关键词..."
          value={kw}
          onChange={(e) => setKw(e.target.value)}
        />
      </div>}

      {isStudyRoom && !hasMemories ? (
        <section className="mistake-empty">
          <div className="mistake-empty-art" aria-hidden="true"><IconMistakes size={44} /></div>
          <div className="mistake-empty-copy">
            <h2>错题本还空着</h2>
            <p>{deviceMode === 'tablet' ? '交卷后，错题会自动收在这里。你可以随时补记错因、回看原文或重听原声。' : '交卷后记下错因。复习时可以定位原文、重听原声，或带着这道题问 AI 伙伴。'}</p>
            {onGoLibrary && <button type="button" className="btn-ink" onClick={onGoLibrary}>去真题库做题 <IconChevronRight size={15} /></button>}
          </div>
        </section>
      ) : filtered.length === 0 ? (
        <div style={{
          padding: '48px 20px', borderRadius: '16px', background: 'var(--surface)', border: '1px solid var(--line)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', textAlign: 'center'
        }}>
          <div style={{ fontSize: '15px', fontWeight: 600 }}>
            {deviceMode === 'tablet' && !showMastered && !showCorrections && !openMemories.length
              ? '没有待复盘的错题' : !(memories || []).length ? '暂无保存的错题笔记' : '没有符合筛选条件的错题'}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--muted)', maxWidth: '400px', lineHeight: 1.6 }}>
            {deviceMode === 'tablet' ? '交卷后，错题会自动收在这里。随时回来读原文、重听原声或补记错因。' : '做题提交后写下错因即可自动归档到这里，支持原文一键定位、原声句重听及直接带上下文问 AI 助教。'}
          </div>
          {onGoLibrary && (
            <button type="button" className="btn-warm" style={{ minHeight: '36px', fontSize: '13px' }} onClick={onGoLibrary}>
              去真题库做题 →
            </button>
          )}
        </div>
      ) : (
        <div className="mistake-card-list" style={{
          display: 'grid',
          gridTemplateColumns: deviceMode === 'tablet' ? 'repeat(auto-fill, minmax(380px, 1fr))' : '1fr',
          gap: '12px',
          alignItems: 'start'
        }}>
          {filtered.map((m) => {
            const clipKey = `note-${m.id}`;
            const isClipPlaying = activeClipKey === clipKey && clipPlaying;
            if (deviceMode === 'tablet') {
              const { question, locked, revised } = reviewInfo(m);
              const reading = m.type === 'reading';
              const open = () => onOpenQuestion(m);
              return (
                <article key={m.id} className="mistake-note review-row" data-testid={`mistake-card-${m.id}`}>
                  <div className="review-meta">
                    <strong>Q{m.qNumber}</strong>
                    <span>{m.paperTitle} · {m.sectionLabel}</span>
                    {revised && <span>答案已更正</span>}
                  </div>
                  <button type="button" className="review-prompt" onClick={open}>
                    {question?.prompt || (reading ? '查看原文中的第 ' + m.qNumber + ' 空' : question?.stem || '查看听力题 ' + m.qNumber)}
                  </button>
                  <div className="review-result">
                    <span>你选 {m.chosen || '未选'}</span>
                    {!locked && <b>正解 {question?.answer || m.correct}</b>}
                    {locked && <span>保存错因后解锁复盘</span>}
                    {m.userReason && <p>{m.userReason}</p>}
                  </div>
                  <div className="review-row-actions">
                    <button type="button" onClick={open}>{locked ? '填写错因' : reading ? '原文定位' : '查看原题'}</button>
                    {!locked && m.audioRange && (
                      <button type="button" onClick={() => onPlayClip({
                        key: clipKey, paperId: m.paperId, sectionId: m.sectionId, revision: m.revision || '',
                        sentenceId: m.evidenceSentenceId, start: m.audioRange[0], end: m.audioRange[1],
                        title: `${m.paperTitle} Q${m.qNumber} 原声片段`,
                      })}>{isClipPlaying ? '暂停片段' : `重听这句 · ${formatTimeSec(m.audioRange[0])}`}</button>
                    )}
                    {!locked && <button type="button" onClick={() => onAskAI(m)}>问 AI 这题</button>}
                    {!revised && !locked && <button type="button" data-testid={`remove-mistake-${m.id}`}
                      onClick={() => onRemoveMemory(m.id)}>{m.masteredAt ? '恢复待复盘' : '已掌握'}</button>}
                  </div>
                </article>
              );
            }
            return (
              <div
                key={m.id}
                className="mistake-note"
                data-testid={`mistake-card-${m.id}`}
                style={{
                  padding: '14px 15px', borderRadius: '14px', background: 'var(--surface)',
                  border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: '9px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12px' }}>
                  <strong style={{ fontSize: '13.5px' }}>
                    {m.paperTitle} {m.sectionLabel ? `· ${m.sectionLabel}` : ''} · Q{m.qNumber}
                  </strong>
                  {isStudyRoom ? <div className="mistake-verdict">
                    <span>误选 {m.chosen || '未选'}</span><span>正解 {m.correct}</span>
                  </div> : <span style={{ color: 'var(--err)', fontWeight: 600 }}>误选 {m.chosen || '未选'} → 正解 {m.correct}</span>}
                </div>
                <div className="mistake-reason" style={{ fontSize: '13.5px', lineHeight: 1.6 }}>{m.userReason}</div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '6px', borderTop: '1px solid var(--line)' }}>
                  <button
                    type="button"
                    className="btn-ink"
                    style={{ minHeight: '32px', fontSize: '12px', padding: '4px 12px' }}
                    onClick={() => onAskAI && onAskAI(m)}
                  >
                    问 AI 这题 →
                  </button>
                  {m.type === 'reading' && m.evidencePara != null && (
                    <button
                      type="button"
                      className="btn-warm"
                      style={{ minHeight: '32px', fontSize: '12px', padding: '4px 12px' }}
                      onClick={() => onJumpToReading && onJumpToReading({
                        paperId: m.paperId,
                        sectionId: m.sectionId,
                        revision: m.revision || '',
                        questionNumber: m.qNumber,
                        targetPara: m.evidencePara,
                        title: `${m.paperTitle} Q${m.qNumber}`
                      })}
                    >
                      原文定位
                    </button>
                  )}
                  {m.audioRange && (
                    <button
                      type="button"
                      className="btn-warm"
                      style={{ minHeight: '32px', fontSize: '12px', padding: '4px 12px' }}
                      onClick={() => onPlayClip && onPlayClip({
                        key: clipKey,
                        paperId: m.paperId,
                        sectionId: m.sectionId,
                        revision: m.revision || '',
                        sentenceId: m.evidenceSentenceId,
                        start: m.audioRange[0],
                        end: m.audioRange[1],
                        title: `${m.paperTitle} Q${m.qNumber} 原声片段`
                      })}
                    >
                      {isClipPlaying ? '暂停片段' : `重听这句 (${formatTimeSec(m.audioRange[0])})`}
                    </button>
                  )}
                  {onRemoveMemory && (
                    <button
                      type="button"
                      className="btn-soft"
                      data-testid={`remove-mistake-${m.id}`}
                      style={{ minHeight: '32px', fontSize: '12px', padding: '4px 10px', marginLeft: 'auto', color: 'var(--muted)' }}
                      onClick={() => onRemoveMemory(m.id)}
                    >
                      {m.masteredAt ? '恢复待复盘' : '已掌握'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SettingsView({
  section,
  theme,
  themeMode, setThemeMode,
  vocabPrefs, setVocabPrefs,
  coachEngine, onSelectCoachEngine, onOpenCredits,
  onOpenVocabulary,
  vocabularyColumns, setVocabularyColumns,
  wordCardStyle = 'postcard', setWordCardStyle, onPreviewWordCard,
  apiConfig,
  setApiConfig,
  penConfig,
  setPenConfig,
  onTestApi,
  allowEarlyTranscript, setAllowEarlyTranscript,
  yolo, setYolo,
  canvasEnabled, setCanvasEnabled,
  requireReasons, setRequireReasons
}) {
  const [testResult, setTestResult] = useStateAI(null);
  const [testing, setTesting] = useStateAI(false);
  const [keyDraft, setKeyDraft] = useStateAI('');
  const hideByok = Boolean(window.YWD_BUILD?.hideByok);
  const isBeta = Boolean(window.isBetaEdition?.());
  const showPoints = hideByok && section !== 'settings';
  const [cloudStatus, setCloudStatus] = useStateAI(() => window.__ywdCloudStatus || null);
  const [cloudBusy, setCloudBusy] = useStateAI(false);
  const [cloudNotice, setCloudNotice] = useStateAI('');
  const [redeemCode, setRedeemCode] = useStateAI('');
  const [redeemBusy, setRedeemBusy] = useStateAI(false);
  const [redeemResult, setRedeemResult] = useStateAI(null);
  const [selectedPack, setSelectedPack] = useStateAI('pack_1000');
  const [cat, setCat] = useStateAI('general');
  const [density, setDensity] = useStateAI(() => {
    try { return localStorage.getItem('sparkread-settings-spacing') || '标准'; }
    catch { return '标准'; }
  });
  const changeSpacing = (next) => {
    setDensity(next);
    try { localStorage.setItem('sparkread-settings-spacing', next); } catch {}
  };

  const topupPacks = [
    { id: 'pack_300', name: '尝鲜体验包', price: '¥6', points: '300 积分', desc: '约 60 次 AI 讲师 / 300 次直译', badge: '' },
    { id: 'pack_1000', name: '内测刷题包', price: '¥15', points: '1,000 积分', desc: '约 200 次 AI 讲师 · 性价比主推', badge: '主推' },
    { id: 'pack_2500', name: '考前冲刺包', price: '¥29', points: '2,500 积分', desc: '含正式版早鸟优先升级资格', badge: '超值' }
  ];
  const activePack = topupPacks.find((p) => p.id === selectedPack) || topupPacks[1];
  const payCfg = cloudStatus?.payConfig || {
    showPacks: true,
    title: '获取更多积分 / 福利兑换码',
    notice: '内测期每位同学默认获赠 100 永久积分 + 每日 30 免费积分。如需补充更多 AI 讲师与长难句额度，可通过小红书私信作者、加入内测交流群或前往爱发电获取 12 位积分兑换码，在上方输入即可秒到账。',
    qrCaption: '',
    qrImageData: ''
  };

  useEffectAI(() => {
    if (!hideByok) return;
    const onStatus = (ev) => { if (ev?.detail) setCloudStatus(ev.detail); };
    window.addEventListener('ywd-cloud-status', onStatus);
    if (section === 'credits' || !window.__ywdCloudStatus) {
      window.fetchCloudStatus?.().then((st) => { if (st) setCloudStatus(st); }).catch(() => {});
    }
    return () => window.removeEventListener('ywd-cloud-status', onStatus);
  }, [hideByok, section]);

  async function handleRedeemPoints() {
    const cleaned = String(redeemCode || '').trim().toUpperCase();
    if (!cleaned || redeemBusy) return;
    setRedeemBusy(true);
    setRedeemResult(null);
    try {
      const res = await window.cloudActivateCode?.(cleaned);
      if (res?.status) setCloudStatus(res.status);
      setRedeemCode('');
      setRedeemResult({ ok: true, text: res?.message || '兑换成功！永久积分已实时到账' });
    } catch (e) {
      setRedeemResult({ ok: false, text: e?.message || '兑换失败，请核对积分码后重试' });
    } finally {
      setRedeemBusy(false);
    }
  }

  const inkStyles = window.INK_STYLES || [];
  const inkColors = window.INK_COLORS || [];
  const curPen = penConfig || { style: 'highlight', color: 'amber' };
  const isDark = theme === 'dark';
  const previewMarkStyle = window.getInkTokenInlineStyle
    ? window.getInkTokenInlineStyle({ style: curPen.style, color: curPen.color }, isDark)
    : undefined;
  const [updateState, setUpdateState] = React.useState(() => window.getInAppUpdateState?.() || { phase: 'idle' });
  const [checkingUpdate, setCheckingUpdate] = React.useState(false);

  React.useEffect(() => {
    const onUpd = (ev) => {
      if (ev?.detail && typeof ev.detail === 'object') setUpdateState(ev.detail);
    };
    window.addEventListener('ywd-update-state', onUpd);
    return () => window.removeEventListener('ywd-update-state', onUpd);
  }, []);

  const updateUi = window.getUpdateUiModel
    ? window.getUpdateUiModel(cloudStatus, updateState)
    : { visible: false };
  const betaHasUpdate = Boolean(updateUi.visible);
  const currentVersion = window.getYwdBuild?.().versionName || '1.9.8';
  const isWebMode = Boolean(window.YWD_BUILD?.webFullscreen);
  const betaDays = window.getBetaDaysLeft ? window.getBetaDaysLeft() : 14;
  const totalPoints = cloudStatus?.totalAvailable;
  const permPoints = cloudStatus?.permanentPoints;

  /* ---------- 兑换码 / 余额（积分中心与设置页共用同一套组件） ---------- */
  const redeemBlock = (
    <div className="ink-card ink-redeem">
      <div className="ink-card-head">
        <h2>兑换积分</h2>
        <span>12 位兑换码 · 立即到账</span>
      </div>
      <label className="ink-field-label" htmlFor="credits-redeem">输入积分兑换码 / 群福利码</label>
      <div className="ink-redeem-row">
        <input
          id="credits-redeem"
          className="inp"
          type="text"
          data-testid="redeem-code-input"
          value={redeemCode}
          onChange={(e) => setRedeemCode(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleRedeemPoints(); }}
          placeholder="例如：YWD-XXXX-XXXX 或内测群福利码"
        />
        <button
          type="button"
          className="btn-warm"
          data-testid="redeem-code-btn"
          disabled={redeemBusy || !redeemCode.trim()}
          onClick={handleRedeemPoints}
        >
          {redeemBusy ? '兑换中…' : '立即兑换'}
        </button>
      </div>
      {redeemResult && (
        <div className={`ink-result${redeemResult.ok ? ' ok' : ' err'}`} role="status">{redeemResult.text}</div>
      )}
      <p className="ink-fine">
        内测期默认获赠 100 永久积分 + 每日 30 免费积分。补充额度可通过小红书私信作者、内测交流群或爱发电获取 12 位兑换码。
      </p>
    </div>
  );

  const pointsSection = (
    <div className="ink-credits">
      <section className="ink-pass" aria-label="英味达 AI 积分中心">
        <div className="ink-pass-top">
          <span className="ink-pass-eyebrow">YINGWEIDA · AI CREDITS</span>
          <span className="ink-pass-badge">免配置直连 · 内测剩 {betaDays} 天</span>
          <span className="ink-pass-sp" />
          <button
            type="button"
            className="ink-pass-refresh"
            disabled={cloudBusy}
            onClick={async () => {
              setCloudBusy(true);
              setCloudNotice('');
              try {
                const st = await window.fetchCloudStatus?.();
                if (st) {
                  setCloudStatus(st);
                  setCloudNotice(`已同步最新余额：共 ${st.totalAvailable} 积分（今日免费 ${st.dailyRemaining} + 永久 ${st.permanentPoints}）`);
                } else setCloudNotice('暂时无法连接云端，请检查网络后重试');
              } catch (e) {
                setCloudNotice(e?.message || '同步失败，请稍后重试');
              } finally {
                setCloudBusy(false);
              }
            }}
          >
            {cloudBusy ? '同步中…' : '刷新余额'}
          </button>
        </div>
        <div className="ink-pass-grid">
          <div>
            <div className="ink-pass-bal">
              <span className="n" data-testid="beta-quota-text">{totalPoints ?? '—'}</span>
              <span className="u">积分可用</span>
            </div>
            <div className="ink-pass-accts">
              <div className="ink-pass-acct">
                <div className="k">今日免费积分（优先扣减）</div>
                <div className="v">{cloudStatus ? `${cloudStatus.dailyRemaining} / ${cloudStatus.dailyLimit}` : '—'}</div>
                <div className="f">每日 0 点自动补满</div>
              </div>
              <div className="ink-pass-acct">
                <div className="k">永久 / 充值积分</div>
                <div className="v">{permPoints ?? '—'}</div>
                <div className="f">新人赠 100 分 · 永不过期</div>
              </div>
            </div>
            <p className="ink-pass-fine">
              离线 5,248 词库 &amp; 考试词本 &amp; 660+ 词根 <strong>0 积分</strong> · 电子 PDF 导入 <strong>0 积分</strong> ·
              查词 <strong>{cloudStatus?.costs?.lookup ?? 1}</strong> · 长难句 <strong>{cloudStatus?.costs?.sentence ?? 2}</strong> ·
              深聊 <strong>{cloudStatus?.costs?.coach ?? 5}</strong> · 成文 <strong>{cloudStatus?.costs?.article ?? 15}/篇</strong>
            </p>
          </div>
          <div className="ink-pass-est">
            <div className="k">这些积分还够</div>
            <div className="row"><b>{cloudStatus ? Math.floor((cloudStatus.permanentPoints || 0) / (cloudStatus.costs?.coachPro ?? 15)) : '—'}</b><span>次 Pro 深聊</span></div>
            <div className="row"><b>{cloudStatus ? Math.floor((cloudStatus.totalAvailable || 0) / (cloudStatus.costs?.coach ?? 5)) : '—'}</b><span>次标准深聊</span></div>
            <div className="row"><b>{cloudStatus ? Math.floor((cloudStatus.totalAvailable || 0) / (cloudStatus.costs?.article ?? 15)) : '—'}</b><span>篇生词成文</span></div>
            <div className="note">按当前单价折算，实际以每次调用为准</div>
          </div>
        </div>
      </section>

      {betaHasUpdate ? (
        <div className="ink-notice">
          <div>
            <strong>{updateUi.title}</strong>
            <p>{updateUi.subtitle}</p>
          </div>
          {updateUi.primaryLabel && updateUi.primaryAction && (
            <button type="button" className="btn-warm" onClick={() => updateUi.primaryAction()}>{updateUi.primaryLabel}</button>
          )}
          {updateUi.secondaryLabel && updateUi.secondaryAction && (
            <button type="button" className="btn-warm" onClick={() => updateUi.secondaryAction()}>{updateUi.secondaryLabel}</button>
          )}
        </div>
      ) : (
        isBeta && !isWebMode && (
          <div className="ink-notice quiet">
            <div>
              <strong>当前版本 v{currentVersion}</strong>
              <p>{updateState?.phase === 'up_to_date' ? '已是最新版本（支持应用内增量热更新）' : '支持应用内增量更新，有新版本时会自动为您拉取'}</p>
            </div>
            <button
              type="button"
              className="btn-warm"
              disabled={checkingUpdate}
              onClick={async () => {
                setCheckingUpdate(true);
                try {
                  const st = await window.fetchCloudStatus?.();
                  const nextUi = window.getUpdateUiModel?.(st, window.getInAppUpdateState?.());
                  if (!nextUi?.visible && typeof window.AndroidApp?.startOtaUpdate === 'function') {
                    window.AndroidApp.startOtaUpdate();
                  }
                } finally {
                  setCheckingUpdate(false);
                }
              }}
            >
              {checkingUpdate ? '检查中…' : '检查更新'}
            </button>
          </div>
        )
      )}
      {cloudNotice && <div className="ink-notice quiet" role="status">{cloudNotice}</div>}

      <div className="ink-cols">
        <div className="ink-col">
          {redeemBlock}
          <div className="ink-card">
            <div className="ink-card-head"><h2>获取更多积分</h2><span>福利兑换码渠道</span></div>
            <p className="ink-fine">{payCfg.notice}</p>
            <div className="ink-chans">
              <span className="ink-chan">小红书私信作者</span>
              <span className="ink-chan">内测交流群</span>
              <span className="ink-chan">爱发电</span>
            </div>
            {payCfg.qrImageData && (
              <div className="ink-qr">
                <img src={payCfg.qrImageData} alt="云端动态二维码" />
                {payCfg.qrCaption && <span>{payCfg.qrCaption}</span>}
              </div>
            )}
          </div>
        </div>
        <div className="ink-col">
          {payCfg.showPacks !== false && (
            <div className="ink-card">
              <div className="ink-card-head"><h2>内测早鸟积分包参考</h2><span>永久有效 · 不限期限</span></div>
              <div className="ink-packs">
                {topupPacks.map((pack) => {
                  const active = pack.id === selectedPack;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      aria-pressed={active}
                      className={`ink-pack${active ? ' on' : ''}`}
                      onClick={() => setSelectedPack(pack.id)}
                    >
                      <span className="nm">{pack.name}{pack.badge && <i className="rb">{pack.badge}</i>}</span>
                      <span className="pr">{pack.price}</span>
                      <span className="pt">{pack.points}</span>
                      <span className="ds">{pack.desc}</span>
                    </button>
                  );
                })}
              </div>
              <p className="ink-fine">档位仅作参考，不在此页下单：选定后按「当前参考」到上方兑换码处获取。（当前参考：{activePack.name} {activePack.price} / {activePack.points}）</p>
            </div>
          )}
          {isWebMode && section !== 'credits' && (
            <div className="ink-card quiet">
              <strong>iPad / Mac 网页版全屏小贴士：</strong>
              <p className="ink-fine">在 iPad Safari 点击右上角「分享 → 添加到主屏幕」即可像原生 App 一样全屏沉浸刷题，支持 Apple Pencil 自由画板涂写与本地 PDF / 听力音频导入。学习笔记与自导试卷均保存在当前浏览器中，请勿清理本站点数据以免丢失记录。</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  /* ---------- 设置：目录 + 详情 ---------- */
  const activeApiProvider = matchApiProvider(apiConfig?.apiUrl);
  const CATS = [
    { id: 'general', label: '外观与界面', icon: IconSun, tint: '#e58b30' },
    { id: 'pen', label: '划线与手势', icon: IconPenTool, tint: '#48847a' },
    { id: 'practice', label: '作答与判卷', icon: IconTrainingPlan, tint: '#447fb7' },
    { id: 'vocab', label: '生词与词本', icon: IconVocabulary, tint: '#ae6553' },
    { id: 'ai', label: hideByok ? 'AI 与积分' : 'AI 接口', icon: IconSparkles, tint: '#8176b6' },
    { id: 'about', label: '数据与关于', icon: IconLayers, tint: '#667480' }
  ];
  const current = CATS.find((c) => c.id === cat) || CATS[0];

  /* 全站统一的分段控件：水滴滑块（GooTabs）。未加载时退回旧的胶囊按钮。 */
  function seg(kind, options, active, onChange, disabled) {
    const Goo = window.GooTabs;
    if (!Goo || disabled) {
      return (
        <div className="seg" role="group">
          {options.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={`seg-btn${active === val ? ' active' : ''}`}
              aria-pressed={active === val}
              disabled={disabled}
              onClick={() => onChange(val)}
            >
              {label}
            </button>
          ))}
        </div>
      );
    }
    const items = options.map(([val, label]) => ({ id: String(val), label }));
    const currentId = String(items.find((item) => String(active) === item.id)?.id ?? items[0].id);
    return (
      <Goo
        className="set-goo"
        ariaLabel={kind}
        items={items}
        value={currentId}
        onChange={(id) => {
          const hit = options.find(([val]) => String(val) === id);
          if (hit) onChange(hit[0]);
        }}
      />
    );
  }

  const CAT_BODY = {
    general: (
      <>
        <div className="ink-card scheme-panel">
          <div className="ink-card-head">
            <h2>主题</h2>
            {seg('外观主题', [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']], themeMode, setThemeMode)}
          </div>
          <div className="scheme-pair">
            {['light', 'dark'].map((mode) => {
              const light = mode === 'light';
              const Icon = light ? IconSun : IconMoon;
              const name = light ? '浅色' : '深色';
              return (
                <button className="scheme-choice" type="button" key={mode} data-mode={mode}
                  aria-pressed={themeMode === mode} title={`切换到${name}主题`} onClick={() => setThemeMode(mode)}>
                  <img src="assets/study-river.webp" alt="" />
                  <span><Icon size={17} />{name}</span>
                  {theme === mode && <i aria-label={themeMode === 'system' ? '系统当前外观' : '已选'}><IconCheck size={16} /></i>}
                </button>
              );
            })}
          </div>
          <p className="ink-fine">阅读器内可以单独调整纸色和字号。</p>
        </div>
        <div className="ink-card">
          <div className="ink-card-head">
            <h2>单词卡风格</h2>
            <div className="wc-head-right">
              {onPreviewWordCard && (
                <button type="button" className="btn-soft wc-preview-btn" onClick={() => onPreviewWordCard(wordCardStyle)}>
                  试看效果
                </button>
              )}
            </div>
          </div>
          <div className="wc-style-grid" role="radiogroup" aria-label="单词卡视觉风格">
            {WORD_CARD_STYLES.map((st) => {
              const active = (WORD_CARD_STYLES.some((x) => x.id === wordCardStyle) ? wordCardStyle : 'postcard') === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-card-choice={st.id}
                  className={`wc-style-card${active ? ' on' : ''}`}
                  onClick={() => setWordCardStyle?.(st.id)}
                >
                  <span className="wc-thumb" aria-hidden="true">
                    <span className="ql-landscape" />
                    <b>{st.word}</b>
                  </span>
                  <span className="wc-style-name">
                    {st.name}
                    {active && <span className="wc-active-dot" aria-hidden="true"><IconCheck size={12} /></span>}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="ink-fine">在书中或真题里轻点单词，就会看到这张词卡。</p>
        </div>
        <div className="ink-card">
          <div className="settings-vocab-columns">
            <span>设置页间距</span>
            {seg('设置页间距', [['宽松', '宽松'], ['标准', '标准'], ['紧凑', '紧凑']], density, changeSpacing)}
          </div>
        </div>
      </>
    ),
    vocab: (
      <div className="ink-card">
        <div className="ink-card-head"><h2>查词与复习</h2></div>
        <div className="settings-vocab-columns">
          <span>平板宽屏列数</span>
          {seg('cols', [1, 2, 3, 4].map((n) => [n, ['一栏', '二栏', '三栏', '四栏'][n - 1]]), vocabularyColumns, setVocabularyColumns)}
        </div>
        <label className="setting-toggle">
          <span><strong>查词时自动发音</strong><small>点开词卡时按当前口音读一遍。</small></span>
          <input
            type="checkbox"
            checked={Boolean(vocabPrefs.autoSpeakLookup)}
            onChange={(e) => setVocabPrefs((prefs) => ({ ...prefs, autoSpeakLookup: e.target.checked }))}
          />
        </label>
        <label className="setting-toggle">
          <span><strong>查词自动入复习</strong><small>有离线释义的词自动收入拾词手札，按遗忘曲线排队。</small></span>
          <input
            type="checkbox"
            checked={Boolean(vocabPrefs.autoCollectLookup)}
            onChange={(e) => setVocabPrefs((prefs) => ({ ...prefs, autoCollectLookup: e.target.checked }))}
          />
        </label>
        <button type="button" className="btn-soft settings-vocab-link" onClick={onOpenVocabulary}>
          <IconVocabulary size={17} /><span>打开生词本</span><IconChevronRight size={16} />
        </button>
      </div>
    ),
    practice: (
      <div className="ink-card">
        <div className="ink-card-head"><h2>作答</h2></div>
        <label className="setting-toggle">
          <span><strong>YOLO 刷题模式</strong><small>听力选完就能滑到下一题。交卷后错因选填，可直接进入下一节。</small></span>
          <input type="checkbox" data-testid="setting-yolo" checked={yolo} onChange={(event) => setYolo(event.target.checked)} />
        </label>
        <label className="setting-toggle">
          <span><strong>练习画布</strong><small>原文和题目可各自缩放、圈画、手写。关闭后隐藏手写笔记。</small></span>
          <input type="checkbox" data-testid="setting-practice-canvas" checked={canvasEnabled} onChange={(e) => setCanvasEnabled(e.target.checked)} />
        </label>
        <label className="setting-toggle">
          <span><strong>交卷前显示听力稿</strong><small>开启后可以主动查看。看过原文的作答会标成辅助练习。</small></span>
          <input type="checkbox" data-testid="setting-early-transcript" checked={allowEarlyTranscript} onChange={(e) => setAllowEarlyTranscript(e.target.checked)} />
        </label>
        {yolo ? (
          <div className="setting-toggle is-follow">
            <span><strong>错题必须填写错因</strong><small>YOLO 模式下固定为选填，避免打断节奏。</small></span>
            <span className="ink-pill">跟随 YOLO · 选填</span>
          </div>
        ) : (
          <label className="setting-toggle">
            <span><strong>错题必须填写错因</strong><small>关闭时，交卷后可直接看解析，错因仍可补写。</small></span>
            <input type="checkbox" data-testid="setting-require-reasons" checked={requireReasons} onChange={(e) => setRequireReasons(e.target.checked)} />
          </label>
        )}
      </div>
    ),
    pen: (
      <div className="ink-card">
        <div className="ink-card-head"><h2>划线笔与橡皮</h2><span>实时预览效果</span></div>
        <div className="ink-penpreview" style={{ margin: '6px 0 4px' }}>
          <span>We find that </span>
          <span className="mk" style={previewMarkStyle}>excused absences have little impact</span>
          <span> on children&rsquo;s learning.</span>
        </div>
        <div className="ink-fine" style={{ marginBottom: 6 }}>
          当前：{(inkStyles.find((s) => s.id === curPen.style) || {}).label || '马克笔'} ·
          {(inkColors.find((c) => c.id === curPen.color) || {}).label || '琥珀金'} ·
          长按 {((Number(curPen.eraserHoldMs) || 1500) / 1000).toFixed(1)} 秒切橡皮
        </div>
        <div className="settings-vocab-columns">
          <span>划线样式</span>
          {seg('inkStyle', inkStyles.map((st) => [st.id, st.label]), curPen.style, (id) => setPenConfig && setPenConfig({ ...curPen, style: id }))}
        </div>
        <div className="settings-vocab-columns" style={{ alignItems: 'flex-start' }}>
          <span>颜色搭配</span>
          <div className="ink-swatches">
            {inkColors.map((col) => {
              const selected = curPen.color === col.id;
              return (
                <button
                  key={col.id}
                  type="button"
                  aria-pressed={selected}
                  className={`ink-swatch${selected ? ' on' : ''}`}
                  style={{ borderColor: selected ? col.stroke : 'var(--line)' }}
                  onClick={() => setPenConfig && setPenConfig({ ...curPen, color: col.id })}
                >
                  <i style={{ background: col.stroke }} />
                  <span>{col.label}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="ink-sub">
          <div className="ink-sub-head">
            <span>长按切橡皮时长</span>
            <b data-testid="eraser-hold-value">{((Number(curPen.eraserHoldMs) || 1500) / 1000).toFixed(1)} 秒</b>
          </div>
          <div className="ink-presets">
            {[
              { ms: 600, label: '0.6s 极速' },
              { ms: 1000, label: '1.0s 较快' },
              { ms: 1500, label: '1.5s 默认' },
              { ms: 2000, label: '2.0s 防误触' },
              { ms: 2500, label: '2.5s 稳重' }
            ].map((opt) => {
              const curMs = Number(curPen.eraserHoldMs) || 1500;
              return (
                <button
                  key={opt.ms}
                  type="button"
                  aria-pressed={curMs === opt.ms}
                  className={`ink-preset${curMs === opt.ms ? ' on' : ''}`}
                  onClick={() => setPenConfig && setPenConfig({ ...curPen, eraserHoldMs: opt.ms })}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <input
            type="range"
            min={500}
            max={3000}
            step={100}
            value={Math.max(500, Math.min(3000, Number(curPen.eraserHoldMs) || 1500))}
            onChange={(e) => setPenConfig && setPenConfig({ ...curPen, eraserHoldMs: Number(e.target.value) })}
            aria-label="长按切橡皮时长"
            style={{ width: '100%', accentColor: 'var(--tan)' }}
          />
        </div>
        <div className="settings-vocab-columns" style={{ alignItems: 'flex-start' }}>
          <span>长按激活后的橡皮形式</span>
          {seg('eraserMode', [['brush', '涂抹擦除'], ['span', '划段擦除']], curPen.eraserMode === 'span' ? 'span' : 'brush', (id) => setPenConfig && setPenConfig({ ...curPen, eraserMode: id }))}
        </div>
        <div className="ink-fine">
          {curPen.eraserMode === 'span'
            ? '划段擦除：长按满环后像划线一样拉选范围，松手整段擦除（原地松手直接擦除整条连续划线）'
            : '涂抹擦除：长按满环后橡皮随笔尖移动，划到哪里实时擦到哪里'}
        </div>
      </div>
    ),
    ai: hideByok ? (
      <div className="ink-card">
        <div className="ink-card-head"><h2>接入与引擎</h2></div>
        <div className="settings-vocab-columns">
          <span>AI 伙伴默认模式</span>
          {seg('engine', [['standard', '标准'], ['pro', 'Pro']],
            (coachEngine === 'pro' && cloudStatus?.isProUnlocked) ? 'pro' : 'standard',
            onSelectCoachEngine)}
        </div>
        <div className="settings-vocab-columns">
          <span>当前额度</span>
          <div className="ink-inline">
            <span className="ink-pill">可用 {totalPoints ?? '—'} 积分（含永久 {permPoints ?? '—'}）</span>
            {onOpenCredits && <button type="button" className="btn-soft" style={{ minHeight: 34 }} onClick={onOpenCredits}>打开积分中心</button>}
          </div>
        </div>
        <div className="ink-fine" style={{ marginTop: 10 }}>
          内测版内置云端直连，无需任何 API Key；扣费口径：查词 1 · 长难句 2 · 深聊 5 · 生词成文 15/篇。离线词库、词本与 PDF 导入 0 积分。
        </div>
      </div>
    ) : (
      <div className="ink-card">
        <div className="ink-card-head">
          <h2>自定义 API</h2>
          <span>{hasLlmCredentials(apiConfig) ? '已配置' : '未配置'}</span>
        </div>
        <p className="ink-fine" style={{ marginTop: 8 }}>
          选择常见供应商，或填写兼容 OpenAI Chat Completions 的 HTTPS 接口、API Key 与模型名。密钥只保存在本机，不会写入其他位置。
        </p>
        <div className="api-presets" role="radiogroup" aria-label="常见供应商">
          {API_PROVIDER_GROUPS.map((group) => (
            <div key={group.label} className="api-preset-group">
              <div className="api-preset-group-label">{group.label}</div>
              <div className="api-preset-grid">
                {group.items.map((provider) => {
                  const selected = provider.custom ? !activeApiProvider : activeApiProvider?.id === provider.id;
                  const hint = provider.custom ? '手动填写 URL 与模型' : provider.apiUrl.replace(/^https?:\/\//, '');
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-provider={provider.id}
                      className={`api-preset${selected ? ' on' : ''}`}
                      onClick={() => {
                        const apiUrl = provider.custom ? '' : provider.apiUrl;
                        setApiConfig({
                          ...apiConfig,
                          apiUrl,
                          model: provider.custom ? '' : (provider.model || ''),
                          hasKey: Boolean(apiUrl && window.AndroidApp?.hasSecret?.('llm', apiUrl)),
                          apiKey: apiUrl === apiConfig.apiUrl ? apiConfig.apiKey : '',
                        });
                        setTestResult(null);
                      }}
                    >
                      <span className="api-preset-mark" aria-hidden="true">{provider.mark}</span>
                      <span className="api-preset-copy">
                        <b>{provider.name}</b>
                        <small>{hint}</small>
                      </span>
                      {selected && <span className="api-preset-check" aria-hidden="true">✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="ink-sub" style={{ marginTop: 12 }}>
          <label>API URL <input id="ywd-api-url" className="inp" type="url" value={apiConfig.apiUrl} placeholder="https://api.deepseek.com"
            onChange={(e) => {
              const apiUrl = e.target.value;
              setTestResult(null);
              setApiConfig({ ...apiConfig, apiUrl, hasKey: Boolean(window.AndroidApp?.hasSecret?.('llm', apiUrl)), apiKey: apiUrl === apiConfig.apiUrl ? apiConfig.apiKey : '' });
            }} /></label>
          <label>API Key <input className="inp" type="password" value={keyDraft} autoComplete="off"
            placeholder={hasLlmCredentials(apiConfig) ? '已保存，填写可替换' : '输入 API Key'}
            onChange={(e) => setKeyDraft(e.target.value)} /></label>
          <label>模型名 <input className="inp" value={apiConfig.model} placeholder={activeApiProvider?.model || 'deepseek-flash'} onChange={(e) => setApiConfig({ ...apiConfig, model: e.target.value })} /></label>
          {activeApiProvider?.models?.length > 0 && (
            <div className="api-model-chips" role="group" aria-label="常用模型">
              {activeApiProvider.models.map((model) => (
                <button
                  key={model}
                  type="button"
                  aria-pressed={apiConfig.model === model}
                  className={`api-model-chip${apiConfig.model === model ? ' on' : ''}`}
                  onClick={() => setApiConfig({ ...apiConfig, model })}
                >{model}</button>
              ))}
            </div>
          )}
          <div className="coach-actions">
            <button type="button" className="btn-ink" data-testid="api-test-btn" disabled={testing} onClick={async () => {
              setTesting(true);
              setTestResult(null);
              try {
                const config = { ...apiConfig, apiUrl: apiConfig.apiUrl.trim(), model: apiConfig.model.trim() || 'deepseek-flash' };
                resolveChatEndpoint(config.apiUrl);
                if (!keyDraft.trim() && !hasLlmCredentials(config)) throw new Error('请填写 API Key');
                if (keyDraft.trim()) {
                  if (window.AndroidApp?.storeSecret) {
                    if (!window.AndroidApp.storeSecret('llm', config.apiUrl, keyDraft.trim())) throw new Error('设备未能保存凭据');
                    config.hasKey = true;
                    config.apiKey = '';
                  } else config.apiKey = keyDraft.trim();
                  setKeyDraft('');
                }
                setApiConfig(config);
                const result = await onTestApi(config);
                setTestResult(typeof result === 'object' && result ? result : { ok: false, message: String(result || '') });
              } catch (error) { setTestResult({ ok: false, message: error?.message || '连接失败' }); }
              finally { setTesting(false); }
            }}>{testing ? '测试中…' : '测试连接'}</button>
            {hasLlmCredentials(apiConfig) && (
              <button type="button" className="btn-soft" disabled={testing} onClick={() => {
                if (window.AndroidApp?.storeSecret && !window.AndroidApp.storeSecret('llm', '', '')) { setTestResult({ ok: false, message: '设备未能删除凭据' }); return; }
                setApiConfig({ ...apiConfig, hasKey: false, apiKey: '' });
                setKeyDraft('');
                setTestResult({ ok: true, message: '已移除 API Key' });
              }}>移除 API Key</button>
            )}
          </div>
          {testResult && <div className={`ink-result ${testResult.ok ? 'ok' : 'err'}`} role="status">{testResult.message}</div>}
        </div>
      </div>
    ),
    credits: pointsSection,
    about: (
      <div className="ink-card">
        <div className="ink-card-head"><h2>版本与数据</h2><span>{window.isBetaEdition?.() ? '内测体验版' : '开源版'}</span></div>
        <div className="ink-kv">
          <div><span className="k">版本</span><b>v{window.YWD_BUILD?.versionName || '1.8.28'}</b></div>
          {window.isBetaEdition?.() && <div><span className="k">内测期</span><b>{betaDays} 天</b></div>}
          <div><span className="k">数据归属</span><b>本机</b></div>
          <div><span className="k">离线词库</span><b>5,248 词</b></div>
        </div>
        <p className="ink-fine" style={{ marginTop: 12 }}>
          {window.YWD_BUILD?.webFullscreen
            ? '笔记、错题和导入的试卷保存在当前浏览器，清除站点数据会丢失记录。iPad 可在 Safari 分享菜单中选择「添加到主屏幕」。'
            : '笔记、错题和导入的试卷保存在这台设备上。清除应用数据会丢失本地记录。'}
        </p>
      </div>
    )
  };

  const settingsShell = (
    <div className="set-page preferences">
      <aside className="set-index" aria-label="设置目录">
        <div className="set-index-head">设置</div>
        <nav className="pref-list" aria-label="设置分类" style={{ '--pref-index': CATS.indexOf(current), '--pref-count': CATS.length }}>
          {CATS.map(({ id, icon: Icon, label, tint }) => (
            <button key={id} type="button" className={`set-index-item${id === cat ? ' on' : ''}`}
              aria-current={id === cat ? 'page' : undefined} onClick={(event) => {
                setCat(id);
                event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
              }}>
              <i style={{ '--icon-tint': tint }}><Icon size={19} /></i>
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="set-index-foot">英味达　v{window.YWD_BUILD?.versionName}</div>
      </aside>
      <section key={cat} className="set-main set-sec" aria-labelledby="pref-heading" data-testid={`settings-sec-${cat}`}>
        <header className="set-mast"><h1 id="pref-heading">{current.label}</h1></header>
        <div className="set-sec-body">
          {CAT_BODY[cat]}
          {cat === 'pen' && (
            <details className="ink-card pref-guide">
              <summary><IconPenTool size={18} />阅读时的手写笔手势<IconChevronDown size={18} /></summary>
              <dl>
                <dt>横划</dt><dd>用笔横划正文或题目选项，给句子标上重点线。轻点单词可查词。</dd>
                <dt>竖划</dt><dd>快速竖划可翻到下一节。</dd>
                <dt>长按</dt><dd>等圆环走满再拖动，按所选方式擦除。满环后原地松手会擦掉整条连续划线。</dd>
              </dl>
            </details>
          )}
          {cat === 'about' && <footer className="set-tail">反馈：小红书私信作者</footer>}
        </div>
      </section>
    </div>
  );

  return (
    <div className={`scroller ink-scroll set-scroll${density === '紧凑' ? ' d-tight' : density === '宽松' ? ' d-loose' : ''}`}>
      {section === 'credits' && hideByok ? <div className="set-page is-credits"><div className="set-main is-solo">{pointsSection}</div></div> : settingsShell}
    </div>
  );
}

Object.assign(window, {
  WORD_CARD_STYLES,
  QuickLookupSheet,
  AICoachView,
  CoachPracticePlan,
  MistakeBookView,
  SettingsView,
  smartLlmFetch,
  speakWordOrPhrase,
  stopPronunciation,
  isPronunciationSentence,
  pickNaturalSpeechVoice,
});
