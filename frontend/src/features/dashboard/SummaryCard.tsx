import type { ElementType } from 'react';
import { Link } from 'react-router-dom';

export function SummaryCard({
  label,
  value,
  detail,
  to,
  icon: Icon,
}: {
  label: string;
  value: number | string;
  detail: string;
  to: string;
  icon: ElementType;
}) {
  return (
    <Link to={to} className="summary-card">
      <span className="flex items-center justify-between gap-2">
        <span className="t-meta font-semibold text-graphite">{label}</span>
        <Icon size={22} className="text-navigation" aria-hidden />
      </span>
      <span className="t-h1">{value}</span>
      <span className="t-meta text-graphite">{detail}</span>
    </Link>
  );
}
