// Button (§13.2): primary / secondary / quiet. A disabled button stays focusable: `aria-disabled` with
// its reason linked by `aria-describedby`, and activation ignored (DR3-8). A busy button shows a spinner
// and is disabled the same way ("Any save: button spinner, disabled", §13.3).
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Icon } from './Icon.tsx';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  variant?: 'primary' | 'secondary' | 'quiet';
  disabled?: boolean;
  reasonId?: string | null;
  busy?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant = 'secondary', disabled = false, reasonId = null, busy = false, onClick, className, children, ref, ...rest }: ButtonProps) {
  const inert = disabled || busy;
  return (
    <button
      {...rest}
      ref={ref}
      type={rest.type ?? 'button'}
      className={`btn btn--${variant}${className ? ` ${className}` : ''}`}
      aria-disabled={inert ? 'true' : undefined}
      aria-describedby={disabled && reasonId ? reasonId : rest['aria-describedby']}
      aria-busy={busy ? 'true' : undefined}
      onClick={(event) => {
        if (inert) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {busy ? <Icon name="loader" spin /> : null}
      {children}
    </button>
  );
}
