/* 开源书库引擎：外刊仓库（awesome-english-ebooks）、Standard Ebooks 开源章节流与 GitHub 加速镜像 */
(function initBookCatalog() {
  const MAG_CACHE_KEY = 'sparkread_mag_catalog_v1';
  const MAG_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

  const MAG_SERIES = {
    '01_economist': { magKey: 'economist', magName: 'The Economist', zhName: '经济学人', level: '六级 / 雅思', genre: '全球政经周刊' },
    '02_new_yorker': { magKey: 'new_yorker', magName: 'The New Yorker', zhName: '纽约客', level: '高阶 / 文学', genre: '深度报道与随笔' },
    '04_atlantic': { magKey: 'atlantic', magName: 'The Atlantic', zhName: '大西洋月刊', level: '深度评论', genre: '思想与社会评论' },
    '05_wired': { magKey: 'wired', magName: 'Wired', zhName: '连线杂志', level: '科技前沿', genre: '科技与数字文化' },
  };

  const CURATED_CLASSICS = [
    // 入门 · B1（12 本）
    {
      catalogId: 'gh-little-prince',
      title: 'The Little Prince',
      zhTitle: '小王子',
      author: 'Antoine de Saint-Exupéry',
      level: '入门 · B1',
      genre: '哲理童话',
      blurb: '27 章英文全本，句式清澈优美，零压力开启英文整本精读。',
      sourceType: 'github-little-prince',
      repo: 'smallyunet/the-little-prince',
      sizeLabel: '27 章 · 开源全本',
      category: 'classic',
    },
    {
      catalogId: 'se-alice',
      title: "Alice's Adventures in Wonderland",
      zhTitle: '爱丽丝梦游仙境',
      author: 'Lewis Carroll',
      level: '入门 · B1',
      genre: '奇幻文学',
      blurb: '想象力天马行空的经典奇幻故事，对白生动、词汇复现率高。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'lewis-carroll_alices-adventures-in-wonderland_john-tenniel',
      sizeLabel: '12 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-peter-pan',
      title: 'Peter Pan',
      zhTitle: '彼得·潘',
      author: 'J. M. Barrie',
      level: '入门 · B1',
      genre: '童话冒险',
      blurb: '梦幻岛与永不长大的少年，用词轻快富有画面感。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'j-m-barrie_peter-and-wendy',
      sizeLabel: '17 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-wizard-oz',
      title: 'The Wonderful Wizard of Oz',
      zhTitle: '绿野仙踪',
      author: 'L. Frank Baum',
      level: '入门 · B1',
      genre: '奇幻冒险',
      blurb: '美式经典奇幻之旅，叙事线性明快，适合培养连续阅读语感。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'l-frank-baum_the-wonderful-wizard-of-oz',
      sizeLabel: '24 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-christmas-carol',
      title: 'A Christmas Carol',
      zhTitle: '圣诞颂歌',
      author: 'Charles Dickens',
      level: '入门 · B1',
      genre: '温情中篇',
      blurb: '狄更斯最短小精悍的代表作之一，五幕结构非常适合几天读完。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'charles-dickens_a-christmas-carol',
      sizeLabel: '5 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-anne',
      title: 'Anne of Green Gables',
      zhTitle: '绿山墙的安妮',
      author: 'L. M. Montgomery',
      level: '入门 · B1',
      genre: '成长小说',
      blurb: '明朗温暖的成长日记，富含生活化高频表达与自然描写。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'l-m-montgomery_anne-of-green-gables',
      sizeLabel: '38 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-secret-garden',
      title: 'The Secret Garden',
      zhTitle: '秘密花园',
      author: 'Frances Hodgson Burnett',
      level: '入门 · B1',
      genre: '成长经典',
      blurb: '细腻动人的自然疗愈故事，句式平实温暖，适合日常连读。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'frances-hodgson-burnett_the-secret-garden',
      sizeLabel: '27 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-tom-sawyer',
      title: 'The Adventures of Tom Sawyer',
      zhTitle: '汤姆·索亚历险记',
      author: 'Mark Twain',
      level: '入门 · B1',
      genre: '成长冒险',
      blurb: '密西西比河畔的少年冒险，节奏紧凑、口语与幽默并重。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'mark-twain_the-adventures-of-tom-sawyer',
      sizeLabel: '35 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-treasure-island',
      title: 'Treasure Island',
      zhTitle: '金银岛',
      author: 'Robert Louis Stevenson',
      level: '入门 · B1',
      genre: '航海冒险',
      blurb: '经典寻宝传奇，动词精准有力，情节推进毫不拖沓。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'robert-louis-stevenson_treasure-island',
      sizeLabel: '34 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-aesop',
      title: "Aesop's Fables",
      zhTitle: '伊索寓言',
      author: 'Aesop',
      level: '入门 · B1',
      genre: '寓言故事',
      blurb: '百余则短小寓言，每篇两三分钟读完，随时随地积累词句。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'aesop_fables_v-s-vernon-jones',
      sizeLabel: '精选全本',
      category: 'classic',
    },
    {
      catalogId: 'se-willows',
      title: 'The Wind in the Willows',
      zhTitle: '柳林风声',
      author: 'Kenneth Grahame',
      level: '入门 · B1',
      genre: '田园童话',
      blurb: '英伦田园散文诗般的笔触，词汇优美温和、意境宁静。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'kenneth-grahame_the-wind-in-the-willows',
      sizeLabel: '12 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-80-days',
      title: 'Around the World in Eighty Days',
      zhTitle: '八十天环游地球',
      author: 'Jules Verne',
      level: '入门 · B1',
      genre: '环球冒险',
      blurb: '环游世界的紧张倒计时冒险，词汇实用、节奏明快。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'jules-verne_around-the-world-in-eighty-days_george-makepeace-towle',
      sizeLabel: '37 章 · 精排全本',
      category: 'classic',
    },

    // 进阶 · B2（11 本）
    {
      catalogId: 'se-gatsby',
      title: 'The Great Gatsby',
      zhTitle: '了不起的盖茨比',
      author: 'F. Scott Fitzgerald',
      level: '进阶 · B2',
      genre: '现代经典',
      blurb: '爵士时代的璀璨与幻灭，英语文学中修辞密度极高的中篇典范。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'f-scott-fitzgerald_the-great-gatsby',
      sizeLabel: '9 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-sherlock',
      title: 'The Adventures of Sherlock Holmes',
      zhTitle: '福尔摩斯探案集',
      author: 'Arthur Conan Doyle',
      level: '进阶 · B2',
      genre: '推理短篇',
      blurb: '十二桩独立探案短篇，逻辑严密、维多利亚时期地道英语范本。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'arthur-conan-doyle_the-adventures-of-sherlock-holmes',
      sizeLabel: '12 篇 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-baskervilles',
      title: 'The Hound of the Baskervilles',
      zhTitle: '巴斯克维尔的猎犬',
      author: 'Arthur Conan Doyle',
      level: '进阶 · B2',
      genre: '悬疑推理',
      blurb: '福尔摩斯最负盛名的长篇推理，雾沼氛围描写极具代入感。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'arthur-conan-doyle_the-hound-of-the-baskervilles',
      sizeLabel: '15 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-jekyll-hyde',
      title: 'The Strange Case of Dr. Jekyll and Mr. Hyde',
      zhTitle: '化身博士',
      author: 'Robert Louis Stevenson',
      level: '进阶 · B2',
      genre: '心理悬疑',
      blurb: '探讨人性双面性的哥特名篇，篇幅精炼、悬念层层递进。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'robert-louis-stevenson_the-strange-case-of-dr-jekyll-and-mr-hyde',
      sizeLabel: '10 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-time-machine',
      title: 'The Time Machine',
      zhTitle: '时间机器',
      author: 'H. G. Wells',
      level: '进阶 · B2',
      genre: '科幻鼻祖',
      blurb: '现代科幻开山之作，思辨清晰、科技与人文词汇丰富。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'h-g-wells_the-time-machine',
      sizeLabel: '16 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-war-worlds',
      title: 'The War of the Worlds',
      zhTitle: '世界大战',
      author: 'H. G. Wells',
      level: '进阶 · B2',
      genre: '科幻经典',
      blurb: '外星入侵科幻鼻祖，纪实感强烈的英式叙事典范。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'h-g-wells_the-war-of-the-worlds',
      sizeLabel: '27 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-call-wild',
      title: 'The Call of the Wild',
      zhTitle: '野性的呼唤',
      author: 'Jack London',
      level: '进阶 · B2',
      genre: '自然冒险',
      blurb: '雪原求生史诗，节奏刚健、自然与动作词汇密集。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'jack-london_the-call-of-the-wild',
      sizeLabel: '7 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-dolls-house',
      title: "A Doll's House",
      zhTitle: '玩偶之家',
      author: 'Henrik Ibsen',
      level: '进阶 · B2',
      genre: '经典戏剧',
      blurb: '纯对话驱动的三幕剧，极适合积累高频口语交锋表达。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'henrik-ibsen_a-dolls-house_r-farquharson-sharp',
      sizeLabel: '3 幕 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-dorian-gray',
      title: 'The Picture of Dorian Gray',
      zhTitle: '道林·格雷的画像',
      author: 'Oscar Wilde',
      level: '进阶 · B2',
      genre: '唯美哲理',
      blurb: '王尔德唯一长篇小说，机智警句俯拾皆是。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'oscar-wilde_the-picture-of-dorian-gray',
      sizeLabel: '20 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-little-women',
      title: 'Little Women',
      zhTitle: '小妇人',
      author: 'Louisa May Alcott',
      level: '进阶 · B2',
      genre: '家庭成长',
      blurb: '马奇家四姐妹的成长与选择，美式家庭对白与情感描写极丰富。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'louisa-may-alcott_little-women',
      sizeLabel: '47 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-dracula',
      title: 'Dracula',
      zhTitle: '德古拉',
      author: 'Bram Stoker',
      level: '进阶 · B2',
      genre: '哥特悬疑',
      blurb: '书信与日记体裁写就的经典吸血鬼传奇，悬疑感拉满。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'bram-stoker_dracula',
      sizeLabel: '27 章 · 精排全本',
      category: 'classic',
    },

    // 高阶 · C1（13 本）
    {
      catalogId: 'se-pride',
      title: 'Pride and Prejudice',
      zhTitle: '傲慢与偏见',
      author: 'Jane Austen',
      level: '高阶 · C1',
      genre: '英国文学',
      blurb: '简·奥斯汀巅峰之作，反讽机锋与复杂长句的绝佳练兵场。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'jane-austen_pride-and-prejudice',
      sizeLabel: '61 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-jane-eyre',
      title: 'Jane Eyre',
      zhTitle: '简·爱',
      author: 'Charlotte Brontë',
      level: '高阶 · C1',
      genre: '英国文学',
      blurb: '热情而独立的自传体叙事，情感张力与书面修辞俱佳。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'charlotte-bronte_jane-eyre',
      sizeLabel: '38 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-wuthering',
      title: 'Wuthering Heights',
      zhTitle: '呼啸山庄',
      author: 'Emily Brontë',
      level: '高阶 · C1',
      genre: '哥特文学',
      blurb: '约克郡荒原上的爱恨悲歌，嵌套叙事极具文学深度。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'emily-bronte_wuthering-heights',
      sizeLabel: '34 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-emma',
      title: 'Emma',
      zhTitle: '爱玛',
      author: 'Jane Austen',
      level: '高阶 · C1',
      genre: '世情喜剧',
      blurb: '自由间接引语的教科书级运用，适合精读人物微妙心理。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'jane-austen_emma',
      sizeLabel: '55 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-frankenstein',
      title: 'Frankenstein',
      zhTitle: '弗兰肯斯坦',
      author: 'Mary Shelley',
      level: '高阶 · C1',
      genre: '科幻经典',
      blurb: '浪漫主义时代对科学伦理的深刻叩问，句法庄重雄浑。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'mary-shelley_frankenstein',
      sizeLabel: '24 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-two-cities',
      title: 'A Tale of Two Cities',
      zhTitle: '双城记',
      author: 'Charles Dickens',
      level: '高阶 · C1',
      genre: '历史小说',
      blurb: '“这是最好的时代，也是最坏的时代”，气势磅礴的历史画卷。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'charles-dickens_a-tale-of-two-cities',
      sizeLabel: '45 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-great-exp',
      title: 'Great Expectations',
      zhTitle: '远大前程',
      author: 'Charles Dickens',
      level: '高阶 · C1',
      genre: '成长名著',
      blurb: '狄更斯最成熟的心理成长小说，人物群像鲜活立体。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'charles-dickens_great-expectations',
      sizeLabel: '59 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-conrad',
      title: 'Heart of Darkness & Short Fiction',
      zhTitle: '黑暗之心与短篇集',
      author: 'Joseph Conrad',
      level: '高阶 · C1',
      genre: '现代主义',
      blurb: '康拉德以非母语写就的英语修辞高峰，收录《黑暗之心》等名篇。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'joseph-conrad_short-fiction',
      sizeLabel: '精选全本',
      category: 'classic',
    },
    {
      catalogId: 'se-monte-cristo',
      title: 'The Count of Monte Cristo',
      zhTitle: '基督山伯爵',
      author: 'Alexandre Dumas',
      level: '高阶 · C1',
      genre: '复仇史诗',
      blurb: '酣畅淋漓的经典长篇冒险与复仇传奇，耐读性极高。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'alexandre-dumas_the-count-of-monte-cristo_chapman-and-hall',
      sizeLabel: '117 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-prince',
      title: 'The Prince',
      zhTitle: '君主论',
      author: 'Niccolò Machiavelli',
      level: '高阶 · C1',
      genre: '政治哲学',
      blurb: '西方政治思想奠基之作，论证紧凑，议论文写作绝佳范本。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'niccolo-machiavelli_the-prince_w-k-marriott',
      sizeLabel: '26 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-moby-dick',
      title: 'Moby-Dick',
      zhTitle: '白鲸',
      author: 'Herman Melville',
      level: '高阶 · C1',
      genre: '美国史诗',
      blurb: '十九世纪美国文学巅峰，兼具航海百科与形而上哲思。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'herman-melville_moby-dick',
      sizeLabel: '135 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-walden',
      title: 'Walden',
      zhTitle: '瓦尔登湖',
      author: 'Henry David Thoreau',
      level: '高阶 · C1',
      genre: '自然随笔',
      blurb: '超验主义散文典范，适合静心细品长难句与哲理格言。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'henry-david-thoreau_walden',
      sizeLabel: '18 章 · 精排全本',
      category: 'classic',
    },
    {
      catalogId: 'se-meditations',
      title: 'Meditations',
      zhTitle: '沉思录',
      author: 'Marcus Aurelius',
      level: '高阶 · C1',
      genre: '斯多葛哲学',
      blurb: '罗马帝王写给自己的哲思笔记，精炼通透、逐条易读。',
      sourceType: 'standard-ebooks-gh',
      seRepo: 'marcus-aurelius_meditations_george-long',
      sizeLabel: '12 卷 · 精排全本',
      category: 'classic',
    },
  ];

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n > 0 ? `${n} B` : '';
  }

  function githubRawUrls(ownerRepo, branch, filePath) {
    const cleanRepo = String(ownerRepo || '').replace(/^\/+|\/+$/g, '');
    const cleanPath = String(filePath || '').replace(/^\/+/, '');
    const rawUrl = `https://raw.githubusercontent.com/${cleanRepo}/${branch}/${cleanPath}`;
    return [
      `https://gh-proxy.com/${rawUrl}`,
      `https://ghfast.top/${rawUrl}`,
      rawUrl,
    ];
  }

  async function proxyFetch(url, { accept = '*/*', signal } = {}) {
    const native = window.AndroidApp;
    if (native?.sessionToken) {
      const res = await fetch('/proxy-book', {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'X-SparkRead-Session': native.sessionToken(),
        },
        body: JSON.stringify({ url, accept }),
      });
      if (!res.ok) {
        let msg = `请求失败 (${res.status})`;
        try {
          const data = await res.json();
          if (data?.error) msg = data.error;
        } catch (e) {}
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      return res;
    }

    const res = await fetch(url, {
      signal,
      headers: accept ? { Accept: accept } : undefined,
    });
    if (!res.ok) {
      const err = new Error(`请求失败 (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return res;
  }

  async function proxyFetchText(url, opts = {}) {
    const res = await proxyFetch(url, opts);
    return res.text();
  }

  async function fetchTextWithFallback(urls, { accept = 'text/plain', signal } = {}) {
    let lastErr = null;
    for (const url of urls) {
      if (!url) continue;
      try {
        return await proxyFetchText(url, { accept, signal });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('获取文件失败');
  }

  async function proxyFetchJson(url, opts = {}) {
    const text = await proxyFetchText(url, opts);
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error('接口返回了无效的 JSON 数据');
    }
  }

  async function proxyFetchArrayBuffer(url, { accept = '*/*', onProgress, signal } = {}) {
    const res = await proxyFetch(url, { accept, signal });
    const total = Number(res.headers.get('Content-Length') || 0);
    if (!res.body?.getReader) {
      const buf = await res.arrayBuffer();
      onProgress?.({ loaded: buf.byteLength, total: buf.byteLength, percent: 100 });
      return buf;
    }

    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        chunks.push(value);
        loaded += value.byteLength;
        const percent = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : null;
        onProgress?.({ loaded, total, percent });
      }
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    onProgress?.({ loaded, total: loaded, percent: 100 });
    return merged.buffer;
  }

  function parseMagazineTree(tree) {
    const items = [];
    for (const node of Array.isArray(tree) ? tree : []) {
      if (node?.type !== 'blob' || !String(node.path || '').toLowerCase().endsWith('.epub')) continue;
      const parts = node.path.split('/');
      const series = MAG_SERIES[parts[0]];
      if (!series) continue;
      const match = node.path.match(/(\d{4})[._-](\d{2})[._-](\d{2})/);
      const dateStr = match ? `${match[1]}-${match[2]}-${match[3]}` : parts[1] || '';
      const dateNum = match ? Number(`${match[1]}${match[2]}${match[3]}`) : 0;
      const size = Number(node.size || 0);
      items.push({
        catalogId: 'aee:' + node.path,
        title: dateStr ? `${series.magName} · ${dateStr}` : series.magName,
        zhTitle: dateStr ? `${series.zhName} ${dateStr} 期` : series.zhName,
        author: series.magName,
        magKey: series.magKey,
        level: series.level,
        genre: series.genre,
        blurb: '开源仓库 hehonghui/awesome-english-ebooks 同步，完整原版刊物排版，点击单词即查即收。',
        path: node.path,
        sha: node.sha,
        size,
        sizeLabel: `${formatBytes(size)} · EPUB`,
        dateStr,
        dateNum,
        sourceType: 'github-epub',
        category: 'magazine',
      });
    }
    items.sort((a, b) => (b.dateNum - a.dateNum) || a.path.localeCompare(b.path));
    return items;
  }

  function readCachedMagazines() {
    try {
      const raw = localStorage.getItem(MAG_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed?.items) || !parsed.items.length) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  async function fetchMagazineCatalog({ force = false } = {}) {
    const cached = !force ? readCachedMagazines() : null;
    if (cached && (Date.now() - Number(cached.fetchedAt || 0)) < MAG_CACHE_TTL_MS) {
      return { items: cached.items, fetchedAt: cached.fetchedAt, fromCache: true };
    }
    try {
      const data = await proxyFetchJson(
        'https://api.github.com/repos/hehonghui/awesome-english-ebooks/git/trees/master?recursive=1',
        { accept: 'application/vnd.github+json' }
      );
      const items = parseMagazineTree(data?.tree);
      if (!items.length) throw new Error('未能解析到外刊 EPUB 列表');
      const fetchedAt = Date.now();
      try {
        localStorage.setItem(MAG_CACHE_KEY, JSON.stringify({ fetchedAt, items }));
      } catch (e) {}
      return { items, fetchedAt, fromCache: false };
    } catch (err) {
      if (cached) {
        return { items: cached.items, fetchedAt: cached.fetchedAt, fromCache: true, staleError: err.message };
      }
      throw err;
    }
  }

  async function searchStandardEbooks(query) {
    const clean = String(query || '').trim();
    if (!clean) return [];
    const html = await proxyFetchText(
      `https://standardebooks.org/ebooks?query=${encodeURIComponent(clean)}`,
      { accept: 'text/html' }
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const nodes = [...doc.querySelectorAll('li[typeof="schema:Book"], article[typeof="schema:Book"]')];
    const seen = new Set();
    const results = [];

    for (const node of nodes) {
      let bookPath = node.getAttribute('about') || '';
      if (!bookPath) {
        const link = node.querySelector('a[href^="/ebooks/"]');
        bookPath = link ? link.getAttribute('href') || '' : '';
      }
      bookPath = bookPath.split('#')[0].split('?')[0];
      if (!bookPath || !bookPath.startsWith('/ebooks/') || seen.has(bookPath)) continue;
      seen.add(bookPath);

      const nameEl = node.querySelector('[property="schema:name"]');
      const title = (nameEl?.textContent || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;

      const authorEls = [...node.querySelectorAll('p.author a, p.author, [property="schema:author"] [property="schema:name"], [property="schema:author"]')];
      let author = '';
      for (const el of authorEls) {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && t !== title) { author = t; break; }
      }

      const seRepo = bookPath.replace(/^\/ebooks\//, '').replace(/\//g, '_');
      results.push({
        catalogId: 'se:' + bookPath,
        title,
        zhTitle: '',
        author: author || 'Public Domain',
        level: '精排公版',
        genre: 'Standard Ebooks',
        blurb: 'Standard Ebooks 社区精排公版名著，无 DRM 英文原版章节直下。',
        bookPath,
        seRepo,
        sizeLabel: '精排全本',
        sourceType: 'standard-ebooks',
        category: 'classic',
      });
      if (results.length >= 24) break;
    }
    return results;
  }

  function cleanMarkdownToChapter(mdText, fallbackIndex) {
    const stripped = String(mdText || '')
      .replace(/<details[\s\S]*?<\/details>/gi, '')
      .replace(/^\s*#{1,6}\s*Appendix\s*$/gim, '');
    const lines = stripped.replace(/\r\n?/g, '\n').split('\n');
    let title = `Chapter ${fallbackIndex}`;
    let foundHeading = false;
    const paras = [];
    let buf = [];

    const flush = () => {
      if (!buf.length) return;
      const joined = buf.join(' ').replace(/\s+/g, ' ').trim();
      if (joined) paras.push(joined);
      buf = [];
    };

    for (const raw of lines) {
      let line = raw.trim();
      if (!line) {
        flush();
        continue;
      }
      if (/^!\[.*\]\(.*\)$/.test(line)) continue;
      if (!foundHeading && /^#{1,3}\s+/.test(line)) {
        const h = line.replace(/^#{1,3}\s+/, '').replace(/[*_`]/g, '').trim();
        if (h) {
          title = h;
          foundHeading = true;
          continue;
        }
      }
      line = line
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/^>\s*/, '')
        .replace(/[*_`~]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (line) buf.push(line);
    }
    flush();

    if (!paras.length) return null;
    return { title, paragraphs: paras };
  }

  async function downloadLittlePrince(item, { onProgress, signal } = {}) {
    const repo = item.repo || 'smallyunet/the-little-prince';
    const totalChapters = 27;
    const indices = Array.from({ length: totalChapters }, (_, i) => i + 1);
    const chapters = new Array(totalChapters);
    let completed = 0;
    const batchSize = 6;

    onProgress?.({ stage: 'download', percent: 4, label: '正在获取《小王子》章节 (0/27)…' });
    for (let i = 0; i < indices.length; i += batchSize) {
      const slice = indices.slice(i, i + batchSize);
      await Promise.all(slice.map(async (num) => {
        const fileName = String(num).padStart(2, '0') + '.md';
        const urls = githubRawUrls(repo, 'master', `chapter/${fileName}`);
        const md = await fetchTextWithFallback(urls, { accept: 'text/plain', signal });
        chapters[num - 1] = cleanMarkdownToChapter(md, num);
        completed += 1;
        const pct = Math.min(96, Math.round((completed / totalChapters) * 92) + 4);
        onProgress?.({
          stage: 'download',
          percent: pct,
          label: `正在获取章节 (${completed}/${totalChapters})…`,
        });
      }));
    }

    onProgress?.({ stage: 'parse', percent: 98, label: '正在编排全书…' });
    return window.BookEngine.buildStructuredBook({
      title: item.title,
      author: item.author,
      format: '名著',
      chapters: chapters.filter(Boolean),
      catalogId: item.catalogId,
      category: 'classic',
      subtitle: item.zhTitle || '小王子',
    });
  }

  async function downloadWithFallbackUrls(urls, accept, onProgress, signal) {
    let lastErr = null;
    for (const target of urls) {
      if (!target || !target.url) continue;
      try {
        return await proxyFetchArrayBuffer(target.url, {
          accept: target.accept || accept,
          signal,
          onProgress: (info) => {
            const pct = info.percent != null ? info.percent : null;
            const label = pct != null
              ? `下载中 ${pct}%${info.total ? ` (${formatBytes(info.loaded)} / ${formatBytes(info.total)})` : ''}`
              : `已下载 ${formatBytes(info.loaded)}…`;
            onProgress?.({ stage: 'download', percent: pct, label });
          },
        });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('下载失败，请稍后重试');
  }

  async function resolveStandardEbookUrl(bookPath, signal) {
    const html = await proxyFetchText(`https://standardebooks.org${bookPath}`, { accept: 'text/html', signal });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const links = [...doc.querySelectorAll('a[href*=".epub"]')];
    let picked = '';
    for (const a of links) {
      const href = String(a.getAttribute('href') || '');
      if (!href || /\.kepub\.epub/i.test(href) || /_advanced\.epub/i.test(href)) continue;
      if (/\/downloads\/.*\.epub/i.test(href)) {
        picked = href;
        break;
      }
    }
    if (!picked) throw new Error('未能找到该书的 EPUB 下载链接');
    const abs = new URL(picked, 'https://standardebooks.org');
    if (!abs.searchParams.has('source')) abs.searchParams.set('source', 'download');
    return abs.toString();
  }

  function extractSpineHrefs(opfXml) {
    const opfDoc = new DOMParser().parseFromString(opfXml, 'application/xml');
    const manifest = new Map();
    const itemNodes = opfDoc.getElementsByTagNameNS('*', 'item');
    for (let i = 0; i < itemNodes.length; i += 1) {
      const node = itemNodes[i];
      const id = node.getAttribute('id');
      const href = node.getAttribute('href');
      const mediaType = (node.getAttribute('media-type') || '').toLowerCase();
      if (id && href) manifest.set(id, { href: href.replace(/^\.?\//, ''), mediaType });
    }

    const allHrefs = [];
    const itemrefNodes = opfDoc.getElementsByTagNameNS('*', 'itemref');
    for (let i = 0; i < itemrefNodes.length; i += 1) {
      const idref = itemrefNodes[i].getAttribute('idref');
      const item = idref ? manifest.get(idref) : null;
      if (!item) continue;
      if (!item.mediaType.includes('html') && !/\.x?html?$/i.test(item.href)) continue;
      allHrefs.push(item.href);
    }

    const bodyHrefs = allHrefs.filter((href) => {
      const base = href.split('/').pop() || '';
      return !/^(titlepage|imprint|colophon|uncopyright|halftitlepage|loi|toc)\.xhtml$/i.test(base);
    });
    if (bodyHrefs.length) return bodyHrefs;
    return allHrefs.filter((href) => {
      const base = href.split('/').pop() || '';
      return !/^(titlepage|imprint|colophon|uncopyright)\.xhtml$/i.test(base);
    });
  }

  async function downloadStandardEbookFromGitHub(item, { onProgress, signal } = {}) {
    const seRepo = item.seRepo || String(item.bookPath || '').replace(/^\/ebooks\//, '').replace(/\//g, '_');
    if (!seRepo) throw new Error('缺少 Standard Ebooks 仓库标识');

    onProgress?.({ stage: 'fetch', percent: 5, label: '正在读取书籍目录…' });
    let branch = 'master';
    let opfXml = '';
    try {
      opfXml = await fetchTextWithFallback(
        githubRawUrls(`standardebooks/${seRepo}`, 'master', 'src/epub/content.opf'),
        { accept: 'text/plain', signal }
      );
    } catch (errMaster) {
      try {
        branch = 'main';
        opfXml = await fetchTextWithFallback(
          githubRawUrls(`standardebooks/${seRepo}`, 'main', 'src/epub/content.opf'),
          { accept: 'text/plain', signal }
        );
      } catch (errMain) {
        if (item.sourceType === 'standard-ebooks' && item.bookPath) {
          const epubUrl = await resolveStandardEbookUrl(item.bookPath, signal);
          const buf = await downloadWithFallbackUrls(
            [{ url: epubUrl, accept: 'application/epub+zip' }],
            'application/epub+zip',
            onProgress,
            signal
          );
          onProgress?.({ stage: 'parse', percent: 99, label: '正在解析精排章节…' });
          return window.BookEngine.parseEpubBook(buf, `${item.title}.epub`, {
            title: item.title,
            author: item.author,
            format: '名著',
            catalogId: item.catalogId,
            category: 'classic',
            subtitle: item.zhTitle || '',
          });
        }
        throw errMaster;
      }
    }

    const hrefs = extractSpineHrefs(opfXml);
    if (!hrefs.length) throw new Error('未能解析到书籍正文章节');

    const chapters = new Array(hrefs.length);
    let completed = 0;
    const batchSize = 6;
    for (let i = 0; i < hrefs.length; i += batchSize) {
      const slice = hrefs.slice(i, i + batchSize);
      await Promise.all(slice.map(async (href, offset) => {
        const idx = i + offset;
        const xhtml = await fetchTextWithFallback(
          githubRawUrls(`standardebooks/${seRepo}`, branch, `src/epub/${href}`),
          { accept: 'text/plain', signal }
        );
        chapters[idx] = window.BookEngine.extractHtmlChapter(xhtml, idx + 1);
        completed += 1;
        const pct = Math.min(96, Math.round((completed / hrefs.length) * 90) + 6);
        onProgress?.({
          stage: 'download',
          percent: pct,
          label: `正在下载章节 (${completed}/${hrefs.length})…`,
        });
      }));
    }

    onProgress?.({ stage: 'parse', percent: 99, label: '正在编排全书…' });
    return window.BookEngine.buildStructuredBook({
      title: item.title,
      author: item.author,
      format: '名著',
      chapters: chapters.filter(Boolean),
      catalogId: item.catalogId,
      category: 'classic',
      subtitle: item.zhTitle || '',
    });
  }

  async function downloadCatalogBook(item, { onProgress, signal } = {}) {
    if (!item) throw new Error('无效的书籍条目');
    if (!window.BookEngine || !window.SparkReadBookDB) {
      throw new Error('本地书架引擎尚未就绪');
    }

    let book = null;
    if (item.sourceType === 'github-little-prince') {
      book = await downloadLittlePrince(item, { onProgress, signal });
    } else if (item.sourceType === 'standard-ebooks-gh' || item.sourceType === 'standard-ebooks') {
      book = await downloadStandardEbookFromGitHub(item, { onProgress, signal });
    } else if (item.sourceType === 'github-epub') {
      const targets = [];
      if (item.path) {
        const rawUrl = `https://raw.githubusercontent.com/hehonghui/awesome-english-ebooks/master/${item.path}`;
        targets.push({ url: `https://gh-proxy.com/${rawUrl}`, accept: '*/*' });
        targets.push({ url: `https://ghfast.top/${rawUrl}`, accept: '*/*' });
      }
      if (item.sha) {
        targets.push({
          url: `https://api.github.com/repos/hehonghui/awesome-english-ebooks/git/blobs/${item.sha}`,
          accept: 'application/vnd.github.raw',
        });
      }
      if (item.path) {
        targets.push({
          url: `https://raw.githubusercontent.com/hehonghui/awesome-english-ebooks/master/${item.path}`,
          accept: '*/*',
        });
      }
      const buf = await downloadWithFallbackUrls(targets, '*/*', onProgress, signal);
      onProgress?.({ stage: 'parse', percent: 99, label: '正在解析外刊排版…' });
      book = await window.BookEngine.parseEpubBook(buf, `${item.title}.epub`, {
        title: item.title,
        author: item.author,
        format: '外刊',
        catalogId: item.catalogId,
        category: 'magazine',
        subtitle: item.zhTitle || '',
      });
    } else {
      throw new Error('暂不支持的开源书源类型');
    }

    const meta = await window.SparkReadBookDB.putBook(book);
    return { book, meta };
  }

  window.BookCatalog = {
    CURATED_CLASSICS,
    MAG_SERIES,
    fetchMagazineCatalog,
    searchStandardEbooks,
    downloadCatalogBook,
  };
})();
