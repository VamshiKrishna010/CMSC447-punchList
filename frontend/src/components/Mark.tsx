/** PunchList mark: a UMBC gold drawing pin with a black core.
 *  `onDark` swaps the outline to gold so it does not disappear on the black top bar. */
export function Mark({ size = 30, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <svg viewBox="0 0 40 48" width={size} height={(size * 48) / 40} aria-hidden="true" className="shrink-0">
      <path
        d="M20 46 C17 41 5 31 5 19 A15 15 0 1 1 35 19 C35 31 23 41 20 46 Z"
        fill="#FDB515" stroke={onDark ? '#FDB515' : '#000'}
        strokeWidth="2.5" strokeLinejoin="round"
      />
      <circle cx="20" cy="19" r="5.5" fill="#000" />
    </svg>
  );
}
