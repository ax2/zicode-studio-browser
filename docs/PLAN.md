# 浏览器开发计划

[实时 Issue](https://github.com/ax2/zicode-studio-browser/issues) · [开放 PR](https://github.com/ax2/zicode-studio-browser/pulls) · [仓库里程碑](https://github.com/ax2/zicode-studio-browser/milestones) · [Project #4](https://github.com/users/ax2/projects/4) · [跨机交接](HANDOFF.md)

本仓维护网页工作台、标签、书签、会话、历史、阅读模式和内容比较。桌面负责实际 WebView2 窗口、站点隔离、原生打印与下载、权限及外部操作确认。

## 开发顺序

1. **阅读与导航**　复核 [#114](https://github.com/ax2/zicode-studio-browser/issues/114) 章节往返、字号与窗口变化后原链接的位置。检查短窗菜单、固定标签可见性、键盘焦点和分组恢复。
2. **书签与会话**　覆盖中文网址、同名组、已关闭标签、跨窗口保存冲突和导入预览。界面语言切换时保留用户标题、选区、阅读位置和历史。
3. **网页比较与助手**　核对同名标签来源和读取范围。先完成可信上下文及权限边界，再推进网页操作、录制与参数化回放。每次向外写入均单独确认。
4. **跨机恢复**　对照 [#5](https://github.com/ax2/zicode-studio-browser/issues/5) 验证冲突审阅、撤权、版本恢复、排序和离线重连。保留两台 Windows 设备及受控同步服务的验收要求。

## 工作清单

以下为 2026-12-27 的交接快照。接手时先查看[按最近更新排序的开放事项](https://github.com/ax2/zicode-studio-browser/issues?q=is%3Aissue+is%3Aopen+sort%3Aupdated-desc)。保留每项的验收要求、原始评论和 GitHub 依赖。

| Issue | 工作内容 | 交接时状态 |
| --- | --- | --- |
| [#1](https://github.com/ax2/zicode-studio-browser/issues/1) | AI浏览器：可信上下文到可用助手 | 受阻 |
| [#2](https://github.com/ax2/zicode-studio-browser/issues/2) | 浏览器自动化、录制回放与可扩展生态路线图 | 受阻 |
| [#3](https://github.com/ax2/zicode-studio-browser/issues/3) | 网页任务录制、参数化回放与知识/产物联动 | 受阻 |
| [#4](https://github.com/ax2/zicode-studio-browser/issues/4) | 已知问题：本地模型网页比较的引用与信息缺口归属不稳定 | 暂缓 |
| [#5](https://github.com/ax2/zicode-studio-browser/issues/5) | 浏览器跨设备同步：冲突审阅、撤权和版本恢复 | 受阻 |
| [#76](https://github.com/ax2/zicode-studio-browser/issues/76) | 收藏窗口标签页时按中文网址查找，并在保存前核对所选标签 | 待验证 |
| [#77](https://github.com/ax2/zicode-studio-browser/issues/77) | 收藏窗口标签遇到其他窗口先保存时，重载后保留文件夹名称和勾选 | 待验证 |
| [#79](https://github.com/ax2/zicode-studio-browser/issues/79) | 独立工作台切换界面语言后，内存标签、书签和历史被清空 | 待验证 |
| [#83](https://github.com/ax2/zicode-studio-browser/issues/83) | 导入会话时另一窗口抢先保存，冲突提示错误地要求重新预览文件 | 待验证 |
| [#85](https://github.com/ax2/zicode-studio-browser/issues/85) | 手工交换会话时让中文网页路径在导出列表和导入预览中可读 | 待验证 |
| [#86](https://github.com/ax2/zicode-studio-browser/issues/86) | 在大量标签组中按网址与分组查找并复核会话导出范围 | 待验证 |
| [#88](https://github.com/ax2/zicode-studio-browser/issues/88) | 短窗中标签右键菜单的关闭操作被裁掉，按 End 后看不到焦点 | 待验证 |
| [#90](https://github.com/ax2/zicode-studio-browser/issues/90) | 独立工作台关闭菜单或切回标签后，示例正文丢失阅读位置 | 待验证 |
| [#92](https://github.com/ax2/zicode-studio-browser/issues/92) | 比较网页前能区分同标题同网址但选区不同的标签 | 待验证 |
| [#94](https://github.com/ax2/zicode-studio-browser/issues/94) | 切换语言后，打开的网页比较面板保留旧语言的按钮、来源范围和读屏提示 | 待验证 |
| [#96](https://github.com/ax2/zicode-studio-browser/issues/96) | 在较多已加载标签里查找并核对待比较的网页，避免读取前遗漏勾选 | 待验证 |
| [#98](https://github.com/ax2/zicode-studio-browser/issues/98) | 页面内查找时放大网页，当前匹配移出可见范围却仍显示原位置 | 待验证 |
| [#100](https://github.com/ax2/zicode-studio-browser/issues/100) | 读取单页切换语言时，网页原文被当作按钮翻译，部分范围提示仍是旧语言 | 待验证 |
| [#102](https://github.com/ax2/zicode-studio-browser/issues/102) | 中文界面把 Close 与关闭显示成同名书签，导出目录名也被翻译 | 待验证 |
| [#104](https://github.com/ax2/zicode-studio-browser/issues/104) | 浏览历史的同址访问标题被界面翻译合并，删除前无法区分 Close 和关闭 | 待验证 |
| [#106](https://github.com/ax2/zicode-studio-browser/issues/106) | 分组、查找和恢复同址标签时，Open 与打开两个组都显示成打开 | 待验证 |
| [#108](https://github.com/ax2/zicode-studio-browser/issues/108) | 导入同名标签组后，分组选择器无法区分原组与新组 | 待验证 |
| [#110](https://github.com/ax2/zicode-studio-browser/issues/110) | 分组改名后恢复先前关闭的标签会带回旧组名，导出再导入把原组拆成两个 | 待验证 |
| [#112](https://github.com/ax2/zicode-studio-browser/issues/112) | 窄窗固定四个标签后，方向键选中的普通标签和关闭按钮被遮住，滚动箭头跳过标签 | 待验证 |
| [#114](https://github.com/ax2/zicode-studio-browser/issues/114) | 阅读模式跳转到章节后调整字号和窗口，返回时原链接移到屏幕外 | 待验证 |
| [#116](https://github.com/ax2/zicode-studio-browser/issues/116) | 从阅读模式打开其他网页，缩短窗口再切回原标签时焦点链接不可见 | 开发中 |

## 与桌面的边界

按本仓的编号里程碑和实际验收排期。旧里程碑即使与桌面同名也仅用于追溯本仓计划。独立应用和 SDK 自行发布，桌面只集成 GitHub 最新稳定源包。草稿、工作分支和未发布的主线提交留在各自仓库。

- [桌面 #8 · 站点隔离](https://github.com/ax2/zicode-studio-desktop/issues/8)
- [桌面 #18 · 网页操作确认](https://github.com/ax2/zicode-studio-desktop/issues/18)
- [桌面 #20 · 扩展兼容范围](https://github.com/ax2/zicode-studio-desktop/issues/20)
- [桌面 #1015 · 双机验证](https://github.com/ax2/zicode-studio-desktop/issues/1015)
- [桌面 #1684 · 本机 PDF 拖放](https://github.com/ax2/zicode-studio-desktop/issues/1684)
