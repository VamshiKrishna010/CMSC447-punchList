import type { ReactNode } from 'react';
import { QuestionIcon } from '@phosphor-icons/react';
import { Mark } from '../../components/Mark';
import { IconButton } from '../../components/IconButton';
import { HelpSheet } from '../shell/HelpSheet';

export function SignInLayout({ children }: { children: ReactNode }) {
  return (
    <main
      id="main"
      className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-8 sm:py-12"
    >
      <div className="w-full max-w-[460px]">
        <header className="mb-7 text-center">
          <h1 className="wdth-125 flex items-center justify-center gap-3 text-[2rem] font-extrabold tracking-tight sm:text-[2.25rem]">
            <Mark size={32} />
            PunchList
          </h1>
          <p className="t-meta mt-3 text-graphite">Construction and facilities, organized.</p>
        </header>
        <section
          aria-label="Sign in to PunchList"
          className="rounded-overlay border border-rule bg-paper px-6 py-7 sm:px-8 sm:py-8"
        >
          {children}
        </section>
        <footer className="mt-5 flex items-start justify-between gap-4 px-1">
          <p className="t-meta max-w-[32ch] py-2 text-graphite">
            Access is by invitation. Contact your project Admin if you need an account.
          </p>
          <HelpSheet
            screen="auth"
            trigger={
              <IconButton label="Help with signing in" className="border border-rule">
                <QuestionIcon size={21} aria-hidden />
              </IconButton>
            }
          />
        </footer>
      </div>
    </main>
  );
}
