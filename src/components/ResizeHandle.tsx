import type React from 'react';

interface ResizeHandleProps {
  orientation: 'vertical' | 'horizontal';
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onStartDrag: (e: React.PointerEvent) => void;
  onStep: (delta: number) => void;
  onReset?: () => void;
  className?: string;
  lineClassName?: string;
}

export function ResizeHandle({
  orientation,
  label,
  value,
  min,
  max,
  step = 16,
  onStartDrag,
  onStep,
  onReset,
  className = '',
  lineClassName = '',
}: ResizeHandleProps) {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const decKey = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
    const incKey = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';
    if (e.key === decKey) {
      e.preventDefault();
      onStep(-step);
    } else if (e.key === incKey) {
      e.preventDefault();
      onStep(step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      onReset?.();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      title={onReset ? `${label} · Double-click to reset` : label}
      onPointerDown={onStartDrag}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      className={`group touch-none select-none focus-visible:outline-none print:hidden ${className}`}
    >
      {lineClassName && <span aria-hidden="true" className={lineClassName} />}
    </div>
  );
}
