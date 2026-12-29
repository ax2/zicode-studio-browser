import { groupBrowserTabs } from "../public/native/browser/browser-tab-order.js";
import { encodeSession, maxSessionTabs, staleSession } from "./session-archive.js";
import { chooseSessionFile, downloadSession, readSessionFile } from "./session-files.js";

const expired = "The preview expired. Review the session file again.";

export function createSessionTransfer(library, { choose = chooseSessionFile, now = Date.now } = {}) {
  let pending, sequence = 0;
  async function stateFor(target) {
    let state;
    try { state = await library({ kind: "state" }); }
    catch { throw Error("Cannot read the current browser session"); }
    if (state.private) throw Error("Session exchange requires a regular window");
    if (state.profileId !== target?.profileId || state.session.revision !== target.revision) throw Error(staleSession);
    return state.session;
  }
  return async (request, target) => {
    if (request.kind === "export") {
      const state = await library({ kind: "state" });
      const { blob, saved, skipped } = encodeSession(state, request);
      downloadSession(blob);
      return { downloadStarted: true, saved, skipped };
    }
    if (request.kind === "cancel") {
      if (pending?.reviewId === request.reviewId) pending = null;
      return null;
    }
    if (request.kind === "preview") {
      const current = ++sequence;
      pending = null;
      const file = await choose();
      if (!file || current !== sequence) return null;
      const decoded = await readSessionFile(file);
      await stateFor(target);
      if (current !== sequence) return null;
      const reviewId = crypto.randomUUID();
      pending = { reviewId, target, tabs: groupBrowserTabs(decoded.tabs), created: now() };
      return { reviewId, profile: "Sandbox", ...structuredClone(decoded) };
    }
    if (request.kind === "apply") {
      const review = pending;
      if (!review || request.confirmed !== true || review.reviewId !== request.reviewId || !review.tabs.length) {
        throw Error(expired);
      }
      const session = await stateFor(review.target);
      if (pending !== review || now() - review.created >= 300000) throw Error(expired);
      const tabs = [...session.tabs, ...review.tabs];
      if (tabs.length > maxSessionTabs) throw Error("This window can hold up to 256 tabs. Close some tabs and try again.");
      // Consume once, before the write. The store checks the revision in the same transaction as the append.
      pending = null;
      try {
        return await library({
          kind: "save", expectedRevision: session.revision, tabs, activeTab: session.activeTab ?? tabs[0].id,
        });
      } catch (error) {
        // The SQLite workspace wraps the conflict to offer a guarded reload.
        // Reopening the same file cannot update the window's revision.
        if (error?.message === "stale_session" || error?.cause?.message === "stale_session") throw Error(staleSession);
        throw Error("Cannot add tabs. Review the session file again.");
      }
    }
    throw Error("Invalid session file");
  };
}
