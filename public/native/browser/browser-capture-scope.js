import { randomId, t } from "../studio-browser-sdk.js";
import { captureLabel, refreshSelectionHeading, setCaptureName } from "./browser-capture-language.js";

// A question remembers the user's scope, never the previous page or selection.
export function createBrowserCaptureScope(page, editable, draft) {
  const text = document.createElement("textarea");
  text.className = "ui-textarea browser-capture-text";
  text.readOnly = true;
  const hasSelection = Boolean(page.selection?.trim());
  let choice, label, caption, missing, question;
  const canUsePage = () => !choice?.checked || hasSelection;

  function render() {
    const only = choice?.checked;
    setCaptureName(text, only ? "Selected text" : "Page content");
    text.hidden = !canUsePage();
    text.value = only ? page.selection || "" :
      page.selection ? `${t("Selected text")}\n${page.selection}\n\n${page.text}` : page.text;
    text.setSelectionRange(0, 0);
    text.scrollTop = 0;
    if (missing) {
      missing.hidden = canUsePage();
      caption.hidden = !missing.hidden;
      for (const control of [choice, question]) {
        if (missing.hidden) control?.removeAttribute("aria-describedby");
        else control?.setAttribute("aria-describedby", missing.id);
      }
    }
  }

  if (editable && (hasSelection || draft?.selectionOnly)) {
    choice = document.createElement("input");
    choice.type = "checkbox";
    choice.checked = Boolean(draft?.selectionOnly);
    label = document.createElement("label");
    label.className = "browser-capture-scope browser-capture-prepare";
    const name = "Use only selected text for AI and Chat drafts";
    caption = captureLabel(name);
    label.append(choice, caption);
    if (!hasSelection) {
      setCaptureName(choice, name);
      missing = captureLabel("No text is selected. Select text and read again, or uncheck the box to use the page.");
      missing.id = `browser-missing-selection-${randomId()}`;
      missing.setAttribute("role", "status");
      label.append(missing);
    }
    choice.addEventListener("change", render);
  }
  render();

  function bindQuestion(input) {
    if (!draft) return;
    question = input;
    question.value = draft.value;
    const remember = () => draft.remember(question.value, Boolean(choice?.checked));
    question.addEventListener("input", remember);
    choice?.addEventListener("change", remember);
    if (missing) question.setAttribute("aria-describedby", missing.id);
  }
  function refreshLanguage() {
    if (page.selection && !choice?.checked) refreshSelectionHeading(text);
  }
  return { text, choice, label, canUsePage, bindQuestion, refreshLanguage };
}
