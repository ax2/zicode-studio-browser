import { t } from "../studio-browser-sdk.js";
import { labelControl } from "./browser-control-labels.js";
import { formatBrowserSearchTemplate, searchProviders } from "./browser-address.js";
import { createPreferenceNotice } from "./browser-preference-notice.js";

function createCustomSearch({ save, report, clearError }) {
  const element = document.createElement("details");
  element.className = "browser-custom-search";
  const summary = document.createElement("summary");
  summary.dataset.i18nText = "Custom search address";
  summary.textContent = t(summary.dataset.i18nText);
  const editor = document.createElement("div");
  editor.className = "browser-custom-search-editor";
  const label = document.createElement("label");
  const caption = document.createElement("span");
  caption.dataset.i18nText = "HTTPS search template";
  caption.textContent = t(caption.dataset.i18nText);
  const input = document.createElement("input");
  input.className = "ui-input";
  input.placeholder = "https://search.example.org/?q={query}";
  input.dir = "ltr";
  input.maxLength = 16384;
  label.append(caption, input);
  const hint = document.createElement("p");
  hint.dataset.i18nText = "Use {query} in a query parameter value. Built-in search is used after removal.";
  hint.textContent = t(hint.dataset.i18nText);
  const preview = document.createElement("output");
  preview.dir = "ltr";
  labelControl(preview, "Search address preview", "aria-label");
  const actions = document.createElement("div");
  actions.className = "ui-toolbar";
  const button = text => {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "ui-button ui-button--secondary";
    node.dataset.i18nText = text;
    node.textContent = t(text);
    actions.append(node);
    return node;
  };
  const apply = button("Save custom search");
  const remove = button("Remove custom search");
  const cancel = button("Cancel");
  const notice = createPreferenceNotice({ controls: [input, apply, remove], report, clearError });
  editor.append(label, hint, preview, notice.element, actions);
  element.append(summary, editor);

  let current = null;
  let ready = false;
  let pending = false;
  let generation = 0;
  const render = () => {
    const draft = input.value.trim();
    const url = formatBrowserSearchTemplate(draft, t("Studio notes + PDF"));
    preview.textContent = url ?? "";
    preview.hidden = !url;
    input.disabled = !ready || pending;
    apply.disabled = !ready || pending || !url || draft === current;
    remove.disabled = !ready || pending || current === null;
    cancel.disabled = pending;
  };
  const reset = () => { input.value = current ?? ""; render(); };
  const closeEditor = () => {
    // Disabling the pending controls can move focus to the document body.
    const restore = element.open && (element.contains(document.activeElement) || document.activeElement === document.body);
    reset();
    element.open = false;
    if (restore) summary.focus();
  };
  input.addEventListener("input", render);
  element.addEventListener("toggle", () => { if (!element.open && !pending) reset(); });
  cancel.addEventListener("click", closeEditor);

  async function persist(template) {
    const focused = document.activeElement;
    pending = true;
    const commit = ++generation;
    render();
    try {
      const saved = await save(template);
      if (template === null ? saved !== null : !formatBrowserSearchTemplate(saved, "preview")) {
        throw new Error("Invalid search template response");
      }
      if (commit !== generation) return;
      current = saved;
      notice.clear();
      closeEditor();
    } catch {
      if (commit === generation) notice.failed(t("Custom search could not be saved. Your previous choice was kept."));
    } finally {
      if (commit === generation) {
        pending = false;
        render();
        if (element.open && editor.contains(focused) &&
            (document.activeElement === document.body || document.activeElement === focused)) {
          focused.focus({ preventScroll: true });
          // The inline error can push a retry button outside the menu.
          focused.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        }
      }
    }
  }
  apply.addEventListener("click", () => { if (!apply.disabled) void persist(input.value.trim()); });
  input.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    apply.click();
  });
  remove.addEventListener("click", () => { if (!remove.disabled) void persist(null); });
  render();
  return {
    element,
    value: () => current,
    initialize(value) {
      generation++;
      pending = false;
      ready = true;
      notice.clear();
      current = formatBrowserSearchTemplate(value, "preview") ? value : null;
      reset();
    },
  };
}

export function createBrowserSearchSettings({ save, saveTemplate, report, clearError }) {
  const element = document.createElement("div");
  element.className = "browser-search-preferences";
  const label = document.createElement("label");
  const caption = document.createElement("span");
  labelControl(caption, "Search engine", "text");
  const select = document.createElement("select");
  select.className = "ui-select browser-search-engine";
  labelControl(select, "Search engine", "aria-label");
  select.disabled = true;
  for (const [id, name] of searchProviders) {
    const option = document.createElement("option");
    option.value = id;
    if (name === "Baidu") labelControl(option, name, "text");
    else option.textContent = name;
    select.append(option);
  }
  let current = "bing";
  const notice = createPreferenceNotice({ controls: [select], report, clearError });
  let generation = 0;
  select.addEventListener("change", async () => {
    const commit = ++generation;
    const focused = document.activeElement === select;
    select.disabled = true;
    try {
      const saved = await save(select.value);
      if (commit !== generation) return;
      if (!searchProviders.some(([id]) => id === saved)) throw new Error("Invalid provider response");
      current = saved;
      notice.clear();
    } catch {
      if (commit === generation) notice.failed(t("Search engine could not be saved. Your previous choice was kept."));
    } finally {
      if (commit === generation) {
        select.value = current;
        select.disabled = false;
        if (focused && document.activeElement === document.body) select.focus({ preventScroll: true });
      }
    }
  });
  label.append(caption, select);
  element.append(label, notice.element);
  const custom = saveTemplate ? createCustomSearch({ save: saveTemplate, report, clearError }) : null;
  if (custom) element.append(custom.element);
  return {
    element,
    value: () => current,
    template: () => custom?.value() ?? null,
    initialize(value = "bing", template = null) {
      generation++;
      notice.clear();
      current = searchProviders.some(([id]) => id === value) ? value : "bing";
      select.value = current;
      select.disabled = false;
      custom?.initialize(template);
    },
  };
}
