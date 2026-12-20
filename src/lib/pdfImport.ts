/** Local PDF text extraction. Files stay in the browser; only the final note text is saved. */

export const MAX_PDF_FILE_BYTES = 20_000_000;
export const MAX_PDF_TEXT_CHARS = 1_000_000;
export const MAX_PDF_PAGES = 500;
export const MAX_IMPORT_FILES = 50;

export class PdfImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfImportError';
  }
}

export function isPdfFile(file: { name: string; type?: string }): boolean {
  if (/\.pdf$/i.test(file.name)) return true;
  return (file.type ?? '').toLowerCase() === 'application/pdf';
}

export interface PdfTextItemLike {
  str?: unknown;
  transform?: number[];
  width?: number;
  hasEOL?: boolean;
}

/**
 * Rebuilds readable lines from PDF.js text items using their positions.
 * Text fragments on the same baseline are joined; gaps become spaces.
 */
export function pageTextFromItems(items: PdfTextItemLike[]): string {
  const lines: string[] = [];
  let line = '';
  let lastY: number | null = null;
  let lastEndX: number | null = null;
  let lastSize = 0;

  const flush = () => {
    const cleaned = line.replace(/\s+/g, ' ').trim();
    if (cleaned) lines.push(cleaned);
    line = '';
    lastY = null;
    lastEndX = null;
    lastSize = 0;
  };

  for (const item of items) {
    const text = typeof item?.str === 'string' ? item.str : '';
    if (!text) {
      if (item?.hasEOL) flush();
      continue;
    }
    const transform = Array.isArray(item.transform) ? item.transform : null;
    const x = transform ? Number(transform[4]) : null;
    const y = transform ? Number(transform[5]) : null;
    const size = transform
      ? Math.hypot(Number(transform[2]), Number(transform[3])) || Math.abs(Number(transform[1]))
      : 0;
    const width = typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > Math.max(2.5, Math.max(size, lastSize) * 0.55)) {
      flush();
    }

    if (
      x !== null &&
      lastEndX !== null &&
      x - lastEndX > Math.max(1, size * 0.18) &&
      line &&
      !/\s$/.test(line) &&
      !/^\s/.test(text)
    ) {
      line += ' ';
    }
    line += text;

    if (x !== null && Number.isFinite(x)) lastEndX = x + width;
    if (y !== null && Number.isFinite(y)) lastY = y;
    if (size > lastSize) lastSize = size;
    if (item.hasEOL) flush();
  }
  flush();

  return lines.join('\n');
}

function cleanPageText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, '').replace(/[ \t]{2,}/g, ' '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Joins page texts into Markdown-friendly note content and caps the size so
 * the note always stays within CipherPad's payload limits.
 */
export function assemblePdfText(
  pages: string[],
  maxChars = MAX_PDF_TEXT_CHARS
): { content: string; truncated: boolean } {
  const cleaned = pages.map(cleanPageText).filter(Boolean);
  if (cleaned.length === 0) return { content: '', truncated: false };

  let content = '';
  let truncated = false;
  for (let i = 0; i < cleaned.length; i++) {
    const separator = content ? '\n\n---\n\n' : '';
    const addition = `${separator}${cleaned[i]}`;
    if (content.length + addition.length > maxChars) {
      const remaining = maxChars - content.length - separator.length;
      if (remaining > 0) {
        const slice = cleaned[i].slice(0, remaining);
        content += `${separator}${slice}`;
      }
      truncated = true;
      break;
    }
    content += addition;
  }

  if (truncated) {
    const marker = '\n\n> PDF text was truncated because the note reached its size limit.';
    content = content.replace(/\s+$/, '').slice(0, Math.max(0, maxChars - marker.length)) + marker;
  }
  return { content: content.trim(), truncated };
}

function mapPdfError(err: unknown): PdfImportError {
  const name = (err as { name?: string } | null)?.name;
  if (name === 'PasswordException') {
    return new PdfImportError('This PDF is password protected. Remove the password and try again.');
  }
  if (name === 'InvalidPDFException') {
    return new PdfImportError('This file is not a valid PDF.');
  }
  return new PdfImportError('Could not read this PDF.');
}

export interface PdfExtractResult {
  content: string;
  pageCount: number;
  pagesRead: number;
  truncated: boolean;
}

/** Extracts selectable text from a PDF using PDF.js in a background worker. */
export async function extractPdfText(
  data: ArrayBuffer | Uint8Array,
  { maxChars = MAX_PDF_TEXT_CHARS, maxPages = MAX_PDF_PAGES }: { maxChars?: number; maxPages?: number } = {}
): Promise<PdfExtractResult> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
  });
  let doc: Awaited<typeof loadingTask.promise>;
  try {
    doc = await loadingTask.promise;
  } catch (err) {
    void loadingTask.destroy().catch(() => {});
    throw mapPdfError(err);
  }

  try {
    const pageCount = doc.numPages;
    const limit = Math.min(pageCount, maxPages);
    let chars = 0;
    let truncated = pageCount > maxPages;
    const pages: string[] = [];

    for (let pageNumber = 1; pageNumber <= limit; pageNumber++) {
      if (chars >= maxChars) {
        truncated = true;
        break;
      }
      const page = await doc.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const text = pageTextFromItems(textContent.items as PdfTextItemLike[]);
      page.cleanup();
      if (text) {
        pages.push(text);
        chars += text.length + 7;
      }
    }

    const assembled = assemblePdfText(pages, maxChars);
    return {
      content: assembled.content,
      pageCount,
      pagesRead: Math.min(limit, pages.length),
      truncated: truncated || assembled.truncated,
    };
  } catch (err) {
    if (err instanceof PdfImportError) throw err;
    throw mapPdfError(err);
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // Ignore cleanup errors.
    }
  }
}
