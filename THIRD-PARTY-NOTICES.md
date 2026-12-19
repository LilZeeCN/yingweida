# 第三方组件与数据声明

本文件列出随英味达分发的第三方代码、数据和内容，以及它们各自的许可。代码本身的许可见 [LICENSE](LICENSE)（AGPL-3.0-or-later）。

标注为「待确认」来源的条目，是维护者还需要补充说明的项；在补充之前，不应把它们当作已经澄清。

## 随 APK 分发的代码

| 组件 | 版本 | 许可 | 位置 |
| --- | --- | --- | --- |
| React | 18.3.1 | MIT | `android-app/assets/www/vendor/react.production.min.js` |
| React DOM | 18.3.1 | MIT | `android-app/assets/www/vendor/react-dom.production.min.js` |
| PDF.js（Mozilla） | 3.11.174 | Apache-2.0 | `android-app/assets/www/vendor/pdfjs/`，完整许可见同目录 `LICENSE` |
| tesseract.js | 5.1.1 | Apache-2.0 | `android-app/assets/www/vendor/tesseract/`，许可见同目录 `LICENSE.md` |
| tesseract.js-core | 5.x | Apache-2.0 | 同上目录的 `tesseract-core-*.wasm.js`，许可见 `LICENSE-core` |
| Tesseract 语言模型 `eng`、`chi_sim` | tessdata_fast | Apache-2.0 | `android-app/assets/www/vendor/tesseract/tessdata/`。2026-12-18 与 [tesseract-ocr/tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) 逐文件比对 SHA-1，完全一致 |
| react-markdown | 10.1.0 | MIT | 构建时打包进 `js/coach-markdown.js` |
| remark-gfm | 4.0.1 | MIT | 同上 |
| remark-breaks | 4.0.0 | MIT | 同上 |
| remark-cjk-friendly | 2.3.4 | MIT | 同上 |
| 以上四个包的传递依赖：micromark、mdast-util、unified、vfile 等系列 | 随 package-lock | MIT | 同上 |
| @ungap/structured-clone | 随 package-lock | ISC | 同上 |

`js/coach-markdown.js` 是压缩后的产物，文件内只保留了 mdast-util-to-markdown-cjk-friendly 的一条版权声明；其余各包的 MIT / ISC 许可要求以本文件的署名为准。

Java 层没有任何第三方依赖：`android-app/src/` 只用 `android.*`、`java.*`、`javax.crypto.*` 和 `org.json.*`。

## 仅在构建时使用（不进入 APK）

| 组件 | 版本 | 许可 | 用途 |
| --- | --- | --- | --- |
| esbuild | 0.28.2 | MIT | 把 JSX 编译成 ES2020 |
| pdfjs-dist | 3.11.174 | Apache-2.0 | 只用于 `tools/benchmark-pdf-import.mjs` 基准脚本 |

## 词书与词根

| 数据 | 来源 | 许可 | 规模 |
| --- | --- | --- | --- |
| 考纲词书 `wordbooks/` | [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary) | BSD-3-Clause | 四级 4,544、六级 3,991、考研 5,044、托福 10,366、高中 3,743，共 27,688 词 |
| 词根词缀 `etymology-roots.json` | 本项目整理 | 随代码以 AGPL-3.0-or-later 许可 | 664 个词根、76 个前缀、75 个后缀 |
| 离线词典 `dict-core.json` | 待确认 | 待确认 | 5,248 词条 |

## 题库内容

**代码许可不覆盖题库内容。** 真题的版权归各自的考试主办机构所有。本项目收录的是公开流传的学习资料整理，仅用于个人学习；权利人如需删除，请[开 Issue](../../issues/new) 联系。

| 内容 | 来源 | 说明 |
| --- | --- | --- |
| 内置六级阅读真题（18 套）与听力真题（12 套、84 段音频） | 公开流传的历年真题整理 | 由已有精听数据与 PDF 转录数据整理而成；版权归全国大学英语四、六级考试委员会 |
| 专四专八、雅思、托福、高考题包 `market-packs/` | 各公开题库仓库整理，详见应用内「题库市场」标注 | 版权归各主办机构；其中高考题目部分来自 [OpenLMLab/GAOKAO-Bench](https://github.com/OpenLMLab/GAOKAO-Bench)（Apache-2.0） |

应用运行时按需从以下第三方题源在线拉取数据，这些内容不随源码分发，许可以各仓库为准：

- [gongyining0601/cet4](https://github.com/gongyining0601/cet4) 与 [gongyining0601/cet6-trainer](https://github.com/gongyining0601/cet6-trainer)：四级、六级历年题库与音频。
- [LIziak112/structured-kaoyan-english](https://github.com/LIziak112/structured-kaoyan-english)：考研英语，[分层许可](https://github.com/LIziak112/structured-kaoyan-english/blob/main/LICENSE.md)，其中解析层为 CC BY-NC。
- [o-Sakurajimamai-o/cet-practice](https://github.com/o-Sakurajimamai-o/cet-practice)：英语研习室题库，用户自行导入官方发布的 ZIP，见其 [素材权利说明](https://github.com/o-Sakurajimamai-o/cet-practice/blob/main/LICENSE-NOTICE.md)。
- IELTS、TOEFL、TEM 的公开题库：以应用内「题库市场」对每个题源的标注为准。

## 书籍

- [Standard Ebooks](https://standardebooks.org/)：公版名著的社区精排版本，应用按需在线下载。
- [hehonghui/awesome-english-ebooks](https://github.com/hehonghui/awesome-english-ebooks)：外刊仓库，仅在用户主动打开「外刊精读」时访问。刊物版权归各出版社。
- 书架内置的示范书籍随应用提供。

## 界面图片

`assets/www/assets/` 下的 `shelf-cloth.webp`、`shelf-prints.webp`、`study-coast.webp`、`study-river.webp`、`lexicon-views.webp`：来源待确认。

## 在线服务

应用会调用以下第三方服务，它们不是本项目的组件，也没有被再分发：

- 有道词典 `dict.youdao.com`、百度翻译 `fanyi.baidu.com`：单词与句子的发音音频。
- GitHub、jsDelivr、gh-proxy.com、ghfast.top：题源与书籍的下载通道。
- 用户自己配置的任意 OpenAI Chat Completions 兼容接口。
