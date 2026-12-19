<div align="center">

<img src="docs/media/icon.png" width="96" alt="YingWeiDa icon" />

# YingWeiDa · 英味达

**A paper-and-ink study room for reading English with a stylus**

An open-source exam-reading and listening app built for Android tablets and styluses.

[![License](https://img.shields.io/badge/License-AGPL--3.0--or--later-19604e?labelColor=F7F6F0)](LICENSE)
[![Release](https://img.shields.io/github/v/release/LilZeeCN/yingweida?labelColor=F7F6F0&color=195948&display_name=tag&sort=semver)](../../releases/latest)
[![CI](https://github.com/LilZeeCN/yingweida/actions/workflows/ci.yml/badge.svg?branch=main?branch=main)](actions/workflows/ci.yml)
![Android 8.0+](https://img.shields.io/badge/Android-8.0%2B-206c56?labelColor=F7F6F0)

[Download APK](../../releases/latest) · [简体中文](README.md) · [Contributing](CONTRIBUTING.md) · [Privacy](PRIVACY.md)

</div>

<p align="center"><a href="../../releases/latest"><img src="docs/media/hero.jpg" width="100%" alt="YingWeiDa exam library home: river header, recent practice, paper cabinet" /></a></p>

<p align="center"><sub>The exam library home. The paper you are working on sits by the river; 18 papers live in the cabinet below. Every destination is inside the single seal in the top-left corner.</sub></p>

> The interface is currently Chinese-only, and the exam content targets Chinese English exams (CET-4/6, postgraduate entrance, TEM, IELTS, TOEFL, Gaokao). The reading, handwriting, vocabulary and book tools work with any English text you import.

## Interface

### The liquid-glass study index

<p align="center"><img src="docs/media/sidebar.jpg" width="100%" alt="Liquid-glass study index floating above the home page" /></p>

All navigation lives in one pane of liquid glass floating above the page: exam library, bookshelf, vocabulary, mistakes, exam market, AI partner, growth plan and settings. There is no persistent toolbar around the text.

### Vocabulary · spaced review and handwriting practice

<p align="center">
  <img src="docs/media/vocab.jpg" width="48%" alt="Vocabulary review card" />
  <img src="docs/media/spelling.jpg" width="48%" alt="Vocabulary spelling practice on ruled paper" />
</p>

Words you tap while reading land in a notebook that schedules reviews with spaced repetition. The review card shows phonetics, roots and a bilingual example; switch to spelling and the right side becomes four-line ruled paper. Write the word with your stylus.

### AI partner

<p align="center"><img src="docs/media/ai.jpg" width="100%" alt="AI study partner" /></p>

The AI partner can see the passage you are reading and what you just answered. It connects to the endpoint you configure in Settings — no third-party server in between.

### Ink annotations and word lookup

<p align="center">
  <img src="docs/media/reading-ink.jpg" width="48%" alt="Handwritten annotations on a reading passage" />
  <img src="docs/media/word-lookup.jpg" width="48%" alt="Word lookup card on tap" />
</p>

Tap a word to look it up in the offline dictionary. Swipe the stylus across a sentence to underline it, vertically to move to the next section, hold and drag to translate a selection, hold until the ring closes to turn the pen into an eraser. Every stroke on the page is real ink.

### Intensive listening and bookshelf

<p align="center">
  <img src="docs/media/listening.jpg" width="48%" alt="Listening studio with a line-synced transcript" />
  <img src="docs/media/reader.jpg" width="48%" alt="Reading a book from the bookshelf" />
</p>

Listen sentence by sentence with a transcript that follows the audio. Books in EPUB / PDF / TXT / Markdown are read chapter by chapter; annotations stay anchored to the source text.

### Import your own PDF papers, and bring your own API key

<p align="center">
  <img src="docs/media/import-paper.jpg" width="48%" alt="An imported PDF paper laid out with passage and questions side by side" />
  <img src="docs/media/byok.jpg" width="48%" alt="AI endpoint settings card" />
</p>

A text PDF is parsed on the device into a passage pane and a questions pane; scans go through on-device OCR. No network and no AI call. AI features need no account: choose a provider preset in Settings, paste your own key, and press Test. Any OpenAI Chat Completions compatible endpoint works.

<p align="center"><img src="docs/media/dark.jpg" width="100%" alt="Dark ink theme" /></p>

<p align="center"><sub>Dark ink theme</sub></p>

## Using the stylus

There is no persistent toolbar in the reading view. These are the gestures; the same list is available under the **?** button in the app:

- **Tap a word** to look it up. The offline dictionary answers first; roots, examples and the source sentence sit on the same card.
- **Swipe sideways with the stylus** to underline a sentence. Swipe vertically to jump to the next section.
- **Press and hold, then drag**: release before the ring fills to translate the selection; keep holding until the ring closes to switch to the eraser.
- **Two fingers** to zoom and pan. Tap the zoom percentage to reset.

The ink engine is the largest file in the project ([`ink-engine.jsx`](android-app/web-src/ink-engine.jsx)): coalesced pointer samples, one draw per animation frame, an imperatively updated eraser cursor. The goal is simple — the ink should stay under the pen tip.

## Features

- **Exam library**: intensive listening and reading. 18 reading and 12 listening CET-6 papers from 2023.12 to 2026.06 are bundled; CET-4, postgraduate, TEM, IELTS, TOEFL and Gaokao papers can be pulled from online sources.
- **Import papers**: text PDFs are parsed on the device into a left-passage / right-questions layout; scanned pages go through on-device OCR. JSON and custom manifests (Manifest v1) are supported too.
- **Lookup and vocabulary**: a 5,248-entry offline dictionary, 664 roots and 151 affixes. Words you tap while reading land in a notebook with spaced repetition, and can be practised as see-the-meaning-and-write-it by hand on ruled paper.
- **Exam wordlists**: five open wordlists (CET-4, CET-6, postgraduate, TOEFL, senior high) with 27,688 entries in total.
- **Bookshelf**: read EPUB, PDF, TXT and Markdown books chapter by chapter; annotations are anchored to the source text and survive page clean-up. Public-domain classics can be searched and downloaded.
- **Mistakes, growth plan, AI partner**: every answer and your own explanation of each mistake are recorded; the AI tutor can see the passage you are reading and what you answered.

## Install

Download `YingWeiDa-OSS-v*.apk` from [Releases](../../releases/latest). Android 8.0 or newer. A tablet in landscape is the intended experience; phones work.

The official APK is signed with the author's key. A build you make yourself has a different signature and cannot be installed over the official one. To keep both, pass a different package suffix:

```sh
OSS_PKG_SUFFIX=dev bash android-app/build.sh --oss   # package becomes dev.lilzee.cet6listening.dev
```

## Bring your own API key

YingWeiDa ships no AI quota and needs no account. AI features (lookup fallback, sentence translation, the AI tutor, turning words into a short article) talk to **an endpoint you configure**:

1. Open *Settings › AI 接口*.
2. Pick a provider preset (DeepSeek, Kimi, Zhipu, OpenRouter, OpenAI, …) or *Custom API*.
3. Paste an API key and press *Test*.

The endpoint must be OpenAI Chat Completions compatible. Everything else works without a key: exams, handwriting, lookup, vocabulary, the bookshelf, PDF import.

The key is sealed with the Android Keystore, stored only on the device, and bound to the endpoint URL you typed. The web layer never reads it back in plaintext; it is only ever sent to the endpoint it belongs to.

## Privacy and network

The open-source edition **never contacts the author's servers** and contains no analytics, ads or crash-reporting SDKs. Scripts inside the app can only request the local loopback address; every outbound request is made by the native layer.

The app goes online only for these, each triggered by something you do:

- the AI endpoint you configured;
- pronunciation audio when you tap the speaker (Youdao / Baidu), or the system TTS engine;
- online exam sources and the online bookshelf (GitHub, jsDelivr and mirrors, Standard Ebooks).

Practice history, ink, vocabulary and books live in the app's own storage and are excluded from system backups. See [PRIVACY.md](PRIVACY.md).

## Building from source

No Gradle, no third-party Android libraries. The Java shell is six files; the UI is React (JSX) compiled by esbuild and packaged with `aapt2` / `d8` / `apksigner`.

You need JDK 17, Android SDK 35 and Build Tools 35.0.0. The script reads the SDK path from `ANDROID_SDK_ROOT` or `ANDROID_HOME`.

```sh
npm ci --prefix android-app/tools
npm test --prefix android-app/tools      # regression tests
bash android-app/build.sh --oss          # output: android-app/dist/YingWeiDa-OSS-v<version>.apk
```

A local debug keystore is generated on first build. To sign with your own, set `SPARKREAD_KEYSTORE`, `SPARKREAD_STORE_PASS`, `SPARKREAD_KEY_PASS` and `SPARKREAD_KEY_ALIAS`.

## Layout

```
android-app/
├── src/dev/lilzee/cet6listening/   Java shell: WebView, loopback server, sealed secrets
├── web-src/                        React UI and engines (ink, listening, reading, vocabulary, import, …)
├── assets/www/                     web assets, dictionaries and exam data bundled into the APK
├── tools/                          esbuild bundling and regression tests
├── build.sh                        four editions: --oss / --beta / --qa / --personal
└── README.md                       notes on exam sources and content boundaries
docs/media/                         screenshots used on this page
```

## Content and copyright

The code is licensed under AGPL-3.0-or-later. Third-party libraries and data are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

**Exam content is a separate matter**: the code license does not cover the bundled exam papers and audio. Copyright in those belongs to the examining bodies; what is included here is study material circulating publicly, for personal study only. If you are a rights holder and want content removed, please [open an issue](../../issues/new) and it will be taken care of.

If you would rather not use the bundled papers, import your own PDFs, or build from the code alone.

## Contributing

Bug fixes, new exam-source adapters and handwriting improvements are welcome. For stylus issues, include the device model, its refresh rate and a short screen recording — these are hard to reproduce from a description. See [CONTRIBUTING.md](CONTRIBUTING.md). For security reports use the private channel in [SECURITY.md](SECURITY.md).

## License

[AGPL-3.0-or-later](LICENSE) © 2026 lilzee

The name 「英味达」/ YingWeiDa and the icon are not covered by this license. Reuse, modify and redistribute the code freely, but give your fork its own name and icon.
