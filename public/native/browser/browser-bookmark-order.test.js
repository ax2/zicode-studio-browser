import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, getByRole } from "@testing-library/dom";
import { t } from "../../i18n.js";
import { showBookmarkOrder } from "./browser-bookmark-order.js";

afterEach(() => document.body.replaceChildren());

function arrange(start = 0, slot = index => index) {
  const content = document.createElement("fieldset");
  document.body.append(content);
  const el = (tag, className = "", text = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const button = (name, action) => {
    const node = el("button", "", t(name));
    node.addEventListener("click", action);
    return node;
  };
  const library = {
    folders: [{ id: "folder", title: "Folder", position: slot(100) }],
    bookmarks: Array.from({ length: 100 }, (_, i) => ({
      id: String(i), title: `Link ${i}`, position: slot(i), url: `https://example.org/${i}`,
    })),
  };
  library.bookmarks.push({ id: "nested", title: "Link 0", url: "https://example.org/", position: 7, folderId: "folder" });
  const save = vi.fn();
  showBookmarkOrder({ content, library, parent: null, start, save, el, button, cancel: vi.fn() });
  const rows = () => [...content.querySelectorAll('[role="listitem"]')];
  const page = () => content.querySelector("select").value;
  const position = index => rows()[index].querySelector(".browser-bookmark-position");
  return { content, library, rows, page, position, save, submit: content.lastChild.firstChild };
}

it("keeps keyboard focus on the moved entry, including the first and last page boundaries", () => {
  const h = arrange(50);
  expect(h.page()).toBe("2");
  const up = getByRole(h.rows()[0], "button", { name: `${t("Move up in bookmark order")}: 51. Link 50` });
  expect(getByRole(h.rows()[0], "button", { name: `${t("Move down in bookmark order")}: 51. Link 50` }).disabled).toBe(false);
  fireEvent.keyDown(up, { altKey: true, shiftKey: true, key: "ArrowUp" });
  expect(h.page()).toBe("1");
  expect(h.rows()[49].textContent).toContain("Link 50");
  expect(document.activeElement).toBe(h.rows()[49].querySelector(".ui-icon-button"));
  fireEvent.keyDown(document.activeElement, { altKey: true, shiftKey: true, key: "ArrowDown" });
  expect(h.submit.disabled).toBe(true);
  h.rows()[49].querySelector("button:last-child").click();
  expect(h.page()).toBe("3");
  expect(h.rows()).toHaveLength(1);
  expect(document.activeElement).toBe(h.rows()[0].querySelector(".ui-icon-button"));
  expect(document.activeElement.disabled).toBe(false);
  expect(h.save).not.toHaveBeenCalled();
});

it("reuses sparse position slots so reordering one folder leaves other folders in place", () => {
  const h = arrange(0, i => 2 * i + 2);
  h.rows()[0].querySelector("button:last-child").click();
  h.submit.click();
  const [folders, bookmarks] = h.save.mock.calls[0];
  expect(folders[0].position).toBe(202);
  expect(bookmarks.slice(0, 3).map(b => b.position)).toEqual([4, 2, 6]);
  expect(bookmarks[100]).toBe(h.library.bookmarks[100]);
});

it("assigns distinct positions when legacy siblings have missing or tied positions", () => {
  const h = arrange(0, i => i < 50 ? undefined : 2);
  h.rows()[0].querySelector("button:last-child").click();
  h.submit.click();
  const [folders, bookmarks] = h.save.mock.calls[0];
  expect(folders[0].position).toBe(50);
  expect(bookmarks.slice(0, 3).map(b => b.position)).toEqual([1, 0, 2]);
});

it("rejects empty, fractional and out-of-range positions and restores focus on Escape", () => {
  const h = arrange(100);
  h.position(0).click();
  const field = getByRole(h.content, "spinbutton");
  expect(document.activeElement).toBe(field);
  for (const value of ["", "0", "2.5", "102"]) {
    fireEvent.input(field, { target: { value } });
    fireEvent.submit(field.form);
    expect(field.isConnected).toBe(true);
    expect(field.validity.valid).toBe(false);
  }
  fireEvent.keyDown(field, { key: "Escape" });
  expect(h.page()).toBe("3");
  expect(document.activeElement).toBe(h.position(0));
  expect(h.submit.disabled).toBe(true);
  expect(h.save).not.toHaveBeenCalled();
});

it("moves a folder to an absolute position in the draft and only commits siblings on Save", () => {
  const h = arrange(100);
  h.position(0).click();
  const field = getByRole(h.content, "spinbutton");
  fireEvent.input(field, { target: { value: "1" } });
  fireEvent.submit(field.form);
  expect(h.page()).toBe("1");
  expect(h.rows()[0].textContent).toContain("Folder");
  expect(document.activeElement).toBe(h.position(0));
  expect(h.library.folders[0].position).toBe(100);
  expect(h.save).not.toHaveBeenCalled();
  h.submit.click();
  const [folders, bookmarks, start] = h.save.mock.calls[0];
  expect(folders[0].position).toBe(0);
  expect(bookmarks.slice(0, 100).every((b, i) => b.position === i + 1)).toBe(true);
  expect(bookmarks[100]).toBe(h.library.bookmarks[100]);
  expect(start).toBe(0);
});
