import { useState } from 'react';
import { TextField } from './TextField';
import type { TextFieldProps } from './TextField';

export function PasswordField(props: Omit<TextFieldProps, 'type' | 'trailing'>) {
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  return (
    <TextField
      {...props}
      type={shown ? 'text' : 'password'}
      hint={caps ? 'Caps Lock is on.' : props.hint}
      onKeyDown={(event) => {
        setCaps(event.getModifierState('CapsLock'));
        props.onKeyDown?.(event);
      }}
      onKeyUp={(event) => {
        setCaps(event.getModifierState('CapsLock'));
        props.onKeyUp?.(event);
      }}
      trailing={
        <button
          type="button"
          className="absolute top-0.5 right-1 flex h-11 min-w-15 items-center justify-center rounded-control text-sm font-semibold underline underline-offset-2"
          aria-pressed={shown}
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown(!shown)}
        >
          {shown ? 'Hide' : 'Show'}
        </button>
      }
    />
  );
}
