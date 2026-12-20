interface PrintPage {
  page: HTMLElement;
  content: HTMLElement;
  prose: HTMLElement;
  pageNumber: HTMLElement;
}

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'BLOCKQUOTE',
  'SECTION',
  'ARTICLE',
  'DETAILS',
  'FIGURE',
  'UL',
  'OL',
  'PRE',
  'TABLE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HR',
]);

function fits(page: PrintPage): boolean {
  // In jsdom (tests) layout sizes are zero; keep all content on one page.
  if (page.content.clientHeight <= 0) return true;
  return page.content.scrollHeight <= page.content.clientHeight + 1;
}

function cloneProseShell(prose: HTMLElement): HTMLElement {
  const shell = prose.cloneNode(false) as HTMLElement;
  shell.removeAttribute('id');
  return shell;
}

function splitTextInto(
  text: string,
  target: Node,
  page: PrintPage,
  createPage: () => PrintPage,
  onNewPage: () => Node
): PrintPage {
  const tokens = text.match(/\S+\s*|\s+/g) ?? (text ? [text] : []);
  let currentPage = page;
  let currentTarget = target;
  let index = 0;

  while (index < tokens.length) {
    const remaining = tokens.slice(index).join('');
    const node = document.createTextNode(remaining);
    currentTarget.appendChild(node);
    if (fits(currentPage)) {
      index = tokens.length;
      break;
    }
    currentTarget.removeChild(node);

    let lo = 0;
    let hi = tokens.length - index;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const probe = document.createTextNode(tokens.slice(index, index + mid).join(''));
      currentTarget.appendChild(probe);
      const ok = fits(currentPage);
      currentTarget.removeChild(probe);
      if (ok) lo = mid;
      else hi = mid - 1;
    }

    if (lo === 0) {
      if (currentTarget.childNodes.length > 0) {
        currentPage = createPage();
        currentTarget = onNewPage();
        continue;
      }
      // A single unbroken token is taller than a page; keep it to avoid a loop.
      lo = 1;
    }

    currentTarget.appendChild(document.createTextNode(tokens.slice(index, index + lo).join('')));
    index += lo;
    if (index < tokens.length) {
      currentPage = createPage();
      currentTarget = onNewPage();
    }
  }

  return currentPage;
}

function splitInlineElement(
  source: HTMLElement,
  page: PrintPage,
  createPage: () => PrintPage,
  getParent: () => Node,
  resetParent: () => void
): PrintPage {
  let currentPage = page;
  let parent = getParent();
  let shell = source.cloneNode(false) as HTMLElement;
  parent.appendChild(shell);

  const nextShell = () => {
    currentPage = createPage();
    resetParent();
    parent = getParent();
    shell = source.cloneNode(false) as HTMLElement;
    parent.appendChild(shell);
  };

  const text = source.textContent ?? '';
  if (!text) return currentPage;
  const tokens = text.match(/\S+\s*|\s+/g) ?? [text];
  let index = 0;
  while (index < tokens.length) {
    const remaining = tokens.slice(index).join('');
    const node = document.createTextNode(remaining);
    shell.appendChild(node);
    if (fits(currentPage)) {
      index = tokens.length;
      break;
    }
    shell.removeChild(node);

    let lo = 0;
    let hi = tokens.length - index;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const probe = document.createTextNode(tokens.slice(index, index + mid).join(''));
      shell.appendChild(probe);
      const ok = fits(currentPage);
      shell.removeChild(probe);
      if (ok) lo = mid;
      else hi = mid - 1;
    }
    if (lo === 0) {
      if (shell.childNodes.length > 0) {
        nextShell();
        continue;
      }
      lo = 1;
    }
    shell.appendChild(document.createTextNode(tokens.slice(index, index + lo).join('')));
    index += lo;
    if (index < tokens.length) nextShell();
  }
  return currentPage;
}

function splitInlineBlock(
  block: HTMLElement,
  page: PrintPage,
  createPage: () => PrintPage,
  proseTemplate: HTMLElement
): PrintPage {
  let currentPage = page;
  let shell = block.cloneNode(false) as HTMLElement;
  currentPage.prose.appendChild(shell);

  const startNewShell = () => {
    currentPage = createPage();
    shell = block.cloneNode(false) as HTMLElement;
    currentPage.prose.appendChild(shell);
  };

  const splitElement = (source: HTMLElement) => {
    const tag = source.tagName;
    if (BLOCK_TAGS.has(tag)) {
      if (shell.childNodes.length === 0) {
        shell.remove();
        currentPage = splitBlock(source, currentPage, createPage, proseTemplate);
        // Continue in a fresh shell on the page where the block ended.
        shell = block.cloneNode(false) as HTMLElement;
        currentPage.prose.appendChild(shell);
        return;
      }
      startNewShell();
      const clone = source.cloneNode(true) as HTMLElement;
      shell.appendChild(clone);
      if (fits(currentPage)) return;
      shell.removeChild(clone);
      if (shell.childNodes.length === 0) {
        shell.remove();
        currentPage = splitBlock(source, currentPage, createPage, proseTemplate);
        shell = block.cloneNode(false) as HTMLElement;
        currentPage.prose.appendChild(shell);
        return;
      }
      shell.appendChild(clone);
      return;
    }
    currentPage = splitInlineElement(
      source,
      currentPage,
      createPage,
      () => shell,
      () => {
        currentPage = createPage();
        shell = block.cloneNode(false) as HTMLElement;
        currentPage.prose.appendChild(shell);
      }
    );
  };

  const children = Array.from(block.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? '';
      if (!text) continue;
      currentPage = splitTextInto(
        text,
        shell,
        currentPage,
        createPage,
        () => {
          shell = block.cloneNode(false) as HTMLElement;
          currentPage.prose.appendChild(shell);
          return shell;
        }
      );
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as HTMLElement;
    const clone = element.cloneNode(true) as HTMLElement;
    shell.appendChild(clone);
    if (fits(currentPage)) continue;
    shell.removeChild(clone);
    if (shell.childNodes.length > 0) {
      startNewShell();
      shell.appendChild(clone);
      if (fits(currentPage)) continue;
      shell.removeChild(clone);
    }
    splitElement(element);
  }

  return currentPage;
}

function clonePreShell(pre: HTMLElement): { shell: HTMLElement; target: Node } {
  const shell = pre.cloneNode(false) as HTMLElement;
  const code = pre.firstElementChild;
  if (code && code.tagName === 'CODE') {
    const codeShell = code.cloneNode(false) as HTMLElement;
    shell.appendChild(codeShell);
    return { shell, target: codeShell };
  }
  return { shell, target: shell };
}

function splitPre(
  pre: HTMLElement,
  page: PrintPage,
  createPage: () => PrintPage
): PrintPage {
  const lines = (pre.textContent ?? '').split('\n');
  let currentPage = page;
  let { shell, target } = clonePreShell(pre);
  currentPage.prose.appendChild(shell);
  let index = 0;

  while (index < lines.length) {
    const remaining = lines.slice(index).join('\n');
    const node = document.createTextNode(remaining);
    target.appendChild(node);
    if (fits(currentPage)) {
      index = lines.length;
      break;
    }
    target.removeChild(node);

    let lo = 0;
    let hi = lines.length - index;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const probe = document.createTextNode(lines.slice(index, index + mid).join('\n'));
      target.appendChild(probe);
      const ok = fits(currentPage);
      target.removeChild(probe);
      if (ok) lo = mid;
      else hi = mid - 1;
    }
    if (lo === 0) {
      if (target.childNodes.length > 0) {
        currentPage = createPage();
        ({ shell, target } = clonePreShell(pre));
        currentPage.prose.appendChild(shell);
        continue;
      }
      lo = 1;
    }
    target.appendChild(document.createTextNode(lines.slice(index, index + lo).join('\n')));
    index += lo;
    if (index < lines.length) {
      currentPage = createPage();
      ({ shell, target } = clonePreShell(pre));
      currentPage.prose.appendChild(shell);
    }
  }
  return currentPage;
}

function splitListItem(
  item: HTMLElement,
  listTemplate: HTMLElement,
  page: PrintPage,
  createPage: () => PrintPage
): PrintPage {
  let currentPage = page;
  let listShell = listTemplate.cloneNode(false) as HTMLElement;
  let itemShell = item.cloneNode(false) as HTMLElement;
  listShell.appendChild(itemShell);
  currentPage.prose.appendChild(listShell);

  const nextItem = () => {
    currentPage = createPage();
    listShell = listTemplate.cloneNode(false) as HTMLElement;
    itemShell = item.cloneNode(false) as HTMLElement;
    listShell.appendChild(itemShell);
    currentPage.prose.appendChild(listShell);
  };

  const children = Array.from(item.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? '';
      if (!text) continue;
      currentPage = splitTextInto(text, itemShell, currentPage, createPage, () => {
        itemShell = item.cloneNode(false) as HTMLElement;
        listShell = listTemplate.cloneNode(false) as HTMLElement;
        listShell.appendChild(itemShell);
        currentPage.prose.appendChild(listShell);
        return itemShell;
      });
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as HTMLElement;
    const clone = element.cloneNode(true) as HTMLElement;
    itemShell.appendChild(clone);
    if (fits(currentPage)) continue;
    itemShell.removeChild(clone);
    if (itemShell.childNodes.length > 0) {
      nextItem();
      itemShell.appendChild(clone);
      if (fits(currentPage)) continue;
      itemShell.removeChild(clone);
    }
    if (BLOCK_TAGS.has(element.tagName)) {
      itemShell.remove();
      listShell.remove();
      currentPage = splitBlock(element, currentPage, createPage, listTemplate);
      nextItem();
      continue;
    }
    itemShell.appendChild(clone);
  }
  return currentPage;
}

function splitList(
  list: HTMLElement,
  page: PrintPage,
  createPage: () => PrintPage
): PrintPage {
  const items = Array.from(list.children).filter((child) => child.tagName === 'LI') as HTMLElement[];
  let currentPage = page;
  let shell = list.cloneNode(false) as HTMLElement;
  currentPage.prose.appendChild(shell);
  let index = 0;

  while (index < items.length) {
    const item = items[index];
    const clone = item.cloneNode(true) as HTMLElement;
    shell.appendChild(clone);
    if (fits(currentPage)) {
      index += 1;
      continue;
    }
    shell.removeChild(clone);
    if (shell.children.length > 0) {
      currentPage = createPage();
      shell = list.cloneNode(false) as HTMLElement;
      currentPage.prose.appendChild(shell);
      shell.appendChild(clone);
      if (fits(currentPage)) {
        index += 1;
        continue;
      }
      shell.removeChild(clone);
    }
    shell.remove();
    currentPage = splitListItem(item, list, currentPage, createPage);
    shell = list.cloneNode(false) as HTMLElement;
    currentPage.prose.appendChild(shell);
    index += 1;
  }
  return currentPage;
}

function splitTable(
  table: HTMLElement,
  page: PrintPage,
  createPage: () => PrintPage
): PrintPage {
  const rows: HTMLElement[] = [];
  for (const child of Array.from(table.children)) {
    if (child.tagName === 'TBODY') {
      for (const row of Array.from(child.children)) {
        if (row.tagName === 'TR') rows.push(row as HTMLElement);
      }
    } else if (child.tagName === 'TR') {
      rows.push(child as HTMLElement);
    }
  }

  const makeShell = () => {
    const shell = table.cloneNode(false) as HTMLElement;
    for (const child of Array.from(table.children)) {
      if (child.tagName === 'COLGROUP' || child.tagName === 'THEAD') {
        shell.appendChild(child.cloneNode(true));
      }
    }
    const tbody = document.createElement('tbody');
    shell.appendChild(tbody);
    return { shell, tbody };
  };

  let currentPage = page;
  let { shell, tbody } = makeShell();
  currentPage.prose.appendChild(shell);
  let index = 0;

  while (index < rows.length) {
    const row = rows[index].cloneNode(true) as HTMLElement;
    tbody.appendChild(row);
    if (fits(currentPage)) {
      index += 1;
      continue;
    }
    tbody.removeChild(row);
    if (tbody.children.length > 0) {
      currentPage = createPage();
      ({ shell, tbody } = makeShell());
      currentPage.prose.appendChild(shell);
      tbody.appendChild(row);
      if (fits(currentPage)) {
        index += 1;
        continue;
      }
      tbody.removeChild(row);
    }
    // A single row taller than a page cannot be split safely; keep it whole.
    tbody.appendChild(row);
    index += 1;
  }
  return currentPage;
}

function splitBlock(
  node: Node,
  page: PrintPage,
  createPage: () => PrintPage,
  proseTemplate: HTMLElement
): PrintPage {
  if (node.nodeType === Node.TEXT_NODE) {
    const wrapper = document.createElement('p');
    wrapper.textContent = node.textContent ?? '';
    return splitInlineBlock(wrapper, page, createPage, proseTemplate);
  }
  const element = node as HTMLElement;
  if (element.tagName === 'TABLE') return splitTable(element, page, createPage);
  if (element.tagName === 'PRE') return splitPre(element, page, createPage);
  if (element.tagName === 'UL' || element.tagName === 'OL') {
    return splitList(element, page, createPage);
  }
  return splitInlineBlock(element, page, createPage, proseTemplate);
}

function paginateNote(
  container: HTMLElement,
  noteIndex: number,
  title: string,
  blocks: Node[],
  proseTemplate: HTMLElement
): void {
  const pages: PrintPage[] = [];
  const displayTitle = title || 'Untitled';

  const createPage = (): PrintPage => {
    const page = document.createElement('section');
    page.className = 'workspace-print-page';
    const content = document.createElement('div');
    content.className = 'workspace-print-page-content';
    const prose = cloneProseShell(proseTemplate);
    prose.classList.add('workspace-print-page-prose');
    content.appendChild(prose);
    const footer = document.createElement('footer');
    footer.className = 'workspace-print-page-footer';
    const file = document.createElement('span');
    file.className = 'workspace-print-footer-file';
    file.textContent = `File ${noteIndex + 1} · ${displayTitle}`;
    const pageNumber = document.createElement('span');
    pageNumber.className = 'workspace-print-footer-page';
    footer.append(file, pageNumber);
    page.append(content, footer);
    container.appendChild(page);
    const ref: PrintPage = { page, content, prose, pageNumber };
    pages.push(ref);
    return ref;
  };

  let current = createPage();
  const heading = document.createElement('h1');
  heading.className = 'workspace-print-title';
  heading.textContent = displayTitle;
  current.content.insertBefore(heading, current.prose);

  for (const block of blocks) {
    if (block.nodeType === Node.TEXT_NODE && !block.textContent?.trim()) continue;
    const clone = block.cloneNode(true);
    current.prose.appendChild(clone);
    if (fits(current)) continue;
    current.prose.removeChild(clone);

    const hasContent = current.prose.childNodes.length > 0;
    if (hasContent) {
      current = createPage();
      current.prose.appendChild(clone);
      if (fits(current)) continue;
      current.prose.removeChild(clone);
    }
    current = splitBlock(block, current, createPage, proseTemplate);
  }

  const total = pages.length;
  pages.forEach((ref, index) => {
    ref.pageNumber.textContent = `Page ${index + 1} of ${total}`;
  });
}

/**
 * Converts staged print articles into fixed A4 pages with compact footers.
 * Each note starts on a new page and has its own page count.
 */
export function paginatePreparedNotes(container: HTMLElement, staging: HTMLElement): void {
  const articles = Array.from(staging.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement && child.classList.contains('workspace-print-note')
  );
  articles.forEach((article, noteIndex) => {
    const title = article.querySelector('.workspace-print-title')?.textContent ?? 'Untitled';
    const prose = article.querySelector<HTMLElement>('.prose-cipher');
    if (!prose) {
      const template = document.createElement('div');
      template.className = 'prose-cipher';
      paginateNote(container, noteIndex, title, [], template);
      return;
    }
    const blocks = Array.from(prose.childNodes);
    paginateNote(container, noteIndex, title, blocks, prose);
  });
}
