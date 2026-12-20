export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function startPointerDrag(
  event: { preventDefault: () => void; clientX: number; clientY: number },
  {
    axis,
    onDelta,
    onEnd,
  }: {
    axis: 'x' | 'y';
    onDelta: (delta: number) => void;
    onEnd?: () => void;
  },
): void {
  event.preventDefault();
  const start = axis === 'x' ? event.clientX : event.clientY;
  const prevUserSelect = document.body.style.userSelect;
  const prevCursor = document.body.style.cursor;
  document.body.style.userSelect = 'none';
  document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize';

  const handleMove = (ev: PointerEvent) => {
    const current = axis === 'x' ? ev.clientX : ev.clientY;
    onDelta(current - start);
  };

  const cleanup = () => {
    document.body.style.userSelect = prevUserSelect;
    document.body.style.cursor = prevCursor;
    window.removeEventListener('pointermove', handleMove);
    window.removeEventListener('pointerup', cleanup);
    window.removeEventListener('pointercancel', cleanup);
    onEnd?.();
  };

  window.addEventListener('pointermove', handleMove);
  window.addEventListener('pointerup', cleanup);
  window.addEventListener('pointercancel', cleanup);
}
