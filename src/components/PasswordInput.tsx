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
      <label htmlFor={id} className="block text-[13px] font-medium text-[var(--fg)]">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          className={`w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 pr-10 text-base text-[var(--fg)] placeholder:text-[var(--fg-muted)]/60 transition-colors duration-150 focus-visible:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/25 sm:text-[13.5px] ${className}`}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="cursor-pointer absolute inset-y-0 right-1 my-auto flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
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
