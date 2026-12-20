import { diffArrays } from 'diff';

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

export function hashDiagramSource(source: string): string {
  const normalized = source.trim();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

type PreviewToken =
  | { kind: 'text'; key: string; node: Text; start: number; end: number }
  | { kind: 'atomic'; key: string; element: Element }
  | { kind: 'break'; key: string; element: Element };

const STYLE_TAGS = new Set([
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'STRONG', 'B', 'EM', 'I', 'CODE', 'PRE',
  'DEL', 'S', 'MARK', 'A', 'BLOCKQUOTE',
  'LI', 'TH', 'TD',
]);

const BLOCK_TAGS = new Set([
  'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'LI', 'BLOCKQUOTE', 'PRE', 'TR', 'TH', 'TD',
]);

const CONTAINER_WHITESPACE_PARENTS = new Set([
  'UL', 'OL', 'TABLE', 'THEAD', 'TBODY', 'TR', 'BLOCKQUOTE',
]);

const WORD_OR_PUNCT_RE = /[\p{L}\p{N}_]+|\s+|[^\s\p{L}\p{N}_]+/gu;

function getKatexSource(el: Element): string {
  return (
    el.querySelector('annotation[encoding="application/x-tex"]')?.textContent ??
    el.textContent ??
    ''
  );
}

function collectPreviewTokens(root: Element): PreviewToken[] {
  const tokens: PreviewToken[] = [];

  const pushBreak = (element: Element, key = 'BLK') => {
    if (tokens.length > 0 && tokens[tokens.length - 1].kind !== 'break') {
      tokens.push({ kind: 'break', key, element });
    }
  };

  const walk = (el: Element, styleStack: string[]) => {
    if (el.classList.contains('sr-only') || el.classList.contains('ai-edit-read-deletion')) {
      return;
    }

    if (el.classList.contains('katex-display')) {
      tokens.push({ kind: 'atomic', key: `katex-display:${getKatexSource(el)}`, element: el });
      return;
    }
    if (el.classList.contains('katex')) {
      tokens.push({ kind: 'atomic', key: `katex:${getKatexSource(el)}`, element: el });
      return;
    }
    if (el.tagName === 'FIGURE' && el.classList.contains('mermaid-diagram')) {
      const hash = el.getAttribute('data-diagram-hash') ?? el.querySelector('img')?.getAttribute('src') ?? '';
      tokens.push({ kind: 'atomic', key: `mermaid:${hash}`, element: el });
      return;
    }
    if (
      el.tagName === 'PRE' &&
      el.children.length === 1 &&
      el.firstElementChild?.tagName === 'CODE' &&
      el.firstElementChild.classList.contains('language-mermaid')
    ) {
      tokens.push({
        kind: 'atomic',
        key: `mermaid:${hashDiagramSource(el.textContent ?? '')}`,
        element: el,
      });
      return;
    }
    if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') {
      const checked = (el as HTMLInputElement).checked || el.hasAttribute('checked');
      tokens.push({ kind: 'atomic', key: `checkbox:${checked ? '1' : '0'}`, element: el });
      return;
    }
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') ?? '';
      const alt = el.getAttribute('alt') ?? '';
      tokens.push({ kind: 'atomic', key: `img:${src}:${alt}`, element: el });
      return;
    }
    if (el.tagName === 'HR' || el.tagName === 'BR') {
      pushBreak(el, el.tagName);
      return;
    }

    const tag = el.tagName;
    const isBlock =
      BLOCK_TAGS.has(tag) ||
      el.classList.contains('obsidian-prop-row') ||
      el.classList.contains('obsidian-callout');
    if (isBlock) pushBreak(el);

    let nextStyle = styleStack;
    if (STYLE_TAGS.has(tag)) {
      const label = tag === 'A' ? `A:${el.getAttribute('href') ?? ''}` : tag;
      nextStyle = [...styleStack, label];
    } else if (el.classList.contains('obsidian-mark')) {
      nextStyle = [...styleStack, 'OBSIDIAN_MARK'];
    }
    const styleKey = nextStyle.join('>');

    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const textNode = child as Text;
        const value = textNode.nodeValue ?? '';
        if (!value) continue;
        if (
          /^\s+$/.test(value) &&
          (el === root || CONTAINER_WHITESPACE_PARENTS.has(tag))
        ) {
          continue;
        }
        WORD_OR_PUNCT_RE.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = WORD_OR_PUNCT_RE.exec(value)) !== null) {
          const seg = match[0];
          tokens.push({
            kind: 'text',
            key: `${styleKey}|${seg}`,
            node: textNode,
            start: match.index,
            end: match.index + seg.length,
          });
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        walk(child as Element, nextStyle);
      }
    }

    if (isBlock) pushBreak(el);
  };

  walk(root, []);
  while (tokens.length > 0 && tokens[tokens.length - 1].kind === 'break') {
    tokens.pop();
  }
  return tokens;
}

export function clearAiEditHighlights(container: HTMLElement): void {
  container.querySelectorAll('mark.ai-edit-read-highlight').forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark);
    parent.normalize();
  });
  container.querySelectorAll('.ai-edit-read-deletion').forEach((el) => el.remove());
  container
    .querySelectorAll('.ai-edit-read-block-highlight')
    .forEach((el) => el.classList.remove('ai-edit-read-block-highlight'));
  container
    .querySelectorAll('.ai-edit-read-checkbox-highlight')
    .forEach((el) => el.classList.remove('ai-edit-read-checkbox-highlight'));
}

function makeDeletionMarker(): HTMLSpanElement {
  const marker = document.createElement('span');
  marker.className = 'ai-edit-read-deletion';
  marker.setAttribute('aria-hidden', 'true');
  return marker;
}

/**
 * Highlights AI changes inside a rendered Read-mode Markdown container by comparing its
 * rendered structure against `beforeHtml`. Returns the first highlighted/deleted DOM node.
 */
export function highlightAiEditInPreview(
  container: HTMLElement,
  beforeHtml: string,
): HTMLElement | null {
  clearAiEditHighlights(container);

  const beforeRoot = document.createElement('div');
  beforeRoot.innerHTML = beforeHtml;

  const beforeTokens = collectPreviewTokens(beforeRoot);
  const afterTokens = collectPreviewTokens(container);
  if (afterTokens.length === 0 && beforeTokens.length === 0) return null;

  let prefix = 0;
  while (
    prefix < beforeTokens.length &&
    prefix < afterTokens.length &&
    beforeTokens[prefix].key === afterTokens[prefix].key
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < beforeTokens.length - prefix &&
    suffix < afterTokens.length - prefix &&
    beforeTokens[beforeTokens.length - 1 - suffix].key ===
      afterTokens[afterTokens.length - 1 - suffix].key
  ) {
    suffix++;
  }

  const beforeMid = beforeTokens.slice(prefix, beforeTokens.length - suffix);
  const afterMid = afterTokens.slice(prefix, afterTokens.length - suffix);
  if (beforeMid.length === 0 && afterMid.length === 0) return null;

  const parts = diffArrays(beforeMid, afterMid, {
    comparator: (a, b) => a.key === b.key,
    timeout: 60,
  });

  const addedTokenIndices: number[] = [];
  const deletionTokenOffsets: number[] = [];

  if (!parts) {
    for (let i = 0; i < afterMid.length; i++) {
      addedTokenIndices.push(prefix + i);
    }
    if (afterMid.length === 0 && beforeMid.length > 0) {
      deletionTokenOffsets.push(prefix);
    }
  } else {
    let cursor = prefix;
    let pendingChange = false;
    let pendingAdded = false;
    let deletionCursor = prefix;

    for (const part of parts) {
      if (!part.added && !part.removed) {
        if (pendingChange && !pendingAdded) {
          deletionTokenOffsets.push(deletionCursor);
        }
        cursor += part.value.length;
        pendingChange = false;
        pendingAdded = false;
        continue;
      }
      if (!pendingChange) {
        pendingChange = true;
        pendingAdded = false;
        deletionCursor = cursor;
      }
      if (part.added) {
        pendingAdded = true;
        for (let i = 0; i < part.value.length; i++) {
          addedTokenIndices.push(cursor + i);
        }
        cursor += part.value.length;
      }
    }
    if (pendingChange && !pendingAdded) {
      deletionTokenOffsets.push(deletionCursor);
    }
  }

  const textRanges = new Map<Text, Array<{ start: number; end: number }>>();
  const atomicHighlights: Element[] = [];

  for (const idx of addedTokenIndices) {
    const token = afterTokens[idx];
    if (!token) continue;
    if (token.kind === 'text') {
      const list = textRanges.get(token.node) ?? [];
      const prev = list[list.length - 1];
      if (prev && prev.end === token.start) {
        prev.end = token.end;
      } else {
        list.push({ start: token.start, end: token.end });
        textRanges.set(token.node, list);
      }
    } else if (token.kind === 'atomic') {
      atomicHighlights.push(token.element);
    }
  }

  const textDeletions = new Map<Text, number[]>();
  const edgeDeletions: Array<{ target: Element; where: 'before' | 'after' }> = [];

  for (const tokenIdx of deletionTokenOffsets) {
    let placed = false;
    for (let i = tokenIdx - 1; i >= 0; i--) {
      const tok = afterTokens[i];
      if (tok.kind === 'text') {
        const list = textDeletions.get(tok.node) ?? [];
        if (!list.includes(tok.end)) list.push(tok.end);
        textDeletions.set(tok.node, list);
        placed = true;
        break;
      }
      if (tok.kind === 'atomic') {
        edgeDeletions.push({ target: tok.element, where: 'after' });
        placed = true;
        break;
      }
    }
    if (placed) continue;

    for (let i = tokenIdx; i < afterTokens.length; i++) {
      const tok = afterTokens[i];
      if (tok.kind === 'text') {
        const list = textDeletions.get(tok.node) ?? [];
        if (!list.includes(tok.start)) list.push(tok.start);
        textDeletions.set(tok.node, list);
        placed = true;
        break;
      }
      if (tok.kind === 'atomic') {
        edgeDeletions.push({ target: tok.element, where: 'before' });
        placed = true;
        break;
      }
    }
    if (!placed && container.firstElementChild) {
      edgeDeletions.push({ target: container.firstElementChild, where: 'before' });
    }
  }

  let firstChange: HTMLElement | null = null;
  const recordFirst = (el: Element) => {
    if (!firstChange && el instanceof HTMLElement) firstChange = el;
  };

  for (const el of atomicHighlights) {
    if (el.tagName === 'INPUT') {
      el.classList.add('ai-edit-read-checkbox-highlight');
    } else {
      el.classList.add('ai-edit-read-block-highlight');
    }
    recordFirst(el);
  }

  const touchedNodes = new Set<Text>([...textRanges.keys(), ...textDeletions.keys()]);
  for (const node of touchedNodes) {
    const parent = node.parentNode;
    const value = node.nodeValue ?? '';
    if (!parent) continue;

    const highlights = (textRanges.get(node) ?? []).sort((a, b) => a.start - b.start);
    const deletions = (textDeletions.get(node) ?? []).sort((a, b) => a - b);

    const frag = document.createDocumentFragment();
    let cursor = 0;
    let delIdx = 0;

    const flushPlain = (until: number) => {
      while (delIdx < deletions.length && deletions[delIdx] <= until) {
        const d = deletions[delIdx++];
        if (d > cursor) {
          frag.appendChild(document.createTextNode(value.slice(cursor, d)));
          cursor = d;
        }
        const marker = makeDeletionMarker();
        frag.appendChild(marker);
        recordFirst(marker);
      }
      if (until > cursor) {
        frag.appendChild(document.createTextNode(value.slice(cursor, until)));
        cursor = until;
      }
    };

    for (const { start, end } of highlights) {
      flushPlain(start);
      while (delIdx < deletions.length && deletions[delIdx] <= end) delIdx++;
      const mark = document.createElement('mark');
      mark.className = 'ai-edit-read-highlight';
      mark.textContent = value.slice(start, end);
      frag.appendChild(mark);
      recordFirst(mark);
      cursor = end;
    }

    flushPlain(value.length);
    parent.replaceChild(frag, node);
  }

  for (const { target, where } of edgeDeletions) {
    const marker = makeDeletionMarker();
    if (where === 'before') {
      target.parentNode?.insertBefore(marker, target);
    } else {
      target.parentNode?.insertBefore(marker, target.nextSibling);
    }
    recordFirst(marker);
  }

  // Re-order firstChange by DOM order when atomic elements and text nodes both changed.
  const domFirst = container.querySelector(
    'mark.ai-edit-read-highlight, .ai-edit-read-block-highlight, .ai-edit-read-checkbox-highlight, .ai-edit-read-deletion',
  );
  return domFirst instanceof HTMLElement ? domFirst : firstChange;
}
