export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple' | 'orange';

export interface HighlightColorOption {
  id: HighlightColor;
  label: string;
  swatch: string;
}

export const HIGHLIGHT_COLORS: HighlightColorOption[] = [
  { id: 'yellow', label: 'yellow', swatch: '#facc15' },
  { id: 'green', label: 'green', swatch: '#4ade80' },
  { id: 'blue', label: 'blue', swatch: '#60a5fa' },
  { id: 'pink', label: 'pink', swatch: '#f472b6' },
  { id: 'purple', label: 'purple', swatch: '#a78bfa' },
  { id: 'orange', label: 'orange', swatch: '#fb923c' },
];

export const DEFAULT_HIGHLIGHT_COLOR: HighlightColor = 'yellow';

export function isHighlightColor(value: unknown): value is HighlightColor {
  return HIGHLIGHT_COLORS.some((color) => color.id === value);
}

/** Yellow keeps the plain Obsidian ==text== syntax; other colors store their name. */
export function highlightMarkers(color: HighlightColor): { before: string; after: string } {
  return color === 'yellow'
    ? { before: '==', after: '==' }
    : { before: `=={${color}}`, after: '==' };
}
