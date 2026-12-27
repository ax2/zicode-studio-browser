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
  control.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.key === "Enter" && !event.repeat) control.click();
  });
  control.addEventListener("keyup", event => {
    if (event.key === " " && event.target === document.activeElement) control.click();
  });
  return control;
}
