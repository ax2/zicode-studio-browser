// A native button forms one box even with display:inline. It moves the
// preceding words to the last baseline when its label contains a line break.
export function createReaderLink(label) {
  const multiline = label.includes("\n");
  const control = document.createElement(multiline ? "span" : "button");
  control.className = "browser-reader-link";
  control.textContent = label;
  if (!multiline) {
    control.type = "button";
    return control;
  }

  control.tabIndex = 0;
  control.setAttribute("role", "button");
  let spacePressed = false;
  control.addEventListener("blur", () => { spacePressed = false; });
  control.addEventListener("keydown", event => {
    if (event.isComposing || event.defaultPrevented || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.key === "Enter") control.click();
    else spacePressed = true;
  });
  control.addEventListener("keyup", event => {
    if (event.key !== " " || !spacePressed) return;
    spacePressed = false;
    if (!event.isComposing && !event.defaultPrevented && document.activeElement === control) control.click();
  });
  return control;
}
