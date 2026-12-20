import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from './App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  container?.remove();
  container = null;
  window.history.replaceState(null, '', '/');
});

describe('App routing', () => {
  it('shows the invalid pad URL screen for malformed percent encoding instead of crashing', () => {
    window.history.replaceState(null, '', '/%E0%A4%A');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(<App />);
    });
    expect(container.textContent).toContain('Invalid Pad URL');
  });

  it('rejects multi-segment paths like /s/bad instead of merging them into a slug', () => {
    window.history.replaceState(null, '', '/s/bad');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(<App />);
    });
    expect(container.textContent).toContain('Invalid Pad URL');
  });

  it('shows the invalid pad URL screen for paths with spaces or invalid characters', () => {
    window.history.replaceState(null, '', '/-bad');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(<App />);
    });
    expect(container.textContent).toContain('Invalid Pad URL');
  });
});
