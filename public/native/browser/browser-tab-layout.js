import { t } from "../studio-browser-sdk.js";
import { createPreferenceNotice } from "./browser-preference-notice.js";

export function createBrowserTabLayout({ current, save, onSaved, report, clearError }) {
  const label = document.createElement("label");
  label.className = "browser-tab-layout-choice";
  const input = document.createElement("input");
  input.type = "checkbox";
  const text = document.createElement("span");
  text.dataset.i18nText = "Vertical tabs";
  text.textContent = t(text.dataset.i18nText);
  label.append(input, text);
  const notice = createPreferenceNotice({ controls: [input], report, clearError });
  async function change() {
    const vertical = input.checked;
    input.disabled = true;
    try {
      await save(vertical);
    } catch (error) {
      input.checked = current();
      notice.failed(String(error?.message ?? error));
      return;
    } finally {
      input.disabled = false;
      if (document.activeElement === document.body) input.focus({ preventScroll: true });
    }
    notice.clear();
    onSaved(vertical);
  }
  input.addEventListener("change", () => { void change().catch(report); });
  return { label, input, error: notice.element };
}
