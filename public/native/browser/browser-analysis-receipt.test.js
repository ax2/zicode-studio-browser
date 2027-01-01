import { fireEvent, getByRole, queryByRole, waitFor } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "../../i18n.js";
import { createBrowserAnalysisArtifacts } from "./browser-analysis-artifact.js";
import { createBrowserModelAssistant } from "./browser-model-assistant.js";

const scope = { sceneId: "example", workspaceId: "guide" };
const capture = { page: { title: "Example", url: "https://docs.example/guide" },
  documentRevision: "guide-1", capturedAt: "2026-12-31T10:11:12Z" };
const model = { provider: "fixture", modelId: "example", fingerprint: "fixture" };
const analysis = { kind: "summary", text: "A reviewed answer", model, generatedAt: "2026-12-31T10:11:13Z" };
const uncertain = "Could not confirm the save. Check Artifacts before trying again.";
const opened = vi.fn();

beforeEach(() => {
  setLocale("en");
  window.addEventListener("zicode:open-artifact", opened);
});
afterEach(() => {
  window.removeEventListener("zicode:open-artifact", opened);
  opened.mockClear();
  document.body.replaceChildren();
  setLocale("zh-CN");
});

function setup() {
  let target = scope;
  const create = vi.fn(async () => ({ artifact: { id: "guide-report" } }));
  const artifacts = createBrowserAnalysisArtifacts({ capture, getTarget: () => target,
    isCurrent: () => true, gateway: { create } });
  return { artifacts, create, switchTo(next) { target = next; } };
}

it.each([
  undefined, {}, { id: 42 }, { id: ["guide"] }, { id: "" }, { id: "  " },
  { id: " report" }, { id: "report\nitem" }, { id: "x".repeat(129) },
  { id: "guide", workspaceId: "other" }, { id: "guide", sceneId: "other" },
])("does not cache an unusable or misdirected receipt (%#)", async artifact => {
  const { create, artifacts } = setup();
  create.mockResolvedValueOnce({ artifact });
  await expect(artifacts.save(analysis)).rejects.toThrow(uncertain);
  expect(create).toHaveBeenCalledOnce();
  const saved = await artifacts.save(analysis);
  expect(saved.id).toBe("guide-report");
  expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
  expect(opened).not.toHaveBeenCalled();
});

it("opens only the acknowledged ID from this preview, even if the gateway object changes", async () => {
  const { create, artifacts } = setup();
  const id = "a".repeat(128);
  const artifact = { id, ...scope };
  create.mockResolvedValueOnce({ artifact });
  const saved = await artifacts.save(analysis);
  artifact.id = "replacement";
  expect(() => artifacts.open({ id })).toThrow();
  expect(() => setup().artifacts.open(saved)).toThrow();
  expect(opened).not.toHaveBeenCalled();
  artifacts.open(saved);
  expect(opened).toHaveBeenCalledOnce();
  expect(opened.mock.calls[0][0].detail).toEqual({ artifactId: id, ...scope });
});

it("keeps a late acknowledgement only for the original destination without rewriting", async () => {
  const { create, artifacts, switchTo } = setup();
  const pending = artifacts.save(analysis);
  switchTo({ ...scope, sceneId: "elsewhere" });
  await expect(pending).rejects.toThrow("destination changed");
  await expect(artifacts.save(analysis)).rejects.toThrow("destination changed");
  switchTo(scope);
  const saved = await artifacts.save(analysis);
  expect(create).toHaveBeenCalledOnce();
  expect(opened).not.toHaveBeenCalled();
  artifacts.open(saved);
  expect(opened.mock.calls[0][0].detail).toEqual({ artifactId: "guide-report", ...scope });
});

it("keeps the reviewed answer, explains uncertainty, and retries only by request", async () => {
  const { create, artifacts, switchTo } = setup();
  create.mockRejectedValueOnce(new Error("Artifacts request timed out"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce({ artifact: { id: " " } });
  const question = document.createElement("textarea");
  question.value = "Explain";
  const ask = vi.fn(async () => analysis);
  const actions = { autoLoad: () => true, ask, load: async () => ({ models: [model], effectiveBrowserModel: model }) };
  const panel = createBrowserModelAssistant({ actions, question, artifacts, isCurrent: () => true,
    setBusy: vi.fn(), prompt: () => "reviewed" });
  const button = name => getByRole(panel.element, "button", { name });
  const open = () => queryByRole(panel.element, "button", { name: "Open saved artifact" });
  document.body.append(panel.element);
  try {
    await waitFor(() => expect(button("Send page and ask").disabled).toBe(false));
    fireEvent.click(button("Send page and ask"));
    const save = await waitFor(() => button("Save analysis to Artifacts"));
    for (let attempt = 1; attempt <= 3; attempt++) {
      fireEvent.click(save);
      await waitFor(() => expect(save.disabled).toBe(false));
      expect(panel.element.textContent).toContain(uncertain);
      expect(open()).toBeNull();
      expect(create).toHaveBeenCalledTimes(attempt);
      expect(opened).not.toHaveBeenCalled();
      expect(getByRole(panel.element, "textbox", { name: "Browser model answer" }).value).toBe(analysis.text);
    }
    setLocale("zh-CN");
    expect(panel.element.textContent).toContain("无法确认是否已保存。请先查看产物，再决定是否重试。");
    setLocale("en");
    fireEvent.click(save);
    await waitFor(() => expect(open()).not.toBeNull());
    expect(create).toHaveBeenCalledTimes(4);
    for (const call of create.mock.calls) expect(call).toEqual(create.mock.calls[0]);
    switchTo(null);
    fireEvent.click(open());
    expect(opened).not.toHaveBeenCalled();
    expect(panel.element.textContent).toContain("destination changed");
    switchTo(scope);
    fireEvent.click(open());
    expect(opened).toHaveBeenCalledOnce();
    expect(panel.element.textContent).not.toContain("destination changed");
    expect(question.value).toBe("Explain");
    expect(ask).toHaveBeenCalledOnce();
  } finally { panel.dispose(); }
});
