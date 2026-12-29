# 浏览器跨机交接

[开发计划](PLAN.md) · [调试与架构说明](../README.md) · [稳定版本](https://github.com/ax2/zicode-studio-browser/releases/latest) · [构建记录](https://github.com/ax2/zicode-studio-browser/actions/workflows/release.yml)

## 从哪里开始

2026-12-27 核对的正式版本为 [v0.1.5](https://github.com/ax2/zicode-studio-browser/releases/tag/v0.1.5)，发布提交 [8a603b86fd](https://github.com/ax2/zicode-studio-browser/commit/8a603b86fda3963597cf4e4b2a901890d2c1987f)。新开发先获取远端 main，再确认对应 Issue 和 PR 的最新提交。复现已发布版本时使用标签。

建议单独开一个浏览器独立会话。只改本仓，先读 [AGENTS.md](../AGENTS.md) 和 [计划](PLAN.md)。从 [Project #4](https://github.com/users/ax2/projects/4) 按 Repository 筛选 ax2/zicode-studio-browser，核对模块、负责会话、优先级与依赖。无需复制另一台机器的会话、开发缓存或整套桌面仓库。

## Windows 独立启动

准备 Git、GitHub CLI、Node.js 22.13 或更高的 22.x 版本及 Bun 1.4.3。原生调试还需要 Rust stable 与 Visual Studio C++ 构建工具。首次安装需要联网。以下命令适用于空目录。

~~~powershell
git clone --config core.longpaths=true https://github.com/ax2/zicode-studio-browser.git
Set-Location -LiteralPath .\zicode-studio-browser
git status --short --branch
gh issue list -R ax2/zicode-studio-browser --state open --limit 100
gh pr list -R ax2/zicode-studio-browser --state open --limit 100
bun install --frozen-lockfile
bun run dev --port 5195 --strictPort
~~~

若已有检出，先查看本地差异、当前分支和上游，执行 `git fetch origin` 后再选择工作分支。不要覆盖未推送提交。开发入口为 `public/`、`native/`、`dev/` 与 `tests/`。默认访问 [127.0.0.1:5195](http://127.0.0.1:5195/)，以终端实际地址为准。

## 最小验证

在示例页打开多个同址标签，切换界面语言，收藏并导出会话，重开核对原始标题和分组。使用正文锚点复测阅读位置。

独立模式可验证交互和本地存储。实际 WebView2 的站点权限、扩展、下载终态、PDF 拖放与打印需要 Windows 宿主。导入导出格式参见[会话文件约定](https://github.com/ax2/zicode-studio-browser/blob/main/docs/session-files.md)。使用合成页面与独立资料，保留日常浏览记录。

结束调试后按改动范围运行以下检查，记录实际使用的提交、测试数据类型和仍未覆盖的场景。单独运行原生调试可用 `bun run dev:native`。

~~~powershell
bun run verify
bun run test:native
bun run smoke:native
~~~

## 在途分支

下表仅供 2026-12-27 定位分支。先[刷新 PR 列表](https://github.com/ax2/zicode-studio-browser/pulls)，再查看头提交、目标分支、检查与评审结果。目标是其他 PR 时先核对其上游，保留原有分支关系。未合并的改动不随普通 main 检出自动出现。

| PR | 状态 | 开发分支 | 目标 | 头提交 |
| --- | --- | --- | --- | --- |
| [#78](https://github.com/ax2/zicode-studio-browser/pull/78) | 草稿 | codex/browser-window-bookmark-review | main | ba6005505 |
| [#82](https://github.com/ax2/zicode-studio-browser/pull/82) | 草稿 | codex/browser-workspace-language | main | 410d9bb2e |
| [#84](https://github.com/ax2/zicode-studio-browser/pull/84) | 草稿 | codex/browser-session-import-conflict | [#82](https://github.com/ax2/zicode-studio-browser/pull/82) | 9ad96883b |
| [#87](https://github.com/ax2/zicode-studio-browser/pull/87) | 草稿 | codex/browser-session-review | main | cfc9303da |
| [#89](https://github.com/ax2/zicode-studio-browser/pull/89) | 草稿 | codex/browser-tab-menu-viewport | main | 14383874c |
| [#91](https://github.com/ax2/zicode-studio-browser/pull/91) | 草稿 | codex/browser-sample-scroll | [#82](https://github.com/ax2/zicode-studio-browser/pull/82) | cf4f57c17 |
| [#93](https://github.com/ax2/zicode-studio-browser/pull/93) | 草稿 | codex/browser-comparison-tabs | main | c4ed7d13d |
| [#95](https://github.com/ax2/zicode-studio-browser/pull/95) | 草稿 | codex/browser-comparison-language | [#93](https://github.com/ax2/zicode-studio-browser/pull/93) | 34a4eef31 |
| [#97](https://github.com/ax2/zicode-studio-browser/pull/97) | 草稿 | codex/browser-comparison-picker | [#95](https://github.com/ax2/zicode-studio-browser/pull/95) | ce9e8916e |
| [#99](https://github.com/ax2/zicode-studio-browser/pull/99) | 草稿 | codex/browser-find-viewport | [#91](https://github.com/ax2/zicode-studio-browser/pull/91) | a9bd7c696 |
| [#101](https://github.com/ax2/zicode-studio-browser/pull/101) | 草稿 | codex/browser-capture-language | [#95](https://github.com/ax2/zicode-studio-browser/pull/95) | 6efb49def |
| [#103](https://github.com/ax2/zicode-studio-browser/pull/103) | 草稿 | codex/browser-bookmark-original-titles | main | 8ae3f1f66 |
| [#105](https://github.com/ax2/zicode-studio-browser/pull/105) | 草稿 | codex/browser-history-original-titles | main | baf52a4a0 |
| [#107](https://github.com/ax2/zicode-studio-browser/pull/107) | 草稿 | codex/browser-tab-original-names | [#87](https://github.com/ax2/zicode-studio-browser/pull/87) | 0c26452cc |
| [#109](https://github.com/ax2/zicode-studio-browser/pull/109) | 草稿 | codex/browser-distinct-tab-groups | [#107](https://github.com/ax2/zicode-studio-browser/pull/107) | 31ec48313 |
| [#111](https://github.com/ax2/zicode-studio-browser/pull/111) | 草稿 | codex/browser-restore-renamed-group | main | 5f24da5e7 |
| [#113](https://github.com/ax2/zicode-studio-browser/pull/113) | 草稿 | codex/browser-pinned-tab-visibility | main | 261be27bd |
| [#115](https://github.com/ax2/zicode-studio-browser/pull/115) | 草稿 | codex/browser-reader-return | main | 7757d43e3 |

## 完成交接

将改动、验证和限制记录到本仓对应 Issue，提交到自己的分支。日常开发保持当前版本。正式发布时按 [README](../README.md) 和发布工作流生成带版本与摘要的源包。桌面使用已发布版本，仓库间只交换稳定源包与公开协议。
