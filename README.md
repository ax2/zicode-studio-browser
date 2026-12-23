# ZiCode Studio Browser

Studio SDK 1.0 的原生 JavaScript 浏览器应用。仓库包含地址栏、标签页、书签、历史、阅读与网页摘录等界面和测试，以及书签、历史记录的 Rust 数据层。独立调试无需安装桌面端。

## 开发和调试

浏览器可在本仓库独立开发、测试和提交 PR，无需启动桌面端或其他子应用。使用 Node 22 和 Bun 1.4.3，在仓库根目录安装依赖并启动前端，打开 Vite 打印的 127.0.0.1 地址。

```sh
bun install --frozen-lockfile
bun run dev --port 5195 --strictPort
```

默认内存模式支持热更新，刷新清空数据。输入示例地址 https://docs.example/guide，尝试前进、后退、新建标签、收藏、查看历史。示例页面由本机渲染，地址和搜索词不会发送至目标网站。仅使用测试网址，不要输入凭据或敏感信息。

在两种调试模式下都能用本地示例复核网页助手。先点「开发文档」，再点「阅读清单」。在工具栏选择「读取网页 → 比较打开的标签」，勾选 docs.example 后点「读取所选标签」。核对两份资料分别有 18 篇和 12 篇指南，再点「准备对比草稿」检查来源编号和版本。草稿只在本机预览，关闭即清除。也可以在「浏览器选项 → 阅读模式」阅读示例并打开其他示例链接。

复核选区时，在「开发文档」中拖选「12 篇指南」，打开「阅读清单」后点「选取首句」。读取网页，勾选「AI 问答、总结及聊天草稿仅使用选中文字」，再按上面的步骤比较两页。展开第二个来源，勾选「只使用选中文字」。草稿里的两个来源应各自只有选区和来源信息，不含未选中的正文。也可用 Shift 加方向键选取文本。选区按标签独立保留，刷新或导航会清空。更改选区后需重新读取。

只支持工作台的三个示例和上面的开发文档示例地址，其他地址不能提取正文。此流程不调用模型、发送消息或写入笔记。运行 `bun run test dev/samples.test.js dev/host.test.js` 可复核中英文操作流程、选区隔离和刷新后的版本校验。

`bun run dev:native` 使用同一套界面和独立的 Rust SQLite 宿主，需要 Rust stable 和本机 C++ 编译工具。标签、书签和历史分别保存到独立测试库。可设置 STUDIO_BROWSER_DEV_DIR 指定调试根目录，默认为 .cache/dev。数据库位于 browser-sandbox/metadata.sqlite3。书签和历史使用桌面端业务模块，标签会话由调试宿主模拟。两个模式都不加载系统浏览器用户数据。

与其他子应用并行开发时，建议前端用 5195，原生调试用 5185。要固定原生调试端口，可分两步启动。端口被占用时 `--strictPort` 会停止启动，请另选空闲端口并保留已有服务。

```sh
cargo build --locked --manifest-path native/Cargo.toml
bun run dev --mode native --port 5185 --strictPort
```

关闭多个标签页后，可在「浏览器选项 → 查找已关闭的标签页」按标题或地址恢复其中一个。每个调试资料最多保留 50 条关闭记录。内存模式刷新即清空，原生模式重启后仍可查找。

真实网络浏览、原生窗口、WebView2、系统下载、同步、权限、模型与其他应用交互由桌面端提供。开发页使用离线模拟，部分菜单操作会提示需要桌面端。独立运行不会启动 WebView2。

## 验证与发布

```sh
bun run verify
bun run test:native
bun run smoke:native
```

`verify` 运行前端测试、构建和快照打包，需要 Git 提交。`bun run test public/native/browser/browser-profile-sync.test.js` 可单独复核书签冲突审阅，使用合成的宿主回复。`test:native` 覆盖 SQLite 书签移动、排序和旧修订写入保护。原生冒烟测试在一次性目录启动三次服务，核对数据持久化、已关闭标签的选择性恢复、过期写入和同源限制。实际双机同步与离线重连仍需在受控环境验收。

修改 package.json 版本后提交到 main，推送同名 vX.Y.Z 标签。Windows CI 通过后发布 studio-browser.json。仅 public/native/browser 下的应用 JS、测试与 CSS、中文词条和 scripts/pack.mjs 列出的原生模块与页面提取脚本会进入快照。独立调试宿主、SDK 副本、测试夹具与本地数据不会写回桌面仓库。

桌面端通过 public/native/studio-browser-sdk.js 提供 SDK 适配器，独立版在对应位置提供隔离实现。新增宿主能力应先核对双方接口及 SDK 版本。新增原生模块需同步更新桌面端 scripts/studio-app.mjs 的文件清单。

[主项目](https://github.com/ax2/zicode-studio-desktop) 每六小时检查稳定版，也可手动触发 studio-browser.yml。每个子应用单独提交升级 PR。工作流校验版本、摘要、提交、SDK 和路径并执行回归测试。桌面端构建时按已合入的锁文件恢复各应用，浏览器子仓的开发分支和待合入升级不会改变桌面发版内容。

标签发布要求工作树干净，包小于 8 MiB 且最多 500 个文件。详见[交付流程](https://github.com/ax2/zicode-studio-desktop/blob/main/docs/studio-apps.md)。
