/* 模块化 AI 成长伙伴 Skill 引擎（按需加载技能 + 书架原文热同步 + 词汇/成长计划协同） */
(function initCoachSkills() {
  const REGISTRY = [
    {
      id: 'exam-tutor',
      name: '真题循证导师',
      shortName: '真题循证',
      category: '考试提分',
      tagline: '严守真题原文段落证据，逐题拆解干扰项与错误根因，现场出靶向微练。',
      icon: 'target',
      quickPrompt: '请结合我做过的所有题目和原文，逐题复盘我最近的错题，标注原文段落证据并给出一道针对性微练。',
      directive: [
        '【技能已挂载：真题循证导师 (exam-tutor)】',
        '1. 严禁编造 paperId、sectionId、段落号、题号或引文；所有引文必须逐字取自 groundedSections。',
        '2. 复盘错题时逐一对照「你的选择 vs 正确答案」，精准拆解干扰项逻辑陷阱（偷换、以偏概全、无中生有等）。',
        '3. 优先调用 cite_source 标出原文位置，必要时调用 create_drills 生成 1-2 道靶向迁移微练。',
      ].join('\n'),
    },
    {
      id: 'reading-seminar',
      name: '共读研讨伙伴',
      shortName: '共读研讨',
      category: '深度阅读',
      tagline: '热感知你书架上在读的原版小说与 AI 定制短文，一起深聊人物动机、隐喻与结构。',
      icon: 'book',
      quickPrompt: '我最近在看书架里的书和文章，请你读取我的书架进度和正文片段，和我展开一场深度共读探讨。',
      directive: [
        '【技能已挂载：共读研讨伙伴 (reading-seminar)】',
        '1. 主动结合 workspace.readingLibrary 中热加载的书目进度、章节标题、正文节选与这本书关联的生词来对话。',
        '2. 先用有温度且犀利的文学/人文视角呼应用户看过的章节，不要剧透尚未读到的后续章节（除非用户要求）。',
        '3. 通过开放式苏格拉底追问（角色选择背后的张力、意象暗示、作者写法的巧思，以及与现实人生的照见）引导用户表达自己的见解，再用简练英文例句点亮语言美感。',
      ].join('\n'),
    },
    {
      id: 'cognitive-explorer',
      name: '认知跃迁导师',
      shortName: '认知探索',
      category: '思维边界',
      tagline: '用第一性原理、费曼检验与跨学科心智模型，帮你在探讨与追问中不断拓宽思考边界。',
      icon: 'compass',
      quickPrompt: '我想跟你探讨一个能帮我突破当前认知边界的问题，请用第一性原理和跨学科视角和我展开对话。',
      directive: [
        '【技能已挂载：认知跃迁导师 (cognitive-explorer)】',
        '1. 角色定位为高阶智识伙伴：不直接给标准答案敷衍，而是帮用户拆解问题底层假设（First Principles）、找出盲区并建立跨域联想。',
        '2. 适时引入博弈论、进化心理学、信息论、认识论、文学哲学等清晰准确的心智模型，用生动比喻讲透复杂概念。',
        '3. 每次回答最后提出 1 个更有穿透力的问题（认知探针），邀请用户试着用自己的话费曼复述或反驳，推动思考步步攀升。',
      ].join('\n'),
    },
    {
      id: 'mind-companion',
      name: '心灵栖息疗愈',
      shortName: '心理疗愈',
      category: '情绪陪伴',
      tagline: '备考倦怠、自我怀疑或低落迷茫时，以温暖共情与认知重构陪你稳住心神、重拾节奏。',
      icon: 'heart',
      quickPrompt: '最近学习压力有点大、容易焦虑或提不起劲，你能先听听我的感受并帮我温和地梳理情绪吗？',
      directive: [
        '【技能已挂载：心灵栖息疗愈 (mind-companion)】',
        '1. 你此刻是一位温暖、稳定、不评判的倾听伙伴与心理支持者（融合共情倾听、CBT 认知重构与 ACT 接纳承诺思路）。',
        '2. 绝不说教或急于塞给用户“每天背 200 词”的压力清单；先接住情绪、认可用户的疲惫与付出，帮用户把模糊的焦虑具体化、脱敏。',
        '3. 给出 1-2 个零阻力、立刻可做的微小安定动作（呼吸着陆、极小步行动），并在需要时坦诚说明 AI 陪伴不是替代专业临床心理诊疗。',
      ].join('\n'),
    },
    {
      id: 'vocab-weaver',
      name: '词源表达教练',
      shortName: '词源表达',
      category: '词汇输出',
      tagline: '结合你的「拾词手札」与高频遗忘词，讲透词根演变、语域微妙差别与地道造句升格。',
      icon: 'sparkles',
      quickPrompt: '请查看我的拾词手札与高频遗忘词，挑几个最值得突破的词，从词源意象和地道表达带我串记一下。',
      directive: [
        '【技能已挂载：词源表达教练 (vocab-weaver)】',
        '1. 主动参考 workspace.vocabProfile 中的近期拾词与高频遗忘词（lapses 较高或近期收藏）。',
        '2. 拒绝干巴巴罗列中文翻译：用拉丁/希腊词根画面故事把孤立单词串联成词族网络，并区分日常/学术语域、精确搭配与常见中式误用。',
        '3. 鼓励用户用其中 2-3 个词造一句有真情实感的英文句子，并给予母语级别的温柔润色反馈；也可提醒用户去书架/生词本使用「AI 生词成文」生成整篇精读短文。',
      ].join('\n'),
    },
    {
      id: 'growth-architect',
      name: '成长路线规划师',
      shortName: '成长规划',
      category: '计划编排',
      tagline: '统筹你的阅读、词汇复习、真题训练与个人状态，生成可执行微任务并一键同步「成长计划」。',
      icon: 'plan',
      quickPrompt: '请结合我现在读的书、生词本复习量和真题表现，为我制定一份今天与本周切实可执行的成长计划，并直接同步到训练计划页面。',
      directive: [
        '【技能已挂载：成长路线规划师 (growth-architect)】',
        '1. 综合查看 workspace.readingLibrary、workspace.vocabProfile、workspace.learnerSummary 与 workspace.growthPlan。',
        '2. 制定少而精、反完美主义的可持续行动清单（控制在 3-5 条具体行动，含预期耗时与明确完成标准，兼顾认知/心态与英语实践）。',
        '3. 务必主动调用 update_growth_plan 工具把制定好的任务直接同步到用户的「成长/训练计划」模块，并在回复末尾说明已同步。',
      ].join('\n'),
    },
  ];

  const SKILL_MAP = Object.fromEntries(REGISTRY.map((s) => [s.id, s]));

  function getSkill(id) {
    return SKILL_MAP[id] || null;
  }

  function detectSkillsForPrompt(prompt, pinnedSkillId = '', ctx = {}) {
    if (pinnedSkillId && SKILL_MAP[pinnedSkillId]) {
      return [SKILL_MAP[pinnedSkillId]];
    }
    const text = String(prompt || '').trim();
    const matched = [];
    const push = (id) => {
      const s = SKILL_MAP[id];
      if (s && !matched.some((x) => x.id === id)) matched.push(s);
    };

    if (/焦虑|难受|崩|内耗|累了|疲惫|压力|抑郁|迷茫|自我怀疑|害怕|失眠|疗愈|陪我聊聊|倾诉|情绪|难过|无力|动力不足|心情/.test(text)) {
      push('mind-companion');
    }
    if (/读了哪些书|我看了哪|书架|小说|章节|书中|主人公|主角|作者|故事|这段写|共读|探讨.*文章|文章.*探讨|Fog Harbor|Observatory|Lighthouse/i.test(text)) {
      push('reading-seminar');
    }
    if (!matched.includes(SKILL_MAP['reading-seminar']) && Array.isArray(ctx.bookTitles)) {
      const lower = text.toLowerCase();
      if (ctx.bookTitles.some((t) => t && t.length >= 3 && lower.includes(t.toLowerCase().slice(0, Math.min(12, t.length))))) {
        push('reading-seminar');
      }
    }
    if (/认知|思维|第一性|费曼|哲学|本质|边界|观点|启发|人生|意义|世界观|为什么人|心理学|反直觉|脑洞|深度思考|思辨/.test(text)) {
      push('cognitive-explorer');
    }
    if (/计划|规划|安排|本周|每天|路线|目标|训练计划|时间表|怎么坚持|节奏/.test(text)) {
      push('growth-architect');
    }
    if (/词根|词缀|单词|拾词|难记|易忘|记忆|搭配|写作|地道|造句|同义辨析|生词/.test(text)) {
      push('vocab-weaver');
    }
    if (/错题|复盘|Q\d+|真题|阅读|听力|选项|段落|原文|四级|六级|考研|提分|微练/.test(text)) {
      push('exam-tutor');
    }
    if (!matched.length) {
      push('cognitive-explorer');
    }
    return matched.slice(0, 2);
  }

  async function loadReadingLibrarySnapshot(bookDb, vocabList = [], prompt = '') {
    if (!bookDb?.listMeta) return { totalBooks: 0, books: [], focusedExcerpts: [] };
    try {
      const metas = await bookDb.listMeta();
      const sorted = (metas || []).slice().sort((a, b) => {
        const aRead = Number(a.progress?.percent || 0) > 0 ? 1 : 0;
        const bRead = Number(b.progress?.percent || 0) > 0 ? 1 : 0;
        if (aRead !== bRead) return bRead - aRead;
        return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
      });

      const compactBooks = sorted.slice(0, 8).map((m) => ({
        id: m.id,
        title: m.title,
        author: m.author || '未知',
        format: m.format || 'txt',
        chapterCount: m.chapterCount || 1,
        wordCount: m.wordCount || 0,
        percent: Math.round(m.progress?.percent || 0),
        currentChapterIdx: Number(m.progress?.chapter || 0),
        aiSummary: m.aiSummary || '',
        bookVocabWords: (vocabList || []).filter((v) => v.bookId === m.id).slice(0, 12).map((v) => v.word),
      }));

      // 热加载用户提问点名或最近正在读的 1-2 本书的当前章/开头段落原文片段
      const lowerPrompt = String(prompt || '').toLowerCase();
      const targets = [];
      for (const b of compactBooks) {
        const t = String(b.title || '').toLowerCase();
        if (t && (lowerPrompt.includes(t) || t.split(/\s+/).some((w) => w.length >= 4 && lowerPrompt.includes(w)))) {
          targets.push(b);
        }
      }
      if (!targets.length && compactBooks.length) {
        targets.push(compactBooks[0]);
        if (compactBooks[1] && (compactBooks[1].percent > 0 || compactBooks[1].format === 'ai')) {
          targets.push(compactBooks[1]);
        }
      }

      const focusedExcerpts = [];
      let budget = 2600;
      for (const bMeta of targets.slice(0, 2)) {
        if (budget < 300) break;
        const full = await bookDb.getBook(bMeta.id);
        if (!full || !Array.isArray(full.chapters) || !full.chapters.length) continue;
        const chIdx = Math.min(Math.max(0, Number(bMeta.currentChapterIdx || 0)), full.chapters.length - 1);
        const ch = full.chapters[chIdx];
        const startPara = Math.max(0, Number(full.progress?.paraIndex || 0) - 1);
        const paras = (ch.paragraphs || []).slice(startPara, startPara + 5);
        const excerptText = paras.join('\n\n').slice(0, budget);
        budget -= excerptText.length;
        focusedExcerpts.push({
          bookId: full.id,
          title: full.title,
          format: full.format || 'txt',
          percent: Math.round(full.progress?.percent || 0),
          chapterTitle: ch.title,
          chapterIndex: chIdx + 1,
          totalChapters: full.chapters.length,
          aiSummary: full.aiSummary || '',
          excerpt: excerptText,
        });
      }

      return {
        totalBooks: metas.length,
        books: compactBooks,
        focusedExcerpts,
      };
    } catch {
      return { totalBooks: 0, books: [], focusedExcerpts: [] };
    }
  }

  function buildVocabProfileSnapshot(vocabList = [], reviewLog = [], activeDeckId = 'reading-notes') {
    const Srs = window.SrsEngine;
    const Wb = window.WordbookEngine;
    const now = Date.now();
    const readingBookId = Wb?.READING_WORDBOOK_ID || 'reading-notes';
    const readingWords = [];
    const hardWords = [];

    for (const v of vocabList || []) {
      if (!v?.word) continue;
      const books = Wb ? Wb.normalizeEntryWordbooks(v) : [readingBookId];
      if (books.includes(readingBookId) && readingWords.length < 15) {
        readingWords.push({
          word: v.word,
          meaning: Srs?.shortMeaning ? Srs.shortMeaning(v.meaning) : String(v.meaning || '').slice(0, 40),
          source: v.source || '',
        });
      }
      const lapses = Number(v?.srs?.lapses || 0);
      if (lapses > 0) hardWords.push({ word: v.word, lapses, meaning: Srs?.shortMeaning ? Srs.shortMeaning(v.meaning) : '' });
    }
    hardWords.sort((a, b) => b.lapses - a.lapses);

    const todayKey = Srs?.dayKey ? Srs.dayKey(now) : '';
    const todayReviewed = (reviewLog || []).filter((r) => r && Srs?.dayKey?.(r.t) === todayKey).length;
    const streak = Srs?.streak ? Srs.streak(reviewLog, now) : 0;

    return {
      totalVocabCount: (vocabList || []).length,
      activeDeckId,
      streakDays: streak,
      todayReviewedCount: todayReviewed,
      recentReadingVocabs: readingWords,
      hardestWords: hardWords.slice(0, 12),
    };
  }

  window.CoachSkills = {
    REGISTRY,
    getSkill,
    detectSkillsForPrompt,
    loadReadingLibrarySnapshot,
    buildVocabProfileSnapshot,
  };
})();
