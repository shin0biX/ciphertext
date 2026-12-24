import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  id: string;
  label: string;
  helperText?: string;
}

export function PasswordInput({
  id,
  label,
  helperText,
  className = '',
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label htmlFor={id} className="block font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-[var(--fg-muted)]">
        {label}
      </label>
      <div className="relative mt-2">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          className={`w-full min-h-[46px] rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 pr-11 font-mono text-base text-[var(--fg)] placeholder:text-[var(--fg-muted)]/60 transition-colors duration-150 focus-visible:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)] sm:text-[14px] ${className}`}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="cursor-pointer absolute inset-y-0 right-1.5 my-auto flex h-9 w-9 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          {visible ? (
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
      {helperText && <p className="mt-1.5 text-xs text-[var(--fg-muted)]">{helperText}</p>}
    </div>
  );
}
