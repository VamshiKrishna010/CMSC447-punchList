# Build verification

Verified October 9, 2026 with Node.js 24.13.1 and Chromium 156. Browser sessions use America/New_York for the screenshots.

| Requirement from Section 15                | Result                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Strict TypeScript production build         | Pass, zero TypeScript errors                                                                    |
| Vitest suite                               | Pass, 84 tests across 13 files                                                                  |
| Appendix C date tests unchanged            | Pass, source compared directly against the fenced appendix                                      |
| ESLint                                     | Pass                                                                                            |
| All four seed account behaviors            | Pass, API and component tests cover Dana, Marcus, locked, and inactive                          |
| Login/dashboard at all four required sizes | Pass, eight screenshots; no horizontal overflow                                                 |
| Pin motion and reduced motion              | One-shot CSS animation with specified delays; reduced motion verified in Chromium               |
| Forbidden classes and extra hex colors     | No forbidden UI classes; no hex colors outside the four permitted source files                  |
| Forbidden UI punctuation                   | No em dashes, arrow characters, or middle-dot separators                                        |
| Gold contrast and status colors            | Pass, supplied tokens used; gold text on black only, status fills restricted to pins/chips/bars |
| Lighthouse accessibility                   | Sign in 100, Dashboard 100 (snapshot audits)                                                    |
| axe WCAG 2 A/AA and 2.1 AA                 | Zero violations on all eight screenshots                                                        |
| Minimum touch targets                      | All visible buttons, links, and inputs on the eight screens measure at least 44 by 44 pixels    |
| Keyboard-only main flow                    | Pass: sign in to next route, notifications, mark read, help, sign out                           |
| Browser diagnostics                        | No unexpected console warnings/errors recorded on the eight screens                             |

The test suite includes the 39 role/action permission cases, prescribed components, concurrent 401 refresh handling, refresh failure, proactive refresh, mock account lockout, password-policy enforcement, single-use tokens, and the sign-out redirect regression. The browser script also verifies password-reset request privacy, expired reset links, valid invitations, Escape behavior, and focus return.

The added-vs-pending follow-up includes tests for the 14-day history contract, per-user pending totals, completions reducing pending, calendar-date formatting, invalid data, daily inspection controls, due counts, empty/loading states, and error recovery. Empty states use test-only empty API responses, without a separate demo account. The responsive SVG chart is included in the dashboard screenshots and accessibility audits. Arrow keys, Home/End, and previous-day buttons are checked at all four viewport sizes. Demo lifecycle events are explicit fixtures; real historical data requires the documented backend endpoint.

## Artifacts

- [Browser results](verification/browser-report.json)
- [Lighthouse report](verification/lighthouse.html)
- [Phone sign in](verification/login-390x844.png) and [dashboard](verification/dashboard-390x844.png)
- [Tablet portrait sign in](verification/login-768x1024.png) and [dashboard](verification/dashboard-768x1024.png)
- [Tablet landscape sign in](verification/login-1024x768.png) and [dashboard](verification/dashboard-1024x768.png)
- [Desktop sign in](verification/login-1440x900.png) and [dashboard](verification/dashboard-1440x900.png)

## Specification conflicts and limits

The literal tablet sign-in header settings overlap: the 40px wordmark, mark, help target, and 28px horizontal cell padding exceed the specified left column at 768px. The implementation retains the specified two-column structure, uses the existing 34px compact wordmark below 1024px, and reduces only the tablet head-cell inset to 16px. The header may wrap at narrower widths to keep the help target usable. Desktop and phone layouts keep their specified insets. Filter segments share available space according to content so all four labels stay on one line on the phone.

All eight appendix files are otherwise copied verbatim, including the CSS tokens and comments. A literal search for `uppercase` finds the supplied Appendix G comment describing why uppercase is avoided; there is no uppercase utility in the UI. The favicon and HTML theme-color necessarily contain brand hex values outside `src/`, as Section 3.3 explicitly requires.

Vite emits a non-fatal warning about the production JavaScript chunk exceeding 500kB (approximately 573kB minified, 174kB gzip). The strict build passes. The backend is intentionally mocked in development; its cookie security, email delivery, and authorization must be supplied by the backend team. An unauthenticated boot refresh returns the contract's expected 401 and is excluded from unexpected console errors.

Browser checks were run in Chromium; Safari, Firefox, and physical iPad/Android devices have not been tested. The signed SRS and architectural documents were not present in this repository, so implementation follows the complete README specification and its resolved decisions.
