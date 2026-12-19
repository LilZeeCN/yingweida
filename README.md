<div align="center">

<img src="docs/media/icon.png" width="96" alt="英味达图标" />

# 英味达 · YingWeiDa

**拿笔读英语的「纸墨书房」**

为安卓平板和手写笔打造的英语真题精读 / 精听应用。

[![License](https://img.shields.io/badge/License-AGPL--3.0--or--later-19604e?labelColor=F7F6F0)](LICENSE)
[![Release](https://img.shields.io/github/v/release/LilZeeCN/yingweida?labelColor=F7F6F0&color=195948&display_name=tag&sort=semver)](../../releases/latest)
[![CI](https://github.com/LilZeeCN/yingweida/actions/workflows/ci.yml/badge.svg?branch=main?branch=main)](actions/workflows/ci.yml)
![Android 8.0+](https://img.shields.io/badge/Android-8.0%2B-206c56?labelColor=F7F6F0)

[下载 APK](../../releases/latest) · [English](README.en.md) · [参与贡献](CONTRIBUTING.md) · [隐私说明](PRIVACY.md)

</div>

<p align="center"><a href="../../releases/latest"><img src="docs/media/hero.jpg" width="100%" alt="英味达真题库首页：河畔、最近练习与试卷卷柜" /></a></p>

<p align="center"><sub>真题库首页。最近在练的试卷停在河畔，18 套真题收在下方卷柜；所有导航收在左上角一枚印章里。</sub></p>

做英语阅读和精听的软件很多，大多数打开像驾驶舱：顶上一排状态栏，底下一排 Tab，正文周围还围着一圈笔刷、颜色、字号、翻译开关。人还没开始读第一句话，注意力已经被按钮切碎了。

英味达想做另一件事：把屏幕还给纸面。用 Android 平板和手写笔读真题、读原著、读自己的 PDF——**开源，自带 API Key，数据留在本机**。

## 界面

### 液态玻璃的书房索引

<p align="center"><img src="docs/media/sidebar.jpg" width="100%" alt="液态玻璃的书房索引浮在首页之上" /></p>

书房索引是一整块会折射纸面的液态玻璃，浮在内容之上。真题库、书架、生词本、错题本、题库市场、AI 伙伴、成长计划、设置，全收在里面。正文周围一个常驻按钮都不留。

### 生词本 · 刷词与四线格默写

<p align="center">
  <img src="docs/media/vocab.jpg" width="48%" alt="生词本刷词卡片" />
  <img src="docs/media/spelling.jpg" width="48%" alt="生词本看义默写与手写四线格" />
</p>

阅读时轻点收藏的词自动进入「拾词手札」，按遗忘曲线排复习。左边是刷词卡：音标、词源拆解、双语例句；切到「拼写」，右边就是四线格，拿笔默写。

### AI 伙伴

<p align="center"><img src="docs/media/ai.jpg" width="100%" alt="AI 成长伙伴" /></p>

AI 伙伴能定位你正在读的原文和刚才的作答，也能按场景挂载共读、循证、成长计划等技能。它连接的是你在设置里填的接口，不经过任何第三方服务器。

### 手写批注与轻点查词

<p align="center">
  <img src="docs/media/reading-ink.jpg" width="48%" alt="真题阅读页上的手写笔迹" />
  <img src="docs/media/word-lookup.jpg" width="48%" alt="轻点单词弹出的查词卡片" />
</p>

轻点单词先查离线词库；手写笔横划给句子划重点线，竖划翻节，长按后拖动选句翻译，按住等圆环走满就变成橡皮。正文上每一笔都是真实的墨迹。

### 逐句精听与书架

<p align="center">
  <img src="docs/media/listening.jpg" width="48%" alt="精听与逐句同步的听力稿" />
  <img src="docs/media/reader.jpg" width="48%" alt="书架里的英文原著阅读" />
</p>

精听可以逐句播、逐句看听力稿；书架里的 EPUB / PDF / TXT / Markdown 分章阅读，批注锚定在原文上。

### 导入自己的 PDF 试卷，与自带 API Key

<p align="center">
  <img src="docs/media/import-paper.jpg" width="48%" alt="导入自己的 PDF 试卷后自动排成左文右题" />
  <img src="docs/media/byok.jpg" width="48%" alt="设置中的 AI 接口卡片" />
</p>

文字版 PDF 在本机拆成左文右题，扫描页走本机 OCR，不联网也不调 AI。AI 功能不需要注册：在「设置 › AI 接口」选供应商、填自己的 Key 就能用，兼容 OpenAI Chat Completions 的任何服务都行。

<p align="center"><img src="docs/media/dark.jpg" width="100%" alt="深墨主题" /></p>

<p align="center"><sub>深墨主题</sub></p>

## 手写笔怎么用

整个阅读界面没有一个常驻的工具条，动作只有这几条，在应用里点右上角的「?」也能看到：

- **轻点单词**：查词。离线词库先答，词根、例句和原句都在同一张卡上。
- **手写笔横划**：给句子划一道重点线；竖划翻到下一节。
- **长按后拖动**：圆环未满时松手是选句翻译；按住等圆环走满，切到橡皮，划到哪擦到哪。
- **双指**：缩放与平移画布，点上方比例可复位。

笔迹引擎是项目里最大的一个文件（[`ink-engine.jsx`](android-app/web-src/ink-engine.jsx)）：合并指针采样、按帧批量绘制、橡皮光标走命令式更新，目标是让笔尖跟手。

## 功能

- **真题库**：听力精听与阅读精读。内置 2023.12–2026.06 的六级真题（18 套阅读、12 套听力）；四级、考研、专四专八、雅思、托福、高考可从在线题源拉取。
- **导入试卷**：文字版 PDF 在本机解析，自动拆成左文右题；扫描页用本机 OCR。也支持 JSON 和自定义清单（Manifest v1）。
- **查词与生词本**：离线词库 5,248 词、664 个词根和 151 个词缀。阅读时轻点收藏的词自动进入「拾词手札」，按遗忘曲线复习；可以看义默写，直接在四线格里手写。
- **考纲词书**：四级、六级、考研、托福、高中五本，共 27,688 词，来自开源词表，免导入直接刷。
- **书架**：导入 EPUB / PDF / TXT / Markdown 分章阅读，批注锚定在原文，清洗书页也不会漂移；可搜索公版名著。
- **错题本、成长计划、AI 伙伴**：记录每道题的对错与错因；AI 陪读能定位到你正在看的原文和作答。

## 安装

到 [Releases](../../releases/latest) 下载 `YingWeiDa-OSS-v*.apk` 直接安装。需要 Android 8.0 及以上；平板横屏体验最好，手机也能用。

官方 APK 用作者的密钥签名。自己从源码构建的版本签名不同，不能覆盖安装到官方版上。想两者并存，构建时指定一个不同的包名后缀：

```sh
OSS_PKG_SUFFIX=dev bash android-app/build.sh --oss   # 包名变成 dev.lilzee.cet6listening.dev
```

## 自带 API Key

英味达不附带 AI 额度，也不需要注册账号。AI 功能（查词补全、选句翻译、AI 伙伴、生词成文等）连接的是**你自己配置的接口**：

1. 打开「设置 › AI 接口」。
2. 选一个供应商预设（DeepSeek、Kimi、智谱、OpenRouter、OpenAI 等），或选「自定义 API」。
3. 填 API Key，点「测试连接」。

接口需要兼容 OpenAI Chat Completions。不配置 Key 也能用：真题、手写、查词、生词本、书架、PDF 导入都不依赖 AI。

Key 用 Android Keystore 加密后只保存在本机，并且和你填写的接口地址绑定；网页层读不到明文，它只会被发往你配置的那个地址。

## 隐私与联网

开源版**不连接作者的服务器**，没有统计、广告或崩溃上报 SDK。应用内的网页脚本被限制为只能请求本机回环地址，所有对外请求都经过原生层发出。

会联网的只有这些，且都由你的操作触发：

- 你配置的 AI 接口；
- 点发音时的在线语音（有道 / 百度），或系统自带的 TTS；
- 打开在线题源、在线书库时访问 GitHub、jsDelivr 及其镜像、Standard Ebooks。

练习记录、笔迹、生词、书籍都存在应用自己的目录里，不参与系统备份。详见 [PRIVACY.md](PRIVACY.md)。

## 从源码构建

没有 Gradle，没有第三方 Android 库。Java 壳只有六个文件，界面是 React（JSX），由 esbuild 直接编译，再由 `aapt2` / `d8` / `apksigner` 打包。

需要 JDK 17、Android SDK 35 和 Build Tools 35.0.0。脚本从 `ANDROID_SDK_ROOT` 或 `ANDROID_HOME` 读取 SDK 路径。

```sh
npm ci --prefix android-app/tools
npm test --prefix android-app/tools      # 回归测试
bash android-app/build.sh --oss          # 产物：android-app/dist/YingWeiDa-OSS-v<版本>.apk
```

首次构建会自动生成一个本地调试证书。要用自己的证书，设置 `SPARKREAD_KEYSTORE`、`SPARKREAD_STORE_PASS`、`SPARKREAD_KEY_PASS`、`SPARKREAD_KEY_ALIAS`。

## 项目结构

```
android-app/
├── src/dev/lilzee/cet6listening/   Java 壳：WebView、本机回环服务、密钥封存
├── web-src/                        React 界面与引擎（手写、精听、阅读、生词本、导入……）
├── assets/www/                     打进 APK 的网页资源、词库与题库
├── tools/                          esbuild 打包脚本与回归测试
├── build.sh                        四种构建：--oss / --beta / --qa / --personal
└── README.md                       题源与内容边界说明
docs/media/                         本页的截图
```

## 内容与版权

代码以 AGPL-3.0-or-later 许可，第三方库与数据的许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

需要单独说明的是**题库内容**：代码许可不覆盖内置的真题与音频。真题的版权归各自的考试主办机构，本项目收录的是公开流传的学习资料整理，仅用于个人学习。如果你是权利人并希望删除相关内容，请[开一个 Issue](../../issues/new)，我们确认后会尽快处理。

不想用内置题库也没关系：导入你自己的 PDF，或只保留代码许可覆盖的部分自行构建。

## 参与贡献

欢迎修 Bug、补题源适配、改手写体验。手写相关的问题请附上设备型号、刷新率和一段录屏，这类问题很难只靠描述复现。流程见 [CONTRIBUTING.md](CONTRIBUTING.md)，安全问题请走 [SECURITY.md](SECURITY.md) 里的私密渠道。

## 许可证

[AGPL-3.0-or-later](LICENSE) © 2026 lilzee

「英味达」的名称和图标不在此许可范围内：欢迎复用、修改、分发代码，但请给你的衍生版本换个名字和图标。
