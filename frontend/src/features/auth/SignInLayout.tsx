import type { ReactNode } from 'react';
import { QuestionIcon } from '@phosphor-icons/react';
import { Mark } from '../../components/Mark';
import { IconButton } from '../../components/IconButton';
import { HelpSheet } from '../shell/HelpSheet';
import { FloorPlan, SIGN_IN_PINS } from './FloorPlan';

function AccessNote() {
  return (
    <>
      <p className="t-label text-graphite">Access</p>
      <p className="t-meta mt-1">By invitation. Ask your project Admin if you need an account.</p>
    </>
  );
}
export function SignInLayout({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="min-h-dvh bg-ink p-2 sm:p-5">
      <div className="grid min-h-[calc(100dvh-16px)] grid-rows-[200px_auto] overflow-hidden rounded-sheet border-2 border-ink bg-paper sm:min-h-[calc(100dvh-40px)] sm:grid-rows-[1fr_auto] lg:grid-cols-[1fr_420px] lg:grid-rows-none xl:grid-cols-[1fr_460px]">
        <div className="relative min-h-0 sm:min-h-70 lg:m-6 lg:min-h-0">
          <FloorPlan
            view="full"
            fit="meet"
            pins={SIGN_IN_PINS}
            animatePins
            className="absolute inset-0 hidden h-full w-full xl:block"
          />
          <FloorPlan
            view="core"
            fit="meet"
            pins={SIGN_IN_PINS}
            animatePins
            decorative
            className="absolute inset-0 hidden h-full w-full sm:block xl:hidden"
          />
          <FloorPlan
            view="core"
            fit="slice"
            pins={SIGN_IN_PINS}
            decorative
            className="absolute inset-0 h-full w-full sm:hidden"
          />
        </div>
        <section
          aria-label="Sign in to PunchList"
          className="flex min-w-0 flex-col border-t-2 border-ink sm:grid sm:grid-cols-[1fr_1.15fr] lg:flex lg:border-t-0 lg:border-l-2"
        >
          <div className="flex min-w-0 flex-col sm:row-span-2 lg:block">
            <div className="border-b border-ink px-7 pt-6 pb-5 sm:border-b-0 sm:max-lg:px-4 lg:border-b">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="t-wordmark flex items-center gap-3 max-lg:text-[2.125rem]">
                  <Mark size={30} />
                  PunchList
                </h1>
                <HelpSheet
                  screen="auth"
                  trigger={
                    <IconButton label="Help with signing in" className="border-2 border-ink">
                      <QuestionIcon size={22} weight="bold" aria-hidden />
                    </IconButton>
                  }
                />
              </div>
              <p className="t-meta mt-2.5 text-graphite">
                Punch lists for UMBC construction and facilities work
              </p>
            </div>
            <div className="mt-auto hidden px-7 pt-3 pb-3.5 sm:block lg:hidden">
              <AccessNote />
            </div>
          </div>
          <div className="grid flex-1 content-center gap-4 px-7 py-6 sm:row-span-2 sm:border-l sm:border-ink lg:border-l-0">
            {children}
          </div>
          <div className="border-t border-ink px-7 pt-3 pb-3.5 sm:hidden lg:block">
            <AccessNote />
          </div>
        </section>
      </div>
    </main>
  );
}
