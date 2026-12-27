import { t } from "../studio-browser-sdk.js";

export function setCaptureLabel(element, key) {
  if (key) element.dataset.i18nText = key;
  else delete element.dataset.i18nText;
  element.textContent = key ? t(key) : "";
}

export function appendPartialCapture(summary) {
  const hint = document.createElement("span");
  setCaptureLabel(hint, "Partial capture");
  summary.append(" · ", hint);
}

export function isFrameTextIncomplete(frame) {
  return frame.textTruncated || frame.selectionTruncated || frame.tablesTruncated;
}

export function matchesImageTextSource(capture, result) {
  return Boolean(result?.text?.trim() && result.source?.url && capture.documentRevision &&
    result.pageUrl === capture.page.url && result.documentRevision === capture.documentRevision);
}
