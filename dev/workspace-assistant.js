// Keep the focused control in this panel when the standalone workspace changes shape.
// A manual scroll to inspect a source must not move focus or snap back to the question.
export function keepAssistantFocusVisible(panel) {
  function reveal() {
    const control = panel.ownerDocument.activeElement;
    if (control === panel || !panel.contains(control) || !panel.clientHeight) return;
    // Moving a clipped label under a held pointer can send pointerup to a different target.
    if (panel.matches(":active")) return;
    const field = control.getBoundingClientRect();
    if (!field.height || field.height > panel.clientHeight) return;
    const label = control.closest("label")?.getBoundingClientRect();
    const bounds = label?.height && label.height <= panel.clientHeight ? label : field;
    const top = panel.getBoundingClientRect().top + panel.clientTop;
    const bottom = top + panel.clientHeight;
    if (bounds.top >= top && bounds.bottom <= bottom) return;
    panel.scrollTop += Math.round((bounds.top - top + bounds.bottom - bottom) / 2);
  }

  const observer = new ResizeObserver(reveal);
  observer.observe(panel);
  panel.addEventListener("focusin", reveal);
  return () => {
    observer.disconnect();
    panel.removeEventListener("focusin", reveal);
  };
}
