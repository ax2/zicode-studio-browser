import { afterEach, expect, it, vi } from "vitest";
import { keepAssistantFocusVisible } from "./workspace-assistant.js";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function layout() {
  let resize;
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { resize = callback; }
    observe(element) { expect(element).toBe(panel); }
    disconnect() { disconnect(); }
  });
  const panel = document.createElement("aside");
  const input = document.createElement("textarea");
  input.value = "My question";
  panel.append(input);
  document.body.append(panel);
  let height = 116;
  Object.defineProperties(panel, {
    clientHeight: { get: () => height },
    clientTop: { value: 1 },
  });
  panel.getBoundingClientRect = () => ({ top: 199 });
  const put = (top, size = 54) => {
    input.getBoundingClientRect = () => ({ top, height: size, bottom: top + size });
  };
  put(228);
  const stop = keepAssistantFocusVisible(panel);
  return { panel, input, put, resize, stop, disconnect, setHeight: value => { height = value; } };
}

it("keeps an edited question in the resized panel without moving the caret", () => {
  const { panel, input, put, resize } = layout();
  input.focus();
  input.setSelectionRange(1, 5, "backward");
  put(512);
  resize();
  expect(panel.scrollTop).toBe(281);
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("My question");
  expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([1, 5, "backward"]);
  put(230);
  resize();
  expect(panel.scrollTop).toBe(281);
  put(196);
  resize();
  expect(panel.scrollTop).toBe(246);
});

it("reveals a partially clipped field on focus and leaves manual scrolling alone", () => {
  const { panel, input, put } = layout();
  panel.scrollTop = 60;
  put(192);
  input.focus();
  expect(panel.scrollTop).toBe(21);
  panel.scrollTop = 0;
  put(420);
  panel.dispatchEvent(new Event("scroll"));
  expect(panel.scrollTop).toBe(0);
});

it("does not scroll for outside focus, hidden controls or an oversized editor", () => {
  const { panel, input, put, resize, setHeight } = layout();
  put(450);
  resize();
  expect(panel.scrollTop).toBe(0);
  setHeight(0);
  input.focus();
  resize();
  expect(panel.scrollTop).toBe(0);
  setHeight(90);
  put(460, 0);
  resize();
  put(345, 120);
  resize();
  expect(panel.scrollTop).toBe(0);
});

it("keeps a pressed checkbox in place when its label extends below the panel", () => {
  const { panel, input, put, resize } = layout();
  const label = document.createElement("label");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  panel.append(label);
  label.append(checkbox);
  label.getBoundingClientRect = () => ({ top: 296, bottom: 336, height: 40 });
  checkbox.getBoundingClientRect = () => ({ top: 299, bottom: 312, height: 13 });
  let pressed = true;
  // A real pointer holds the panel's :active state between pointerdown and pointerup.
  const matches = panel.matches.bind(panel);
  vi.spyOn(panel, "matches").mockImplementation(selector => selector === ":active" ? pressed : matches(selector));
  panel.scrollTop = 47;
  checkbox.focus();
  expect(panel.scrollTop).toBe(47);
  resize();
  expect(panel.scrollTop).toBe(47);
  pressed = false;
  checkbox.click();
  expect(checkbox.checked).toBe(true);
  expect(panel.scrollTop).toBe(47);

  // Keyboard entry can still reveal the whole label, and later resizes follow focus.
  put(218);
  input.focus();
  checkbox.focus();
  expect(panel.scrollTop).toBe(105);
  panel.scrollTop = 47;
  resize();
  expect(panel.scrollTop).toBe(105);
});

it("disconnects the workspace observer and focus handler together", () => {
  const { panel, input, put, stop, disconnect } = layout();
  stop();
  put(400);
  input.focus();
  expect(panel.scrollTop).toBe(0);
  expect(disconnect).toHaveBeenCalledOnce();
});

it("shows the label with its input when both fit and prioritizes the input otherwise", () => {
  const { panel, input, put, resize, setHeight } = layout();
  const label = document.createElement("label");
  panel.append(label);
  label.append(input);
  label.getBoundingClientRect = () => ({ top: 186, bottom: 267, height: 81 });
  panel.scrollTop = 70;
  put(207);
  input.focus();
  expect(panel.scrollTop).toBe(39);
  setHeight(60);
  resize();
  expect(panel.scrollTop).toBe(43);
});
