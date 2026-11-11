import { Mark } from '../components/Mark';
export function BootScreen() {
  return (
    <div
      role="status"
      aria-label="Loading PunchList"
      className="flex min-h-dvh items-center justify-center bg-ink"
    >
      <Mark size={48} onDark />
    </div>
  );
}
