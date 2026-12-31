import { t } from "../studio-browser-sdk.js";
import { captureLabel } from "./browser-capture-language.js";

const labels = {
  links: "Page links",
  tables: "Page tables",
  metadata: "Page details",
  images: "Image metadata",
  frames: "Page frames",
  frameLinks: "Links in embedded pages",
  frameTables: "Tables in embedded pages",
  imageText: "Recognized image text",
};

// Count the final evidence, never live controls or the raw page. The page only
// supplies denominators for lists where individual entries can be unchecked.
export function summarizeAttachments(sent, page) {
  const result = {};
  function record(key, count, partial, available) {
    if (!count && !partial) return;
    const entry = { count };
    if (available > count) entry.available = available;
    if (partial) entry.partial = true;
    result[key] = entry;
  }
  if (sent.links) record("links", sent.links.length, sent.linksTruncated, page.links.length);
  if (sent.tables) record("tables", sent.tables.length, sent.tablesTruncated, page.tables.length);
  if (sent.metadata) record("metadata", Object.values(sent.metadata).filter(Boolean).length);
  record("images", sent.images?.length ?? 0, sent.imagesTruncated);
  const { frames, imageText } = sent;
  if (frames) {
    record("frames", frames.length, sent.framesOmitted ||
      frames.some(frame => frame.truncated || frame.textTruncated || frame.selectionTruncated), page.frames.length);
    for (const field of ["links", "tables"]) {
      const count = frames.reduce((total, frame) => total + (frame[field]?.length ?? 0), 0);
      record(field === "links" ? "frameLinks" : "frameTables", count, frames.some(frame => frame[`${field}Truncated`]));
    }
  }
  if (imageText) record("imageText", imageText.length, imageText.some(item => item.truncated));
  return Object.keys(result).length ? result : undefined;
}

function rows(attachments) {
  if (!attachments) return [];
  return Object.entries(labels).flatMap(([field, label]) => {
    const item = attachments[field];
    if (!item) return [];
    const amount = item.available ? `${item.count}/${item.available}` : String(item.count);
    return [{ label, amount, partial: item.partial }];
  });
}

export function attachmentLines(attachments) {
  const items = rows(attachments);
  if (!items.length) return [];
  return [t("Attachments sent"), ...items.map(({ label, amount, partial }) =>
    `${t(label)} ${amount}${partial ? ` · ${t("Partial capture")}` : ""}`)];
}

export function appendAnswerAttachments(parent, attachments) {
  const items = rows(attachments);
  if (!items.length) return;
  parent.append(document.createElement("br"), captureLabel("Attachments sent", "strong"));
  for (const { label, amount, partial } of items) {
    parent.append(document.createElement("br"), captureLabel(label), ` ${amount}`);
    if (partial) parent.append(" · ", captureLabel("Partial capture"));
  }
}
