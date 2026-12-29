// The search field owns text editing keys. Once a result has focus, keep the
// visible page and the button that Enter will activate in sync.
export function handleTabSearchKey(event, input, results, selectFirst) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.altKey || event.ctrlKey || event.metaKey) return;
  const { key, target } = event;
  if (target === input && key === "Enter") {
    event.preventDefault();
    selectFirst();
    return;
  }
  const arrow = key === "ArrowDown" || key === "ArrowUp";
  const page = key === "PageDown" || key === "PageUp";
  if (!arrow && !page && key !== "Home" && key !== "End") return;
  const buttons = [...results.children];
  if (!buttons.length) return;
  const current = buttons.indexOf(target);
  if (current < 0 && (target !== input || !arrow)) return;
  event.preventDefault();

  const last = buttons.length - 1;
  const down = key === "ArrowDown" || key === "PageDown";
  let next;
  if (arrow) {
    next = current < 0 ? (down ? 0 : last) : current + (down ? 1 : -1);
  } else if (page) {
    const stride = last ? buttons[1].offsetTop - buttons[0].offsetTop : 0;
    const size = stride > 0 ? Math.max(1, Math.floor(results.clientHeight / stride)) : 1;
    next = Math.min(last, Math.max(0, current + (down ? size : -size)));
    results.scrollTop += buttons[next].offsetTop - buttons[current].offsetTop;
  } else {
    next = key === "Home" ? 0 : last;
  }
  const destination = buttons[next] ?? input;
  destination.focus();
  destination.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}
