import { afterEach, expect, it, vi } from "vitest";
import { getByRole, waitFor } from "@testing-library/dom";
import { setLocale, t } from "../../i18n.js";
import { showBrowserCapture } from "./browser-capture-preview.js";

function setup(locale = "zh-CN", selection = "Close\nSelected text") {
  setLocale(locale);
  const host = document.createElement("aside");
  const trigger = document.createElement("button");
  document.body.append(host, trigger);
  const page = {
    title: "Close", url: "https://reading.example/", text: "Selected text\nPage links", selection,
    links: [{ label: "Close", url: "https://docs.example/" }, { label: "Open", url: "https://reading.example/" }],
    linksTruncated: true,
    tables: [{ caption: "Close", rows: [["Open"]] }, { caption: "Bookmarks", rows: [["Close"]] }],
    tablesTruncated: true,
    metadata: { description: "Close", language: "Open" },
    images: [{ alt: "Close", width: 7, height: 4, url: "https://image.example/", locator: "local" },
      { alt: "", width: 8, height: 6, url: "" }],
    frames: [{ title: "Bookmarks", url: "https://docs.example/", selection: "Close", text: "Page content",
      textTruncated: true }, { url: "", title: "", text: "Close", selection: "Open" }],
  };
  const prepare = vi.fn();
  const recognizeImage = vi.fn(async () => ({ text: "Close", source: page.images[0] }));
  const writer = { notebooks: vi.fn(async () => [{ id: "book", title: "Close" }]), save: vi.fn() };
  const panel = showBrowserCapture({ page, capturedAt: "2026-12-27T08:00:00Z", documentRevision: 1 },
    vi.fn(), prepare, () => writer, undefined, false, { host, trigger, recognizeImage });
  const change = lang => {
    setLocale(lang);
    panel.refreshBrowserCaptureLanguage();
  };
  const one = selector => panel.querySelector(selector);
  return { panel, one, change, writer, prepare, page, recognizeImage };
}

afterEach(() => { document.body.replaceChildren(); setLocale("zh-CN"); });

it("changes only the UI heading, keeping the selection, scroll and question even across scope changes", () => {
  const { one, change, page, prepare, writer } = setup();
  const body = one(".browser-capture-text");
  const question = one(".browser-capture-question textarea");
  question.value = "Save to Notes";
  const include = one(".browser-capture-links li input");
  include.click();
  body.focus();
  const start = body.value.indexOf("Close");
  body.setSelectionRange(start, start + 5, "backward");
  body.scrollTop = 35;
  change("en");
  expect(body.value).toBe(`Selected text\n${page.selection}\n\n${page.text}`);
  expect(body.value.slice(body.selectionStart, body.selectionEnd)).toBe("Close");
  expect(body.selectionDirection).toBe("backward");
  expect(body.scrollTop).toBe(35);
  expect(document.activeElement).toBe(body);
  const only = one("label.browser-capture-prepare input");
  only.click();
  change("zh-CN");
  expect(body.value).toBe(page.selection);
  change("en");
  only.click();
  expect(body.value).toBe(`Selected text\n${page.selection}\n\n${page.text}`);
  expect(include.checked).toBe(true);
  expect(question.value).toBe("Save to Notes");
  expect(prepare).not.toHaveBeenCalled();
  expect(writer.notebooks).not.toHaveBeenCalled();
  expect(writer.save).not.toHaveBeenCalled();
});

it("never translates webpage evidence, even if it exactly matches a Studio message", () => {
  const { one, change, page } = setup("en", "");
  const original = structuredClone(page);
  change("zh-CN");
  expect(one("h2").textContent).toBe("Close");
  expect(one(".browser-capture-text").value).toBe(page.text);
  expect(one("table caption").textContent).toBe("Close");
  expect(one("table td").textContent).toBe("Open");
  expect(one("dd").textContent).toBe("Open");
  expect(one("dd:last-child").textContent).toBe("Close");
  const frame = one(".browser-capture-frames details");
  expect(frame.querySelector("summary").textContent).toBe(`Bookmarks · ${t("Partial capture")}`);
  expect(frame.querySelector("p:last-of-type").textContent).toBe(t("Page content was shortened"));
  expect(frame.querySelectorAll("p")[2].textContent).toBe("Close");
  expect(frame.querySelector("textarea").value).toBe("Page content");
  expect(one(".browser-capture-media li").textContent).toContain("Close — 7 × 4");
  expect(page).toEqual(original);
});

it("localizes counts, source controls and hints in place and prepares only the requested attachment indexes", async () => {
  const { panel, one, change, prepare } = setup();
  const link = one(".browser-capture-links li:last-child input");
  const frame = one(".browser-capture-frames details label input");
  const table = one(".browser-capture-tables-scroll label input");
  for (const details of panel.querySelectorAll("details")) details.open = true;
  for (const input of [link, frame, table]) input.click();
  for (const lang of ["en", "zh-CN", "en"]) {
    change(lang);
    for (const [name, key] of [["tables", "Page tables"], ["frames", "Page frames"], ["links", "Page links"]]) {
      expect(one(`.browser-capture-${name} > summary`).textContent).toBe(`${t(key)} (2) · ${t("Partial capture")}`);
    }
    expect(getByRole(panel, "list", { name: t("Page links") })).toBe(one(".browser-capture-links ul"));
    expect(getByRole(panel, "region", { name: t("Page tables") })).toBe(one(".browser-capture-tables-scroll"));
    expect(getByRole(panel, "checkbox", { name: `${t("Include table {number}").replace("{number}", "1")} · Close` })).toBe(table);
    expect(getByRole(panel, "checkbox", { name: `${t("Include this embedded page")} · Bookmarks` })).toBe(frame);
    expect(one(".browser-capture-frames details:last-child summary").textContent).toBe(t("Inline frame"));
    expect(one(".browser-capture-media dt").textContent).toBe(t("Page language"));
    expect(one(".browser-capture-media li:last-child").textContent).toContain(t("No alternative text"));
    expect(one(".browser-capture-links > label input").indeterminate).toBe(true);
    expect(panel.querySelector("details:not([open])")).toBeNull();
    expect(link.checked && frame.checked && table.checked).toBe(true);
    expect(prepare).not.toHaveBeenCalled();
  }
  getByRole(panel, "button", { name: "Prepare chat draft" }).click();
  await waitFor(() => expect(prepare).toHaveBeenCalledOnce());
  expect(prepare.mock.calls[0][0]).toMatchObject({ linkIndexes: [1], tableIndexes: [0], frameIndexes: [0] });
});

it("keeps notebook names and entered values literal and does not repeat note or OCR actions", async () => {
  const { panel, one, change, writer, recognizeImage } = setup();
  one(".browser-capture-media").open = true;
  const press = key => getByRole(panel, "button", { name: t(key) }).click();
  press("Save to Notes");
  await waitFor(() => expect(one(".browser-note-clip select").options).toHaveLength(2));
  const title = getByRole(panel, "textbox", { name: t("Note title") });
  title.value = "Bookmarks";
  const mode = getByRole(panel, "combobox", { name: t("Save content") });
  mode.value = "frame-selection-0";
  mode.dispatchEvent(new Event("change", { bubbles: true }));
  press("Recognize text locally");
  await waitFor(() => expect(one(".browser-image-ocr textarea").value).toBe("Close"));
  for (const locale of ["en", "zh-CN", "en"]) {
    change(locale);
    expect(one(".browser-note-clip legend").textContent).toBe(t("Save to Notes"));
    expect(getByRole(panel, "textbox", { name: t("Note title") }).value).toBe("Bookmarks");
    expect(getByRole(panel, "combobox", { name: t("Notebook") }).selectedOptions[0].textContent).toBe("Close");
    expect(getByRole(panel, "combobox", { name: t("Save content") })).toBe(mode);
    expect(mode.selectedOptions[0].textContent).toBe(`${t("Selected text from embedded page {number}").replace("{number}", "1")} · Bookmarks`);
    expect(getByRole(panel, "textbox", { name: t("Selected text") }).value).toBe("Close");
    expect(getByRole(panel, "textbox", { name: t("Recognized image text") }).value).toBe("Close");
    expect(getByRole(panel, "button", { name: t("Recognize text again") })).toBeTruthy();
  }
  expect(writer.notebooks).toHaveBeenCalledOnce();
  expect(writer.save).not.toHaveBeenCalled();
  expect(recognizeImage).toHaveBeenCalledOnce();
  press("Save page to notebook");
  await waitFor(() => expect(writer.save).toHaveBeenCalledOnce());
  expect(writer.save.mock.calls[0][0]).toMatchObject({ notebookId: "book", title: "Bookmarks", frameSelectionIndex: 0 });
  change("zh-CN");
  const saved = getByRole(panel, "button", { name: t("Saved to Notes") });
  expect(saved.matches(":disabled")).toBe(true);
  saved.click();
  expect(writer.save).toHaveBeenCalledOnce();
});

it("keeps a notebook title draft and clears a pending label when a write fails", async () => {
  const { panel, change, writer } = setup();
  writer.notebooks.mockResolvedValue([]);
  getByRole(panel, "button", { name: t("Save to Notes") }).click();
  const input = await waitFor(() => getByRole(panel, "textbox", { name: t("New notebook title") }));
  input.value = "Open";
  let reject;
  writer.save.mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
  getByRole(panel, "button", { name: t("Save page to notebook") }).click();
  change("en");
  expect(panel.querySelector(".browser-note-clip-status").textContent).toBe("Saving…");
  reject(new Error("Test store unavailable"));
  await waitFor(() => expect(panel.textContent).toContain("Test store unavailable"));
  change("zh-CN");
  expect(panel.querySelector(".browser-note-clip-status").textContent).toBe("Test store unavailable");
  expect(input.value).toBe("Open");
  expect(writer.save).toHaveBeenCalledOnce();
  expect(writer.save.mock.calls[0][0]).toMatchObject({ notebookId: null, notebookTitle: "Open" });
});

it("refreshes a standalone dialog only while open", () => {
  const proto = HTMLDialogElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "showModal");
  Object.defineProperty(proto, "showModal", { configurable: true, value() { this.open = true; } });
  const page = { title: "Close", url: "https://reading.example/", selection: "Open", text: "Close" };
  let dialog;
  try {
    dialog = showBrowserCapture({ page }, vi.fn());
    setLocale("en");
    expect(getByRole(document.body, "dialog", { name: "Page content" })).toBe(dialog);
    expect(dialog.querySelector("textarea").value).toBe("Selected text\nOpen\n\nClose");
  } finally {
    dialog?.dispatchEvent(new Event("close"));
    if (descriptor) Object.defineProperty(proto, "showModal", descriptor);
    else delete proto.showModal;
  }
  setLocale("zh-CN");
  expect(dialog.isConnected).toBe(false);
  expect(dialog.querySelector("textarea").value).toBe("Selected text\nOpen\n\nClose");
});
