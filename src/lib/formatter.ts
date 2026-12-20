export interface EditResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

export function wrapSelection(
  text: string,
  selStart: number,
  selEnd: number,
  before: string,
  after = before,
  placeholder = 'text'
): EditResult {
  const selected = text.slice(selStart, selEnd);
  if (selected) {
    // Unwrap if already wrapped with the exact markers
    if (
      selStart >= before.length &&
      text.slice(selStart - before.length, selStart) === before &&
      text.slice(selEnd, selEnd + after.length) === after
    ) {
      const nextText =
        text.slice(0, selStart - before.length) +
        selected +
        text.slice(selEnd + after.length);
      return {
        text: nextText,
        selectionStart: selStart - before.length,
        selectionEnd: selEnd - before.length,
      };
    }

    const nextText = text.slice(0, selStart) + before + selected + after + text.slice(selEnd);
    return {
      text: nextText,
      selectionStart: selStart + before.length,
      selectionEnd: selEnd + before.length,
    };
  }

  const nextText = text.slice(0, selStart) + before + placeholder + after + text.slice(selEnd);
  return {
    text: nextText,
    selectionStart: selStart + before.length,
    selectionEnd: selStart + before.length + placeholder.length,
  };
}

import { highlightMarkers, type HighlightColor } from './highlightColors';

/**
 * Wraps selected text in a colored highlight. If the selection is already
 * highlighted, it recolors it, or removes the highlight when the color matches.
 */
export function applyHighlight(
  text: string,
  selStart: number,
  selEnd: number,
  color: HighlightColor,
  placeholder = 'highlight'
): EditResult {
  const { before, after } = highlightMarkers(color);
  const prefix = text.slice(0, selStart);
  const openMatch = prefix.match(/(==(?:\{[a-z]+\})?)$/);
  const hasExisting = Boolean(openMatch && text.slice(selEnd, selEnd + after.length) === after);

  if (selStart === selEnd && !hasExisting) {
    const nextText = prefix + before + placeholder + after + text.slice(selStart);
    return {
      text: nextText,
      selectionStart: selStart + before.length,
      selectionEnd: selStart + before.length + placeholder.length,
    };
  }

  let replaceStart = selStart;
  let replaceEnd = selEnd;
  if (hasExisting && openMatch) {
    replaceStart = selStart - openMatch[0].length;
    replaceEnd = selEnd + after.length;
    if (openMatch[0] === before) {
      const inner = text.slice(selStart, selEnd);
      return {
        text: text.slice(0, replaceStart) + inner + text.slice(replaceEnd),
        selectionStart: replaceStart,
        selectionEnd: replaceStart + inner.length,
      };
    }
  }

  const selected = text.slice(selStart, selEnd);
  const nextText = text.slice(0, replaceStart) + before + selected + after + text.slice(replaceEnd);
  return {
    text: nextText,
    selectionStart: replaceStart + before.length,
    selectionEnd: replaceStart + before.length + selected.length,
  };
}

export function toggleLinePrefix(
  text: string,
  selStart: number,
  selEnd: number,
  prefix: string
): EditResult {
  const lineStart = text.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const lineEndIdx = text.indexOf('\n', selEnd);
  const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;

  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const allPrefixed = lines.every((line) => line.startsWith(prefix));

  const nextLines = lines.map((line) => {
    if (allPrefixed) {
      return line.slice(prefix.length);
    }
    return `${prefix}${line}`;
  });

  const replaced = nextLines.join('\n');
  const nextText = text.slice(0, lineStart) + replaced + text.slice(lineEnd);
  return {
    text: nextText,
    selectionStart: lineStart,
    selectionEnd: lineStart + replaced.length,
  };
}

export function insertBlockTemplate(
  text: string,
  selStart: number,
  selEnd: number,
  template: string,
  cursorOffsetFromStart?: number
): EditResult {
  const needsLeadingNewline = selStart > 0 && text[selStart - 1] !== '\n';
  const prefix = needsLeadingNewline ? '\n\n' : '';
  const suffix = selEnd < text.length && text[selEnd] !== '\n' ? '\n' : '';
  const insertion = `${prefix}${template}${suffix}`;
  const nextText = text.slice(0, selStart) + insertion + text.slice(selEnd);
  const caret =
    cursorOffsetFromStart !== undefined
      ? selStart + prefix.length + cursorOffsetFromStart
      : selStart + insertion.length;
  return {
    text: nextText,
    selectionStart: caret,
    selectionEnd: caret,
  };
}

export function looksLikeObsidianOrMarkdown(text: string): boolean {
  if (!text || text.length < 3) return false;
  return (
    /^---\r?\n[\s\S]+?\r?\n---/m.test(text) ||
    /^>\s*\[![a-zA-Z]+\]/m.test(text) ||
    /==[^\n=]+==/.test(text) ||
    /\[\[[^\]\n]+\]\]/.test(text) ||
    /\$\$[\s\S]+?\$\$/.test(text) ||
    /\$(?!\s|\$)(?:\\\$|[^$\n])+?(?<!\s)\$(?!\d)/.test(text) ||
    /(?<!\\)(?:\\\([^\n]+?\\\)|\\\[[\s\S]+?\\\])/.test(text) ||
    /^\s*[-*]\s+\[[ xX]\]/m.test(text) ||
    /^#{1,6}\s+\S/m.test(text) ||
    /```[\s\S]*?```/.test(text)
  );
}

/**
 * Normalizes Obsidian / Markdown notes cleanly without altering fenced code blocks
 * or YAML frontmatter.
 */
export function formatObsidianNote(raw: string): string {
  const normalizedNewlines = raw.replace(/\r\n/g, '\n');
  const lines = normalizedNewlines.split('\n');
  const out: string[] = [];

  let i = 0;
  // Preserve YAML frontmatter verbatim at top of file
  if (lines[0] === '---') {
    const closeIdx = lines.indexOf('---', 1);
    if (closeIdx !== -1) {
      for (let j = 0; j <= closeIdx; j++) {
        out.push(lines[j].trimEnd());
      }
      i = closeIdx + 1;
      if (i < lines.length && lines[i].trim() !== '') {
        out.push('');
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let mathBlockEnd: '$$' | '\\]' | null = null;

  for (; i < lines.length; i++) {
    const line = lines[i];
    const trimmedStart = line.trimStart();

    // Track fenced code blocks (``` or ~~~)
    const fenceMatch = trimmedStart.match(/^(`{3,}|~{3,})/);
    if (fenceMatch && !mathBlockEnd) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      out.push(line.trimEnd());
      continue;
    }

    if (inFence) {
      out.push(line);
      continue;
    }

    // Preserve the contents of multiline display math.
    const trimmed = trimmedStart.trimEnd();
    if (mathBlockEnd) {
      if (trimmed.endsWith(mathBlockEnd)) mathBlockEnd = null;
      out.push(line);
      continue;
    }

    if (trimmed === '$$' || (trimmed.startsWith('\\[') && !trimmed.endsWith('\\]'))) {
      mathBlockEnd = trimmed === '$$' ? '$$' : '\\]';
      out.push(line);
      continue;
    }

    let cleaned = line.replace(/[ \t]+$/g, '');

    // Normalize missing space in headings: #Heading -> # Heading (ignore #tag)
    cleaned = cleaned.replace(/^(\s*)(#{1,6})([^\s#])/, (_m, indent, hashes, rest) => {
      // Only treat as heading if 2+ hashes or line starts with # followed by uppercase/punctuation or space
      if (hashes.length >= 2 || /^[0-9.]/.test(rest)) {
        return `${indent}${hashes} ${rest}`;
      }
      return `${indent}${hashes}${rest}`;
    });

    // Normalize bullet symbols (•, ◦, ▪) and * bullets to standard -
    cleaned = cleaned.replace(/^(\s*)[•◦▪]\s+/, '$1- ');
    cleaned = cleaned.replace(/^(\s*)\*\s+/, '$1- ');

    // Normalize checklists: - [] or - [X] -> - [ ] / - [x]
    cleaned = cleaned.replace(/^(\s*-\s+)\[\s*\](.*)$/, '$1[ ]$2');
    cleaned = cleaned.replace(/^(\s*-\s+)\[[xX]\](.*)$/, '$1[x]$2');
    cleaned = cleaned.replace(/^(\s*-\s+\[[ x]\])(\S)/, '$1 $2');

    // Normalize Obsidian callout spacing: >[!note] -> > [!note]
    cleaned = cleaned.replace(/^(\s*)>\s*\[!([a-zA-Z0-9_-]+)\]([+-]?)\s*(.*)$/, (_m, indent, type, fold, title) => {
      const lower = type.toLowerCase();
      return title ? `${indent}> [!${lower}]${fold} ${title}` : `${indent}> [!${lower}]${fold}`;
    });

    // Collapse 3+ consecutive blank lines into 2 max
    if (cleaned === '' && out.length >= 2 && out[out.length - 1] === '' && out[out.length - 2] === '') {
      continue;
    }

    // Ensure blank line before headings if previous line is non-empty text
    if (/^#{1,6}\s+/.test(cleaned) && out.length > 0 && out[out.length - 1] !== '') {
      out.push('');
    }

    out.push(cleaned);
  }

  // Trim excessive trailing blank lines to at most one
  while (out.length > 1 && out[out.length - 1] === '' && out[out.length - 2] === '') {
    out.pop();
  }

  return out.join('\n');
}

/**
 * Produces a clean plain-text preview snippet for sidebar note lists by stripping
 * Obsidian/Markdown syntax, YAML frontmatter, table borders, and math delimiters.
 */
export function formatNotePreview(content: string): string {
  if (!content) return 'No additional text';

  // Strip YAML frontmatter strictly at the very start of the note
  const withoutFrontmatter = content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');

  const lines = withoutFrontmatter.split(/\r?\n/);
  const parts: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Skip fenced code markers (```ts, ~~~)
    if (/^(`{3,}|~{3,})/.test(trimmed)) continue;

    // Skip horizontal rules (---, ***, ___)
    if (/^([-*_])(?:\s*\1){2,}$/.test(trimmed)) continue;

    // Skip Markdown table alignment/separator lines (| --- | :---: | ---: |)
    if (/^\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed)) continue;

    // Skip standalone math block delimiter lines.
    if (trimmed === '$$' || trimmed === '\\[' || trimmed === '\\]') continue;

    let line = trimmed;

    // Strip Obsidian callout markers: > [!warning] Title -> Title
    line = line.replace(/^>\s*\[![a-zA-Z0-9_-]+\][+-]?\s*/, '');

    // Strip blockquote, heading, checklist, and list prefixes
    line = line.replace(/^(?:>\s*)+/, '');
    line = line.replace(/^#{1,6}\s+/, '');
    line = line.replace(/^[-*•◦▪]\s+\[[ xX]\]\s*/, '');
    line = line.replace(/^[-*•◦▪]\s+/, '');
    line = line.replace(/^\d+[.)]\s+/, '');

    // Unwrap links, images, and WikiLinks before splitting table pipes
    line = line.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
    line = line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    line = line.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2');
    line = line.replace(/\[\[([^\]]+)\]\]/g, '$1');

    // Convert Markdown table pipes to subtle separators
    if (line.includes('|') && (/^\|/.test(line) || /\|$/.test(line))) {
      line = line
        .replace(/^\|+|\|+$/g, '')
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' · ');
    }

    // Unwrap inline formatting & math markers
    line = line.replace(/==(?:\{[a-z]+\})?([^=]+)==/g, '$1');
    line = line.replace(/\*\*([^*]+)\*\*/g, '$1');
    line = line.replace(/__([^_]+)__/g, '$1');
    line = line.replace(/~~([^~]+)~~/g, '$1');
    line = line.replace(/`([^`]+)`/g, '$1');
    line = line.replace(/(?<!\\)\$\$([^$]+)\$\$/g, '$1');
    line = line.replace(/(?<!\\)\$([^$]+)\$/g, '$1');
    line = line.replace(/(?<!\\)(?:\\\((.+?)\\\)|\\\[(.+?)\\\])/g, '$1$2');
    line = line.replace(/\\text\{([^}]*)\}/g, '$1');

    const normalized = line.replace(/\s+/g, ' ').trim();
    if (normalized) {
      parts.push(normalized);
      if (parts.join(' ').length >= 140) break;
    }
  }

  const snippet = parts.join(' ').replace(/\s+/g, ' ').trim();
  return snippet || 'No additional text';
}
