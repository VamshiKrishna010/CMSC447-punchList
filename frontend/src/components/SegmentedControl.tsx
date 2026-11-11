export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; count: number }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex overflow-hidden rounded-control border-[1.5px] border-ink"
    >
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          aria-label={`${option.label} ${option.count}`}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`wdth-87 flex h-11 min-w-11 flex-auto items-center justify-center gap-1 border-l-[1.5px] border-ink px-1 text-[0.9375rem] font-semibold whitespace-nowrap first:border-l-0 ${value === option.value ? 'bg-ink text-gold' : 'bg-paper text-ink hover:bg-hover'}`}
        >
          {option.label} <span className="font-medium opacity-75">{option.count}</span>
        </button>
      ))}
    </div>
  );
}
