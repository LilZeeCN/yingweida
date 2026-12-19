# 隐私说明

本页描述开源版英味达（`--oss`，包名 `dev.lilzee.cet6listening.oss`）的数据与联网行为，对应代码为准；行为有变化时本页会一起更新。最后核对：2026-12-18，版本 1.9.9。

## 一句话

没有账号，没有云端，没有统计 SDK。数据在你手上；AI 用的是你自己的 Key。

## 不做的事

- **不连接作者的服务器。** 开源版构建时云端地址为空，相关代码路径在界面和原生层都被关闭。
- **没有统计、广告、崩溃上报。** APK 里没有任何这类 SDK；权限只有 `INTERNET` 一个（内测版与预览版另有应用内更新所需的 `REQUEST_INSTALL_PACKAGES`）。
- **没有远程字体、远程图片或 CDN 脚本。** 界面资源全部在 APK 内。
- **不参与系统备份。** `android:allowBackup="false"`，换机时应用数据不会进入云备份。

## 存在设备上的数据

| 数据 | 位置 |
| --- | --- |
| AI 接口的 API Key | Android Keystore 加密后存于应用私有目录，并与接口地址绑定 |
| 练习记录、笔迹、生词、阅读进度、聊天记录 | 应用私有的 SharedPreferences 与 WebView 本地存储 |
| 导入的试卷、PDF、书籍及其解析结果 | 应用私有目录 `exam-packs/`、`pdf-imports/`、`pdf-sources/`、`cet-practice/` 等 |
| 下载的题源与书籍 | 应用私有目录与 IndexedDB |
| 发音音频的缓存 | 应用缓存目录 `voice-cache/` |

以上数据都位于应用的私有沙箱内，卸载应用即清除。

## AI 接口的 Key 怎么处理

1. 你在「设置 › AI 接口」填入 Key 后，它经由原生桥存入 Android Keystore 保护下的加密存储。
2. 加密时把接口地址的来源（scheme + host）一并绑定；地址改了，旧 Key 就读不出来，需要重新填写。
3. 网页层不会读回明文。发起 AI 请求时，网页层只把「发给哪个地址、请求体是什么」交给原生层，由原生层解密并附加 `Authorization` 头。
4. 因此 Key 只会被发往你配置的那个地址。

使用 AI 功能时，发往该接口的内容包括：你的提问、你选中的句子或单词、AI 伙伴场景下最近若干条对话与最近作答记录的摘要（试卷名、题号、对错、题干片段、你写的错因）。请只在你信任的接口上使用这些功能。

## 联网清单

全部由你的操作触发，没有后台请求：

| 什么时候 | 访问谁 | 发送什么 |
| --- | --- | --- |
| 使用 AI 功能、测试连接 | 你配置的接口 | 请求体与你的 Key |
| 点单词或句子的发音 | `dict.youdao.com` 或 `fanyi.baidu.com` | 要朗读的那段文字（不超过 360 字符） |
| 点单词的发音 | 系统的 TTS 引擎 | 要朗读的文字（引擎本身是否联网取决于你设备上的引擎） |
| 打开在线题库、拉取题目 | GitHub（`raw.githubusercontent.com`、`api.github.com`、`github.com`）、`gongyining0601.github.io`、`cdn.jsdelivr.net`、`gh-proxy.com`、`ghfast.top` | 题源的普通 HTTP 请求 |
| 播放在线题库的听力 | `gongyining0601.github.io`、`cdn.jsdelivr.net` | 普通的音频请求 |
| 打开书架的在线书库、下载书 | `standardebooks.org`、`api.github.com`、`raw.githubusercontent.com` 及其镜像 | 书籍的普通 HTTP 请求 |
| 导入扫描版 PDF 且你确认使用高精度识别 | 你配置的 DeepSeek 接口 | 该 PDF 的内容 |

应用内还有一条通用的「自定义题源」能力：你添加的自定义题源（Manifest v1）会访问你填写的地址，内容与地址由你决定。

## 权限

| 权限 | 用途 |
| --- | --- |
| `INTERNET` | 上表中的全部联网行为 |

## 不算在内的

- 你主动导入的第三方题源、书籍，以及它们各自站点可能记录的访问日志。
- 你设备上的系统 TTS 引擎自身的联网行为。
