import { t } from "../studio-browser-sdk.js";
import { browserAnalysisLabel } from "./browser-analysis-source.js";
import { captureLabel, captureValue, setCaptureName } from "./browser-capture-language.js";
import { setCaptureLabel } from "./browser-capture-status.js";

export function createBrowserNoteClip({ capture, writer, setBusy, isOpen, attachments = () => ({}), analysis,
  canStart = () => true, onOpened, canSaveImageText = false, localize = update => update() }) {
  let ready = false, busy = false, saved = false;
  const node = (tag, className = "", key) => {
    const el = document.createElement(tag); el.className = className;
    if (key) setCaptureLabel(el, key);
    return el;
  };
  const action = analysis ? "Save analysis to Notes" : "Save to Notes";
  const button = node("button", "ui-button ui-button--secondary", action); button.type = "button";
  const panel = node("fieldset", "browser-note-clip"); panel.hidden = true;
  panel.append(captureLabel(action, "legend"));
  const open = node("button", "ui-button ui-button--secondary hidden", "Open saved note");
  open.type = "button"; open.hidden = true;
  function field(label, input) {
    setCaptureName(input, label);
    const el = node("label");
    el.append(captureLabel(label), input);
    panel.append(el);
    return el;
  }
  const notebook = node("select", "ui-select"); field("Notebook", notebook);
  // The writer validates both titles by Unicode code point. HTML maxlength counts UTF-16 units.
  const notebookTitle = node("input", "ui-input"); notebookTitle.value = t("Web clippings");
  const newTitle = field("New notebook title", notebookTitle); newTitle.hidden = true;
  const title = node("input", "ui-input");
  const sourceTitle = analysis?.image?.source?.alt || capture.page.title || capture.page.url;
  const heading = browserAnalysisLabel(analysis?.kind);
  const defaultTitle = analysis ? `${t(heading)} · ${sourceTitle}` : sourceTitle;
  title.value = [...defaultTitle].slice(0, 200).join(""); field("Note title", title);
  const mode = node("select", "ui-select");
  const option = (value, element) => { element.value = value; return element; };
  const frameSelections = new Map();
  const framePreview = node("textarea", "ui-textarea");
  framePreview.readOnly = true; framePreview.rows = 2;
  let framePreviewLabel;
  if (!analysis) {
    mode.append(option("page", captureLabel("Page content", "option")));
    if (capture.page.selection.trim()) mode.append(option("selection", captureLabel("Selected text", "option")));
    for (const [index, frame] of (capture.page.frames ?? []).entries()) {
      if (!frame.selection?.trim()) continue;
      const value = `frame-selection-${index}`;
      frameSelections.set(value, { index, text: frame.selection });
      const entry = option(value, node("option"));
      localize(() => {
        const name = t("Selected text from embedded page {number}").replace("{number}", String(index + 1));
        entry.textContent = `${name} · ${frame.title || frame.url || t("Inline frame")}`;
      });
      mode.append(entry);
    }
    if (canSaveImageText) mode.append(option("image-text", captureLabel("Only selected image text", "option")));
    field("Save content", mode);
    if (frameSelections.size) {
      framePreviewLabel = field("Selected text", framePreview);
      framePreviewLabel.hidden = true;
    }
  }
  const status = node("p", "browser-note-clip-status"); status.setAttribute("role", "status"); status.tabIndex = -1;
  const save = node("button", "ui-button ui-button--primary", analysis ? "Save analysis to notebook" : "Save page to notebook");
  save.type = "button"; save.disabled = true;
  const selectImageText = node("p", "ui-muted", "Select the recognized image text you want to save.");
  selectImageText.setAttribute("role", "status");
  selectImageText.hidden = true;
  if (canSaveImageText) panel.append(selectImageText);
  panel.append(status, save);
  function updateScope() {
    const imageTextOnly = mode.value === "image-text";
    const missingImageText = imageTextOnly && !attachments().imageText?.length;
    if (framePreviewLabel) {
      const selection = frameSelections.get(mode.value);
      framePreviewLabel.hidden = !selection;
      framePreview.value = selection?.text ?? "";
    }
    if (canSaveImageText && !saved) {
      setCaptureLabel(save, imageTextOnly ? "Save image text to notebook" : "Save page to notebook");
    }
    selectImageText.hidden = !missingImageText;
    save.disabled = !ready || missingImageText;
  }
  function updateControls() {
    const blocked = !canStart();
    button.disabled = busy || saved || blocked;
    panel.disabled = saved || blocked;
    open.disabled = blocked;
  }
  function holdActionFocus(control) {
    const initialFocus = document.activeElement;
    const hadActionFocus = initialFocus === control;
    if (hadActionFocus) status.focus({ preventScroll: true });
    const anchor = hadActionFocus ? status : initialFocus;
    return { hadActionFocus, stillFocused: () => document.hasFocus() && document.activeElement === anchor };
  }
  let createOption;
  notebook.addEventListener("change", () => { newTitle.hidden = !createOption?.selected; });
  button.addEventListener("click", async () => {
    if (busy || saved || !canStart() || !isOpen()) return;
    panel.hidden = false;
    if (ready) { notebook.focus(); return; }
    setCaptureLabel(status, "Loading…");
    const { hadActionFocus, stillFocused } = holdActionFocus(button);
    busy = true; button.disabled = true; setBusy(true, "setup");
    try {
      const notebooks = await writer.notebooks(); if (!isOpen()) return;
      createOption = option("", captureLabel("Create notebook", "option"));
      notebook.replaceChildren(...notebooks.map(v => option(v.id, captureValue(v.title, "option"))),
        createOption);
      newTitle.hidden = !createOption.selected; ready = true; updateScope(); setCaptureLabel(status, "");
    } catch (error) { if (isOpen()) showError(error); }
    finally { busy = false; setBusy(false, "setup"); updateControls(); }
    if (!canStart() || !isOpen() || panel.hidden) return;
    if (ready && stillFocused()) notebook.focus();
    if (!ready && hadActionFocus && stillFocused()) button.focus({ preventScroll: true });
  });
  save.addEventListener("click", async () => {
    if (!ready || save.disabled || busy || saved || !canStart() || !isOpen()) return;
    setCaptureLabel(status, "Saving…");
    const { hadActionFocus, stillFocused } = holdActionFocus(save);
    busy = true; panel.disabled = true; button.disabled = true; setBusy(true);
    try {
      const frameSelection = frameSelections.get(mode.value);
      const content = frameSelection ? { frameSelectionIndex: frameSelection.index } :
        mode.value === "image-text" ? { imageTextOnly: true, imageText: attachments().imageText } :
        mode.value === "page" ? attachments() : {};
      await writer.save({ notebookId: createOption.selected ? null : notebook.value,
        notebookTitle: notebookTitle.value, title: title.value, selectionOnly: mode.value === "selection", ...content });
      saved = true; setCaptureLabel(status, "Saved to Notes. The source and capture time are included.");
      setCaptureLabel(save, "Saved to Notes");
    } catch (error) { showError(error); }
    finally { busy = false; setBusy(false); updateControls(); }
    if (!isOpen() || panel.hidden) return;
    if (saved) {
      open.hidden = false; open.classList.remove("hidden");
      if (stillFocused()) open.focus();
    } else if (hadActionFocus && stillFocused()) save.focus({ preventScroll: true });
  });
  open.addEventListener("click", () => {
    if (!saved || !canStart() || !isOpen()) return;
    try { writer.open(); onOpened?.(); }
    catch { setCaptureLabel(status, "Page or destination changed. Read the page again."); }
  });
  function showError(error) {
    delete status.dataset.i18nText;
    status.textContent = String(error?.message ?? error);
  }
  return { button, panel, open, updateScope, updateControls };
}
