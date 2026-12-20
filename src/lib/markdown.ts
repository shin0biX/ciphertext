import DOMPurify from 'dompurify';
import katex from 'katex';
import { Marked, type TokenizerAndRendererExtension } from 'marked';
import type { MermaidConfig } from 'mermaid';
import { hashDiagramSource } from './highlight';
import { isHighlightColor } from './highlightColors';
import type { ThemeMode } from './types';

const CALLOUT_LABELS: Record<string, string> = {
  note: 'NOTE',
  info: 'INFO',
  tip: 'TIP',
  hint: 'TIP',
  important: 'IMPORTANT',
  warning: 'WARNING',
  caution: 'WARNING',
  attention: 'WARNING',
  danger: 'DANGER',
  error: 'ERROR',
  bug: 'BUG',
  example: 'EXAMPLE',
  quote: 'QUOTE',
  cite: 'QUOTE',
  abstract: 'SUMMARY',
  summary: 'SUMMARY',
  tldr: 'TL;DR',
  todo: 'TODO',
  success: 'SUCCESS',
  check: 'DONE',
  done: 'DONE',
  question: 'QUESTION',
  help: 'HELP',
  faq: 'FAQ',
  failure: 'FAILURE',
  fail: 'FAIL',
  missing: 'MISSING',
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCalloutTone(type: string): string {
  const t = type.toLowerCase();
  if (['tip', 'hint', 'important', 'success', 'check', 'done'].includes(t)) return 'success';
  if (['warning', 'caution', 'attention', 'question', 'help', 'faq'].includes(t)) return 'warn';
  if (['danger', 'error', 'bug', 'failure', 'fail', 'missing'].includes(t)) return 'danger';
  if (['quote', 'cite', 'example'].includes(t)) return 'neutral';
  return 'info';
}

function extractFrontmatter(markdown: string): {
  propertiesHtml: string;
  body: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { propertiesHtml: '', body: markdown };
  }

  const yamlBlock = match[1];
  const body = markdown.slice(match[0].length);
  const rows: Array<{ key: string; value: string }> = [];
  const lines = yamlBlock.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2].trim();

    if (!value) {
      const listItems: string[] = [];
      while (i + 1 < lines.length && /^\s*-\s+(.+)$/.test(lines[i + 1])) {
        i++;
        const itemMatch = lines[i].match(/^\s*-\s+(.+)$/);
        if (itemMatch) listItems.push(itemMatch[1].trim());
      }
      value = listItems.join(', ');
    }

    rows.push({ key, value: value || '—' });
  }

  if (rows.length === 0) {
    return { propertiesHtml: '', body };
  }

  const rowsHtml = rows
    .map(
      ({ key, value }) =>
        `<div class="obsidian-prop-row"><span class="obsidian-prop-key">${escapeHtml(key)}</span><span class="obsidian-prop-val">${escapeHtml(value)}</span></div>`
    )
    .join('');

  return {
    propertiesHtml: `<div class="obsidian-properties"><div class="obsidian-properties-header">PROPERTIES</div>${rowsHtml}</div>`,
    body,
  };
}

interface MarkdownRenderContext {
  nonce: string;
  math: Array<{ expr: string; displayMode: boolean; fallback?: string }>;
  diagrams?: string[];
  chat?: boolean;
}

let activeRender: MarkdownRenderContext | null = null;

function pushMathSlot(expr: string, displayMode: boolean, fallback?: string): string {
  if (!activeRender) return escapeHtml(expr);
  const idx = activeRender.math.length;
  activeRender.math.push({ expr, displayMode, fallback });
  return `KATEXSLOT_${activeRender.nonce}_${idx}_END`;
}

function renderMathBlock(expr: string, fallback?: string): string {
  return `<div class="obsidian-math-block">${pushMathSlot(expr, true, fallback)}</div>\n`;
}

function renderMermaidBlock(source: string): string | false {
  if (!activeRender?.diagrams) return false;
  const idx = activeRender.diagrams.push(source) - 1;
  return `<div>MERMAIDSLOT_${activeRender.nonce}_${idx}_END</div>\n`;
}

const flowchartHeader = /^(?: {0,3})(?:flowchart|graph)[ \t]+(?:TD|TB|BT|LR|RL)[ \t]*;?[ \t]*$/m;
const flowchartStatement = /^(?:%%|(?:subgraph|direction|style|classDef|class|linkStyle)\s|end\s*;?$|[\w-]+\s*(?:\[|\(|\{|>|@|[-.=<]{2,}|~~~))/;

const bareFlowchartExtension: TokenizerAndRendererExtension = {
  name: 'bareFlowchart',
  level: 'block',
  start(src) {
    return activeRender?.chat ? src.search(flowchartHeader) : -1;
  },
  tokenizer(src) {
    if (!activeRender?.chat) return undefined;
    const firstNewline = src.indexOf('\n');
    if (firstNewline === -1 || !flowchartHeader.test(src.slice(0, firstNewline))) return undefined;
    const lines = src.split('\n');
    let end = 1;
    while (end < lines.length && flowchartStatement.test(lines[end].trim())) end++;
    if (end === 1) return undefined;
    const source = lines.slice(0, end).join('\n');
    return { type: 'bareFlowchart', raw: source + (end < lines.length ? '\n' : ''), source };
  },
  renderer(token) {
    return renderMermaidBlock(String(token.source));
  },
};

const blockMathExtension: TokenizerAndRendererExtension = {
  name: 'blockMath',
  level: 'block',
  start(src) {
    return src.search(/(?<=\n) {0,3}(?:\$\$|\\\[)/);
  },
  tokenizer(src) {
    const match = src.match(/^ {0,3}\$\$(?!\$)((?:\\[\s\S]|[^\\$]|\$(?!\$))*)\$\$(?!\$)[ \t]*(?:\r?\n|$)/)
      ?? src.match(/^ {0,3}\\\[((?:\\(?!\])[\s\S]|[^\\])*)\\\][ \t]*(?:\r?\n|$)/);
    if (!match) return undefined;
    const expr = match[1].trim();
    if (!expr) return undefined;
    return {
      type: 'blockMath',
      raw: match[0],
      expr,
    };
  },
  renderer(token) {
    return renderMathBlock(String(token.expr ?? ''));
  },
};

const inlineMathExtension: TokenizerAndRendererExtension = {
  name: 'inlineMath',
  level: 'inline',
  start(src) {
    return src.search(/\$|\\\(/);
  },
  tokenizer(src) {
    const match = src.match(/^\\\(((?:\\[^)\n]|[^\\\n])*)\\\)/)
      ?? src.match(/^\$\$([^\n]+?)\$\$/)
      ?? src.match(/^\$(?!\s|\$)((?:\\[^\n]|[^\\$\n])+?)(?<!\s)\$(?!\d)/);
    if (!match || !match[1].trim()) return undefined;
    return {
      type: 'inlineMath',
      raw: match[0],
      expr: match[1].trim(),
    };
  },
  renderer(token) {
    return pushMathSlot(String(token.expr ?? ''), false);
  },
};

const obsidianHighlightExtension: TokenizerAndRendererExtension = {
  name: 'obsidianHighlight',
  level: 'inline',
  start(src) {
    return src.indexOf('==');
  },
  tokenizer(src) {
    const match = src.match(/^==(?:\{([a-z]+)\})?((?:(?!==)[^\n])+?)==/);
    if (!match) return undefined;
    const color = match[1];
    if (color && !isHighlightColor(color)) return undefined;
    const text = match[2];
    return {
      type: 'obsidianHighlight',
      raw: match[0],
      text,
      ...(color ? { color } : {}),
      tokens: this.lexer.inlineTokens(text),
    };
  },
  renderer(token) {
    const color = (token as { color?: unknown }).color;
    const colorAttr = isHighlightColor(color) ? ` data-color="${color}"` : '';
    return `<mark class="obsidian-mark"${colorAttr}>${this.parser.parseInline(token.tokens ?? [])}</mark>`;
  },
};

const obsidianWikiLinkExtension: TokenizerAndRendererExtension = {
  name: 'obsidianWikiLink',
  level: 'inline',
  start(src) {
    return src.indexOf('[[');
  },
  tokenizer(src) {
    const match = src.match(/^\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/);
    if (!match) return undefined;
    const target = match[1].trim();
    const label = (match[2] ?? match[1]).trim();
    return {
      type: 'obsidianWikiLink',
      raw: match[0],
      target,
      label,
    };
  },
  renderer(token) {
    const target = String(token.target ?? '');
    const label = String(token.label ?? '');
    return `<a href="#wikilink" class="obsidian-wikilink" data-wikilink="${escapeHtml(target)}">[[${escapeHtml(label)}]]</a>`;
  },
};

const obsidianTagExtension: TokenizerAndRendererExtension = {
  name: 'obsidianTag',
  level: 'inline',
  start(src) {
    const idx = src.search(/(?:^|\s)#[A-Za-z]/);
    if (idx === -1) return -1;
    return src[idx] === '#' ? idx : idx + 1;
  },
  tokenizer(src) {
    const match = src.match(/^#([A-Za-z][A-Za-z0-9_/-]*)/);
    if (!match) return undefined;
    return {
      type: 'obsidianTag',
      raw: match[0],
      tag: match[1],
    };
  },
  renderer(token) {
    const tag = String(token.tag ?? '');
    return `<span class="obsidian-tag" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</span>`;
  },
};

const notionCalloutExtension: TokenizerAndRendererExtension = {
  name: 'notionCallout',
  level: 'block',
  start(src) {
    return src.search(/(?<=\n) {0,3}<aside>/i);
  },
  tokenizer(src) {
    const match = src.match(/^ {0,3}<aside>[ \t]*([\s\S]*?)<\/aside>[ \t]*(?:\n|$)/i);
    if (!match) return undefined;
    return {
      type: 'notionCallout',
      raw: match[0],
      tokens: this.lexer.blockTokens(match[1].trim(), []),
    };
  },
  renderer(token) {
    return `<aside class="obsidian-callout" data-tone="info">${this.parser.parse(token.tokens ?? [])}</aside>\n`;
  },
};

const obsidianMarked = new Marked({
  breaks: true,
  gfm: true,
});

obsidianMarked.use({
  extensions: [
    blockMathExtension,
    inlineMathExtension,
    obsidianHighlightExtension,
    obsidianWikiLinkExtension,
    obsidianTagExtension,
    notionCalloutExtension,
    bareFlowchartExtension,
  ],
  renderer: {
    code({ lang, text }) {
      const language = lang?.trim().split(/\s+/, 1)[0]?.toLowerCase();
      if (language === 'math' && text.trim()) return renderMathBlock(text.trim());
      if (activeRender?.chat && (language === 'latex' || language === 'tex') && text.trim()) {
        const expr = text.trim();
        const wrapped = expr.match(/^\$\$([\s\S]+)\$\$$|^\\\[([\s\S]+)\\\]$|^\\\(([\s\S]+)\\\)$/);
        return renderMathBlock((wrapped?.[1] ?? wrapped?.[2] ?? wrapped?.[3] ?? expr).trim(), text);
      }
      return language === 'mermaid' ? renderMermaidBlock(text) : false;
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const isExternal = /^(https?:\/\/|\/\/)/i.test(href);
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      const extra = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${escapeHtml(href)}"${titleAttr}${extra}>${text}</a>`;
    },
    blockquote({ tokens }) {
      const innerHtml = this.parser.parse(tokens);
      const calloutMatch = innerHtml.match(
        /^<p>\s*\[!([a-zA-Z0-9_-]+)\]([+-])?(?:[ \t]+([^\n<]+))?(?:<br\s*\/?>\s*|\s*<\/p>)([\s\S]*)$/i
      );

      if (!calloutMatch) {
        return `<blockquote>${innerHtml}</blockquote>`;
      }

      const rawType = calloutMatch[1].toLowerCase();
      const customTitle = calloutMatch[3]?.trim();
      const rest = calloutMatch[4] ?? '';
      const badge = CALLOUT_LABELS[rawType] ?? rawType.toUpperCase();
      const title = customTitle || badge.charAt(0) + badge.slice(1).toLowerCase();
      const tone = getCalloutTone(rawType);

      const bodyHtml =
        rest.startsWith('<p>') ||
        rest.startsWith('<ul>') ||
        rest.startsWith('<ol>') ||
        rest.startsWith('<div') ||
        rest === ''
          ? rest
          : `<p>${rest}`;

      return `<div class="obsidian-callout" data-callout="${escapeHtml(rawType)}" data-tone="${tone}"><div class="obsidian-callout-title"><span class="obsidian-callout-badge">${escapeHtml(badge)}</span><span>${escapeHtml(title)}</span></div>${bodyHtml ? `<div class="obsidian-callout-body">${bodyHtml}</div>` : ''}</div>`;
    },
  },
});

// Defense in depth after sanitizing: inputs are always disabled checkboxes, and no
// script-bearing link targets survive.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'INPUT') {
    node.setAttribute('type', 'checkbox');
    node.setAttribute('disabled', '');
  }
  if (node.tagName === 'A') {
    const href = (node.getAttribute('href') ?? '').trim();
    if (/^(javascript|vbscript|data):/i.test(href)) {
      node.removeAttribute('href');
    }
  }
});

function randomNonce(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseSafeMarkdown(markdown: string, ctx: MarkdownRenderContext): string {
  const { propertiesHtml, body } = extractFrontmatter(markdown || '');

  let bodyHtml = '';
  activeRender = ctx;
  try {
    bodyHtml = obsidianMarked.parse(body, { async: false }) as string;
  } finally {
    activeRender = null;
  }

  const combined = `${propertiesHtml}${bodyHtml}`;
  const sanitized = DOMPurify.sanitize(combined, {
    USE_PROFILES: { html: true },
    ADD_TAGS: ['mark', 'input'],
    ADD_ATTR: [
      'data-callout',
      'data-tone',
      'data-color',
      'data-wikilink',
      'data-tag',
      'target',
      'rel',
      'type',
      'checked',
      'disabled',
    ],
  });

  if (ctx.math.length === 0) {
    return sanitized;
  }

  const placeholderRegex = new RegExp(`KATEXSLOT_${ctx.nonce}_(\\d+)_END`, 'g');
  return sanitized.replace(placeholderRegex, (_m, idxStr: string) => {
    const slot = ctx.math[Number(idxStr)];
    if (!slot) return '';
    try {
      return katex.renderToString(slot.expr, {
        displayMode: slot.displayMode,
        throwOnError: slot.fallback !== undefined,
        strict: false,
        trust: false,
      });
    } catch {
      return `<pre><code class="language-latex">${escapeHtml(slot.fallback ?? slot.expr)}</code></pre>`;
    }
  });
}

export function renderSafeMarkdown(markdown: string): string {
  return parseSafeMarkdown(markdown, { nonce: randomNonce(), math: [] });
}

interface MarkdownPreview {
  html: string;
  renderDiagrams?: () => Promise<string>;
}

/**
 * Polishes Mermaid v13 SVG output: rounds process nodes and subgraphs, softens
 * edge-label pills, and keeps the clean card look when diagrams are embedded as images.
 */
export function modernizeMermaidSvg(svg: string): string {
  let out = svg;
  // Subgraph frames: rounded and dashed.
  out = out.replace(
    /(<g class="cluster"[^>]*><rect\b)(?![^>]*\brx=)([^>]*>)/g,
    '$1 rx="14" ry="14" stroke-dasharray="5 5"$2'
  );
  // Process nodes: add rounded corners where the shape has none yet.
  out = out.replace(
    /(<g class="node [^"]*"[^>]*><rect\b)(?![^>]*\brx=)([^>]*>)/g,
    '$1 rx="10" ry="10"$2'
  );
  // Sequence diagram actors and notes: rounded cards instead of sharp boxes.
  out = out.replace(/<rect class="actor"([^>]*?)rx="3" ry="3"/g, '<rect class="actor"$1rx="10" ry="10"');
  out = out.replace(/<rect class="note"([^>]*?)rx="[^"]*" ry="[^"]*"/g, '<rect class="note"$1rx="10" ry="10"');
  // Edge labels: slightly rounder pills with a soft border.
  out = out.replace(/<g class="edgeLabel"([^>]*)>(<rect\b[^>]*>)/g, (_match, gAttrs: string, rect: string) => {
    const nextRect = rect
      .replace(/\brx="[^"]*"/, 'rx="8" ry="8"')
      .replace(/\bstroke="var\(--_l\)"/, 'stroke="var(--_cs)"');
    return `<g class="edgeLabel"${gAttrs}>${nextRect}`;
  });
  return out;
}

export function prepareMarkdownPreview(
  markdown: string,
  { chat = false, theme = 'light', print = false }: { chat?: boolean; theme?: ThemeMode; print?: boolean } = {},
): MarkdownPreview {
  const nonce = randomNonce();
  const diagrams: string[] = [];
  const template = parseSafeMarkdown(markdown, { nonce, math: [], diagrams, chat });
  if (diagrams.length === 0) return { html: template };

  const placeholder = new RegExp(`MERMAIDSLOT_${nonce}_(\\d+)_END`, 'g');
  const fill = (blocks: string[]) =>
    template.replace(placeholder, (_match, idx: string) => blocks[Number(idx)] ?? '');
  const sources = diagrams.map((source) =>
    `<pre><code class="language-mermaid">${escapeHtml(source)}\n</code></pre>`
  );
  const failedDiagram = (index: number, message: string) =>
    `<div class="mermaid-error"><p>${message}</p>${sources[index]}</div>`;

  return {
    html: fill(sources),
    async renderDiagrams() {
      let mermaid: typeof import('mermaid').default;
      try {
        ({ default: mermaid } = await import('mermaid'));
      } catch {
        return fill(sources.map((_, index) => failedDiagram(index, 'Mermaid renderer could not load.')));
      }

      const dark = theme === 'dark';
      const background = dark ? '#14161b' : '#191b20';
      const nodeBkg = dark ? '#242832' : '#272b35';
      const nodeBorder = '#515a6c';
      const text = '#edf0f6';
      const mutedText = '#c9cfdb';
      const line = '#8892a6';
      const edgeLabelBkg = dark ? '#1d2028' : '#22252e';
      const diagramThemeCSS = `
        .nodeLabel { font-weight: 500; letter-spacing: 0.005em; }
        .cluster-label { font-weight: 600; letter-spacing: 0.015em; }
        .cluster rect { rx: 14px; ry: 14px; stroke-dasharray: 5 5; }
        .edgeLabel text { font-weight: 500; }
        .edgeLabel rect { rx: 8px; ry: 8px; stroke-width: 1px; }
        .node rect:not([rx]) { rx: 10px; ry: 10px; }
        .actor rect, .actor-bottom rect { rx: 10px; ry: 10px; }
      `;
      const diagramConfig: MermaidConfig = {
        theme: print ? 'neutral' : 'base',
        securityLevel: 'strict',
        secure: [
          'secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering', 'maxEdges',
          'theme', 'themeVariables', 'themeCSS', 'look', 'darkMode', 'useGradient',
          'flowchart', 'groupTitlePosition', 'curve',
        ],
        ...(!print && {
          groupTitlePosition: 'top-left',
          flowchart: {
            curve: 'basis',
            nodeSpacing: 46,
            rankSpacing: 64,
            diagramPadding: 18,
            padding: 16,
            wrappingWidth: 260,
            useMaxWidth: true,
          },
          themeCSS: diagramThemeCSS,
          themeVariables: {
            darkMode: true,
            fontFamily: '"Geist", "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif',
            fontSize: '14px',
            fontWeight: '500',
            background,
            embedBkg: background,
            mainBkg: nodeBkg,
            nodeBorder,
            nodeTextColor: text,
            radius: 10,
            diamondRadius: 5,
            nodePaddingX: 20,
            nodePaddingY: 12,
            strokeWidth: '1.5px',
            clusterStrokeWidth: '1px',
            dropShadow: 'none',
            primaryColor: nodeBkg,
            primaryTextColor: text,
            primaryBorderColor: nodeBorder,
            secondaryColor: dark ? '#1f2229' : '#232730',
            secondaryTextColor: mutedText,
            secondaryBorderColor: '#3d4350',
            tertiaryColor: dark ? '#1b1d23' : '#20232b',
            tertiaryTextColor: mutedText,
            tertiaryBorderColor: '#383d49',
            clusterBkg: dark ? '#1a1c22' : '#1f2228',
            clusterBorder: '#363c48',
            titleColor: text,
            textColor: text,
            lineColor: line,
            arrowheadColor: line,
            edgeLabelBackground: edgeLabelBkg,
            actorBkg: nodeBkg,
            actorBorder: nodeBorder,
            actorTextColor: text,
            actorLineColor: nodeBorder,
            signalColor: line,
            signalTextColor: text,
            noteBkgColor: edgeLabelBkg,
            noteTextColor: mutedText,
            noteBorderColor: nodeBorder,
            mutedBkg: dark ? '#1f2229' : '#232730',
            mutedBorder: '#3d4350',
            linkInkColor: '#adb6c6',
            lineTextColor: text,
            frameBorder: nodeBorder,
            labelBoxBkgColor: nodeBkg,
            labelBoxBorderColor: nodeBorder,
            labelTextColor: text,
            loopTextColor: mutedText,
            activationBkgColor: '#2f3440',
            activationBorderColor: '#5a6478',
          },
        }),
      };
      const blocks = await Promise.all(diagrams.map(async (source, index) => {
        try {
          const { svg: rawSvg, width, height } = await mermaid.render(`cipherpad-${nonce}-${index}`, source, {
            config: diagramConfig,
          });
          const svg = modernizeMermaidSvg(rawSvg);
          // Render as an image to keep diagram markup and styles outside the note DOM.
          const image = `<img alt="Mermaid diagram" width="${width}" height="${height}" src="data:image/svg+xml,${encodeURIComponent(svg)}">`;
          if (!chat) return `<figure class="mermaid-diagram${print ? ' mermaid-diagram-print' : ''}" data-diagram-hash="${hashDiagramSource(source)}">${image}</figure>`;
          const tall = height > 256 && height > width * 1.4;
          const diagramId = `cipherpad-chat-diagram-${nonce}-${index}`;
          const inlineToggle = tall || width > 420
            ? `<button type="button" data-toggle-diagram aria-controls="${diagramId}" aria-expanded="false">Show full</button>`
            : '';
          return `<figure class="chat-diagram-card">
            <figcaption>
              <span>Diagram</span>
              <div>${inlineToggle}<button type="button" data-expand-diagram aria-label="Open diagram viewer">Open viewer</button></div>
            </figcaption>
            <div id="${diagramId}" class="chat-diagram-preview${tall ? ' chat-diagram-preview-tall' : ''}">${image}</div>
          </figure>`;
        } catch {
          return failedDiagram(index, 'Could not render this Mermaid diagram.');
        }
      }));
      return fill(blocks);
    },
  };
}
