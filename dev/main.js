import "../public/native/browser/browser-app.css";
import "../public/native/browser/browser-downloads.css";
import "./shell.css";
import { setLocale } from "../public/native/studio-browser-sdk.js";
import { setupBrowserApp } from "../public/native/browser/browser-app.js";
import { createHost } from "./host.js";
import { memory, native } from "./library.js";

const persistent = import.meta.env.MODE === "native";
const zh = new URLSearchParams(location.search).get("lang") !== "en";
setLocale(zh ? "zh-CN" : "en");
document.documentElement.lang = zh ? "zh-CN" : "en";
const byId = id => document.getElementById(id);
byId("lang").href = zh ? "?lang=en" : "?lang=zh-CN";
byId("lang").textContent = zh ? "English" : "简体中文";
byId("mode").textContent = (persistent ? "Rust · SQLite" : zh ? "内存模式" : "Memory") +
  (zh ? " / 离线调试，不访问外部网站" : " / Offline sandbox, no external navigation");
let timer;
function report(text) {
  byId("notice").textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => { byId("notice").textContent = ""; }, 4000);
}
const panel = document.createElement("article");
panel.className = "demo-page";
function render(url) {
  if (!url) { panel.remove(); return; }
  const host = document.querySelector(".browser-viewport");
  const blank = url === "about:blank";
  const label = document.createElement("small");
  label.textContent = blank ? "STUDIO  /  BROWSER" : "LOCAL PREVIEW";
  const heading = document.createElement("h1");
  heading.textContent = blank ? (zh ? "离线浏览器工作台" : "Offline browser workspace") : new URL(url).hostname;
  const detail = document.createElement("p");
  detail.textContent = blank
    ? (zh ? "选择示例，或在地址栏输入网址。可测试前进、后退、书签和历史记录。" : "Choose a sample or type an address to test navigation, bookmarks and history.")
    : url;
  const links = document.createElement("div");
  for (const [title, path] of [["Studio", "studio"], [zh ? "开发文档" : "Docs","docs"], [zh ? "阅读清单" : "Reading","reading"]]) {
    const button = document.createElement("button");
    button.textContent = title;
    button.onclick = () => app.openSource("https://" + path + ".example/", () => true).catch(report);
    links.append(button);
  }
  panel.replaceChildren(label, heading, detail, links);
  host.append(panel);
}
const app = setupBrowserApp(createHost(persistent ? native : memory(), render, report));
app.renderContent(byId("app"));
if (import.meta.hot) import.meta.hot.accept(() => location.reload());
