(() => {
  const skip = 'nav,aside,footer,form,button,input,textarea,select,script,style,noscript,template,iframe,dialog,[contenteditable],[hidden],[inert],[aria-hidden="true"],[role="navigation"],[role="complementary"],[role="banner"],[role="contentinfo"]';
  const blocks = 'h1,h2,h3,h4,h5,h6,p,pre,blockquote,li,figcaption,dt,dd,div,section,article,main';
  const visible = element => !element.closest(skip) && element.getClientRects().length > 0 &&
    element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;

  function kind(element) {
    const tag = element.localName;
    if (/^h[1-6]$/.test(tag)) return tag;
    if (tag === 'pre') return 'code';
    if (tag === 'blockquote') return 'quote';
    if (tag === 'li') return element.parentElement?.localName === 'ol' ? 'ordered' : 'bullet';
    return 'paragraph';
  }

  function read(root, charLimit, nodeLimit, blockLimit, captureLinks = false) {
    if (!root) return { sections: [], truncated: false, size: 0 };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (!node.localName || node.localName === 'br') return NodeFilter.FILTER_ACCEPT;
        return NodeFilter.FILTER_SKIP;
      },
    });
    const sections = [];
    let current, lineBlock, buffer = '', size = 0, visited = 0, truncated = false;
    let links = [], linkCount = 0;
    function flush() {
      if (!current) return;
      const type = kind(current);
      const text = type === 'code' ? buffer.replace(/^\n+|\n+$/g, '') : buffer.trim();
      if (text.trim()) {
        const start = buffer.length - (type === 'code' ? buffer.replace(/^\n+/, '') : buffer.trimStart()).length;
        const end = start + text.length;
        const visibleLinks = links.map(link => ({
          start: Math.max(link.start, start) - start,
          end: Math.min(link.end, end) - start,
          url: link.url,
        })).filter(link => link.start < link.end);
        sections.push({
          kind: type, text,
          ...(captureLinks && current.id && current.id.length <= 512 ? { fragment: current.id } : {}),
          ...(visibleLinks.length ? { links: visibleLinks } : {}),
        });
      }
      links = [];
      buffer = '';
    }
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (++visited > nodeLimit) { truncated = true; break; }
      const lineBreak = node.localName === 'br';
      const parent = lineBreak ? node : node.parentElement;
      if (!parent || !visible(parent)) continue;
      const header = parent.closest('header');
      if (header && !header.closest('article,main,[role="main"]')) continue;
      const block = parent.closest(blocks) ?? root;
      const semantic = parent.closest('pre,blockquote,li') ?? block;
      const group = root.contains(semantic) ? semantic : root;
      if (group !== current) {
        flush(); current = group; lineBlock = undefined;
        if (sections.length >= blockLimit) { truncated = true; break; }
      }
      const raw = lineBreak ? '\n' : node.nodeValue ?? '';
      const sample = raw.slice(0, charLimit - size + 1);
      const code = kind(group) === 'code';
      // Paragraphs inside a single quote or list item share a block, but not a line.
      if (lineBreak) lineBlock = undefined;
      else if (!code && /\S/.test(sample)) {
        if (lineBlock && lineBlock !== block && size < charLimit) {
          buffer += '\n';
          size++;
        }
        lineBlock = block;
      }
      const remaining = charLimit - size;
      const line = code || lineBreak ? sample : sample.replace(/\s+/g, ' ');
      const text = !code && !lineBreak && buffer.endsWith('\n') ? line.trimStart() : line;
      // Never split a UTF-16 pair at the output boundary.
      const piece = text.slice(0, remaining).replace(/[\uD800-\uDBFF]$/, '');
      size += piece.length;
      const anchor = captureLinks && !lineBreak && piece && parent.closest('a[href]');
      if (anchor && root.contains(anchor)) {
        try {
          const url = new URL(anchor.getAttribute('href'), document.baseURI);
          if ((url.protocol === 'https:' || url.protocol === 'http:') &&
              !url.username && !url.password && url.href.length <= 2048) {
            const after = buffer.length + piece.length;
            const prior = links.at(-1);
            if (prior?.element === anchor && !buffer.slice(prior.end).trim()) {
              prior.end = after;
            } else if (linkCount < 128) {
              links.push({ element: anchor, start: buffer.length, end: after, url: url.href });
              linkCount++;
            }
          }
        } catch { /* An invalid URL remains readable as text. */ }
      }
      buffer += piece;
      if (text.length > remaining || raw.length > remaining + 1) { truncated = true; break; }
    }
    if (sections.length < blockLimit) flush();
    return { sections, truncated, size };
  }

  const candidates = document.querySelectorAll('article,main,[role="main"]');
  let article, main, articleSize = 0, mainSize = 0;
  for (let index = 0; index < Math.min(candidates.length, 24); index++) {
    const element = candidates[index];
    if (!visible(element)) continue;
    const sample = read(element, 2400, 700, 40);
    if (element.localName === 'article') {
      if (sample.size > articleSize) { article = element; articleSize = sample.size; }
    } else if (sample.size > mainSize) { main = element; mainSize = sample.size; }
  }
  const root = article && (!main || (articleSize >= 120 && articleSize >= mainSize / 2)) ? article : main ?? document.body;
  const { sections, truncated } = read(root, 64000, 20000, 400, true);
  const heading = sections[0]?.kind === 'h1' && sections[0].text.length <= 512 ? sections.shift().text : '';
  const title = heading || document.title.trim().slice(0, 512).replace(/[\uD800-\uDBFF]$/, '');
  return { url: location.href, title, blocks: sections, truncated };
})()
