// Only the fixed sample body is searchable. Keep offsets separate from the
// user's selection, which may be the source of a later Read page request.
function matches(text, query, caseSensitive) {
  if (!text || !query) return [];
  const source = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const ranges = [];
  let start = source.indexOf(needle);
  while (start !== -1) {
    const end = start + needle.length;
    ranges.push({ start, end });
    start = source.indexOf(needle, end);
  }
  return ranges;
}

export function createSampleFind() {
  let owner, ranges = [], active = 0, layout;
  function reset() {
    owner = undefined;
    ranges = [];
    active = 0;
  }
  function present(tab, view, zoom, bounds = layout) {
    if (!tab) return;
    if (tab !== owner) reset();
    // A menu can recreate the view at the same size. Repaint the marks there
    // without undoing a manual scroll. Zoom and resize can reflow the text.
    const { width, height } = bounds ?? {};
    const reflow = layout?.zoom !== zoom || layout?.width !== width || layout?.height !== height;
    layout = { zoom, width, height };
    view?.highlight?.(ranges, active, reflow);
  }
  function control(request, activeTab, text, view) {
    const { kind, tab } = request;
    if (kind === "findStatus") {
      return owner === tab ? { count: ranges.length, active } : { count: 0, active: 0 };
    }
    if (kind === "findStart") {
      if (tab !== activeTab) return;
      owner = tab;
      ranges = matches(text, request.text, request.caseSensitive);
      active = ranges.length ? 1 : 0;
    } else if (tab !== owner) return;
    else if (kind === "findStop") reset();
    else if (kind === "findStep" && ranges.length) {
      const delta = request.backward ? -1 : 1;
      active = (active - 1 + delta + ranges.length) % ranges.length + 1;
    }
    if (activeTab === tab) view?.highlight?.(ranges, active);
  }
  return { present, control, clear(tab) { if (owner === tab) reset(); } };
}

export function createSampleView(field) {
  const body = document.createElement("section");
  body.className = "demo-sample-body";
  const layer = document.createElement("pre");
  layer.className = "demo-sample-highlights";
  layer.setAttribute("aria-hidden", "true");
  field.replaceWith(body);
  body.append(field, layer);
  const syncScroll = () => { layer.scrollTop = field.scrollTop; };
  field.addEventListener("scroll", syncScroll);
  // A read-only field can have a collapsed selection without a visible caret.
  function paintCaret() {
    if (layer.querySelector("mark")) return;
    layer.replaceChildren();
    const index = field.selectionStart;
    if (document.activeElement !== field || index !== field.selectionEnd) return;
    const caret = document.createElement("span");
    caret.className = "demo-sample-caret";
    layer.append(field.value.slice(0, index), caret, field.value.slice(index));
    syncScroll();
  }
  for (const type of ["focus", "blur", "selectionchange", "keyup"]) field.addEventListener(type, paintCaret);
  function highlight(ranges, active, reveal = true) {
    layer.replaceChildren();
    if (!ranges.length) return paintCaret();
    let offset = 0;
    ranges.forEach(({ start, end }, index) => {
      const mark = document.createElement("mark");
      mark.textContent = field.value.slice(start, end);
      if (index + 1 === active) mark.className = "current";
      layer.append(field.value.slice(offset, start), mark);
      offset = end;
    });
    layer.append(field.value.slice(offset));
    syncScroll();
    if (!reveal) return;
    const current = layer.querySelector(".current");
    current?.scrollIntoView?.({ block: "center", inline: "nearest" });
    field.scrollTop = layer.scrollTop;
  }
  function selectAll(text) {
    if (!field.isConnected || !field.readOnly || field.value !== text) return false;
    field.focus();
    field.select();
    // A capture can follow immediately, before the queued native select event.
    field.dispatchEvent(new Event("select"));
    return true;
  }
  return { highlight, selectAll, focus: () => field.focus({ preventScroll: true }) };
}
