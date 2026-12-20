import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteTab } from '../lib/types';
import { WorkspacePrint } from './WorkspacePrint';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const originalDecode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');
const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

const notes: NoteTab[] = [
  { id: 'z', title: 'Z <em>first</em>', content: '$$x^2$$', updatedAt: 2 },
  { id: 'a', title: 'A second', content: '```mermaid\nflowchart TD\n  A --> B\n```', updatedAt: 3 },
  { id: 'b', title: '', content: '', updatedAt: 1 },
];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  if (originalDecode) Object.defineProperty(HTMLImageElement.prototype, 'decode', originalDecode);
  else Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
  else Reflect.deleteProperty(document, 'fonts');
});

describe('Workspace PDF export', () => {
  it('prints all notes in order only after the diagrams and fonts are ready', async () => {
    let finishDecoding = () => {};
    let finishFontLoad = () => {};
    const decoded = new Promise<void>(resolve => { finishDecoding = resolve; });
    const ready = new Promise<void>(resolve => { finishFontLoad = resolve; });
    const decode = vi.fn(() => decoded);
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: decode });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { size: 0, ready } });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const onFinish = vi.fn();

    act(() => root.render(
      <StrictMode>
        <WorkspacePrint tabs={notes} proseClassName="prose-cipher" proseStyle={{}} onFinish={onFinish} />
      </StrictMode>
    ));
    await act(async () => { await vi.dynamicImportSettled(); });

    expect(container.querySelector('.workspace-print')).not.toBeNull();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(print).not.toHaveBeenCalled();

    await act(async () => finishDecoding());
    expect(print).not.toHaveBeenCalled();
    await act(async () => finishFontLoad());
    expect(print).toHaveBeenCalledTimes(1);
    expect(onFinish).not.toHaveBeenCalled();

    const titles = [...container.querySelectorAll('.workspace-print-title')].map(title => title.textContent);
    expect(titles).toEqual(['Z <em>first</em>', 'A second', 'Untitled']);
    expect(container.querySelector('.workspace-print-title em')).toBeNull();
    expect(container.querySelector('.katex-display')).not.toBeNull();
    expect(container.querySelector('.mermaid-diagram img')).not.toBeNull();
    const files = [...container.querySelectorAll('.workspace-print-footer-file')].map((el) => el.textContent);
    const numbers = [...container.querySelectorAll('.workspace-print-footer-page')].map((el) => el.textContent);
    expect(files).toEqual(['File 1 · Z <em>first</em>', 'File 2 · A second', 'File 3 · Untitled']);
    expect(numbers).toEqual(['Page 1 of 1', 'Page 1 of 1', 'Page 1 of 1']);
    act(() => { window.dispatchEvent(new Event('afterprint')); });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('never opens the print dialog if preparation is canceled', async () => {
    let finishFontLoad = () => {};
    const ready = new Promise<void>(resolve => { finishFontLoad = resolve; });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const onFinish = vi.fn(() => root.render(null));

    act(() => root.render(
      <WorkspacePrint tabs={[notes[0]]} proseClassName="prose-cipher" proseStyle={{}} onFinish={onFinish} />
    ));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(container.querySelector('.workspace-print')).not.toBeNull();

    act(() => container.querySelector('button')?.click());
    await act(async () => finishFontLoad());
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.workspace-print')).toBeNull();
    expect(print).not.toHaveBeenCalled();
  });
});
