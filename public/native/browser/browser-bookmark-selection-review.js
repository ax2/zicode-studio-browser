import { randomId } from "../studio-browser-sdk.js";
import { captureLabel, captureValue } from "./browser-capture-language.js";

function focus(control) {
  control.focus({ preventScroll: true });
  control.scrollIntoView?.({ block: "center", inline: "nearest" });
}

function action() {
  const control = document.createElement("button");
  control.type = "button";
  control.className = "ui-button ui-button--secondary ui-button--sm";
  return control;
}

function describeChoice(field) {
  const block = field.closest(".browser-bookmark-conflict");
  const name = block.querySelector("strong").textContent;
  const choice = field.selectedOptions[0].textContent;
  if (!field.value) return `${name} · ${choice}`;
  const values = block.querySelectorAll("small");
  return `${name} · ${values[field.value === "local" ? 0 : 1].textContent}`;
}

// Only the original tree owns decisions. Read each row's own controls, never its descendants' choices.
export function createBookmarkSelectionReview(tree, approve, restoring) {
  const element = document.createElement("details");
  element.className = "browser-bookmark-selection-review";
  element.hidden = true;
  const summary = document.createElement("summary");
  summary.id = `browser-checked-${randomId()}`;
  const rows = document.createElement("ol");
  element.append(summary, rows);
  const back = action();
  back.append(captureLabel("Back to checked entries"));
  const entries = Array.from(tree.element.querySelectorAll('input[type="checkbox"]'), (check, index) => ({
    check, position: index + 1, label: check.closest("label"),
    fields: [...check.closest("li").querySelectorAll(":scope > .browser-bookmark-conflict > select")],
  }));
  const links = new Map();
  let checked = [];

  function jump(target) {
    const button = action();
    links.set(target, button);
    button.onclick = () => {
      target.closest("label, .browser-bookmark-conflict").after(back);
      back.onclick = () => {
        back.remove();
        focus(links.get(target) ?? summary);
      };
      focus(target);
    };
    return button;
  }

  function row({ check, position, fields }) {
    const item = document.createElement("li");
    const locate = jump(check);
    const title = captureValue("", "bdi");
    title.id = `${summary.id}-${position}`;
    locate.append(title, captureLabel("Go to entry"));
    item.append(locate);
    for (const field of fields) {
      const button = jump(field);
      button.setAttribute("aria-describedby", title.id);
      button.setAttribute("translate", "no");
      item.append(button);
    }
    return item;
  }

  function refreshRows() {
    if (!element.open) return;
    for (const { check, label, fields, position } of checked) {
      // Preserve the exact visible names, localized paths, duplicate ordinals and literal URLs.
      const parts = [...label.children].filter(child => child !== check).map(child => child.textContent);
      links.get(check).firstElementChild.textContent = `#${position} · ${parts.join(" · ")}`;
      for (const field of fields) links.get(field).textContent = describeChoice(field);
    }
  }

  function renderRows() {
    links.clear();
    rows.replaceChildren(...(element.open ? checked.map(row) : []));
    refreshRows();
  }

  function refreshSummary() {
    const selected = tree.selection();
    const parents = tree.countWithParents(selected) - selected.length;
    const fields = checked.flatMap(entry => entry.fields);
    const incoming = restoring ? "Use the saved version" : "Use incoming value";
    const heading = captureLabel("Review checked entries", "strong");
    summary.replaceChildren(heading, ` (${checked.length})`);
    if (parents) summary.append(" · ", captureLabel("Additional parent folders"), ` (${parents})`);
    if (!fields.length) return;
    const line = document.createElement("span");
    line.className = "browser-bookmark-choice-counts";
    line.append(captureLabel("Conflict choices"));
    for (const [value, text] of [["local", "Keep local value"], ["incoming", incoming], ["", "Pending choices"]]) {
      const count = fields.filter(field => field.value === value).length;
      if (count) line.append(" · ", captureLabel(text), ` (${count})`);
    }
    summary.append(line);
  }

  function update() {
    checked = entries.filter(({ check }) => check.checked && !check.disabled);
    element.hidden = !checked.length;
    if (element.hidden) {
      element.open = false;
      approve.removeAttribute("aria-describedby");
      back.remove();
    } else {
      approve.setAttribute("aria-describedby", summary.id);
    }
    refreshSummary();
    renderRows();
  }

  element.addEventListener("toggle", renderRows);
  tree.element.addEventListener("change", update);
  return {
    element,
    refreshLanguage() {
      refreshSummary();
      if (links.size) refreshRows();
    },
  };
}
