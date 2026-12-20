export const MAX_MARKDOWN_FILE_BYTES = 1_000_000;
export const MAX_MARKDOWN_FILES = 50;

const MARKDOWN_EXTENSION = /\.(md|markdown|mdx|txt)$/i;
const NOTE_EXTENSION = /\.(md|markdown|mdx|txt|pdf)$/i;

export function isMarkdownFile(file: { name: string; type?: string }): boolean {
  if (MARKDOWN_EXTENSION.test(file.name)) return true;
  const type = (file.type ?? '').toLowerCase();
  return type === 'text/markdown' || type === 'text/x-markdown' || type === 'text/plain';
}

/** Files that can be imported as notes: Markdown, plain text, and PDF. */
export function isImportableNoteFile(file: { name: string; type?: string }): boolean {
  if (isMarkdownFile(file)) return true;
  return /\.pdf$/i.test(file.name) || (file.type ?? '').toLowerCase() === 'application/pdf';
}

export function markdownTitleFromFilename(name: string): string {
  const title = name.replace(MARKDOWN_EXTENSION, '').trim();
  return (title || 'Imported note').slice(0, 500);
}

/** Builds a note title from any importable filename, including ".pdf". */
export function noteTitleFromFilename(name: string): string {
  const title = name.replace(NOTE_EXTENSION, '').trim();
  return (title || 'Imported note').slice(0, 500);
}
