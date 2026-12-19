# 英味达 Android

题库、精听、阅读、错题本与学习讲师运行在 Android WebView。内置真题和离线词库随 APK 提供。扩展题包、练习记录与中文题面缓存保存在设备上。

## 构建与检查

```sh
npm ci --prefix tools
npm test --prefix tools
bash build.sh
```

需要 JDK、Android SDK 35 和 Build Tools 35.0.0。脚本从 `ANDROID_SDK_ROOT` 或 `ANDROID_HOME` 读取 SDK 路径。延续用户已安装的应用时，用同一签名密钥。可通过 `SPARKREAD_KEYSTORE`、`SPARKREAD_STORE_PASS`、`SPARKREAD_KEY_PASS`、`SPARKREAD_KEY_ALIAS` 指向受控的签名环境。默认密钥用于本地测试，避免随源码或 APK 一起分发。历史 APK 和临时编译产物分别在 `dist/` 和 `build/`。

## 扩展题源与内容边界

- 内置六级题库来自已有精听数据和 PDF 转录数据。内置范围为 18 套阅读、12 套听力。当前目录没有完整原材料清单或可重跑的 OCR 管线，分发前应有可核对的素材权利记录。
- 在线四六级和考研解析保留各题源标识。考研支持按上游分层许可省略解析；在线四六级音频按资源存在情况提供播放。 [考研题库授权](https://github.com/LIziak112/structured-kaoyan-english/blob/main/LICENSE.md) · [四级题源](https://github.com/gongyining0601/cet4) · [六级题源](https://github.com/gongyining0601/cet6-trainer)
- 英语研习室从用户选择的官方发布 ZIP 或 `seed/cet6.db` 读取题库。应用只读取题目和共享材料表，写作和翻译保留在原工具使用。带音频版可提取对应整段音轨，时间轴以音轨为准。 [英语研习室发布页](https://github.com/o-Sakurajimamai-o/cet-practice/releases/latest) · [素材权利说明](https://github.com/o-Sakurajimamai-o/cet-practice/blob/main/LICENSE-NOTICE.md)
- AI 接口使用由用户配置的公开 HTTPS Chat Completions 端点。Android 凭据密封在 KeyStore 管理的密钥下，并与 HTTPS 来源绑定。在线问答会传送本轮输入、近几条问题、相关题目与错因。用于中文实验的在线翻译只发送待翻译题面与材料。

## 学习画像

练习事件记录试卷、题组版本、题号、技能和对错。看过稿、看过答案、先做过中文版或短期重复同题的记录不计入独立能力估计。错因保留用户原话并提取常见类型，推荐按题型、技能覆盖、练过与否和复测间隔选择当前题库中的练习。在线模型可解释这些证据，分数和推荐由本地逻辑计算。

长期记忆设计参考可更新的记忆摘要、按需检索与证据不足时承认不确定。练习设计参考检索练习和知识追踪。技能规则与复测间隔是当前产品实现，尚无对学习增益的独立对照实验。 [OpenAI Memory](https://openai.com/index/chatgpt-memory-dreaming/) · [LongMemEval](https://arxiv.org/abs/2410.10813) · [Corbett 与 Anderson](https://doi.org/10.1007/BF01099821) · [Roediger 与 Karpicke](https://pubmed.ncbi.nlm.nih.gov/16507066/)
