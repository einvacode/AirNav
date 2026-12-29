import { CATEGORY_META, MAINT_TYPE_META, STATUS_META } from '../lib/constants';
import type { EquipmentCategory, EquipmentStatus, MaintenanceType } from '../types';

export function StatusBadge({ status }: { status: EquipmentStatus | string }) {
  const meta = STATUS_META[status as EquipmentStatus] || {
    label: status,
    badge: 'bg-slate-100 text-slate-700',
    dot: 'bg-slate-400',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function CategoryBadge({ category }: { category: EquipmentCategory | string }) {
  const meta = CATEGORY_META[category as EquipmentCategory] || {
    short: category,
    badge: 'bg-slate-100 text-slate-700',
  };
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-bold tracking-wide ${meta.badge}`}>
      {meta.short}
    </span>
  );
}

export function MaintTypeBadge({ type }: { type: MaintenanceType | string }) {
  const meta = MAINT_TYPE_META[type as MaintenanceType] || {
    label: type,
    badge: 'bg-slate-100 text-slate-700',
  };
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${meta.badge}`}>
      {meta.label}
    </span>
  );
}
