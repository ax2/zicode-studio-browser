import { captureLabel, captureValue } from "./browser-capture-language.js";
import { indexComparisonTabs } from "./browser-comparison-tabs.js";

// Local only. Freeze the window positions when sending, separately from the prompt and saved provenance.
export function comparisonAnswerSnapshot({ sources, getTabs }) {
  const tabs = getTabs && indexComparisonTabs(getTabs());
  return sources.map(({ tab, title, url, capturedAt, documentRevision, selectionOnly, selection, text, textTruncated, selectionTruncated }) => {
    const origin = tabs?.get(tab);
    return {
      position: origin?.position, group: origin?.group?.name, title, url, capturedAt, documentRevision,
      selectionOnly, selection, selectionTruncated, text: selectionOnly ? undefined : text, textTruncated: !selectionOnly && textTruncated,
    };
  });
}

function sourceSummary(source, citation) {
  const { title, url, position, group, selectionOnly, selectionTruncated, textTruncated } = source;
  const summary = document.createElement("summary");
  const address = captureValue(url, "bdi");
  address.dir = "ltr";
  const titled = title && title !== url;
  summary.append(citation, " ", titled ? captureValue(title, "bdi") : address);
  if (position) {
    const marker = document.createElement("span");
    marker.className = "browser-answer-tab";
    marker.append(captureLabel("Tab at send time"), ` ${position}`);
    if (group) marker.append(" · ", captureValue(group, "bdi"));
    summary.append(" · ", marker);
  }
  const line = document.createElement("span");
  line.className = "browser-comparison-address";
  if (titled) line.append(address);
  const notice = key => {
    if (line.hasChildNodes()) line.append(" · ");
    line.append(captureLabel(key));
  };
  if (selectionOnly) notice("Selected text");
  if (textTruncated) notice("Page content was shortened");
  if (selectionTruncated) notice("Selected text was shortened");
  if (line.hasChildNodes()) summary.append(" ", line);
  return summary;
}

export function comparisonAnswerRow(source, index) {
  const row = document.createElement("li");
  const details = document.createElement("details");
  const citation = `[${index + 1}]`;
  details.append(sourceSummary(source, citation));
  const time = document.createElement("p");
  time.append(captureLabel("Captured at"), " · ", captureValue(source.capturedAt), document.createElement("br"),
    captureLabel("Document revision"), " · ", captureValue(source.documentRevision));
  details.append(time);
  for (const [label, value] of [["Selected text", source.selection], ["Page content", source.text]]) {
    if (!value) continue;
    const field = document.createElement("label");
    const excerpt = document.createElement("textarea");
    excerpt.className = "ui-textarea";
    excerpt.readOnly = true;
    excerpt.rows = 3;
    excerpt.spellcheck = false;
    excerpt.setAttribute("translate", "no");
    excerpt.value = value;
    field.append(citation, " ", captureLabel(label), excerpt);
    details.append(field);
  }
  row.append(details);
  return row;
}

// A resized assistant can strand keyboard focus below the visible part of an open citation.
// Observe layout only. Scrolling to inspect another source must not move the list back.
export function watchComparisonAnswer(list) {
  const panel = list.closest(".browser-assistant");
  if (!panel?.clientHeight || typeof ResizeObserver !== "function") return;
  const observer = new ResizeObserver(() => {
    const field = list.ownerDocument.activeElement;
    if (!list.contains(field) || !panel.clientHeight) return;
    const rect = field.getBoundingClientRect();
    const top = panel.getBoundingClientRect().top + panel.clientTop;
    if (!rect.height || (rect.top >= top && rect.bottom <= top + panel.clientHeight)) return;
    panel.scrollTop += Math.round(rect.top - top - Math.max(0, (panel.clientHeight - rect.height) / 2));
  });
  observer.observe(panel);
  observer.observe(list);
  return () => observer.disconnect();
}
