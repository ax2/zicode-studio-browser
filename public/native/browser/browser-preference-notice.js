// The options menu can cover the footer. Keep the same failure beside its
// controls, with a single live announcement from the existing status area.
export function createPreferenceNotice({ controls, report, clearError }) {
  const element = document.createElement("div");
  element.className = "browser-preference-error";
  element.id = `browser-preference-error-${crypto.randomUUID()}`;
  element.hidden = true;
  function describeError(visible) {
    for (const control of controls) {
      const ids = new Set(control.getAttribute("aria-describedby")?.match(/\S+/g));
      if (visible) ids.add(element.id);
      else ids.delete(element.id);
      if (ids.size) control.setAttribute("aria-describedby", [...ids].join(" "));
      else control.removeAttribute("aria-describedby");
    }
  }
  return {
    element,
    failed(message) {
      element.textContent = message;
      element.hidden = false;
      describeError(true);
      report(message);
      if (document.activeElement === document.body || controls.includes(document.activeElement)) {
        element.scrollIntoView?.({ block: "nearest" });
      }
    },
    clear() {
      if (element.hidden) return;
      clearError?.(element.textContent);
      element.hidden = true;
      element.textContent = "";
      describeError(false);
    },
  };
}
