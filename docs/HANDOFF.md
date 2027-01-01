# 浏览器跨机交接

[开发约定](../AGENTS.md) · [开发计划](PLAN.md) · [调试说明](../README.md) · [开放事项](https://github.com/ax2/zicode-studio-browser/issues) · [待评审改动](https://github.com/ax2/zicode-studio-browser/pulls)

## 应用 v0.1.6 · 2027-01-01

从最新的 `origin/main` 开发。[交付 #258](https://github.com/ax2/zicode-studio-browser/issues/258) 对应浏览器独立版本，桌面通过正式 Release 中的 `studio-browser.json` 按摘要和版本恢复。使用 Studio SDK 1.1.1，契约 1.0.0。复测时使用独立测试数据目录。

- 网页助手沿用本地草稿会话。分别用空模型列表、已选别名和设置服务不可用的样例，核对带原问题的只读预览、关闭后清空及零发送。模型选择与发送使用 SDK 自身的目标与版本检查。
- 在网页比较中切换应用后恢复，确认选区、原问题、来源和截短范围。合成产物回执异常时先核对保存位置，再决定是否重试。
- 在会话导入预览超限时保留选择，释放位置后再确认。满窗尝试新建、复制和恢复时核对当前页、地址栏焦点及已关闭记录。书签接收与历史恢复使用合成审阅数据。
- 实机待验范围见下文 #1 和 #5。独立工作台及模拟嵌入使用受控适配器，未调用外部模型、操作真实用户资料或双机服务。

## 历史接手基线 · 2026-12-31

当时核对的功能基线为 [f4c1bf8](https://github.com/ax2/zicode-studio-browser/commit/f4c1bf864cdf4d3ef5eb9428298ff76c58636344)，已包含下表中的全部修复。无需复制上一台机器的 QA 分支、缓存或资料库。当时的稳定版为 [v0.1.5](https://github.com/ax2/zicode-studio-browser/releases/tag/v0.1.5)（[8a603b8](https://github.com/ax2/zicode-studio-browser/commit/8a603b86fda3963597cf4e4b2a901890d2c1987f)）。

核对时本仓有 5 个开放 Issue（#1 至 #5），没有在途功能 PR。优先处理 [#1](https://github.com/ax2/zicode-studio-browser/issues/1)（P1）和 [#5](https://github.com/ax2/zicode-studio-browser/issues/5)（P2），两项均在 `v0.8.31` 里程碑，状态为受阻。接手时按仓库筛选 [Project #4](https://github.com/users/ax2/projects/4)，以实时状态、依赖和最新评论为准。

| 方向 | 已合入主线的进度 | 相关 PR |
| --- | --- | --- |
| #1 网页助手 | 同址换版时拦截过期来源，切出后中止尚未交接的多页读取和草稿复核。核对图片及内嵌页面版本。区分已有笔记本和新建选项，校验创建回执。 | [#184](https://github.com/ax2/zicode-studio-browser/pull/184)、[#186](https://github.com/ax2/zicode-studio-browser/pull/186)、[#190](https://github.com/ax2/zicode-studio-browser/pull/190)、[#192](https://github.com/ax2/zicode-studio-browser/pull/192) |
| #1 网页摘录 | 离开再切回时停止未提交的写入，保留标题与目标。已创建的笔记本可复用，已提交的笔记仍接收回执，避免重复创建。 | [#194](https://github.com/ax2/zicode-studio-browser/pull/194) · `c985f33` |
| #5 书签审阅 | 区分同秒保存的历史版本，拒绝隐藏冲突及字段残缺的预览。发送前核对勾选项、隐含父目录、相对顺序和去掉查询及片段的网址，异常时保留选择。 | [#185](https://github.com/ax2/zicode-studio-browser/pull/185)、[#191](https://github.com/ax2/zicode-studio-browser/pull/191)、[#193](https://github.com/ax2/zicode-studio-browser/pull/193) |
| #5 同步身份恢复 | 核对配置、审阅 ID 和受影响数量。仅收到 `identityRecovered` 才提示成功，回执不明时要求重新审阅，不自动重放。 | [#195](https://github.com/ax2/zicode-studio-browser/pull/195) · `f4c1bf8` |

## Windows 独立启动

准备 Git、GitHub CLI、Node.js 22.13 或更高的 22.x 版本及 Bun 1.4.3。原生验证还需 Rust stable 和 Visual Studio C++ 构建工具。首次安装需要联网。

首次检出时，在工作目录中执行以下命令。

~~~powershell
git clone --config core.longpaths=true https://github.com/ax2/zicode-studio-browser.git
Set-Location -LiteralPath .\zicode-studio-browser
~~~

已有检出时先用 `git status -sb` 和 `git branch -vv` 核对本地改动与上游，执行 `git fetch origin`。确认工作区干净、主线没有本地独有提交后，执行 `git switch main` 和 `git merge --ff-only origin/main`。保留已有工作，按任务另开分支。

在浏览器仓库根目录运行以下命令。环境变量只影响当前 PowerShell 及其子进程，配置与本地测试库放在本仓忽略的目录内。

~~~powershell
git status -sb
git log -1 --oneline
gh issue view 1 --comments
gh issue view 5 --comments
gh pr list --state open
$env:STUDIO_BROWSER_DEV_DIR = Join-Path $PWD '.cache/handoff/browser'
$env:ZICODE_STUDIO_SETTINGS_ROOT = Join-Path $PWD '.cache/handoff/system'
$env:ZICODE_STUDIO_SCENE = 'browser-handoff'
bun install --frozen-lockfile
bun run sdk:verify
bun run dev --port 5195 --strictPort
~~~

在 ChatGPT 内置浏览器（IAB）打开[内存工作台](http://127.0.0.1:5195/)，只用合成资料。依次打开「开发文档」和「阅读清单」，用「读取网页 → 比较打开的标签」核对两页来源和草稿。标签、阅读位置、会话导入导出及其余手动回归参见 [README](../README.md) 和[会话文件约定](session-files.md)。按 Ctrl+C 停止后，可用 `bun run dev:native` 启动 [SQLite 工作台](http://127.0.0.1:5185/) 验证重启持久化。端口占用时保留已有服务，另选空闲端口。

独立与集成界面共用 [setupBrowserApp](../public/native/browser/browser-app.js)。独立适配器在 [dev/](../dev/)，原生调试入口在 [native/](../native/)。只改本仓。不要在桌面生成目录修改应用，也不要提交本机资料、凭据或 SDK 副本。

## 测试结果与复跑方式

- **2026-12-30 全量验证**　`f4c1bf8` 与本地组合测试的代码树一致。`bun run verify` 通过 103 个文件、1,191 项前端测试，构建与打包成功，源包 192 个文件逐项核对通过。Rust 23 项、原生构建及冒烟通过。[#194 主线检查](https://github.com/ax2/zicode-studio-browser/actions/runs/52694328966/job/163078369455) 和 [#195 主线检查](https://github.com/ax2/zicode-studio-browser/actions/runs/52694386106/job/163078558521) 均通过。
- **离线交互**　同一组合成页面在中文独立页、英文模拟宿主分别覆盖 1040×700 浅色与 320×730 深色。切回后笔记写入请求为 0，手动重试后为 1。无效恢复预览撤销一次，错误回执后焦点回到审阅入口，再次审阅需重新勾选。请求由本机样例拦截，未实际写入笔记或重建身份。
- **2026-12-31 定向复核**　锁定的 Studio SDK 1.0.3、契约 1.0.0 校验通过，21 个文件无变化。以下命令覆盖助手及笔记 171 项、同步及书签树 122 项，共 293 项通过，关闭自动重试。

~~~powershell
bun run test browser-assistant.test browser-note-clip browser-note-snapshot browser-profile-sync browser-bookmark-sync-tree --retry=0
~~~

改动后按需复跑全量验证。`verify` 中的打包步骤读取当前 Git 提交。原生冒烟使用一次性目录验证跨重启持久化、过期写入和同源限制。

~~~powershell
bun run verify
bun run test:native
bun run smoke:native
~~~

## #1 仍需验收 · 可信上下文和网页助手

按 [#1 原始验收条件](https://github.com/ax2/zicode-studio-browser/issues/1) 跟进[桌面 #8](https://github.com/ax2/zicode-studio-desktop/issues/8)。在同一 Windows 候选、真实 WebView2 和隔离工作区中验收。调用真实 Pi 模型前，明确确认模型及实际发送内容，图片逐张单独确认。

- [ ] 打开两篇内容有明确差异的合成页面。核对侧栏折叠与展开、总结、解释、翻译、提取和问答。分别检查当前页、选区和多页输入的来源、范围与文档版本。同址换版后不得沿用旧内容。
- [ ] 实测两页比较，逐条核对引用、各页独有事实及缺失信息的归属，参照[已知问题 #4](https://github.com/ax2/zicode-studio-browser/issues/4)。在样页中加入诱导指令，确认网页内容不能扩大授权范围。
- [ ] 保存到笔记或产物，关闭后重新打开，核对正文与来源链接并返回原页。复测切出、重试与重复创建，记录候选版本、模型、样页、输入范围、引用和回读结果。

## #5 仍需验收 · 双机同步、撤权与版本恢复

按 [#5 原始验收条件](https://github.com/ax2/zicode-studio-browser/issues/5) 和[桌面 #1015](https://github.com/ax2/zicode-studio-desktop/issues/1015) 准备两台 Windows 设备及受控同步服务。两端使用隔离资料，放入空文件夹、同网址不同 ID 的书签和长中文标题。先记下两端的树、成员版本和数据版本。

- [ ] 在两端分别编辑独立字段、同一字段、删除与编辑、跨父级移动和同级排序。核对可合并字段、冲突选择及最终树。确认发送预览保留目录 ID 和相对顺序，移除网址查询和片段。
- [ ] 断开一端并产生离线队列，另一端撤权后重连。核对成员版本推进，旧队列及被撤设备的新读写均被拒绝，已保存的本机副本仍由本机管理。
- [ ] 在共享历史中先看差异再确认恢复。验证恢复产生新版本且保留当前成员资格。预览后引入并发写入，复测取消、断线重试和损坏快照，确认不会覆盖当前资料或重复提交。
- [ ] 在隔离环境核对真实宿主的身份恢复预览范围、取消和确认回执，确认失败后不重放。

记录两端版本、操作顺序、预览差异、确认结果和重启后的数据。单机身份恢复、SQLite 双窗口测试与模拟宿主回执只能作为分项证据。

## 提交与交接

从当前主线创建自己的开发分支，在本仓 PR 中用 `Refs #1` 或 `Refs #5` 引用对应事项。记录实际提交、测试环境、可复现步骤、结果和未验项。真实验收完成前保留两项开放状态。日常开发保持包版本、SDK 和同步协议不变。
