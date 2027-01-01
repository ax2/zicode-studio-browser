import { maxSessionTabs, sessionTabCapacity } from "./browser-session-limits.js";

// Only ordinary tabs are stored. Temporary views retain their own lifetime.
export function isBrowserSessionTab(tab) {
  return !tab.popupOpener && !tab.localPdf && !tab.localDocument;
}

function requireSlot(tabs, tab) {
  if (tabs.length < maxSessionTabs || !isBrowserSessionTab(tab)) return;
  if (sessionTabCapacity(tabs.filter(isBrowserSessionTab).length, 1).excess) {
    throw Error("This window can hold up to 256 tabs. Close some tabs and try again.");
  }
}

// Keep the current document visible until the new selection is durably saved.
// Preparation creates hidden views; commit alone updates UI and presentation.
export function createBrowserTabActivation({ getTabs, getActive, prepare, persist, commit, discard }) {
  return {
    async select(id) {
      const tab = getTabs().find(tab => tab.id === id);
      if (!tab) return;
      if (id === getActive()) return commit(getTabs(), id);
      await prepare(tab);
      const next = getTabs();
      await persist(next, id);
      await commit(next, id);
    },
    async add(tab, { insert = (tabs, item) => [...tabs, item], current = () => true, background = false } = {}) {
      if (!current()) return;
      requireSlot(getTabs(), tab);
      let next, id;
      try {
        await prepare(tab);
        if (current()) {
          const tabs = getTabs();
          requireSlot(tabs, tab);
          next = insert(tabs, tab);
          id = background ? getActive() : tab.id;
          await persist(next, id);
        }
      } catch (error) {
        await discard(tab.id);
        throw error;
      }
      if (!next) return discard(tab.id);
      // A presentation failure must not destroy an already committed tab.
      await commit(next, id, background);
    },
  };
}
