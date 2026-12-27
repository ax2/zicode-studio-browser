import { afterEach, expect, it } from "vitest";
import { fireEvent } from "@testing-library/dom";
import { selectableSample } from "./samples.js";

afterEach(() => document.body.replaceChildren());

function mount(text, range = { start: 0, end: 0 }) {
  const sample = selectableSample(text, range, false);
  document.body.replaceChildren(sample);
  const field = sample.querySelector("textarea");
  field.focus();
  const press = (key, shiftKey = false) => fireEvent.keyDown(field, { key, shiftKey });
  return { field, range, press, selected: () => text.slice(range.start, range.end) };
}

it("moves by whole characters and reverses a selection through its anchor", () => {
  const { field, press, selected } = mount("文👩‍💻e\u0301。");
  expect(field.readOnly).toBe(true);
  press("ArrowRight");
  press("ArrowRight", true);
  expect(selected()).toBe("👩‍💻");
  expect(document.querySelector("output").textContent).toContain("1 character selected");
  press("ArrowRight", true);
  expect(selected()).toBe("👩‍💻e\u0301");
  press("ArrowLeft", true);
  press("ArrowLeft", true);
  expect(selected()).toBe("");
  press("ArrowLeft", true);
  expect(selected()).toBe("文");
  expect(field.selectionDirection).toBe("backward");
  press("ArrowLeft", true);
  expect(selected()).toBe("文");
});

it("collapses at either edge, respects Home and End and restores the moving edge", () => {
  const text = "12 guides.";
  const first = mount(text);
  first.press("End");
  first.press("ArrowLeft");
  first.press("Home", true);
  expect(first.selected()).toBe("12 guides");
  const { field, press, selected } = mount(text, first.range);
  expect(field.selectionDirection).toBe("backward");
  press("ArrowRight", true);
  expect(selected()).toBe("2 guides");
  press("ArrowLeft");
  expect(selected()).toBe("");
  expect(field.selectionStart).toBe(1);
  press("End", true);
  expect(selected()).toBe("2 guides.");
  press("ArrowRight");
  press("ArrowRight", true);
  expect(selected()).toBe("");
  expect(field.selectionStart).toBe(text.length);
});

it("leaves copy, modified arrows, composition and unrelated keys to the browser", () => {
  const { field, selected } = mount("Manual.", { start: 0, end: 6 });
  for (const event of [
    { key: "c", ctrlKey: true }, { key: "ArrowRight", ctrlKey: true },
    { key: "ArrowLeft", altKey: true }, { key: "End", metaKey: true },
    { key: "Home", isComposing: true }, { key: "Tab" }, { key: "Enter" },
  ]) expect(fireEvent.keyDown(field, event)).toBe(true);
  expect(selected()).toBe("Manual");
  expect(field.value).toBe("Manual.");
});
