// Chromium can leave the caret stationary in a readonly textarea. Keep the
// field readonly and move its native selection without changing the value.
export function bindSampleSelection(field, remember) {
  const boundaries = Array.from(new Intl.Segmenter().segment(field.value), part => part.index);
  boundaries.push(field.value.length);
  field.addEventListener("keydown", event => {
    const { key, shiftKey } = event;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
    event.preventDefault();
    const { selectionStart: start, selectionEnd: end, selectionDirection } = field;
    const backward = selectionDirection === "backward";
    const anchor = backward ? end : start;
    const edge = backward ? start : end;
    let next;
    if (key === "Home") next = 0;
    else if (key === "End") next = field.value.length;
    else if (!shiftKey && start !== end) next = key === "ArrowLeft" ? start : end;
    else if (key === "ArrowLeft") next = boundaries.findLast(offset => offset < edge) ?? 0;
    else next = boundaries.find(offset => offset > edge) ?? field.value.length;
    if (shiftKey) {
      field.setSelectionRange(Math.min(anchor, next), Math.max(anchor, next), next < anchor ? "backward" : "forward");
    } else field.setSelectionRange(next, next);
    remember();
  });
  return (start, end) => boundaries.filter(offset => offset >= start && offset < end).length;
}
