import { afterEach, expect, it, vi } from "vitest";
import { prepareBrowserDraft } from "../public/native/browser/browser-chat-draft.js";

const setup = vi.hoisted(() => vi.fn(() => ({ renderContent: vi.fn() })));
vi.mock("../public/native/browser/browser-app.js", () => ({ setupBrowserApp: setup }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setup.mockClear();
  document.body.replaceChildren();
  vi.resetModules();
});

async function workspace(mode) {
  document.body.innerHTML = '<header id="devbar"><span id="mode"></span><a id="lang"></a></header><div id="notice"></div><main id="app"></main>';
  const model = { provider: "fixture", modelId: "guide", kind: "text", name: "Sample", alias: "Reading",
    fingerprint: "guide-v1", supportsImages: false };
  const choice = { mode: "studio", provider: model.provider, modelId: model.modelId };
  if (mode === "local") {
    model.provider = "app-local";
    model.name = "Reading · model.example";
  }
  const preferences = { revision: "test-1", choices: mode === "alias" ? { text: choice } : {} };
  const settings = { scene: "sample", status: "shared", preferences, models: [model], resolved: { text: model } };
  if (mode === "empty") { settings.models = []; settings.resolved = {}; }
  if (mode === "local") {
    settings.models = [];
    preferences.choices.text = { mode, modelId: model.modelId, alias: model.alias, endpoint: "https://model.example/api" };
  }
  const requests = [];
  vi.stubGlobal("fetch", vi.fn(async (url, options) => {
    if (url === "/__studio/settings") return Response.json(settings, { status: mode === "offline" ? 503 : 200 });
    requests.push({ url, body: JSON.parse(options.body) });
    return Response.json({ text: "Reviewed reply", model });
  }));
  await import("./main.js");
  return { ...setup.mock.calls[0][0], requests, model };
}

it.each(["empty", "alias", "local", "offline"])("retains the local draft handoff with %s settings", async mode => {
  const { getTarget, onPrepareDraft, modelGateway, requests } = await workspace(mode);
  expect(Boolean(modelGateway)).toBe(mode !== "offline");
  const capture = { tab: "guide", documentRevision: "guide-1", page: { url: "https://docs.example/guide", text: "Review" } };
  const readCurrent = vi.fn(async () => capture);
  const handoff = vi.fn();
  await prepareBrowserDraft({ capture, readCurrent, getTarget, handoff, isCurrent: () => true,
    attachments: { question: "What changed?" } });
  expect(readCurrent).toHaveBeenCalledOnce();
  expect(handoff.mock.calls[0][0].prompt).toContain("What changed?");
  expect(handoff.mock.calls[0][0].isCurrent()).toBe(true);
  expect(onPrepareDraft).toBeTypeOf("function");
  expect(getTarget().workspaceId).toBeUndefined();
  expect(requests).toEqual([]);
});

it.each(["alias", "local"])("checks the %s destination, confirmation, model and revision before sending", async mode => {
  const { modelGateway, requests, model } = await workspace(mode);
  const { data } = await modelGateway.call("get_module_models");
  expect(data.effectiveBrowserModel).toEqual(model);
  expect(JSON.stringify(data)).not.toContain("https://model.example/api");
  expect(data.browser).toEqual({ provider: model.provider, modelId: model.modelId });
  const input = { requestId: "fixture", prompt: "Reviewed", confirmed: true,
    expectedRevision: data.revision, expectedModelFingerprint: model.fingerprint };
  for (const change of [{ confirmed: false }, { expectedRevision: "stale" }, { expectedModelFingerprint: "different" }]) {
    await expect(modelGateway.call("browser_model_request", { ...input, ...change })).rejects.toThrow("module_model_config_changed");
  }
  await expect(modelGateway.call("browser_model_request", { ...input, image: "fixture" })).rejects.toThrow("module_model_image_unsupported");
  expect(requests).toEqual([]);
  const reply = await modelGateway.call("browser_model_request", input);
  expect(reply.data.text).toBe("Reviewed reply");
  expect(requests).toEqual([{ url: "/__studio/model-preferences", body: {
    action: "request", scene: "sample", kind: "text", prompt: "Reviewed", confirmed: true,
    expectedRevision: "test-1", expectedModelFingerprint: model.fingerprint,
  } }]);
});
