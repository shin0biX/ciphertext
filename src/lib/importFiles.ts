export const MAX_MARKDOWN_FILE_BYTES = 1_000_000;
export const MAX_MARKDOWN_FILES = 50;

const MARKDOWN_EXTENSION = /\.(md|markdown|mdx|txt)$/i;

export function isMarkdownFile(file: { name: string; type?: string }): boolean {
  if (MARKDOWN_EXTENSION.test(file.name)) return true;
  const type = (file.type ?? '').toLowerCase();
  return type === 'text/markdown' || type === 'text/x-markdown' || type === 'text/plain';
}

export function markdownTitleFromFilename(name: string): string {
  const title = name.replace(MARKDOWN_EXTENSION, '').trim();
  return (title || 'Imported note').slice(0, 500);
}
