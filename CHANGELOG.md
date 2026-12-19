# 更新日志

本文件记录开源版的变更，格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

开源版从 1.9.9 起。此前的 1.8.x 至 1.9.8 为内测版本，不在此列出。

## [Unreleased]

## [1.9.9] - 开源首版

首个以开源许可发布的版本。界面与功能对应内测版的「纸墨书房」。

### 新增

- 「设置 › AI 接口」接入卡：常见供应商预设、API URL、API Key、模型名与「测试连接」，兼容 OpenAI Chat Completions 的 HTTPS 接口，支持带版本路径的自定义网关；测试失败时显示 HTTP 状态与上游错误。
- API Key 仅存本机 Android Keystore，并按接口地址的来源绑定。
- `build.sh --oss` 构建模式：独立包名，不连接云端，不带积分与内测逻辑。

### 与内测版的差别

- 没有积分、邀请、充值与云端 AI；AI 功能使用你自己配置的接口。
- 没有应用内更新。

[Unreleased]: ../../compare/v1.9.9...HEAD
[1.9.9]: ../../releases/tag/v1.9.9
