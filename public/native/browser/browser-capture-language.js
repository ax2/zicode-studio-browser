import { t } from "../studio-browser-sdk.js";
import { setCaptureLabel } from "./browser-capture-status.js";

// Only UI labels carry a translation key. Never put page or user text in that key.
export function captureLabel(key, tag = "span") {
  const element = document.createElement(tag);
  setCaptureLabel(element, key);
  return element;
}

export function captureValue(value, tag = "span") {
  const element = document.createElement(tag);
  element.setAttribute("translate", "no");
  element.textContent = value;
  return element;
}

export function captureSummary(key, count) {
  const summary = document.createElement("summary");
  summary.append(captureLabel(key), ` (${count})`);
  return summary;
}

export function setCaptureName(element, key) {
  element.dataset.i18nAriaLabel = key;
  element.setAttribute("aria-label", t(key));
}

// The first line belongs to the UI. The same words in the captured page must stay untouched.
export function refreshSelectionHeading(excerpt) {
  const end = excerpt.value.indexOf("\n");
  const heading = t("Selected text");
  if (end < 0 || excerpt.value.slice(0, end) === heading) return;
  const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = excerpt;
  const move = offset => offset < end ? Math.min(offset, heading.length) : offset - end + heading.length;
  excerpt.setRangeText(heading, 0, end);
  excerpt.setSelectionRange(move(selectionStart), move(selectionEnd), selectionDirection);
  excerpt.scrollTop = scrollTop;
  excerpt.scrollLeft = scrollLeft;
}
