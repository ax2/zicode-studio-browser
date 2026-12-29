import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { showBrowserTabGroup } from "./browser-tab-group-dialog.js";
import { t, translateDocument } from "../../i18n.js";

const dialogMethods = ["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)]);
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.open = false; this.dispatchEvent(new Event("close")); } });
});
afterEach(() => {
  document.body.replaceChildren();
  for (const [key, descriptor] of dialogMethods) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
    else delete HTMLDialogElement.prototype[key];
  }
});

it("keeps user names distinct from translated options when assigning a tab to a group", async () => {
  const tabs = [{ group: { id: "first", name: "Open" } }, { group: { id: "second", name: "打开" } }];
  const onSave = vi.fn();
  const dialog = showBrowserTabGroup({ tab: {}, tabs, onSave, onClose: vi.fn() });
  translateDocument(dialog);
  const chooser = getByRole(dialog, "combobox");
  expect(Array.from(chooser.options, option => option.text)).toEqual([t("No tab group"), "Open", "打开", t("Create tab group")]);
  fireEvent.change(chooser, { target: { value: "first" } });
  fireEvent.submit(chooser.form);
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(tabs[0].group));
});

it("selects a distinct group by ID and never copies its display number into the name", async () => {
  const first = { id: "a", name: "Open" };
  const second = { id: "b", name: "Open" };
  const tabs = [{ group: first }, { group: first }, { group: second }];
  const onSave = vi.fn();
  const dialog = showBrowserTabGroup({ tab: tabs[0], tabs, onSave, onClose: vi.fn() });
  translateDocument(dialog);
  const select = getByRole(dialog, "combobox");
  const name = getByRole(dialog, "textbox");
  expect(select.selectedOptions[0].text).toBe("(1/2) Open");
  expect(name.value).toBe("Open");
  const target = getByRole(dialog, "option", { name: "(2/2) Open" });
  fireEvent.change(select, { target: { value: target.value } });
  expect(name.hidden).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.submit(select.form);
  await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith({ id: "b", name: "Open" }));
  expect(first.name).toBe("Open");
  expect(second.name).toBe("Open");
});

it("keeps the editor and input after a failed save, and renames the existing identity", async () => {
  const tab = { id: "tab", group: { id: crypto.randomUUID(), name: "Old" } };
  const save = vi.fn().mockRejectedValueOnce(new Error("Write failed")).mockResolvedValueOnce(undefined);
  const close = vi.fn();
  const dialog = showBrowserTabGroup({ tab, tabs: [tab], onSave: save, onClose: close });
  const name = getByRole(dialog, "textbox");
  expect(name.value).toBe("Old");
  fireEvent.input(name, { target: {value:" 新名字 "} });
  fireEvent.submit(name.form);
  await waitFor(() => expect(getByRole(dialog, "alert").textContent).toBe("Write failed"));
  expect(close).not.toHaveBeenCalled();
  fireEvent.submit(name.form);
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(save).toHaveBeenLastCalledWith({ id:tab.group.id, name:"新名字" });
});
