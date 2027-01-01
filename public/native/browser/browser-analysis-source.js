import { t } from "../studio-browser-sdk.js";

const labels = { summary: "Page summary", analysis: "Page analysis", image: "Image analysis", comparison: "Web page comparison", translation: "Page translation" };

export function browserAnalysisLabel(kind) {
  return Object.hasOwn(labels, kind) ? labels[kind] : undefined;
}

export function analysisWebUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
  } catch { /* Invalid source URL. */ }
  return null;
}

// Whole page prompts include the selected passage as well as the body.
export function analysisTextLimits(page, { kind, selectionOnly }) {
  if (kind !== "analysis" && kind !== "summary") return {};
  const limits = {};
  if (!selectionOnly && page?.textTruncated === true) limits.textTruncated = true;
  if (page?.selectionTruncated === true) limits.selectionTruncated = true;
  // Older captures only give the combined flag. Don't guess which part was shortened.
  if (!selectionOnly && page?.truncated === true && !limits.textTruncated && !limits.selectionTruncated) {
    limits.truncated = true;
  }
  return limits;
}

export function analysisLimitLabels(source) {
  const labels = [];
  if (source.textTruncated) labels.push("Page content was shortened");
  if (source.selectionTruncated) labels.push("Selected text was shortened");
  if (source.truncated) labels.push("Partial capture");
  return labels;
}

// Notes and Artifacts cite the same reviewed capture, without storing image pixels.
export function browserAnalysisPageSource(capture, analysis) {
  const { url, title } = capture.page;
  const pageUrl = analysisWebUrl(url);
  const invalid = () => new Error(t("This analysis cannot be saved."));
  if (!pageUrl || !browserAnalysisLabel(analysis?.kind) || typeof analysis?.text !== "string" || !analysis.text.trim()) {
    throw invalid();
  }
  const base = { url, title, capturedAt: capture.capturedAt, documentRevision: capture.documentRevision,
    ...analysisTextLimits(analysis.textLimits ?? capture.page, analysis) };
  if (analysis.kind !== "image") return base;

  const image = analysis.image;
  const frame = image?.frame;
  if (!analysisWebUrl(image?.source?.url) || image.pageUrl !== url || !image.documentRevision ||
      image.documentRevision !== capture.documentRevision || typeof image.capturedAt !== "string" ||
      !Number.isFinite(Date.parse(image.capturedAt))) throw invalid();
  if (frame && (typeof frame.documentRevision !== "string" || !frame.documentRevision.trim() ||
      (frame.url != null && analysisWebUrl(frame.url)?.origin !== pageUrl.origin))) throw invalid();
  return {
    ...base, capturedAt: image.capturedAt, image: { url: image.source.url, alt: image.source.alt },
    ...(frame ? { frame: { url: frame.url, title: frame.title, documentRevision: frame.documentRevision } } : {}),
  };
}
