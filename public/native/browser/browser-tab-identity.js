import { t } from "../studio-browser-sdk.js";
import { readableAddress } from "./browser-readable-address.js";
import { sessionAddress } from "./browser-session-address.js";

function tabHint(tab, position) {
  // Use the same public web path as session review. For local or internal
  // documents and exact copies the position still identifies the target.
  const address = tab.localPdf || tab.localDocument ? null : sessionAddress(tab.url).url;
  return address ? `#${position} · ${readableAddress(address)}` : `#${position}`;
}

// Recompute positions in strip order, including pins, just like tab search.
export function createBrowserTabLabeler(tabs) {
  const counts = new Map();
  const entries = new Map();
  tabs.forEach((tab, index) => {
    const key = (tab.title || tab.url || "").normalize("NFC").trim().replace(/\s+/g, " ");
    counts.set(key, (counts.get(key) ?? 0) + 1);
    entries.set(tab.id, { tab, key, position: index + 1 });
  });

  // Translate actions only. Keep literal group badges and roving focus in place.
  return row => {
    const entry = entries.get(row.dataset.browserTabId);
    if (!entry) return;
    const { tab, key, position } = entry;
    const hint = counts.get(key) > 1 ? tabHint(tab, position) : "";
    const display = tab.title || tab.url;
    const name = hint && display === tab.url ? "" : display;
    const target = [name, hint].filter(Boolean).join(" · ");
    const title = row.querySelector('[role="tab"]');
    if (hint || tab.pinned) {
      const group = row.querySelector(".browser-tab-group-name")?.textContent;
      const label = [group, target].filter(Boolean).join(" · ");
      title.setAttribute("aria-label", tab.pinned ? `${label} (${t("Pinned tab")})` : label);
      if (hint) {
        const caption = [group, name].filter(Boolean).join(" · ");
        title.title = [caption, hint].filter(Boolean).join("\n");
      }
    }
    const exit = row.querySelector(".browser-tab-close");
    if (exit) {
      exit.setAttribute("aria-label", `${t("Close tab")}: ${target}`);
      exit.title = [`${t("Close tab")} (Ctrl+W)`, hint].filter(Boolean).join("\n");
    }
    const unmute = row.querySelector(".browser-tab-unmute");
    if (unmute) {
      unmute.title = [t("Unmute tab"), hint].filter(Boolean).join("\n");
      unmute.setAttribute("aria-label", `${t("Unmute tab")}: ${target}`);
    }
  };
}
