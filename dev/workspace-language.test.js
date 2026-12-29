import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getLocale, setLocale } from "../public/native/studio-browser-sdk.js";
import { setupWorkspaceLanguage } from "./workspace-language.js";
import { setupBrowserApp } from "../public/native/browser/browser-app.js";

vi.mock("../public/native/browser/browser-app.js", () => ({
  setupBrowserApp: vi.fn(() => ({ renderContent: vi.fn(), openSource: vi.fn(async () => {}) })),
}));

const previous = getLocale(), original = location.href;
beforeEach(() => {
  history.replaceState({ test: true }, "", "/?demo=1&lang=zh-CN#sample");
  document.body.innerHTML = '<header id="devbar"><span id="mode"></span><span id="notice"></span><a id="lang"></a></header><main id="app"><div class="browser-viewport"></div></main>';
});
afterEach(() => {
  document.body.replaceChildren();
  setLocale(previous);
  history.replaceState(null, "", original);
});

it.each([["/?demo=1", "en"], ["/?lang=zh-CN", "zh-CN"]])(
  "uses the SDK locale unless the URL overrides it at %s", (path, expected) => {
    history.replaceState(null, "", path);
    setupWorkspaceLanguage({
      link: document.getElementById("lang"), mode: document.getElementById("mode"),
      defaultLocale: "en", onChange: vi.fn(),
    });
    expect(getLocale()).toBe(expected);
    expect(document.documentElement.lang).toBe(expected);
  },
);

it("keeps a live session and its document in place when the workspace language changes", async () => {
  await import("./main.js");
  const { invoke } = setupBrowserApp.mock.calls[0][0];
  const control = request => invoke("browser_control", { request });
  const state = () => invoke("browser_get_state");
  const tab = (await state()).session.tabs[0].id;
  const url = "https://docs.example/";
  await invoke("browser_save_session", { tabs: [{ id: tab, url, title: "Docs" }], activeTab: tab, expectedRevision: 0 });
  await control({ kind: "create", tabId: tab, url });
  await control({ kind: "present", tab });
  const first = await state();
  const link = document.getElementById("lang");
  const field = document.querySelector(".demo-sample textarea");
  document.querySelector(".demo-sample button").click();
  const selected = field.value.slice(field.selectionStart, field.selectionEnd);
  expect(selected).toContain("12 篇指南");
  const read = () => invoke("browser_capture_page", { tab, expectedUrl: url });
  const source = await read();
  const click = () => link.dispatchEvent(new MouseEvent("click", { cancelable: true, bubbles: true }));
  expect(click()).toBe(false);
  expect(location.search).toBe("?demo=1&lang=en");
  expect(location.hash).toBe("#sample");
  expect(history.state).toEqual({ test: true });
  expect(document.documentElement.lang).toBe("en");
  expect(link.textContent).toBe("简体中文");
  const settings = () => [...document.querySelectorAll("#devbar button")].map(button => button.textContent);
  expect(settings()).toEqual(["Studio settings"]);
  expect(document.getElementById("mode").textContent).toContain("Memory");
  expect(document.querySelector(".demo-sample textarea")).toBe(field);
  expect(field.getAttribute("aria-label")).toBe("Sample text");
  expect(document.querySelector(".demo-sample button").textContent).toBe("Clear selection");
  expect(await state()).toEqual(first);
  expect(await read()).toMatchObject({
    documentRevision: source.documentRevision,
    page: { text: field.value, selection: selected },
  });
  await control({ kind: "action", action: "selectAll", tab });
  expect((await read()).page.selection).toBe(field.value);
  await control({ kind: "action", action: "reload", tab });
  expect((await read()).page.text).toContain("12 guides");
  expect((await read()).page.selection).toBe("");
  expect(click()).toBe(false);
  expect(location.search).toBe("?demo=1&lang=zh-CN");
  expect(settings()).toEqual(["Studio 设置"]);
  expect(document.getElementById("mode").textContent).toContain("内存模式");
  expect(document.querySelector(".demo-sample button").textContent).toBe("选取首句");
  document.querySelector(".demo-sample button").click();
  expect((await read()).page.selection).toMatch(/12 guides.*debugging\.$/);
  expect(setupBrowserApp).toHaveBeenCalledTimes(1);

  // A modified click is still a normal link for opening a separate workspace.
  const modified = new MouseEvent("click", { ctrlKey: true, bubbles: true, cancelable: true });
  link.addEventListener("click", event => {
    expect(event.defaultPrevented).toBe(false);
    event.preventDefault();
  }, { once: true });
  link.dispatchEvent(modified);
  expect(document.documentElement.lang).toBe("zh-CN");
});
