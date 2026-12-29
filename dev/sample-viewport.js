export function createSampleViewport(panel, draw) {
  // Each navigation gets a fresh selection range, even at an identical address.
  const positions = new WeakMap();
  let displayed;
  function rememberPosition() {
    if (displayed && panel.isConnected) positions.set(displayed.range, panel.scrollTop);
  }
  function onZoom(zoom) {
    // The host applies the incoming tab's scale before presenting its page.
    rememberPosition();
    panel.style.zoom = String(zoom);
  }
  function render(url, range, documentChinese) {
    // Reattaching this document on resize would also exit element fullscreen.
    if (range && range === displayed?.range && panel.isConnected) return displayed.view;
    if (!url) {
      rememberPosition();
      displayed = undefined;
      panel.remove();
      return;
    }
    displayed = { range, ...draw(url, range, documentChinese) };
    panel.scrollTop = positions.get(range) ?? 0;
    return displayed.view;
  }
  return { render, onZoom, localize: () => displayed?.localize() };
}
