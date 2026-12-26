// The options menu can cover the footer. Keep the same failure beside its
// controls, with a single live announcement from the existing status area.
export function createPreferenceNotice({ controls, report, clearError }) {
  const element = document.createElement("div");
  element.className = "browser-preference-error";
  element.id = `browser-preference-error-${crypto.randomUUID()}`;
  element.hidden = true;
  return {
    element,
    failed(message) {
      element.textContent = message;
      element.hidden = false;
      for (const control of controls) control.setAttribute("aria-describedby", element.id);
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
      for (const control of controls) control.removeAttribute("aria-describedby");
    },
  };
}
