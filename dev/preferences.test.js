import { expect, it, vi } from "vitest";
import { resolveBrowserAddress, searchProviders } from "../public/native/browser/browser-address.js";
import { createHost } from "./host.js";
import { memory } from "./library.js";

function sandbox(store = memory()) {
  return createHost(store, vi.fn(), vi.fn()).invoke;
}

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
