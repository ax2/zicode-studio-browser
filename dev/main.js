import { loadStudioSettings, addStudioSettingsButton, standaloneModels } from "../sdk/standalone-settings";
import "../public/native/browser/browser-app.css";
import "../public/native/browser/browser-downloads.css";
import "./shell.css";
import "./workspace-assistant.css";
import { keepAssistantFocusVisible } from "./workspace-assistant.js";
import "./sample-find.css";
import { setupWorkspaceLanguage, workspaceChinese } from "./workspace-language.js";
import { setupBrowserApp } from "../public/native/browser/browser-app.js";
import { createHost } from "./host.js";
import { memory, native as nativeRequest } from "./library.js";
import { sessionConflictLabel, withSessionRecovery } from "./session-recovery.js";
import { sampleLinks, sampleText, selectableSample, offlineDrafts } from "./samples.js";
import { createSampleView } from "./sample-find.js";
import { createSampleViewport } from "./sample-viewport.js";

const studio = await loadStudioSettings();
if (studio.theme) {
  document.documentElement.dataset.theme = studio.theme;
  document.documentElement.style.colorScheme = ["night", "midnight", "dawn"].includes(studio.theme) ? "dark" : "light";
}
const persistent = import.meta.env.MODE === "native";
const byId = id => document.getElementById(id);
const native = withSessionRecovery(nativeRequest, { bar: byId("devbar"), reload: () => location.reload() });
setupWorkspaceLanguage({
  link: byId("lang"), mode: byId("mode"), persistent, defaultLocale: studio.locale,
  onChange() {
    // The SDK chooses the button label when it is mounted.
    removeSettings();
    removeSettings = addStudioSettingsButton(byId("devbar"));
    const hint = byId("browser-startup-mode-hint");
    if (hint) hint.textContent = browserHost.startupModeHint;
    const conflict = byId("devbar").querySelector(".demo-session-conflict");
    if (conflict) conflict.textContent = sessionConflictLabel();
    viewport.localize();
  },
});
let timer;
function report(text) {
  byId("notice").textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => { byId("notice").textContent = ""; }, 4000);
}
const panel = document.createElement("article");
panel.className = "demo-page";
const viewport = createSampleViewport(panel, drawPage);
function drawPage(url, range, documentChinese) {
  const host = document.querySelector(".browser-viewport");
  const blank = url === "about:blank";
  const label = document.createElement("small");
  const heading = document.createElement("h1");
  const text = sampleText(url, documentChinese);
  const detail = text ? selectableSample(text, range, documentChinese) : document.createElement("p");
  const links = document.createElement("div");
  const buttons = sampleLinks(documentChinese).map(link => {
    const button = document.createElement("button");
    button.onclick = () => app.openSource(link.url, () => true).catch(report);
    links.append(button);
    return button;
  });
  function localize() {
    const zh = workspaceChinese();
    label.textContent = blank ? "STUDIO  /  BROWSER" : zh ? "本地示例" : "LOCAL PREVIEW";
    heading.textContent = blank ? (zh ? "离线浏览器工作台" : "Offline browser workspace") : new URL(url).hostname;
    if (text) detail.setInterfaceLanguage(zh);
    else detail.textContent = blank
      ? (zh ? "选择示例，体验读取网页、阅读模式和多标签比较。也可在地址栏输入测试网址。" : "Open a sample to read or compare tabs, or enter a test address.")
      : url;
    sampleLinks(zh).forEach((link, i) => { buttons[i].textContent = link.label; });
  }
  localize();
  panel.replaceChildren(label, heading, detail, links);
  host.append(panel);
  const view = text ? createSampleView(detail.querySelector("textarea")) : undefined;
  return { view, localize };
}
const browserHost = createHost(persistent ? native : memory(), viewport.render, report, { onZoom: viewport.onZoom });
const models = standaloneModels();
const pending = new Map();
const modelGateway = {
  standaloneModels: true,
  openModelSettings: models.openSettings,
  async call(op, params) {
    if (op === "cancel_browser_model_request") {
      pending.get(params.requestId)?.abort();
      return { ok: true };
    }
    if (op === "browser_model_request") {
      if (params.image !== undefined) throw Error("module_model_image_unsupported");
      const control = new AbortController();
      pending.set(params.requestId, control);
      try {
        const data = await models.request({ prompt: params.prompt, confirmed: params.confirmed,
          revision: params.expectedRevision, fingerprint: params.expectedModelFingerprint, signal: control.signal });
        return { ok: true, data };
      } finally { pending.delete(params.requestId); }
    }
    if (!["get_module_models", "save_module_model"].includes(op)) throw Error("module_model_operation_invalid");
    const list = op === "save_module_model" ? await models.select(params.selection, params.expectedRevision) : await models.load();
    return { ok: true, data: { ...list, browser: list.selection, effectiveBrowserModel: list.effective } };
  },
};
// The SDK resolves the model scene. Drafts still belong to the same local preview session.
const app = setupBrowserApp({
  ...browserHost,
  ...offlineDrafts(),
  ...((studio.preferences || studio.effective) && { modelGateway }),
});
app.renderContent(byId("app"));
const assistant = byId("app").querySelector(".browser-assistant");
if (assistant) {
  const stopAssistantLayout = keepAssistantFocusVisible(assistant);
  import.meta.hot?.dispose(stopAssistantLayout);
}
if (import.meta.hot) import.meta.hot.accept(() => location.reload());

let removeSettings = addStudioSettingsButton(byId("devbar"));
import.meta.hot?.dispose(() => removeSettings());
