/**
 * Highlights all occurrences of `query` inside `container` and scrolls the active
 * match into view. Previous highlights are removed first, so the call is safe to repeat.
 */
export function highlightMatches(container: HTMLElement, query: string, activeIndex: number): void {
  container.querySelectorAll('mark.find-highlight').forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark);
    parent.normalize();
  });

  const needle = query.toLowerCase();
  if (!needle) return;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.nodeValue && node.nodeValue.toLowerCase().includes(needle)) {
      textNodes.push(node);
    }
  }

  let matchCount = 0;
  let activeMark: HTMLElement | null = null;

  for (const node of textNodes) {
    const text = node.nodeValue ?? '';
    const lower = text.toLowerCase();
    const parent = node.parentNode;
    if (!parent) continue;

    let idx = lower.indexOf(needle);
    if (idx === -1) continue;

    const frag = document.createDocumentFragment();
    let last = 0;
    while (idx !== -1) {
      if (idx > last) frag.appendChild(document.createTextNode(text.slice(last, idx)));
      const mark = document.createElement('mark');
      mark.className =
        matchCount === activeIndex ? 'find-highlight find-highlight-active' : 'find-highlight';
      mark.textContent = text.slice(idx, idx + needle.length);
      if (matchCount === activeIndex) activeMark = mark;
      frag.appendChild(mark);
      matchCount++;
      last = idx + needle.length;
      idx = lower.indexOf(needle, last);
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    parent.replaceChild(frag, node);
  }

  activeMark?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}
