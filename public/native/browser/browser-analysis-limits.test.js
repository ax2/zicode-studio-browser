import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { browserAnalysisArtifact } from "./browser-analysis-artifact.js";
import { createBrowserNoteWriter } from "./browser-note-snapshot.js";
import { showBrowserCapture } from "./browser-capture-preview.js";

const model = { provider: "test", modelId: "demo", fingerprint: "test" };
const answer = { text: "Reply", generatedAt: "2026-11-08T12:00:00Z", kind: "analysis", model };
const pageLimit = "Page content was shortened";
const selectionLimit = "Selected text was shortened";
const previous = getLocale();
let panel;

function snapshot(flags) {
  return {
    tab: "guide", capturedAt: "2026-11-08T11:59:00Z", documentRevision: "doc-1",
    page: { title: "Local page", url: "https://read.test/guide", text: "PRIVATE BODY",
      selection: "PRIVATE EXCERPT", ...flags },
  };
}

beforeEach(() => { setLocale("en"); });
afterEach(() => {
  panel?.disposeBrowserModel?.();
  panel = undefined;
  document.body.replaceChildren();
  setLocale(previous);
});

async function savedText(capture, analysis) {
  const readCurrent = vi.fn();
  const writer = createBrowserNoteWriter({
    capture, analysis, readCurrent, getTarget: () => ({ sceneId: "demo", workspaceId: "sandbox" }),
    isCurrent: () => true,
    gateway: { create: async (_s, _w, notebookId, note) => ({ note: { ...note, id: "saved", notebookId } }) },
  });
  const note = await writer.save({ title: "Result", notebookId: "book" });
  expect(readCurrent).not.toHaveBeenCalled();
  const artifact = browserAnalysisArtifact(capture, analysis);
  expect(JSON.stringify([note, artifact])).not.toMatch(/PRIVATE BODY|PRIVATE EXCERPT/);
  expect(note.source.documentRevision).toBe("doc-1");
  return { content: [note.content, artifact.content], provenance: artifact.provenance };
}

it.each([
  ["analysis", false, false, true],
  ["summary", false, true, true],
  ["analysis", false, true, false],
  ["summary", true, true, false],
  ["analysis", true, true, true],
  ["summary", false, false, false],
])("retains %s source limits for selectionOnly=%s, page=%s, selection=%s", async (kind, selectionOnly, textTruncated, selectionTruncated) => {
  const capture = snapshot({ truncated: textTruncated || selectionTruncated, textTruncated, selectionTruncated });
  const { content, provenance } = await savedText(capture, { ...answer, kind, selectionOnly });
  for (const result of content) {
    expect(result.split(pageLimit)).toHaveLength(!selectionOnly && textTruncated ? 2 : 1);
    expect(result.split(selectionLimit)).toHaveLength(selectionTruncated ? 2 : 1);
  }
  expect(Boolean(provenance.source.textTruncated)).toBe(!selectionOnly && textTruncated);
  expect(Boolean(provenance.analysis.selectionTruncated)).toBe(selectionTruncated);
  if (selectionOnly) expect(provenance.analysis).toMatchObject({ selectionOnly: true, selectionTruncated });
});

it("keeps the saved translation's own scope when the original page was partial", async () => {
  const translation = { language: "ja", scope: "selection", truncated: false };
  const { content, provenance } = await savedText(snapshot({ textTruncated: true }), { ...answer, kind: "translation", translation });
  for (const result of content) expect(result).not.toContain(pageLimit);
  expect(provenance.source).not.toHaveProperty("textTruncated");
  expect(provenance.analysis.translation).toEqual(translation);
});

it("keeps legacy combined truncation unattributed and respects explicit selection scope", async () => {
  const snapshotOnly = snapshot({ truncated: true });
  const all = await savedText(snapshotOnly, answer);
  for (const result of all.content) {
    expect(result).toContain("Partial capture");
    expect(result).not.toContain(pageLimit);
    expect(result).not.toContain(selectionLimit);
  }
  expect(all.provenance.source.truncated).toBe(true);
  const selected = await savedText(snapshotOnly, { ...answer, selectionOnly: true });
  for (const result of selected.content) expect(result).not.toContain("Partial capture");
});

it("saves the reviewed flags if a later capture has different limits", async () => {
  const later = snapshot({ textTruncated: true });
  const { content, provenance } = await savedText(later, { ...answer, textLimits: { selectionTruncated: true } });
  for (const result of content) {
    expect(result).toContain(selectionLimit);
    expect(result).not.toContain(pageLimit);
  }
  expect(provenance.analysis.selectionTruncated).toBe(true);
  expect(provenance.source).not.toHaveProperty("textTruncated");
});

async function open(flags) {
  const host = document.createElement("aside"), trigger = document.createElement("button");
  document.body.append(trigger, host);
  const actions = {
    autoLoad: () => true,
    load: async () => ({ revision: "sample", effectiveBrowserModel: model, models: [model] }),
    ask: vi.fn(async () => answer), cancel: vi.fn(),
  };
  panel = showBrowserCapture(snapshot(flags), vi.fn(), vi.fn(), undefined, undefined, false, {
    host, trigger, modelActions: actions, verifyPage: vi.fn(),
  });
  const view = within(panel);
  const question = view.getByRole("textbox", { name: "Question about this page" });
  fireEvent.input(question, { target: { value: "What changed?" } });
  const button = name => view.getByRole("button", { name });
  await waitFor(() => expect(button("Send page and ask").disabled).toBe(false));
  return { actions, button, result: panel.querySelector(".browser-model-assistant"),
    scope: view.getByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" }) };
}

it("retains the completed request's limits on failure and clears unrelated limits on replacement", async () => {
  const { actions, button, result, scope } = await open({ truncated: true, textTruncated: true, selectionTruncated: false });
  button("Send page and ask").click();
  const response = await within(result).findByRole("textbox", { name: "Browser model answer" });
  expect(result.textContent).toContain(pageLimit);
  expect(result.textContent).not.toContain(selectionLimit);
  expect(actions.ask.mock.calls[0][0].prompt).toContain("PRIVATE BODY");
  scope.click();
  actions.ask.mockRejectedValueOnce(Error("module_model_request_timeout"));
  button("Send selection and ask").click();
  await waitFor(() => expect(result.textContent).toContain("timed out"));
  expect(result.textContent).toContain(pageLimit);
  expect(response.value).toBe("Reply");
  actions.ask.mockResolvedValueOnce({ ...answer, text: "Selected" });
  button("Send selection and summarize").click();
  await waitFor(() => expect(response.value).toBe("Selected"));
  expect(result.textContent).not.toContain(pageLimit);
  expect(result.textContent).not.toContain(selectionLimit);
  expect(actions.ask.mock.calls[2][0].prompt).not.toContain("PRIVATE BODY");
  expect(actions.ask).toHaveBeenCalledTimes(3);
});

it("identifies a partial selection in a whole page answer even without a note writer", async () => {
  const { actions, button, result } = await open({ truncated: true, textTruncated: false, selectionTruncated: true });
  button("Send page and summarize").click();
  const response = await within(result).findByRole("textbox", { name: "Browser model answer" });
  const { prompt } = actions.ask.mock.calls[0][0];
  expect(prompt).toContain("PRIVATE BODY");
  expect(prompt).toContain('"selectionTruncated": true');
  expect(result.textContent).toContain(selectionLimit);
  expect(result.textContent).not.toContain(pageLimit);
  response.focus();
  setLocale("zh-CN");
  expect(result.textContent).toContain(t(selectionLimit));
  expect(result.textContent).not.toContain(t(pageLimit));
  expect(document.activeElement).toBe(response);
  expect(actions.ask).toHaveBeenCalledOnce();
});
