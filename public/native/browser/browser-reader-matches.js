// Match within the rendered block, including inline links. Using the original
// string for offsets matters when case folding would change its UTF-16 length.
export function readerMatches(blocks, query, caseSensitive) {
  const ranges = [];
  if (!query) return ranges;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), caseSensitive ? "gu" : "giu");
  for (const block of blocks) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode(), base = 0;
    for (const result of block.textContent.matchAll(pattern)) {
      const start = result.index, end = start + result[0].length;
      while (base + node.length <= start) {
        base += node.length;
        node = walker.nextNode();
      }
      const range = document.createRange();
      range.setStart(node, start - base);
      while (base + node.length < end) {
        base += node.length;
        node = walker.nextNode();
      }
      range.setEnd(node, end - base);
      ranges.push(range);
    }
  }
  return ranges;
}

export function createReaderHighlights() {
  const registry = globalThis.CSS?.highlights;
  const owned = new Map();
  function paint(key, ranges) {
    if (!registry || !globalThis.Highlight) return;
    if (owned.has(key) && registry.get(key) === owned.get(key)) registry.delete(key);
    owned.delete(key);
    if (!ranges.length) return;
    const mark = new Highlight();
    for (const range of ranges) mark.add(range);
    if (key === "browser-reader-current") mark.priority = 1;
    registry.set(key, mark);
    owned.set(key, mark);
  }
  return {
    results: ranges => paint("browser-reader-results", ranges),
    current: range => paint("browser-reader-current", range ? [range] : []),
    clear() {
      for (const [key, mark] of owned) {
        if (registry.get(key) === mark) registry.delete(key);
      }
      owned.clear();
    },
  };
}
