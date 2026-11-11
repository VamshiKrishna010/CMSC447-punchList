import { CheckIcon, CircleIcon } from '@phosphor-icons/react';

export function PasswordRules({ password }: { password: string }) {
  const rules = [
    { label: 'At least 12 characters', met: password.length >= 12 },
    { label: 'At least one letter', met: /[a-zA-Z]/.test(password) },
    { label: 'At least one number', met: /[0-9]/.test(password) },
  ];
  return (
    <ul aria-live="polite" aria-label="Password requirements" className="grid gap-1.5">
      {rules.map(({ label, met }) => {
        const Icon = met ? CheckIcon : CircleIcon;
        return (
          <li
            key={label}
            className={`t-meta flex items-center gap-2 ${met ? 'text-ink' : 'text-graphite'}`}
          >
            <Icon size={16} weight="bold" aria-hidden />
            <span className="sr-only">{met ? 'Met: ' : 'Not met: '}</span>
            {label}
          </li>
        );
      })}
    </ul>
  );
}
