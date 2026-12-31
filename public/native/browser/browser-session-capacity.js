import { randomId, t } from "../studio-browser-sdk.js";
import { maxSessionTabs, sessionTabCapacity } from "./browser-session-limits.js";

// The preview, its search field and the confirmation must describe the same outcome.
export function createSessionCapacity({ preview, apply, open, incoming, make }) {
  const { available, excess } = sessionTabCapacity(open, incoming);
  const slots = `${available} / ${maxSessionTabs}`;
  const note = excess || incoming > 1 ? make("p") : null;
  apply.disabled = !incoming || excess > 0;
  if (note) {
    note.id = `session-scope-${randomId()}`;
    apply.setAttribute("aria-describedby", note.id);
    note.className = excess ? "browser-session-capacity" : "browser-session-find-note";
    if (excess) {
      preview.setAttribute("aria-describedby", note.id);
      note.setAttribute("role", "alert");
    }
  }
  function refresh(add) {
    if (!excess) {
      add("Tab slots available", slots, " · ");
      if (note) note.textContent = t("All {count} tabs will be added. Search only locates entries.").replace("{count}", incoming);
      return;
    }
    const remaining = make("span");
    remaining.textContent = `${t("Tab slots available")} · ${slots}`;
    const over = make("strong");
    over.textContent = `${t("Tabs over limit")} · ${excess}`;
    note.replaceChildren(remaining, over, make("span", "Choose a smaller file or close tabs and review again."));
  }
  return { note, excess, refresh };
}
