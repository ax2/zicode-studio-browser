import { attachmentLines } from "./browser-analysis-attachments.js";
import { t } from "../studio-browser-sdk.js";
import { pageImageDescription, pageMetadataRows } from "./browser-capture-media.js";
import { matchesImageTextSource } from "./browser-capture-status.js";
import { selectCapturedFrames } from "./browser-capture-frames.js";
import { selectCapturedLinks } from "./browser-capture-links.js";
import { selectCapturedTables } from "./browser-capture-tables.js";
import { browserAnalysisLabel, browserAnalysisPageSource } from "./browser-analysis-source.js";
import { browserTranslationDetails } from "./browser-translation.js";

// Native text is quoted as text, including Markdown and HTML supplied by a website.
export function quotedPageText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\\`*_{}[\]()#!|~%]/g, "\\$&").replace(/^(\s*)([-+=])/gm, "$1\\$2").replace(/^(\s*\d+)\.(?=\s)/gm, "$1\\.").replace(/\n/g, "  \n");
}
function tableMarkdown({ caption, rows, firstRowHeader }) {
  const header = firstRowHeader ? rows[0] : rows[0].map((_, index) => String(index + 1));
  const body = firstRowHeader ? rows.slice(1) : rows;
  const row = cells => `| ${cells.join(" | ")} |`;
  const quote = value => quotedPageText(value.replace(/\s+/g, " "));
  const quoteCell = value => value.split(/\r\n?|\n/).map(quote).join("<br>");
  const lines = [row(header.map(quoteCell)), row(header.map(() => "---")), ...body.map(cells => row(cells.map(quoteCell)))];
  return (caption ? quote(caption) + "\n\n" : "") + lines.join("\n");
}
const linkMarkdown = ({ label, url }) => quotedPageText(label ? `${label} — ${url}` : url);

function frameMarkdown(frame, includeLinks) {
  const label = frame.title || frame.url || t("Inline frame");
  return [
    `### ${quotedPageText(label.replace(/\s+/g, " "))}`,
    `${t("Source")}: ${quotedPageText(frame.url || t("Inline frame"))}`,
    frame.selection ? `${t("Selected text")}:\n\n${quotedPageText(frame.selection)}` : "",
    frame.text ? quotedPageText(frame.text) : "",
    ...(frame.tables ?? []).map(tableMarkdown),
    ...(includeLinks && frame.links?.length ? [t("Page links"), ...frame.links.map(linkMarkdown)] : []),
    includeLinks && frame.linksTruncated ? t("Only some page links are shown.") : "",
    frame.textTruncated ? t("Page content was shortened") : "",
    frame.selectionTruncated ? t("Selected text was shortened") : "",
    frame.tablesTruncated ? t("Only some table data is shown.") : "",
  ].filter(Boolean);
}
function imageTextMarkdown(result) {
  const label = result.source.alt || result.source.url;
  const frame = result.frame;
  const frameSource = frame && [frame.title, frame.url || t("Inline frame")].filter(Boolean).join(" — ");
  return [
    `### ${quotedPageText(label.replace(/\s+/g, " "))}`,
    `${t("Source")}: ${quotedPageText(result.source.url)}`,
    `${t("Captured at")}: ${quotedPageText(result.capturedAt)}`,
    `${t("Document revision")}: ${quotedPageText(result.documentRevision)}`,
    frame ? `${t("Embedded page source")}: ${quotedPageText(frameSource)}` : "",
    frame ? `${t("Embedded page revision")}: ${quotedPageText(frame.documentRevision)}` : "",
    quotedPageText(result.text),
    result.truncated ? t("Recognized image text was shortened.") : "",
  ].filter(Boolean);
}
export function browserNoteContent(capture, selectionOnly = false, { includeLinks = false, linkIndexes, includeTables = false, tableIndexes, includeMedia = false, includeFrames = false, frameIndexes, includeFrameLinks = false, frameSelectionIndex, imageText = [], imageTextOnly = false } = {}) {
  const frame = Number.isInteger(frameSelectionIndex) ? capture.page.frames?.[frameSelectionIndex] : undefined;
  if (frameSelectionIndex !== undefined && !frame?.selection?.trim()) {
    throw new Error(t("There is no page text to save."));
  }
  const selected = selectionOnly || Boolean(frame);
  const wholePage = !selected && !imageTextOnly;
  const text = selected ? (frame ?? capture.page).selection : imageTextOnly ? "" : capture.page.text;
  const links = wholePage && includeLinks ? selectCapturedLinks(capture.page.links, linkIndexes) : [];
  const tables = wholePage && includeTables ? selectCapturedTables(capture.page.tables, tableIndexes) : [];
  const media = wholePage && includeMedia ? capture.page : null;
  const frames = wholePage && includeFrames ? selectCapturedFrames(capture.page.frames, frameIndexes) : [];
  const recognized = selected ? [] : imageText;
  if (imageTextOnly && !selected && !recognized.some(result => result.text?.trim())) {
    throw new Error(t("Select the recognized image text you want to save."));
  }
  if (recognized.some(result => !matchesImageTextSource(capture, result))) {
    throw new Error(t("Page or destination changed. Read the page again."));
  }
  const metadata = pageMetadataRows(media?.metadata);
  const images = media?.images ?? [];
  if (!text?.trim() && !links.length && !tables?.length && !metadata.length && !images.length && !frames.length && !recognized.length) {
    throw new Error(t("There is no page text to save."));
  }
  const shortened = (frame ?? capture.page)[selected ? "selectionTruncated" : "textTruncated"];
  const warning = selected && shortened ? "Selected text was shortened" : "Page content was shortened";
  const frameSource = frame && [frame.title, frame.url || t("Inline frame")].filter(Boolean).join(" — ");
  return [
    `${t("Source")}: ${quotedPageText(capture.page.url)}`,
    frameSource ? `${t("Embedded page source")}: ${quotedPageText(frameSource)}` : "",
    `${t("Captured at")}: ${quotedPageText(capture.capturedAt)}`,
    (selected || !imageTextOnly) && (shortened ?? (!frame && capture.page.truncated)) ? t(warning) : "",
    ...(text?.trim() ? [`## ${t(selected ? "Selected text" : "Page content")}`, quotedPageText(text)] : []),
    ...(links.length ? [`## ${t("Page links")}`, ...links.map(linkMarkdown)] : []),
    links.length && capture.page.linksTruncated ? t("Only some page links are shown.") : "",
    ...(tables?.length ? [`## ${t("Page tables")}`, ...tables.map(tableMarkdown)] : []),
    tables?.length && capture.page.tablesTruncated ? t("Only some table data is shown.") : "",
    ...(metadata.length ? [`## ${t("Page details")}`, ...metadata.map(([name, value]) => `${name}: ${quotedPageText(value)}`)] : []),
    ...(images.length ? [`## ${t("Page images")}`, ...images.map(image => quotedPageText(pageImageDescription(image)))] : []),
    images.length && media.imagesTruncated ? t("Only some loaded images are shown.") : "",
    ...(frames.length ? [`## ${t("Page frames")}`, ...frames.flatMap(frame => frameMarkdown(frame, includeFrameLinks))] : []),
    frames.length && capture.page.framesOmitted ? t("Some frames were unavailable or exceeded capture limits.") : "",
    ...(recognized.length ? [`## ${t("Recognized image text")}`, ...recognized.flatMap(imageTextMarkdown)] : []),
  ].filter(Boolean).join("\n\n");
}
function browserAnalysisNoteContent(source, analysis, capture) {
  const { title, url, image, frame, capturedAt, documentRevision } = source;
  const { question, generatedAt, kind, model } = analysis;
  const line = (name, value) => `${t(name)}: ${quotedPageText(value)}`;
  const heading = browserAnalysisLabel(kind);
  const sources = kind === "comparison" ? [
    `### ${t("Comparison sources")}`,
    ...analysis.sources.flatMap((entry, index) => [
      `**[${index + 1}]** ${quotedPageText(entry.title || entry.url)}`,
      line("Source", entry.url),
      line("Captured at", entry.capturedAt),
      line("Document revision", entry.documentRevision),
      entry.selectionOnly && line("Source text", t("Selected text")),
      !entry.selectionOnly && entry.textTruncated && t("Page content was shortened"),
      entry.selectionTruncated && t("Selected text was shortened"),
    ].filter(Boolean)),
  ] : [];
  return [
    `## ${t(heading)}`,
    title && line("Page title", title),
    line("Source", url),
    line("Captured at", capturedAt),
    line("Document revision", documentRevision),
    image && line("Image source", image.url),
    ...(frame ? [
      line("Image frame source", [frame.title, frame.url || t("Inline frame")].filter(Boolean).join(" · ")),
      line("Frame document version", frame.documentRevision),
    ] : []),
    line("Generated at", generatedAt),
    line("Browser model", `${model.provider} / ${model.modelId}`),
    question && line("Browser analysis question", question),
    analysis.selectionOnly && line("Source text", t("Selected text")),
    analysis.selectionOnly && capture.page.selectionTruncated && t("Selected text was shortened"),
    source.textTruncated && t("Page content was shortened"),
    ...browserTranslationDetails(analysis.translation).map(([label, value]) => line(label, value)),
    ...attachmentLines(analysis.attachments),
    ...sources,
    `### ${t("Browser model answer")}`,
    quotedPageText(analysis.text),
  ].filter(Boolean).join("\n\n");
}

export function createBrowserNoteWriter({ capture, readCurrent, isCurrent, getTarget, gateway, analysis, beginSave }) {
  const initial = getTarget(), scene = initial?.sceneId, workspace = initial?.workspaceId;
  const current = () => isCurrent() && getTarget()?.sceneId === scene && getTarget()?.workspaceId === workspace;
  const validId = id => typeof id === "string" && Boolean(id.trim());
  const destinationChanged = () => new Error(t("Page or destination changed. Read the page again."));
  const uncertain = () => new Error(t("The save result is uncertain. Check the destination notebook before retrying."));
  const created = new Map();
  let listed, pending = false, saved = null;
  const checkDestination = ownsPage => {
    if (!scene || !workspace || !current()) throw destinationChanged();
    if (ownsPage && !ownsPage()) throw new Error(t("Saving stopped when you left Browser. Review the draft and save again."));
  };
  const checkPage = async ownsPage => {
    checkDestination(ownsPage);
    if (analysis) return;
    const fresh = await readCurrent();
    if (!current() || fresh.tab !== capture.tab || fresh.page.url !== capture.page.url || fresh.documentRevision !== capture.documentRevision) {
      throw destinationChanged();
    }
  };
  return {
    async notebooks() {
      checkDestination();
      const result = await gateway.list(scene, workspace);
      checkDestination();
      const notebooks = result?.snapshot?.notebooks;
      if (!Array.isArray(notebooks)) throw destinationChanged();
      const ids = new Set();
      for (const book of notebooks) {
        if (!validId(book?.id) || ids.has(book.id)) throw destinationChanged();
        ids.add(book.id);
      }
      listed = ids;
      return notebooks;
    },
    async save({ notebookId, notebookTitle, title, selectionOnly, ...attachments }) {
      if (saved) return saved;
      if (pending) throw new Error(t("Saving…"));
      pending = true;
      try {
        // A quick return to the same tab must not resume an earlier save.
        const ownsPage = beginSave?.();
        const analysisSource = analysis && browserAnalysisPageSource(capture, analysis);
        const content = analysisSource ? browserAnalysisNoteContent(analysisSource, analysis, capture)
          : browserNoteContent(capture, selectionOnly, attachments);
        title = title.trim(); notebookTitle = notebookTitle?.trim();
        if (!title || [...title].length > 200) throw new Error(t("Enter a note title of up to 200 characters."));
        if (notebookId !== null && (!validId(notebookId) || (listed && !listed.has(notebookId)))) {
          throw destinationChanged();
        }
        if (notebookId === null && (!notebookTitle || [...notebookTitle].length > 200)) throw new Error(t("Enter a notebook title of up to 200 characters."));
        await checkPage(ownsPage);
        if (notebookId === null) {
          notebookId = created.get(notebookTitle);
          if (!notebookId) {
            checkDestination(ownsPage);
            const result = await gateway.createNotebook(scene, workspace, { title: notebookTitle, icon: "🌐" });
            const notebook = result?.notebook;
            if (!validId(notebook?.id) || listed?.has(notebook.id) ||
                (notebook.title !== undefined && notebook.title !== notebookTitle)) throw uncertain();
            notebookId = notebook.id;
            created.set(notebookTitle, notebookId);
          }
          // Notebook creation is async: do not write a page that navigated in the meantime.
          await checkPage(ownsPage);
        }
        checkDestination(ownsPage);
        const tags = analysis ? ["web-clip", "browser-analysis"] : ["web-clip"];
        const source = { url: capture.page.url, capturedAt: analysisSource?.capturedAt ?? capture.capturedAt,
          documentRevision: capture.documentRevision };
        const result = await gateway.create(scene, workspace, notebookId, { title, content, tags, icon: "🌐", source });
        const note = result?.note;
        // Notes normalizes line endings but returns the same source citation.
        if (!validId(note?.id) || note.notebookId !== notebookId || note.title !== title ||
          note.content !== content.replace(/\r\n?/g, "\n") || note.source?.url !== source.url ||
          note.source?.capturedAt !== source.capturedAt || note.source?.documentRevision !== source.documentRevision) {
          throw uncertain();
        }
        saved = note; return saved;
      } finally { pending = false; }
    },
    open() {
      checkDestination();
      if (!saved?.id || !saved.notebookId) return;
      window.dispatchEvent(new CustomEvent("zicode:open-note", {
        detail: { noteId: saved.id, notebookId: saved.notebookId, sceneId: scene, workspaceId: workspace },
      }));
    },
  };
}
