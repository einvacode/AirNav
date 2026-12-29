export function calcNextServiceDue(installDateStr, expectedLifeDays) {
  const days = Number(expectedLifeDays) || 0;
  if (!installDateStr || days <= 0) return null;
  const d = new Date(String(installDateStr).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return null;
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function enrichDurability(row) {
  const expectedDays = Number(row.expected_life_days) || 0;
  const reminderBefore = Number(row.reminder_before_days) || 30;
  const nextDue = row.next_service_due || calcNextServiceDue(row.replacement_date, expectedDays);

  if (expectedDays <= 0 || !nextDue || !row.is_active_installed) {
    return {
      ...row,
      next_service_due: nextDue,
      days_used: null,
      days_remaining: null,
      usage_pct: null,
      durability_status: row.is_active_installed ? 'UNTRACKED' : 'REPLACED',
    };
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(String(row.replacement_date).slice(0, 10) + 'T00:00:00');
  const due = new Date(String(nextDue).slice(0, 10) + 'T00:00:00');
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const dueUtc = Date.UTC(due.getFullYear(), due.getMonth(), due.getDate());

  const daysUsed = Math.max(0, Math.round((todayUtc - startUtc) / 86400000));
  const daysRemaining = Math.round((dueUtc - todayUtc) / 86400000);
  const usagePct = Math.min(100, Math.max(0, Math.round((daysUsed / expectedDays) * 100)));

  let durabilityStatus = 'HEALTHY';
  if (daysRemaining < 0) durabilityStatus = 'EXPIRED';
  else if (daysRemaining <= reminderBefore) durabilityStatus = 'REMINDER';

  return {
    ...row,
    next_service_due: nextDue,
    days_used: daysUsed,
    days_remaining: daysRemaining,
    usage_pct: usagePct,
    durability_status: durabilityStatus,
  };
}
