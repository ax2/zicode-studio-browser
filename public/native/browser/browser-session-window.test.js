import { waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { setupBrowserApp } from "./browser-app.js";
import { t } from "../studio-browser-sdk.js";

let app;
const dialogs = HTMLDialogElement.prototype;
const original = { showModal: dialogs.showModal, close: dialogs.close };
afterEach(async () => {
  try { await app?.canDeactivate(); }
  finally {
    app = null;
    Object.assign(dialogs, original);
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

async function mount() {
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ x: 50, y: 80, width: 900, height: 600 });
  dialogs.showModal = function () { this.open = true; };
  dialogs.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  let emit;
  const calls = [];
  const tab = { id: "first", title: "Guide", url: "https://docs.example/guide" };
  const session = { revision: 1, activeTab: tab.id, tabs: [tab], closedTabs: [] };
  app = setupBrowserApp({
    listen: async (_, listener) => { emit = payload => listener({ payload }); },
    invoke: async (command, args) => {
      if (command === "browser_get_state") return { profileId: "sandbox", session: structuredClone(session) };
      if (command === "browser_save_session") {
        expect(args.expectedRevision).toBe(session.revision);
        session.revision++;
        session.tabs = args.tabs;
        return structuredClone(session);
      }
      if (command === "browser_control") {
        calls.push(args.request.kind);
        if (args.request.kind === "status") return { surfaceRevision: 0, tabs: [] };
      }
      return {};
    },
  });
  const root = document.createElement("main");
  document.body.append(root);
  app.renderContent(root);
  await waitFor(() => expect(calls).toContain("present"));
  const exchange = () => root.querySelector('[data-i18n-text="Exchange saved tabs"]').click();
  return { emit, root, exchange, session };
}

it("does not present a different window's saved pages as this window's selection", async () => {
  const { root, exchange, session } = await mount();
  session.revision++;
  session.tabs[0].url = "https://other.example/";
  exchange();
  await waitFor(() => expect(root.querySelector(".browser-footer [role=status]").textContent)
    .toContain(t("The browser window changed. Reload this window before exchanging tabs.")));
  expect(document.querySelector(".browser-session-transfer")).toBeNull();
  expect(root.querySelector(".browser-address").value).toBe("https://docs.example/guide");
  expect(session.revision).toBe(2);
});

it("finishes a pending address update before showing the session selection", async () => {
  const { emit, exchange, session } = await mount();
  emit({ kind: "loading", tab: "first", url: "https://docs.example/manual?topic=two" });
  exchange();
  await waitFor(() => expect(document.querySelector(".browser-session-transfer bdi")?.textContent)
    .toBe("https://docs.example/manual"));
  expect(session.revision).toBe(2);
  expect(session.tabs[0].url).toBe("https://docs.example/manual?topic=two");
});
