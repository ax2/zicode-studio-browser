export function setupOptionsLayout(menu, trigger, panel) {
  const doc = menu.ownerDocument;
  const view = doc.defaultView;
  let observer;

  function position() {
    if (!menu.open || !menu.isConnected) return;
    const { top, bottom, left, right } = trigger.getBoundingClientRect();
    const above = top > view.innerHeight - bottom;
    // A wrapped toolbar can move beyond the viewport while the panel is open.
    const edge = Math.max(0, above ? view.innerHeight - top : bottom);
    const end = doc.dir === "rtl" ? left : view.innerWidth - right;
    panel.toggleAttribute("data-above", above);
    panel.style.setProperty("--browser-options-edge", `${edge}px`);
    panel.style.setProperty("--browser-options-end", `${end}px`);

    // Reflow can hide a focused command without firing another focus event.
    // Scroll only the menu so the underlying page keeps its reading position.
    const active = doc.activeElement;
    if (!active || !panel.contains(active)) return;
    const bounds = panel.getBoundingClientRect();
    const target = active.getBoundingClientRect();
    if (target.top < bounds.top) panel.scrollTop += target.top - bounds.top;
    else if (target.bottom > bounds.bottom) panel.scrollTop += target.bottom - bounds.bottom;
  }

  menu.addEventListener("toggle", () => {
    observer?.disconnect?.();
    if (!menu.open) {
      view.removeEventListener("resize", position);
      view.removeEventListener("scroll", position);
      return;
    }
    position();
    view.addEventListener("resize", position);
    view.addEventListener("scroll", position, { passive: true });
    // Wrapping toolbar controls and a resized workspace can move the trigger
    // without changing the outer window size.
    if (typeof ResizeObserver === "function") {
      observer ??= new ResizeObserver(position);
      if (!observer.disconnect) return;
      observer.observe(menu.closest(".browser-navigation") ?? trigger);
      const browser = menu.closest(".studio-browser");
      if (browser) observer.observe(browser);
    }
  });
}
