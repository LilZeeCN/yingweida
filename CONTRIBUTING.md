# 参与贡献

谢谢你想动手。这份文档说明怎么把改动跑起来、验证过、提上来。

## 先跑起来

```sh
git clone <仓库地址>
cd 英味达
npm ci --prefix android-app/tools
npm test --prefix android-app/tools      # 回归测试，应当全绿
bash android-app/build.sh --oss          # 产物在 android-app/dist/
adb install -r android-app/dist/YingWeiDa-OSS-v*.apk
```

`--oss` 是开源版：自带 API Key，不连接任何云端。其他三种构建（`--beta`、`--qa`、`--personal`）依赖作者自己的环境，贡献者用不到。

在浏览器里调界面也可以：`android-app/assets/www` 就是打进 APK 的网页资源，用一个静态服务器托管它即可（需要支持 HTTP Range，否则音频拖动会出问题）。

## 手写相关的问题

手写笔的问题是这个项目里最难复现的一类，提 Issue 或 PR 时请尽量带上：

- 设备型号、系统版本、屏幕刷新率（60 / 90 / 120 / 144 Hz）；
- 用的是手写笔、手指还是鼠标；
- 一段录屏，能同时看到笔尖和屏幕；
- 如果会调 adb，一段 `adb shell dumpsys gfxinfo <包名>` 的输出。

手写引擎在 `android-app/web-src/ink-engine.jsx`。改它的时候有几条约定，来自之前踩过的坑：

- **不要每个采样点都 `setState`**。`pointermove` 先合并（`getCoalescedEvents`），绘制放到 `requestAnimationFrame` 里，每帧最多一次。
- **橡皮光标走命令式更新**（直接改 DOM），不要经过 React 渲染，慢设备上会拖尾离开笔尖。
- **动画交给 CSS**，不要用 JS 逐帧驱动充能环之类的循环动画。
- **任何会触发正文 DOM 变更的操作都要小心**：无障碍服务会序列化这些变更，这是橡皮掉帧的根因之一。

## 数据的两条铁律

题库数据里，**段落数组和 token 下标是所有批注的寻址坐标**。用户画下的每一笔、每条笔记，都靠这对坐标找回位置。所以：

1. 清洗、净化题面文本时，段落只能隐藏、不能删除；
2. 不能改变任何段落的 token 数量或顺序。

`android-app/tools/regression.test.cjs` 里有对应的测试。改 `reading-hygiene.jsx`、`reading-data.jsx` 或任何题库转换逻辑之前，先确认这两条。

## 提交之前

- [ ] `npm test --prefix android-app/tools` 全绿
- [ ] `bash android-app/build.sh --oss` 构建通过
- [ ] 在真机或模拟器上手动走过一遍改动涉及的功能
- [ ] 界面改动附了前后对比截图
- [ ] 新增的第三方库或数据，已经写进 `THIRD-PARTY-NOTICES.md`
- [ ] 没有把密钥、证书、`server/.env` 之类的文件加进来

## 提交信息

用中文或英文都可以，写清楚「改了什么、为什么」。一行标题足够，需要的话在正文里补充背景。不需要在标题里加 `feat:` / `fix:` 前缀。

## Pull Request

模板会问你三个问题：改了什么、怎么验证的、影响范围。照实填就行，不确定的地方直接写「不确定」。

合并前需要 CI 通过。CI 做两件事：跑回归测试，以及在一台干净的 Ubuntu 机器上从零构建开源版 APK。这意味着任何依赖你本机环境的东西（本地证书、没提交的文件、`node_modules` 里手改过的内容）都会让 CI 失败——这是故意的。

## 许可

把改动提上来，意味着你同意这些改动以 AGPL-3.0-or-later 许可。你保留自己代码的版权，不需要签任何协议。请只提交你自己写的、或者你有权以这个许可分发的代码；从别处贴来的代码要带上来源和许可。

## 其他方式

不是只有写代码才算贡献：

- **报 Bug**：按模板填，越具体越好。
- **题源适配**：新的公开题库格式，或者现有题源解析错了。
- **截图和录屏**：手写体验在你不熟悉的设备上是什么样，作者很可能没有那台设备。
- **翻译**：界面目前只有中文。

## 行为准则

参与本项目即表示你同意遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
