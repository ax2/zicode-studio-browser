import { attachmentLines } from "./browser-analysis-attachments.js";
import { t, openSavedArtifact } from "../studio-browser-sdk.js";
import { analysisLimitLabels, analysisWebUrl, browserAnalysisLabel, browserAnalysisPageSource } from "./browser-analysis-source.js";
import { browserTranslationDetails } from "./browser-translation.js";

// Save the reviewed result, not a fresh page read or another model request.
export function browserAnalysisArtifact(capture, analysis) {
  const reviewed = browserAnalysisPageSource(capture, analysis);
  // Keep the selection flag in analysis metadata, separate from the page citation.
  const { selectionTruncated, ...source } = reviewed;
  const { url, title } = source;
  const label = t(browserAnalysisLabel(analysis.kind));
  const details = [label, title || url, url];
  if (analysis.kind === "comparison") {
    const sources = analysis.sources;
    if (!Array.isArray(sources) || sources.length < 2 || sources.length > 3 ||
        sources[0]?.url !== url || sources[0]?.documentRevision !== capture.documentRevision ||
        sources.some(entry => !analysisWebUrl(entry?.url) || !entry.capturedAt || !entry.documentRevision)) {
      throw new Error(t("This analysis cannot be saved."));
    }
    details.push("", t("Comparison sources"));
    for (const [index, entry] of sources.entries()) {
      details.push(`[${index + 1}] ${entry.title || entry.url}`, entry.url,
        `${t("Captured at")}: ${entry.capturedAt}`, `${t("Document revision")}: ${entry.documentRevision}`);
      if (entry.selectionOnly) details.push(t("Source text") + ": " + t("Selected text"));
      if (!entry.selectionOnly && entry.textTruncated) details.push(t("Page content was shortened"));
      if (entry.selectionTruncated) details.push(t("Selected text was shortened"));
    }
  }
  if (source.image) {
    details.push(`${t("Image source")}: ${source.image.url}`, `${t("Document version")}: ${source.documentRevision}`);
    if (source.frame) {
      details.push(`${t("Image frame source")}: ${source.frame.url || t("Inline frame")}`,
        `${t("Frame document version")}: ${source.frame.documentRevision}`);
    }
  }
  const readableTitle = `${label} · ${source.image?.alt || title || url}`.replace(/\p{Cc}/gu, " ").replace(/\s+/gu, " ").trim();
  if (analysis.selectionOnly) details.push(`${t("Source text")}: ${t("Selected text")}`);
  for (const key of analysisLimitLabels(reviewed)) details.push(t(key));
  if (analysis.translation) {
    details.push(`${t("Document revision")}: ${source.documentRevision}`,
      ...browserTranslationDetails(analysis.translation).map(([label, value]) => `${t(label)}: ${value}`));
  }
  details.push(...attachmentLines(analysis.attachments));
  details.push(`${t("Captured at")}: ${source.capturedAt}`, `${t("Generated at")}: ${analysis.generatedAt}`, "", analysis.text);
  return {
    pluginId: "com.zicode.artifacts", kind: "report",
    title: [...readableTitle].slice(0, 200).join(""),
    mimeType: "text/plain",
    content: details.join("\n"),
    provenance: { producer: "browser.analysis", sourceTrust: "untrusted-web-content", contentTrust: "untrusted-model-output",
      source,
      ...(analysis.kind === "comparison" ? { sources: analysis.sources } : {}),
      analysis: { kind: analysis.kind, generatedAt: analysis.generatedAt, question: analysis.question || "",
        ...(analysis.attachments && { attachments: analysis.attachments }),
        ...(analysis.translation && { translation: analysis.translation }),
        ...(analysis.selectionOnly && { selectionOnly: true }),
        ...((analysis.selectionOnly || selectionTruncated) && { selectionTruncated: Boolean(selectionTruncated) }),
        model: { provider: analysis.model.provider, modelId: analysis.model.modelId } } },
  };
}

const uncertain = "Could not confirm the save. Check Artifacts before trying again.";
const changed = "Page or destination changed. Read the page again.";

class ArtifactReceiptError extends Error {
  constructor(label) {
    super(t(label));
    this.label = label;
  }
}

export function browserArtifactSaveMessage(error) {
  if (error instanceof ArtifactReceiptError) return error.label;
  if (error instanceof TypeError || error?.name === "AbortError" || error?.message === "Artifacts request timed out") {
    return uncertain;
  }
  return "Could not save analysis. Try again.";
}

function readReceipt(artifact, sceneId, workspaceId) {
  const id = artifact?.id;
  // openSavedArtifact accepts string IDs up to 128 UTF-16 units. Never normalize an opaque ID.
  if (typeof id !== "string" || !id || id.length > 128 || id !== id.trim() || /\p{Cc}/u.test(id) ||
      (artifact.sceneId !== undefined && artifact.sceneId !== sceneId) ||
      (artifact.workspaceId !== undefined && artifact.workspaceId !== workspaceId)) {
    throw new ArtifactReceiptError(uncertain);
  }
  return Object.freeze({ id });
}

export function createBrowserAnalysisArtifacts({ capture, getTarget, isCurrent, gateway }) {
  const { sceneId, workspaceId } = getTarget() ?? {};
  const saved = new WeakMap();
  const receipts = new WeakSet();
  let pending = false;
  const check = () => {
    const target = getTarget();
    if (!sceneId || !workspaceId || !isCurrent() ||
        target?.sceneId !== sceneId || target?.workspaceId !== workspaceId) {
      throw new ArtifactReceiptError(changed);
    }
  };
  return {
    async save(analysis) {
      check();
      if (saved.has(analysis)) return saved.get(analysis);
      if (pending) throw new Error(t("Saving…"));
      const draft = browserAnalysisArtifact(capture, analysis);
      pending = true;
      try {
        const result = await gateway.create(sceneId, workspaceId, draft);
        const receipt = readReceipt(result?.artifact, sceneId, workspaceId);
        // Remember the completed write for a return to this destination, even if it is now inactive.
        saved.set(analysis, receipt);
        receipts.add(receipt);
        check();
        return receipt;
      } finally { pending = false; }
    },
    open(receipt) {
      check();
      if (!receipts.has(receipt)) throw new ArtifactReceiptError(changed);
      openSavedArtifact(receipt.id, { sceneId, workspaceId });
    },
  };
}
