import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { browserDraftPrompt, browserPageRequest } from "./browser-chat-draft.js";
import { ArtifactGateway } from "../studio-browser-sdk.js";
import { browserAnalysisArtifact, createBrowserAnalysisArtifacts } from "./browser-analysis-artifact.js";
import { createBrowserNoteWriter } from "./browser-note-snapshot.js";
import { showBrowserCapture } from "./browser-capture-preview.js";

const model = { provider: "test", modelId: "demo", fingerprint: "test" };
const answer = { text: "Reply", generatedAt: "2026-11-08T12:00:00Z", kind: "analysis", model };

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
  expect(JSON.stringify([note, artifact])).not.toMatch(/PRIVATE|secret\.test|local-locator/);
  expect(note.source.documentRevision).toBe("doc-1");
  return { content: [note.content, artifact.content], provenance: artifact.provenance };
}

const link = { label: "PRIVATE LINK", url: "https://secret.test/link" };
const table = { caption: "PRIVATE TABLE", rows: [["PRIVATE CELL"]] };
const image = { url: "https://secret.test/image", alt: "PRIVATE PIXELS", locator: "local-locator" };
const frame = { title: "PRIVATE FRAME", text: "PRIVATE WORDS", url: "https://read.test/frame",
  links: [link], linksTruncated: true, tables: [table], tablesTruncated: false, imagesTruncated: true };

const mixed = { links: [link, { ...link, label: "Selected" }], linksTruncated: true,
  tables: [table, table], tablesTruncated: false,
  metadata: { language: "en", description: "PRIVATE DESCRIPTION" }, images: [image], imagesTruncated: true,
  frames: [frame, frame], framesOmitted: true };

function parse(prompt) {
  return JSON.parse(prompt.slice(prompt.indexOf("{")));
}

it("reports only included material and separates choosing a subset from an incomplete capture", async () => {
  const capture = snapshot(mixed);
  const options = {
    includeLinks: true, linkIndexes: [1], includeTables: true, tableIndexes: [0],
    includeMedia: true, includeFrames: true, frameIndexes: [1], includeFrameLinks: true,
    imageText: [{ source: image, pageUrl: capture.page.url, documentRevision: capture.documentRevision,
      text: "PRIVATE OCR", truncated: true, capturedAt: capture.capturedAt }],
  };
  const { prompt, attachments } = browserPageRequest(capture, options);
  expect(prompt).toBe(browserDraftPrompt(capture, options));
  const sent = parse(prompt);
  expect(sent.links).toEqual([{ label: "Selected", url: link.url }]);
  expect(sent.tables).toHaveLength(1);
  expect(sent.frames[0].links).toHaveLength(1);
  expect(sent.imageText[0].text).toBe("PRIVATE OCR");
  expect(sent).not.toHaveProperty("attachments");
  expect(attachments).toEqual({
    links: { count: 1, available: 2, partial: true },
    tables: { count: 1, available: 2 },
    metadata: { count: 2 },
    images: { count: 1, partial: true },
    frames: { count: 1, available: 2, partial: true },
    frameTables: { count: 1 },
    frameLinks: { count: 1, partial: true },
    imageText: { count: 1, partial: true },
  });
  const { content, provenance } = await savedText(capture, { ...answer, attachments });
  expect(provenance.analysis.attachments).toEqual(attachments);
  for (const text of content) {
    expect(text).toContain("Page links 1/2 · Partial capture");
    expect(text).toContain("Page tables 1/2");
    expect(text).not.toContain("Page tables 1/2 · Partial capture");
    expect(text).toContain("Page details 2");
    expect(text).toContain("Image metadata 1 · Partial capture");
    expect(text).toContain("Page frames 1/2 · Partial capture");
    expect(text).toContain("Links in embedded pages 1 · Partial capture");
    expect(text).toContain("Tables in embedded pages 1");
    expect(text).toContain("Recognized image text 1 · Partial capture");
  }
});

it("ignores incomplete frame images and links when those fields were not sent", async () => {
  const capture = snapshot({ frames: [frame] });
  const { prompt, attachments } = browserPageRequest(capture, { includeFrames: true, summarize: true });
  expect(parse(prompt).frames[0]).not.toHaveProperty("links");
  expect(attachments).toEqual({ frames: { count: 1 }, frameTables: { count: 1 } });
  const { content } = await savedText(capture, { ...answer, kind: "summary", attachments });
  for (const text of content) expect(text).not.toContain("Partial capture");
});

it("keeps omitted frame content, incomplete tables and an empty image list distinct", () => {
  const capture = snapshot({ frames: [{ ...frame, textTruncated: true, tables: [], tablesTruncated: true }],
    metadata: { language: "en" }, imagesTruncated: true, images: [] });
  const { attachments } = browserPageRequest(capture, { includeFrames: true, includeMedia: true });
  expect(attachments).toEqual({ frames: { count: 1, partial: true }, frameTables: { count: 0, partial: true },
    metadata: { count: 1 }, images: { count: 0, partial: true } });
});

it.each([{}, { selectionOnly: true, includeLinks: true, includeFrames: true }, { includeTables: true, tableIndexes: [] }])(
  "does not infer attachments from unchecked page fields with %o", async options => {
    const capture = snapshot(mixed);
    const request = browserPageRequest(capture, options);
    expect(request.attachments).toBeUndefined();
    const sent = parse(request.prompt);
    for (const field of ["links", "tables", "images", "frames"]) expect(sent).not.toHaveProperty(field);
    const { content, provenance } = await savedText(capture, { ...answer, selectionOnly: options.selectionOnly });
    expect(provenance.analysis).not.toHaveProperty("attachments");
    for (const text of content) expect(text).not.toContain("Attachments sent");
  },
);

it("uses the completed request after an edit or failed retry, and clears its attachment scope on replacement", async () => {
  const host = document.createElement("aside"), trigger = document.createElement("button");
  document.body.append(trigger, host);
  const actions = { autoLoad: () => true,
    load: async () => ({ revision: "sample", effectiveBrowserModel: model, models: [model] }),
    ask: vi.fn(async () => answer), cancel: vi.fn() };
  const save = vi.fn(async () => ({ id: "result" }));
  const capture = snapshot({ links: mixed.links, linksTruncated: true, tables: [table] });
  let verify;
  const verifyPage = vi.fn(() => new Promise(resolve => { verify = resolve; }));
  panel = showBrowserCapture(capture, vi.fn(), vi.fn(), undefined, undefined, false, {
    host, trigger, modelActions: actions, verifyPage, analysisArtifacts: { save },
  });
  const view = within(panel);
  const q = view.getByRole("textbox", { name: "Question about this page" });
  fireEvent.input(q, { target: { value: "What changed?" } });
  const button = name => view.getByRole("button", { name: t(name) });
  const result = panel.querySelector(".browser-model-assistant");
  const linkChoice = panel.querySelectorAll(".browser-capture-links li input")[1];
  const tableChoice = panel.querySelector(".browser-capture-tables input");
  linkChoice.click();
  tableChoice.click();
  await waitFor(() => expect(button("Send page and ask").disabled).toBe(false));
  button("Send page and ask").click();
  expect(verifyPage).toHaveBeenCalledOnce();
  linkChoice.checked = false;
  tableChoice.checked = false;
  verify();
  const response = await within(result).findByRole("textbox", { name: "Browser model answer" });
  expect(parse(actions.ask.mock.calls[0][0].prompt).links[0].label).toBe("Selected");
  expect(result.textContent).toContain("Page links 1/2 · Partial capture");
  expect(result.textContent).toContain("Page tables 1");
  expect(result.textContent).not.toMatch(/PRIVATE|secret\.test/);
  response.focus();
  setLocale("zh-CN");
  expect(result.textContent).toContain("网页链接 1/2 · 采集不完整");
  expect(document.activeElement).toBe(response);
  setLocale("en");
  view.getByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" }).click();
  actions.ask.mockRejectedValueOnce(Error("module_model_request_timeout"));
  button("Send selection and ask").click();
  verify();
  await waitFor(() => expect(result.textContent).toContain("timed out"));
  expect(result.textContent).toContain("Page links 1/2 · Partial capture");
  button("Save analysis to Artifacts").click();
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const saved = save.mock.calls[0][0];
  const { content } = await savedText(capture, saved);
  for (const text of content) expect(text).toContain("Page links 1/2 · Partial capture");
  expect(actions.ask).toHaveBeenCalledTimes(2);
  actions.ask.mockResolvedValueOnce({ ...answer, text: "Selection" });
  button("Send selection and summarize").click();
  verify();
  await waitFor(() => expect(response.value).toBe("Selection"));
  expect(result.textContent).not.toContain("Attachments sent");
  expect(parse(actions.ask.mock.calls[2][0].prompt)).not.toHaveProperty("links");
  expect(verifyPage).toHaveBeenCalledTimes(3);
});

it("uses the reviewed counts once across artifact saves without sending attachment text to the gateway", async () => {
  const capture = snapshot({ ...mixed, links: [...mixed.links] });
  const { attachments } = browserPageRequest(capture, { includeLinks: true, linkIndexes: [1], includeMedia: true });
  capture.page.links.push(link);
  const completed = { ...answer, attachments };
  const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ artifact: { id: "received" } }) }));
  const gateway = new ArtifactGateway({ fetchImpl, location: { origin: "http://127.0.0.1:57620" } });
  const writer = createBrowserAnalysisArtifacts({
    capture, gateway, isCurrent: () => true, getTarget: () => ({ sceneId: "demo", workspaceId: "test" }),
  });
  setLocale("zh-CN");
  await writer.save(completed);
  await writer.save(completed);
  expect(fetchImpl).toHaveBeenCalledOnce();
  const [url, options] = fetchImpl.mock.calls[0];
  expect(url.pathname).toBe("/v2/artifacts/create");
  expect(options.body).not.toMatch(/PRIVATE|secret\.test|local-locator/);
  const draft = JSON.parse(options.body);
  expect(draft.content).toContain("网页链接 1/2 · 采集不完整");
  expect(draft.content).toContain("图片元数据 1 · 采集不完整");
  expect(draft.provenance.analysis.attachments).toEqual({
    links: { count: 1, available: 2, partial: true }, metadata: { count: 2 }, images: { count: 1, partial: true },
  });
});
