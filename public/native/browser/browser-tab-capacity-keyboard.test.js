import { fireEvent, waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "../../i18n.js";
import { setupBrowserApp } from "./browser-app.js";

let app;
afterEach(async () => {
  await app?.canDeactivate();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("leaves the address selection intact when a closed tab cannot fit", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ x: 50, y: 80, width: 900, height: 600 });
  const tab = id => ({ id: String(id), url: `https://docs.example/${id}`, title: `Tab ${id}` });
  const session = { revision: 1, activeTab: "0", tabs: Array.from({ length: 256 }, (_, i) => tab(i)),
    closedTabs: [{ tab: tab("closed"), index: 1 }] };
  const calls = [];
  app = setupBrowserApp({
    listen: async () => {},
    invoke: async (command, args) => {
      if (command === "browser_get_state") return { profileId: "local", session: structuredClone(session) };
      if (command === "browser_control") {
        calls.push(args.request.kind);
        if (args.request.kind === "status") return { surfaceRevision: 0, tabs: [] };
      }
      if (command === "browser_save_session") {
        calls.push("save");
        return structuredClone(session);
      }
      return {};
    },
  });
  const root = document.createElement("main");
  document.body.append(root);
  app.renderContent(root);
  await waitFor(() => expect(calls).toContain("present"));
  calls.length = 0;
  const address = root.querySelector(".browser-address");
  address.focus();
  fireEvent.input(address, { target: { value: "pending example" } });
  address.setSelectionRange(2, 7);
  fireEvent.keyDown(address, { key: "t", ctrlKey: true, shiftKey: true });
  await waitFor(() => expect(root.querySelector(".browser-footer [role=status]").textContent)
    .toBe(t("This window can hold up to 256 tabs. Close some tabs and try again.")));
  expect(document.activeElement === address).toBe(true);
  expect([address.value, address.selectionStart, address.selectionEnd]).toEqual(["pending example", 2, 7]);
  expect(calls.filter(kind => ["save", "create", "close", "focusPage"].includes(kind))).toEqual([]);
});
