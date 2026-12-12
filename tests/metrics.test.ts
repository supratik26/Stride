import { describe, expect, it } from 'vitest';
import {
  addDays,
  buildWindow30Days,
  calcActiveMinutes,
  calcBurnKcal,
  calcDailyPace,
  calcDistanceKm,
  calcGoalHitRate,
  computeStreak,
  formatHeaderDate,
  formatKm,
  toLocalDateKey,
} from '../src/core/metrics';
import type { DailyRecord } from '../src/types/stride';

describe('Stride metrics & calculations', () => {
  it('computes distance strictly in kilometers with stride recalculation', () => {
    expect(calcDistanceKm(14620, 76)).toBeCloseTo(11.1112, 4);
    expect(formatKm(14620, 76)).toBe('11.11');
    expect(formatKm(14620, 80)).toBe('11.70');
    expect(formatKm(0, 76)).toBe('0.00');
  });

  it('computes active time, burn, pace, and goal hit rate per build plan formulas', () => {
    expect(calcActiveMinutes(0)).toBe(0);
    expect(calcActiveMinutes(100)).toBe(1);
    expect(calcActiveMinutes(14620)).toBe(114);

    expect(calcBurnKcal(0)).toBe(0);
    expect(calcBurnKcal(14620)).toBe(608);

    expect(calcDailyPace(0, 76)).toBe('—');
    expect(calcDailyPace(14620, 76)).toBe('~10.3');

    expect(calcGoalHitRate(5, 7)).toBe(71);
    expect(calcGoalHitRate(0, 0)).toBe(0);
  });

  it('handles local date keys, 30-day window padding, and midnight rollover', () => {
    const today = '2026-12-12';
    expect(addDays(today, -1)).toBe('2026-12-11');
    expect(addDays(today, -29)).toBe('2026-11-13');
    expect(formatHeaderDate(today)).toBe('SAT, DEC 12');

    const records: DailyRecord[] = [
      { date: '2026-12-11', steps: 16180, goalAtDate: 15000, activeMinutes: 126, updatedAt: '' },
      { date: '2026-12-12', steps: 14620, goalAtDate: 15000, activeMinutes: 114, updatedAt: '' },
    ];
    const window30 = buildWindow30Days(today, records, 15000);
    expect(window30).toHaveLength(30);
    expect(window30[0].date).toBe('2026-11-13');
    expect(window30[0].steps).toBe(0);
    expect(window30[28].steps).toBe(16180);
    expect(window30[29].date).toBe('2026-12-12');
    expect(window30[29].isToday).toBe(true);
    expect(window30[29].steps).toBe(14620);

    // Local date key formatting consistency
    const dt = new Date(2026, 11, 12, 23, 59, 0);
    expect(toLocalDateKey(dt)).toBe('2026-12-12');
  });

  it('computes consecutive streak correctly across today & prior days', () => {
    const today = '2026-12-12';
    const records: DailyRecord[] = [
      { date: '2026-12-08', steps: 14999, goalAtDate: 15000, activeMinutes: 117, updatedAt: '' },
      { date: '2026-12-09', steps: 15480, goalAtDate: 15000, activeMinutes: 121, updatedAt: '' },
      { date: '2026-12-10', steps: 17210, goalAtDate: 15000, activeMinutes: 134, updatedAt: '' },
      { date: '2026-12-11', steps: 16180, goalAtDate: 15000, activeMinutes: 126, updatedAt: '' },
      { date: '2026-12-12', steps: 14620, goalAtDate: 15000, activeMinutes: 114, updatedAt: '' },
    ];

    // Today < 15k yet: keeps streak from yesterday (Dec 09, 10, 11 = 3)
    expect(computeStreak(today, records, 15000)).toBe(3);

    // Once today >= 15k: streak increments to 4
    records[4].steps = 15200;
    expect(computeStreak(today, records, 15000)).toBe(4);

    // Raising goal to 16k drops Dec 09 and Dec 12 -> streak from Dec 10-11 = 2
    expect(computeStreak(today, records, 16000)).toBe(2);
  });
});
