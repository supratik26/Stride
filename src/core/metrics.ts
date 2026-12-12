import type { DailyRecord, MovementSession } from '../types/stride';

export interface WindowDay {
  date: string;
  dayShort: string;
  monthDay: string;
  steps: number;
  goalAtDate: number;
  isToday: boolean;
}

export const formatInt = (n: number): string => Math.round(n).toLocaleString('en-US');

export const calcDistanceKm = (steps: number, strideCm: number): number =>
  (Math.max(0, steps) * strideCm) / 100_000;

export const formatKm = (steps: number, strideCm: number): string =>
  calcDistanceKm(steps, strideCm).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const calcActiveMinutes = (steps: number): number =>
  steps <= 0 ? 0 : Math.max(1, Math.round(steps / 128));

export const calcBurnKcal = (steps: number): number =>
  Math.round(Math.max(0, steps) * 0.0416);

export const calcDailyPace = (steps: number, strideCm: number): string => {
  if (steps <= 0) return '—';
  const activeMin = calcActiveMinutes(steps);
  const distKm = Math.max(0.01, calcDistanceKm(steps, strideCm));
  return `~${(activeMin / distKm).toFixed(1)}`;
};

export const calcGoalHitRate = (daysMet: number, totalDays: number): number =>
  totalDays <= 0 ? 0 : Math.round((daysMet / totalDays) * 100);

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDate(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(dateKey: string, delta: number): string {
  const dt = parseLocalDate(dateKey);
  dt.setDate(dt.getDate() + delta);
  return toLocalDateKey(dt);
}

export function formatHeaderDate(dateKey: string): string {
  const dt = parseLocalDate(dateKey);
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const month = dt.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const day = String(dt.getDate()).padStart(2, '0');
  return `${weekday}, ${month} ${day}`;
}

export function formatMonthDay(dateKey: string): string {
  const dt = parseLocalDate(dateKey);
  const month = dt.toLocaleDateString('en-US', { month: 'short' });
  const day = String(dt.getDate()).padStart(2, '0');
  return `${month} ${day}`;
}

export function formatWeekdayShort(dateKey: string): string {
  return parseLocalDate(dateKey).toLocaleDateString('en-US', { weekday: 'short' });
}

export function formatFullDate(dateKey: string): string {
  return parseLocalDate(dateKey).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function buildWindow30Days(
  todayKey: string,
  records: DailyRecord[],
  defaultGoal: number,
): WindowDay[] {
  const map = new Map<string, DailyRecord>();
  for (const r of records) {
    map.set(r.date, r);
  }

  const out: WindowDay[] = [];
  for (let offset = -29; offset <= 0; offset++) {
    const date = addDays(todayKey, offset);
    const rec = map.get(date);
    out.push({
      date,
      dayShort: formatWeekdayShort(date),
      monthDay: formatMonthDay(date),
      steps: rec?.steps ?? 0,
      goalAtDate: rec?.goalAtDate ?? defaultGoal,
      isToday: offset === 0,
    });
  }
  return out;
}

export function computeStreak(
  todayKey: string,
  records: DailyRecord[],
  dailyGoal: number,
): number {
  const map = new Map<string, DailyRecord>();
  for (const r of records) {
    map.set(r.date, r);
  }

  const todaySteps = map.get(todayKey)?.steps ?? 0;
  let cursor = todaySteps >= dailyGoal ? todayKey : addDays(todayKey, -1);
  let streak = 0;

  while (true) {
    const rec = map.get(cursor);
    if (!rec || rec.steps < dailyGoal) break;
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function formatSessionMeta(session: MovementSession): string {
  if (session.source === 'live' && session.endedAt === null) {
    return 'ACTIVE NOW';
  }
  const start = new Date(session.startedAt);
  const startStr = start.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const mins = calcActiveMinutes(session.steps);
  if (session.endedAt) {
    const end = new Date(session.endedAt);
    const elapsedMin = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000));
    return `${startStr} · ${Math.max(mins, elapsedMin)} min`;
  }
  return `${startStr} · ${mins} min`;
}
