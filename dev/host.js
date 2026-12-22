// Exercise the real shell without sending a navigation or search to the network.
export function createHost(library, render, report) {
  const pages = new Map();
  const prefs = { startupMode: "browser", searchEngine: "bing", verticalTabs: false };
  let active, emit = () => {}, sequence = 0;
  const show = () => render(pages.get(active)?.url);
  const unsupported = () => {
    report("此操作需要桌面端 · Desktop only");
    throw Error("Desktop only");
  };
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
    const title = page.url === "about:blank" ? "Studio" : new URL(page.url).hostname;
    const send = (kind, data = {}) => emit({ payload: { kind, tab, ...data } });
    send("navigationStarted");
    send("loading", { url: page.url });
    send("title", { title });
    send("historyChanged", { history: { canGoBack: page.index > 0, canGoForward: page.index < page.urls.length - 1 } });
    send("navigationFinished", { success: true, documentRevision: ++sequence });
    if (active === tab) show();
    if (page.url !== "about:blank" && action !== "restore") await library({ kind: "visit", url: page.url, title });
  }
  async function control(req) {
    const { kind, tab } = req;
    switch (kind) {
      case "status": return { surfaceRevision: 0, tabs: [] };
      case "create":
        pages.set(req.tabId, { index: -1, urls: [], zoom: req.zoom, muted: req.muted });
        return navigate(req.tabId, req.url, req.restore ? "restore" : "create");
      case "close":
        pages.delete(tab);
        if (active === tab) { active = null; show(); }
        return;
      case "navigate": return navigate(tab, req.url);
      case "action":
        if (!["back","forward","reload","stop"].includes(req.action)) return unsupported();
        return navigate(tab, null, req.action);
      case "url": return { url: pages.get(tab).url };
      case "present": active = tab; show(); return;
      case "hide": active = null; show(); return;
      case "menuLanguage": case "focusChrome": case "focusPage": return;
      case "setZoom":
        pages.get(tab).zoom = req.zoom;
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
    notify: report,
    listen: async (_, listener) => { emit = listener; return () => { emit = () => {}; }; },
    async invoke(command, args = {}) {
      switch (command) {
        case "browser_control": return control(args.request);
        case "browser_get_state": {
          const state = await library({ kind: "state" });
          if (!state.session.revision && !state.session.tabs.length) {
            const id = crypto.randomUUID();
            state.session.tabs.push({ id, url: "about:blank", title: "Studio" });
            state.session.activeTab = id;
          }
          return { ...state, ...prefs, private: false, profileName: "Sandbox" };
        }
        case "browser_save_session": return library({ ...args, kind: "save" });
        case "browser_bookmarks": return library({ kind: "bookmarks", request: args.request });
        case "browser_history": return library({ kind: "history", request: args.request });
        case "browser_set_vertical_tabs": prefs.verticalTabs = args.vertical; return;
        case "browser_set_startup_mode": prefs.startupMode = args.mode; return;
        case "browser_set_search_engine": prefs.searchEngine = args.engine; return;
        default: return unsupported();
      }
    },
  };
}
