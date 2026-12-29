import { loadStudioSettings, addStudioSettingsButton } from "../sdk/standalone-settings";
import "../public/native/browser/browser-app.css";
import "../public/native/browser/browser-downloads.css";
import "./shell.css";
import "./sample-find.css";
import { setLocale } from "../public/native/studio-browser-sdk.js";
import { setupBrowserApp } from "../public/native/browser/browser-app.js";
import { createHost } from "./host.js";
import { memory, native as nativeRequest } from "./library.js";
import { withSessionRecovery } from "./session-recovery.js";
import { sampleLinks, sampleText, selectableSample, offlineDrafts } from "./samples.js";
import { createSampleView } from "./sample-find.js";

const studio = await loadStudioSettings();
if (studio.theme) {
  document.documentElement.dataset.theme = studio.theme;
  document.documentElement.style.colorScheme = ["night", "midnight", "dawn"].includes(studio.theme) ? "dark" : "light";
}
const persistent = import.meta.env.MODE === "native";
const zh = (new URLSearchParams(location.search).get("lang") ?? studio.locale) !== "en";
setLocale(zh ? "zh-CN" : "en");
document.documentElement.lang = zh ? "zh-CN" : "en";
const byId = id => document.getElementById(id);
const native = withSessionRecovery(nativeRequest, { bar: byId("devbar"), zh, reload: () => location.reload() });
byId("lang").href = zh ? "?lang=en" : "?lang=zh-CN";
byId("lang").textContent = zh ? "English" : "简体中文";
byId("mode").textContent = (persistent ? "Rust · SQLite" : zh ? "内存模式" : "Memory") +
  (zh ? " / 离线预览草稿，保存笔记需桌面端" : " / Offline preview. Drafts stay here. Save notes in Studio Desktop.");
let timer;
function report(text) {
  byId("notice").textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => { byId("notice").textContent = ""; }, 4000);
}
let displayedPage;
const panel = document.createElement("article");
panel.className = "demo-page";
const onZoom = zoom => { panel.style.zoom = String(zoom); };
function render(url, range) {
  // Each navigation gets a fresh range, including a reload of the same URL.
  // Reattaching this document on resize would also exit element fullscreen.
  if (range && range === displayedPage?.range && panel.isConnected) return displayedPage.view;
  const view = renderPage(url, range);
  displayedPage = range ? { range, view } : undefined;
  return view;
}
function renderPage(url, range) {
  if (!url) { panel.remove(); return; }
  const host = document.querySelector(".browser-viewport");
  const blank = url === "about:blank";
  const label = document.createElement("small");
  label.textContent = blank ? "STUDIO  /  BROWSER" : zh ? "本地示例" : "LOCAL PREVIEW";
  const heading = document.createElement("h1");
  heading.textContent = blank ? (zh ? "离线浏览器工作台" : "Offline browser workspace") : new URL(url).hostname;
  const text = sampleText(url, zh);
  const detail = text ? selectableSample(text, range, zh) : document.createElement("p");
  if (!text) detail.textContent = blank
    ? (zh ? "选择示例，体验读取网页、阅读模式和多标签比较。也可在地址栏输入测试网址。" : "Open a sample to read or compare tabs, or enter a test address.")
    : url;
  const links = document.createElement("div");
  for (const link of sampleLinks(zh)) {
    const button = document.createElement("button");
    button.textContent = link.label;
    button.onclick = () => app.openSource(link.url, () => true).catch(report);
    links.append(button);
  }
  panel.replaceChildren(label, heading, detail, links);
  host.append(panel);
  if (text) return createSampleView(detail.querySelector("textarea"));
}
const app = setupBrowserApp({
  ...createHost(persistent ? native : memory(), render, report, { zh, onZoom }),
  ...offlineDrafts(zh),
});
app.renderContent(byId("app"));
if (import.meta.hot) import.meta.hot.accept(() => location.reload());

const removeSettings = addStudioSettingsButton(document.querySelector("#devbar"));
import.meta.hot?.dispose(removeSettings);
