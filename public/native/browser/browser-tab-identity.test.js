import { afterEach, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../studio-browser-sdk.js";
import { setupBrowserApp } from "./browser-app.js";
import { createBrowserTabLabeler } from "./browser-tab-identity.js";

let app;
const original = getLocale();
afterEach(async () => {
  await app?.canDeactivate();
  app = undefined;
  document.body.replaceChildren();
  setLocale(original);
  vi.unstubAllGlobals();
});

const tab = (index, url, data = {}) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  title: "Docs", url, zoom: 1, muted: false, ...data,
});
async function mount(tabs) {
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  const invoke = async (command, args) => {
    if (command === "browser_get_state") return { startupMode: "browser", session: { revision: 1, activeTab: tabs[0].id, tabs } };
    if (command === "browser_control" && args.request.kind === "status") return { surfaceRevision: 0, tabs: [] };
    return {};
  };
  app = setupBrowserApp({ invoke, listen: async () => {} });
  const root = document.createElement("main");
  document.body.append(root);
  app.renderContent(root);
  await waitFor(() => expect(root.querySelectorAll('[role="tab"]')).toHaveLength(tabs.length));
  return [...root.querySelectorAll(".browser-tab")];
}

it("identifies repeated titles and exact copies on each action across a locale switch", async () => {
  const group = { id: "guides", name: "Open" };
  const tabs = [
    tab(1, "https://docs.example/start", { pinned: true }),
    tab(2, "https://docs.example/start", { pinned: true }),
    tab(3, "https://docs.example/%E6%8C%87%E5%8D%97?q=omit#skip", { group, muted: true }),
    tab(4, "https://docs.example/help", { group, muted: true }),
    tab(5, "https://docs.example/end"),
  ];
  const rows = await mount(tabs);
  const focused = rows[2].querySelector(".browser-tab-unmute");
  focused.focus();
  for (const locale of ["en", "zh-CN", "en"]) {
    setLocale(locale);
    const paths = ["start", "start", "指南", "help", "end"];
    for (const [index, row] of rows.entries()) {
      for (const button of row.querySelectorAll("button")) {
        for (const text of [button.title, button.getAttribute("aria-label")]) {
          expect(text).toContain(`#${index + 1}`);
          expect(text).toContain(`https://docs.example/${paths[index]}`);
          expect(text).not.toMatch(/omit|skip/);
        }
      }
      const title = row.querySelector('[role="tab"]');
      expect(title.getAttribute("aria-description")).toContain("Alt+Shift");
      if (index < 2) expect(title.getAttribute("aria-label")).toContain(t("Pinned tab"));
      if (tabs[index].group) expect(title.getAttribute("aria-label")).toContain("Open");
    }
    expect(focused.getAttribute("aria-label")).toContain(t("Unmute tab"));
    expect(document.activeElement).toBe(focused);
  }
  expect(tabs[2].url).toBe("https://docs.example/%E6%8C%87%E5%8D%97?q=omit#skip");
});

it("leaves distinct titles and their existing control labels alone", async () => {
  const [row] = await mount([tab(1, "https://docs.example/path"), tab(2, "https://docs.example/next", { title: "Next" })]);
  const button = row.querySelector('[role="tab"]');
  expect(button.title).toBe("https://docs.example/path");
  expect(button.getAttribute("aria-label")).toBe("Docs");
  expect(row.querySelector(".browser-tab-close").title).toBe(`${t("Close tab")} (Ctrl+W)`);
});

function actionLabels(tabs) {
  const apply = createBrowserTabLabeler(tabs);
  return tabs.map(({ id }) => {
    const row = document.createElement("div");
    row.dataset.browserTabId = id;
    row.innerHTML = '<button role="tab"></button><button class="browser-tab-close"></button><button class="browser-tab-unmute"></button>';
    apply(row);
    return [...row.children].flatMap(button => [button.title, button.getAttribute("aria-label")]);
  });
}

it.each([
  ["file:///example/hidden", {}],
  ["about:blank", {}],
  ["https://studio-local-pdf.invalid/hidden", {}],
  ["https://test@docs.example/hidden", {}],
  ["https://docs.example/hidden", { localPdf: true }],
  ["https://docs.example/hidden", { localDocument: true }],
])("only uses position for restricted addresses %s %j", (url, data) => {
  const pair = [tab(1, url, data), tab(2, url, data)];
  for (const [index, labels] of actionLabels(pair).entries()) {
    for (const text of labels) {
      expect(text).toContain(`#${index + 1}`);
      expect(text).not.toMatch(/file:|about:|https:|hidden|example|invalid/);
    }
  }
});

it("does not put a raw fallback address back into the hint", () => {
  const url = "https://docs.example/start?q=omit#skip";
  for (const text of actionLabels([tab(1, url, { title: "" }), tab(2, url, { title: url })]).flat()) {
    expect(text).toContain("https://docs.example/start");
    expect(text).not.toMatch(/omit|skip/);
  }
});

it("distinguishes query-only variants in strip order without rewriting equivalent titles", () => {
  const a = tab(1, "https://docs.example/same?one", { title: "Café  Notes" });
  const b = tab(2, "https://docs.example/same?two", { title: "Cafe\u0301 Notes" });
  for (const pair of [[a, b], [b, a]]) {
    for (const [index, labels] of actionLabels(pair).entries()) {
      for (const text of labels) {
        expect(text).toContain(`#${index + 1} · https://docs.example/same`);
        expect(text).not.toContain("?");
      }
      expect(labels[1]).toContain(pair[index].title);
    }
  }
});
