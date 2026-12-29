import { t } from "../studio-browser-sdk.js";
import { captureLabel, setCaptureName } from "./browser-capture-language.js";
import { setCaptureLabel } from "./browser-capture-status.js";

export function createBrowserImageOcr(image, recognize) {
  const element = document.createElement("div");
  element.className = "browser-image-ocr";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ui-button ui-button--secondary";
  setCaptureLabel(button, "Recognize text locally");
  const language = document.createElement("select");
  language.className = "ui-select";
  setCaptureName(language, "OCR language");
  for (const [key, value] of [["Default OCR language", ""], ["Simplified Chinese", "zh-CN"], ["English", "en-US"]]) {
    const option = captureLabel(key, "option");
    option.value = value;
    language.append(option);
  }
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.hidden = true;
  const output = document.createElement("textarea");
  output.className = "ui-textarea";
  setCaptureName(output, "Recognized image text");
  output.readOnly = true;
  output.rows = 3;
  output.hidden = true;
  const include = document.createElement("input");
  include.type = "checkbox";
  const label = document.createElement("label");
  label.append(include, captureLabel("Include this image text in the page note or chat draft"));
  label.hidden = true;
  element.append(language, button, status, label, output);
  let result;
  const clearResult = () => {
    const wasIncluded = include.checked;
    result = undefined;
    include.checked = false;
    label.hidden = output.hidden = true;
    output.value = "";
    setCaptureLabel(button, "Recognize text locally");
    if (wasIncluded) include.dispatchEvent(new Event("change", { bubbles: true }));
  };
  language.addEventListener("change", () => {
    if (language.disabled) return;
    clearResult();
    status.hidden = true;
  });
  button.addEventListener("click", async () => {
    const hadFocus = document.activeElement === button;
    if (button.disabled) return;
    button.disabled = language.disabled = true;
    clearResult();
    status.hidden = false;
    setCaptureLabel(status, "Recognizing image text…");
    try {
      const recognized = await recognize(image, language.value || undefined);
      if (!element.isConnected) return;
      if (!recognized) { status.hidden = true; return; }
      if (!recognized.text.trim()) {
        setCaptureLabel(status, "No text was recognized in the image");
        return;
      }
      result = recognized;
      output.value = result.text;
      output.hidden = false;
      label.hidden = false;
      setCaptureLabel(status, result.truncated ? "Recognized image text was shortened." : "Image text is ready to review.");
      if (hadFocus && (document.activeElement === button || document.activeElement === document.body)) {
        output.focus({ preventScroll: true });
      }
      setCaptureLabel(button, "Recognize text again");
    } catch (error) {
      if (element.isConnected) {
        delete status.dataset.i18nText;
        status.textContent = t(String(error?.message ?? error));
      }
    } finally {
      button.disabled = language.disabled = false;
      if (hadFocus && !button.hidden && element.isConnected && document.activeElement === document.body) {
        button.focus({ preventScroll: true });
      }
    }
  });
  return { element, attachment: () => include.checked ? result : undefined };
}
