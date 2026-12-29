import { workspaceChinese } from "./workspace-language.js";

export function sessionConflictLabel(zh = workspaceChinese()) {
  return zh ? "查看标签页冲突" : "Review tab conflict";
}

// A stale session remains readable. Never replay the rejected save or reload
// until the user has had a chance to copy unsaved work from this window.
export function withSessionRecovery(request, { bar, zh: fixedLanguage, reload }) {
  const chinese = () => fixedLanguage ?? workspaceChinese();
  let trigger;
  return async change => {
    try { return await request(change); }
    catch (error) {
      if (change.kind !== "save" || error?.message !== "stale_session") throw error;
      const zh = chinese();
      if (!trigger) {
        trigger = button(sessionConflictLabel(zh), () => reviewReload(chinese(), reload));
        trigger.classList.add("demo-session-conflict");
        trigger.setAttribute("aria-haspopup", "dialog");
        bar.append(trigger);
      }
      // The status bar translates the source again on every locale change.
      throw Error("Tabs changed in another window. Changes not saved.", { cause: error });
    }
  };
}

function button(text, action) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "ui-button ui-button--secondary";
  node.textContent = text;
  node.addEventListener("click", action);
  return node;
}

function reviewReload(zh, reload) {
  if (document.querySelector(".demo-session-review[open]")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "demo-session-review ui-panel";
  const title = document.createElement("h2");
  title.id = "demo-session-heading";
  title.textContent = zh ? "重新载入已保存的标签页？" : "Reload saved tabs?";
  const detail = document.createElement("p");
  detail.id = "demo-session-detail";
  detail.textContent = zh
    ? "另一窗口已更新标签页，本次更改未保存。重新载入会在当前窗口打开最新保存的标签页，未保存的修改、选区和草稿都会丢失。请先复制需要保留的内容。"
    : "Another window saved newer tabs. Your changes were not saved. Reloading replaces this window’s tabs and discards unsaved changes, selections and drafts. Copy anything you need first.";
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.setAttribute("aria-describedby", detail.id);
  const keep = button(zh ? "保留当前页面" : "Keep current page", () => dialog.close());
  const apply = button(zh ? "重新载入标签页" : "Reload saved tabs", () => {
    if (!dialog.open || !dialog.isConnected) return;
    dialog.close();
    reload();
  });
  const actions = document.createElement("div");
  actions.className = "ui-toolbar";
  actions.append(keep, apply);
  dialog.append(title, detail, actions);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  keep.focus();
}
