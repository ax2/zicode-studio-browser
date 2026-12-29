import { getLocale, setLocale } from "../public/native/studio-browser-sdk.js";

export const workspaceChinese = () => getLocale() === "zh-CN";

export function setupWorkspaceLanguage({ link, mode, persistent, defaultLocale, onChange }) {
  function updateLink() {
    const zh = workspaceChinese();
    const url = new URL(location.href);
    url.searchParams.set("lang", zh ? "en" : "zh-CN");
    link.href = url.href;
    link.textContent = zh ? "English" : "简体中文";
    link.hreflang = link.lang = zh ? "en" : "zh-CN";
    mode.textContent = (persistent ? "Rust · SQLite" : zh ? "内存模式" : "Memory") +
      (zh ? " / 离线预览草稿，保存笔记需桌面端" : " / Offline preview. Drafts stay here. Save notes in Studio Desktop.");
  }

  const initialLocale = new URLSearchParams(location.search).get("lang") ?? defaultLocale;
  setLocale(initialLocale === "en" ? "en" : "zh-CN");
  updateLink();
  link.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Replacing the document would destroy the in-memory library, open tabs and edits.
    event.preventDefault();
    history.replaceState(history.state, "", link.href);
    setLocale(link.hreflang);
    updateLink();
    onChange();
  });
}
