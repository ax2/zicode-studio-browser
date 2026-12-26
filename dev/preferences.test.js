import { expect, it, vi } from "vitest";
import { resolveBrowserAddress, searchProviders } from "../public/native/browser/browser-address.js";
import { createHost } from "./host.js";
import { memory } from "./library.js";
import templates from "./search-templates.json";

function sandbox(store = memory()) {
  return createHost(store, vi.fn(), vi.fn()).invoke;
}

it("keeps the startup choice in the selected sandbox without replacing other settings or the session", async () => {
  const store = memory();
  const first = sandbox(store);
  const second = sandbox(store);
  expect((await first("browser_get_state")).startupMode).toBe("browser");
  await second("browser_set_search_engine", { engine: "baidu" });
  await second("browser_set_vertical_tabs", { vertical: true });
  const before = await store({ kind: "state" });
  for (const mode of ["workspace", "browser"]) {
    await first("browser_set_startup_mode", { mode });
    expect((await second("browser_get_state")).startupMode).toBe(mode);
    expect(await store({ kind: "state" })).toEqual({ ...before, startupMode: mode });
    expect((await sandbox()("browser_get_state")).startupMode).toBe("browser");
  }
});

it("rejects invalid startup modes and missing or mismatched acknowledgements", async () => {
  const invoke = sandbox();
  await invoke("browser_set_startup_mode", { mode: "workspace" });
  for (const mode of ["", "unknown", "Workspace", null, undefined, false, ["browser"]]) {
    await expect(invoke("browser_set_startup_mode", { mode })).rejects.toThrow();
  }
  expect((await invoke("browser_get_state")).startupMode).toBe("workspace");
  for (const store of [async () => {}, async () => "browser", async () => { throw Error("write failed"); }]) {
    await expect(sandbox(store)("browser_set_startup_mode", { mode: "workspace" })).rejects.toThrow();
  }
});

it("returns every saved provider and keeps it local to the current store", async () => {
  const store = memory();
  const invoke = sandbox(store);
  for (const [engine, , base, key] of searchProviders) {
    expect(await invoke("browser_set_search_engine", { engine })).toBe(engine);
    const state = await sandbox(store)("browser_get_state");
    expect(state.searchEngine).toBe(engine);
    const address = new URL(resolveBrowserAddress("样例 guide + pdf", state.searchEngine));
    expect(address.origin + address.pathname).toBe(base);
    expect(address.searchParams.get(key)).toBe("样例 guide + pdf");
    expect(resolveBrowserAddress("docs.example", state.searchEngine)).toBe("https://docs.example/");
    expect(state.session.revision).toBe(0);
  }
  expect((await sandbox()("browser_get_state")).searchEngine).toBe("bing");
});

it("rejects invalid provider values without losing the last valid choice", async () => {
  const invoke = sandbox();
  await invoke("browser_set_search_engine", { engine: "baidu" });
  for (const engine of ["", "unknown", "DuckDuckGo", ["google"], null, undefined]) {
    await expect(invoke("browser_set_search_engine", { engine })).rejects.toThrow();
  }
  expect((await invoke("browser_get_state")).searchEngine).toBe("baidu");
});

it("propagates a provider write failure to the existing settings menu", async () => {
  const invoke = sandbox(async () => { throw Error("write failed"); });
  await expect(invoke("browser_set_search_engine", { engine: "google" })).rejects.toThrow("write failed");
});

it("uses the saved template until explicit removal, retaining the built-in choice", async () => {
  const store = memory();
  const invoke = sandbox(store);
  const save = template => invoke("browser_set_custom_search_template", { template });
  for (const template of templates.valid) {
    expect(await save(template)).toBe(template);
    expect((await sandbox(store)("browser_get_state")).customSearchTemplate).toBe(template);
  }
  await save(templates.valid[0]);
  await invoke("browser_set_search_engine", { engine: "baidu" });
  const query = "样例 + # & ?";
  const resolve = async () => {
    const state = await invoke("browser_get_state");
    return new URL(resolveBrowserAddress(query, state.searchEngine, state.customSearchTemplate));
  };
  expect([...(await resolve()).searchParams]).toEqual([["group", "guide"], ["q", query]]);
  expect((await sandbox()("browser_get_state")).customSearchTemplate ?? null).toBeNull();
  expect(await save(null)).toBeNull();
  expect((await resolve()).searchParams.get("wd")).toBe(query);
  expect((await invoke("browser_get_state")).session.revision).toBe(0);
});

it("does not mistake missing, invalid or oversized templates for removal", async () => {
  const invoke = sandbox();
  const save = template => invoke("browser_set_custom_search_template", { template });
  const previous = templates.valid[0];
  await save(previous);
  for (const template of [...templates.invalid, previous + "字".repeat(5500), undefined, false]) {
    await expect(save(template)).rejects.toThrow();
  }
  expect((await invoke("browser_get_state")).customSearchTemplate).toBe(previous);
});

it("keeps the tab layout per store, independent of the other window's search settings", async () => {
  const store = memory();
  const first = sandbox(store), second = sandbox(store);
  expect((await second("browser_get_state")).verticalTabs).toBe(false);
  await first("browser_set_search_engine", { engine: "google" });
  const template = templates.valid[0];
  await first("browser_set_custom_search_template", { template });
  const before = await store({ kind: "state" });
  for (const vertical of [true, false]) {
    expect(await second("browser_set_vertical_tabs", { vertical })).toBe(vertical);
    expect(await store({ kind: "state" })).toEqual({ ...before, verticalTabs: vertical });
    expect((await first("browser_get_state")).verticalTabs).toBe(vertical);
    expect((await sandbox()("browser_get_state")).verticalTabs).toBe(false);
  }
});

it("rejects invalid tab layout values and unconfirmed writes", async () => {
  const invoke = sandbox();
  await invoke("browser_set_vertical_tabs", { vertical: true });
  for (const vertical of [0, 1, "false", null, undefined, {}]) {
    await expect(invoke("browser_set_vertical_tabs", { vertical })).rejects.toThrow();
  }
  expect((await invoke("browser_get_state")).verticalTabs).toBe(true);
  for (const store of [async () => {}, async () => true, async () => { throw Error("write failed"); }]) {
    await expect(sandbox(store)("browser_set_vertical_tabs", { vertical: false })).rejects.toThrow();
  }
});
