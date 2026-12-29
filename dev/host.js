import { createSampleFind } from "./sample-find.js";
import { sampleLinks, sampleText } from "./samples.js";
import { chooseBookmarkFile } from "./bookmark-import.js";
import { downloadBookmarks } from "./bookmark-export.js";
import { workspaceChinese } from "./workspace-language.js";

import { zoomSteps } from "../public/native/browser/browser-page-controls.js";

function validZoom(value) {
  return Number.isFinite(value) && value >= zoomSteps[0] && value <= zoomSteps.at(-1);
}

// Exercise the real shell without sending a navigation or search to the network.
export function createHost(library, render, report, { zh: fixedLanguage, onZoom = () => {} } = {}) {
  const chinese = () => fixedLanguage ?? workspaceChinese();
  const pages = new Map();
  const prefs = { startupMode: "browser", searchEngine: "bing", verticalTabs: false };
  const find = createSampleFind();
  let active, view, emit = () => {}, sequence = 0;
  function show(bounds) {
    const page = pages.get(active);
    view = render(page?.url, page?.range, page?.chinese);
    find.present(active, view, page?.zoom, bounds);
  }
  const unsupported = () => {
    report("此操作需要桌面端 · Desktop only");
    throw Error("Desktop only");
  };
  async function fullscreen(enabled) {
    const zh = chinese();
    const root = document.documentElement;
    const active = document.fullscreenElement === root;
    if (enabled === undefined || enabled === active) return { fullscreen: active };
    if (typeof enabled !== "boolean") throw Error("Invalid fullscreen setting");
    if (!active && document.fullscreenElement) {
      throw Error(zh ? "请先退出其他内容的全屏模式。" : "Exit the other fullscreen view first.");
    }
    if (!document.exitFullscreen || (enabled && (!document.fullscreenEnabled || !root.requestFullscreen))) {
      throw Error(zh ? "此浏览器未启用全屏功能。" : "Fullscreen is unavailable in this browser.");
    }
    const failure = enabled
      ? (zh ? "未能进入全屏，请检查浏览器权限。" : "Could not enter fullscreen. Check your browser permissions.")
      : (zh ? "未能退出全屏，请按 Esc。" : "Could not exit fullscreen. Press Esc.");
    try {
      if (enabled) await root.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      throw Error(failure);
    }
    if ((document.fullscreenElement === root) !== enabled) throw Error(failure);
    return { fullscreen: enabled };
  }
  async function navigate(tab, url, action) {
    const page = pages.get(tab);
    if (!page) throw Error("Unknown tab");
    if (action === "back" && page.index > 0) page.index--;
    if (action === "forward" && page.index + 1 < page.urls.length) page.index++;
    if (url) {
      if (url !== "about:blank") {
        const parsed = new URL(url);
        if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw Error("Unsupported address");
      }
      page.urls.splice(++page.index, Infinity, url);
    }
    page.url = page.urls[page.index];
    // Selections and Find offsets belong to the text of this document, even
    // when the user switches the workspace language while it is loaded.
    page.chinese = chinese();
    find.clear(tab);
    page.range = { start: 0, end: 0 };
    const title = page.url === "about:blank" ? "Studio" : new URL(page.url).hostname;
    const send = (kind, data = {}) => emit({ payload: { kind, tab, ...data } });
    send("navigationStarted");
    send("loading", { url: page.url });
    send("title", { title });
    send("historyChanged", { history: { canGoBack: page.index > 0, canGoForward: page.index < page.urls.length - 1 } });
    page.documentRevision = ++sequence;
    send("navigationFinished", { success: true, documentRevision: page.documentRevision });
    if (active === tab) show();
    if (page.url !== "about:blank" && action !== "restore") await library({ kind: "visit", url: page.url, title });
  }
  function readSample({ tab, expectedUrl }, article) {
    const zh = chinese();
    const page = pages.get(tab);
    if (!page || expectedUrl !== page.url) throw Error(zh ? "网页已变化，请重新读取。" : "Page changed. Read it again.");
    const text = sampleText(page.url, page.chinese);
    if (!text) throw Error(zh ? "请先打开本地示例页。" : "Open a local sample page first.");
    const links = sampleLinks(page.chinese);
    // Store offsets per navigation. Only the fixed sample supplies the selected text.
    const { start, end } = page.range;
    const selection = text.slice(start, end);
    const content = article ? { blocks: [
      { kind: "paragraph", text },
      ...links.map(({ label, url }) => ({ kind: "bullet", text: label, links: [{ start: 0, end: label.length, url }] })),
    ] } : { text, selection, links };
    return {
      tab, documentRevision: page.documentRevision, capturedAt: new Date().toISOString(),
      page: { title: new URL(page.url).hostname, url: page.url, truncated: false, ...content },
    };
  }
  let exchange, exchangeTarget;
  async function control(req) {
    const { kind, tab } = req;
    switch (kind) {
      case "sessionTransfer": {
        const { createSessionTransfer } = await import("./session-transfer.js");
        exchange ??= createSessionTransfer(library);
        return exchange(req.request, exchangeTarget);
      }
      case "status": return { surfaceRevision: 0, tabs: [] };
      case "fullscreen": return fullscreen(req.enabled);
      case "create":
        pages.set(req.tabId, { index: -1, urls: [], zoom: validZoom(req.zoom) ? req.zoom : 1, muted: req.muted });
        return navigate(req.tabId, req.url, req.restore ? "restore" : "create");
      case "close":
        find.clear(tab);
        pages.delete(tab);
        if (active === tab) { active = null; show(); }
        return;
      case "navigate": return navigate(tab, req.url);
      case "action":
        if (req.action === "selectAll") {
          const page = pages.get(tab);
          const text = sampleText(page?.url, page?.chinese);
          if (tab !== active || !text || !view?.selectAll?.(text)) {
            throw Error(chinese() ? "请先打开本地示例页。" : "Open a local sample page first.");
          }
          return;
        }
        if (!["back","forward","reload","stop"].includes(req.action)) return unsupported();
        return navigate(tab, null, req.action);
      case "url": return { url: pages.get(tab).url };
      case "present":
        if (!pages.has(tab)) throw Error("Unknown tab");
        active = tab;
        onZoom(pages.get(tab).zoom);
        show(req.bounds);
        return;
      case "hide": active = null; show(); return;
      case "menuLanguage": case "focusChrome": return;
      case "focusPage":
        if (active === tab) view?.focus?.();
        return;
      case "findStart": case "findStep": case "findStatus": case "findStop": {
        const page = pages.get(tab);
        return find.control(req, active, sampleText(page?.url, page?.chinese), view);
      }
      case "setZoom":
        if (!validZoom(req.zoom)) throw Error("Invalid page zoom");
        pages.get(tab).zoom = req.zoom;
        // Keep the live field and its selection. Changes made while a menu
        // hides the page are applied the next time that tab is presented.
        if (tab === active) {
          onZoom(req.zoom);
          find.present(tab, view, req.zoom);
        }
        return control({ kind: "pageSettings", tab });
      case "setMuted":
        pages.get(tab).muted = req.muted;
        return control({ kind: "pageSettings", tab });
      case "pageSettings": {
        const { zoom, muted } = pages.get(tab);
        return { zoom, muted };
      }
      default: return unsupported();
    }
  }
  return {
    nativeSurface: false,
    get startupModeHint() {
      return chinese() ? "仅用于离线测试，桌面端的启动设置保持不变。"
        : "For offline testing only. Studio Desktop keeps its own startup setting.";
    },
    notify: report,
    listen: async (_, listener) => { emit = listener; return () => { emit = () => {}; }; },
    async invoke(command, args = {}) {
      switch (command) {
        case "browser_control": return control(args.request);
        case "browser_capture_page": return readSample(args, false);
        case "browser_read_article": return readSample(args, true);
        case "browser_get_state": {
          const state = await library({ kind: "state" });
          exchangeTarget = { profileId: state.profileId, revision: state.session.revision };
          if (!state.session.revision && !state.session.tabs.length) {
            const id = crypto.randomUUID();
            state.session.tabs.push({ id, url: "about:blank", title: "Studio" });
            state.session.activeTab = id;
          }
          return { ...prefs, ...state, private: false, profileName: "Sandbox" };
        }
        case "browser_save_session": return library({ ...args, kind: "save" });
        case "browser_bookmark_file":
          if (args.request.kind === "import") return chooseBookmarkFile();
          if (["export", "exportFolders"].includes(args.request.kind)) return downloadBookmarks(library, args.request);
          return unsupported();
        case "browser_bookmarks": {
          const command = { kind: "bookmarks", request: args.request };
          if (args.request.kind === "save") {
            if (args.request.folders.length > 1000) throw Error("Too many bookmark folders");
            // Both sandboxes must fit through the native development bridge.
            if (new TextEncoder().encode(JSON.stringify(command)).length > 4 * 1024 * 1024) {
              throw Error("Bookmarks exceed storage limit");
            }
          }
          return library(command);
        }
        case "browser_history": return library({ kind: "history", request: args.request });
        case "browser_set_vertical_tabs": {
          try {
            const saved = await library({ kind: "setVerticalTabs", vertical: args.vertical });
            if (typeof saved !== "boolean" || saved !== args.vertical) throw Error("invalid_preference");
            return saved;
          } catch (cause) {
            throw Error(chinese() ? "无法保存标签栏布局，已保留原设置。" : "Could not save the tab layout. Your previous layout was kept.", { cause });
          }
        }
        case "browser_set_startup_mode": {
          const { mode } = args;
          if (mode !== "browser" && mode !== "workspace") throw Error("invalid_preference");
          const saved = await library({ kind: "setStartupMode", mode });
          if (saved !== mode) throw Error("invalid_preference");
          return saved;
        }
        case "browser_set_search_engine": return library({ kind: "setSearchEngine", engine: args.engine });
        case "browser_set_custom_search_template":
          return args.template === null
            ? library({ kind: "removeCustomSearchTemplate" })
            : library({ kind: "setCustomSearchTemplate", template: args.template });
        default: return unsupported();
      }
    },
  };
}
