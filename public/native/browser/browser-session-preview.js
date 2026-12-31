import { randomId, t } from "../studio-browser-sdk.js";
import { labelControl } from "./browser-control-labels.js";
import { createSessionCapacity } from "./browser-session-capacity.js";
import { sessionAddressLabel } from "./browser-session-selection.js";
import { createTabGroupLabel } from "./browser-tab-group-labels.js";
import { createTabMatcher } from "./browser-tab-match.js";
import { groupBrowserTabs } from "./browser-tab-order.js";

// Search moves within the complete review. The host only accepts the whole file.
function createPreviewFind({ entries, list, apply, note, make }) {
  const match = createTabMatcher();
  const id = `session-preview-${randomId()}`;
  const tools = make("div");
  tools.className = "browser-session-find";
  const input = make("input");
  input.type = "search";
  input.className = "ui-input ui-input--sm";
  labelControl(input, "Find in tabs to add", "aria-label");
  labelControl(input, "Group or web address", "placeholder");
  list.id = id;
  input.setAttribute("aria-controls", id);
  const count = make("span");
  count.setAttribute("role", "status");
  let matches = [], index = 0, active;
  function direction(glyph, name, step) {
    const button = make("button");
    button.type = "button";
    button.className = "ui-icon-button ui-icon-button--sm ui-icon-button--ghost";
    button.textContent = glyph;
    labelControl(button, name, "aria-label", "title");
    button.addEventListener("click", () => move(step));
    return button;
  }
  const previous = direction("↑", "Previous match", -1);
  const next = direction("↓", "Next match", 1);
  tools.append(input, count, previous, next);

  function refresh() {
    count.textContent = matches.length ? `${index + 1} / ${matches.length}` : input.value.trim() ? t("No matches") : "";
  }
  function revealMatch() {
    if (!active?.isConnected) return;
    active.scrollIntoView?.({ block: "nearest" });
    const dialog = list.closest("dialog");
    const height = apply.getBoundingClientRect().bottom - tools.getBoundingClientRect().top;
    if (dialog && height <= dialog.clientHeight) {
      tools.scrollIntoView?.({ block: "nearest" });
      apply.scrollIntoView?.({ block: "nearest" });
    }
  }
  function locate() {
    active?.removeAttribute("aria-current");
    const position = matches[index]?.position;
    active = position && list.children[position - 1];
    previous.disabled = next.disabled = matches.length < 2;
    refresh();
    if (active) {
      active.id = `${id}-row-${position}`;
      active.setAttribute("aria-current", "true");
      input.setAttribute("aria-describedby", `${note.id} ${active.id}`);
      revealMatch();
    } else {
      input.setAttribute("aria-describedby", note.id);
      list.scrollTop = 0;
    }
  }
  function move(step) {
    if (!matches.length) return;
    index = (index + step + matches.length) % matches.length;
    locate();
  }
  function find() {
    matches = input.value.trim() ? match(entries, input.value) : [];
    index = 0;
    locate();
  }
  input.addEventListener("input", find);
  tools.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape" && input.value) {
      input.value = "";
      find();
      input.focus();
    } else if (event.key === "Enter" && event.target === input) move(event.shiftKey ? -1 : 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  locate();
  return { tools, refresh, input, revealMatch };
}

export function showSessionPreview({ preview, review, existing, apply, make }) {
  const profile = make("p");
  const counts = make("p");
  counts.className = "browser-session-counts";
  const list = make("ol");
  const ordered = groupBrowserTabs(review.tabs);
  const groupLabel = createTabGroupLabel([...existing, ...ordered]);
  // Match only the same display names and cleaned addresses the review shows.
  const entries = ordered.map(tab => {
    const row = make("li");
    const name = groupLabel(tab.group);
    if (name) {
      const group = make("bdi");
      group.setAttribute("translate", "no");
      group.textContent = name;
      row.append(group);
    }
    row.append(sessionAddressLabel(tab.url));
    list.append(row);
    return { url: tab.url, group: { name } };
  });
  preview.append(profile, counts);
  const capacity = createSessionCapacity({ preview, apply, open: existing.length, incoming: entries.length, make });
  const find = entries.length > 1 ? createPreviewFind({ entries, list, apply, note: capacity.note, make }) : null;
  if (find) preview.append(find.tools);
  if (capacity.note) preview.append(capacity.note);
  preview.append(list);

  function refresh() {
    profile.textContent = `${t("Target browser profile")} · ${review.profile}`;
    counts.replaceChildren();
    function add(key, value, separator = " ") {
      const item = make("span");
      item.textContent = `${t(key)}${separator}${value}`;
      counts.append(item);
    }
    add(capacity.excess ? "Valid tabs in file" : "Tabs to add", entries.length, " · ");
    capacity.refresh(add);
    if (review.skipped) {
      add("Skipped tabs", review.skipped, " · ");
      const reasons = review.skipReasons;
      if (reasons?.unsupported) add("Unsupported address", reasons.unsupported);
      if (reasons?.credentials) add("Contains credentials", reasons.credentials);
      if (reasons?.tooLong) add("Address too long", reasons.tooLong);
    }
    if (find) find.refresh();
  }
  refresh();
  function reveal() {
    if (capacity.excess && (document.activeElement === preview || document.activeElement === find?.input)) {
      capacity.note.scrollIntoView?.({ block: "nearest" });
    }
    find?.revealMatch();
  }
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(reveal) : null;
  resize?.observe(list);
  return { refresh, input: find?.input, dispose: () => resize?.disconnect() };
}
