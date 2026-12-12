import {
  buildWindow30Days,
  calcGoalHitRate,
  formatInt,
  formatKm,
  type WindowDay,
} from '../core/metrics';
import type { AnalyticsPeriod, MonthlyMode, StrideSnapshot } from '../types/stride';

export interface AnalyticsUIState {
  period: AnalyticsPeriod;
  monthlyMode: MonthlyMode;
  selectedBarIdx: number;
}

interface BarDatum {
  tick: string;
  title: string;
  steps: number;
  target: number;
}

function getChartSeries(
  window30: WindowDay[],
  dailyGoal: number,
  ui: AnalyticsUIState,
): BarDatum[] {
  if (ui.period === 'weekly') {
    return window30.slice(-7).map((r) => ({
      tick: r.dayShort,
      title: `${r.dayShort.toUpperCase()} · ${r.monthDay.toUpperCase()}`,
      steps: r.steps,
      target: dailyGoal,
    }));
  }

  if (ui.monthlyMode === '30d') {
    return window30.map((r, i) => ({
      tick: i === 0 || i === 14 || i === 29 ? r.monthDay : '',
      title: `${r.dayShort.toUpperCase()} · ${r.monthDay.toUpperCase()}`,
      steps: r.steps,
      target: dailyGoal,
    }));
  }

  const slices = [
    { tick: 'Wk 1', label: 'WEEK 1', slice: window30.slice(0, 7) },
    { tick: 'Wk 2', label: 'WEEK 2', slice: window30.slice(7, 14) },
    { tick: 'Wk 3', label: 'WEEK 3', slice: window30.slice(14, 22) },
    { tick: 'Wk 4', label: 'WEEK 4', slice: window30.slice(22, 30) },
  ];

  return slices.map((c) => {
    const first = c.slice[0];
    const last = c.slice[c.slice.length - 1];
    return {
      tick: c.tick,
      title: `${c.label} · ${first.monthDay.toUpperCase()} – ${last.monthDay.toUpperCase()}`,
      steps: c.slice.reduce((acc, r) => acc + r.steps, 0),
      target: dailyGoal * c.slice.length,
    };
  });
}

export function renderAnalytics(
  snap: StrideSnapshot,
  ui: AnalyticsUIState,
  onSelectBar: (index: number) => void,
): void {
  const { todayDate, records, settings } = snap;
  const window30 = buildWindow30Days(todayDate, records, settings.dailyGoal);
  const isWeekly = ui.period === 'weekly';
  const slice = isWeekly ? window30.slice(-7) : window30;

  const total = slice.reduce((acc, r) => acc + r.steps, 0);
  const avg = Math.round(total / slice.length);
  const hits = slice.filter((r) => r.steps >= settings.dailyGoal).length;
  const hitPct = calcGoalHitRate(hits, slice.length);
  const loggedDays = slice.filter((r) => r.steps > 0).length;

  const headlineEl = document.getElementById('insight-headline');
  const subEl = document.getElementById('insight-sub');
  if (headlineEl) {
    if (total === 0) {
      headlineEl.textContent = isWeekly
        ? 'Start walking today to chart your 7-day movement rhythm.'
        : 'Every step over the next 30 days builds your baseline here.';
    } else {
      headlineEl.textContent = isWeekly
        ? `You averaged ${formatInt(avg)} steps this week — ${avg >= settings.dailyGoal ? 'consistently above target.' : 'building steady momentum.'}`
        : `You covered ${formatKm(total, settings.strideCm)} km over 30 days with ${hits} daily targets achieved.`;
    }
  }
  if (subEl) {
    subEl.textContent = `${formatKm(total, settings.strideCm)} km total · ${formatKm(avg, settings.strideCm)} km daily average`;
  }

  const kpiSteps = document.getElementById('kpi-steps');
  const kpiStepsSub = document.getElementById('kpi-steps-sub');
  const kpiKm = document.getElementById('kpi-km');
  const kpiKmSub = document.getElementById('kpi-km-sub');
  const kpiAvg = document.getElementById('kpi-avg');
  const kpiAvgSub = document.getElementById('kpi-avg-sub');
  const kpiHit = document.getElementById('kpi-hit');
  const kpiHitSub = document.getElementById('kpi-hit-sub');

  if (kpiSteps) kpiSteps.textContent = formatInt(total);
  if (kpiStepsSub) {
    kpiStepsSub.textContent = `${loggedDays} active of ${slice.length} days`;
  }
  if (kpiKm) {
    kpiKm.innerHTML = `${formatKm(total, settings.strideCm)} <span class="unit-accent" style="font-family: 'Plus Jakarta Sans', sans-serif;">km</span>`;
  }
  if (kpiKmSub) kpiKmSub.textContent = `Stride ${settings.strideCm} cm`;
  if (kpiAvg) kpiAvg.textContent = formatInt(avg);
  if (kpiAvgSub) {
    kpiAvgSub.textContent = `${formatKm(avg, settings.strideCm)} km / day`;
  }
  if (kpiHit) kpiHit.textContent = `${hitPct}%`;
  if (kpiHitSub) kpiHitSub.textContent = `${hits} of ${slice.length} days`;

  renderChart(snap, window30, ui, onSelectBar);
}

export function renderChart(
  snap: StrideSnapshot,
  window30: WindowDay[],
  ui: AnalyticsUIState,
  onSelectBar: (index: number) => void,
): void {
  const { settings } = snap;
  const series = getChartSeries(window30, settings.dailyGoal, ui);
  const idx = Math.max(0, Math.min(ui.selectedBarIdx, series.length - 1));
  const cur = series[idx];
  const pct = cur.target > 0 ? Math.round((cur.steps / cur.target) * 100) : 0;
  const met = cur.steps >= cur.target;

  const labelEl = document.getElementById('chart-label');
  const stepsEl = document.getElementById('chart-steps');
  const kmEl = document.getElementById('chart-km');
  const badge = document.getElementById('chart-status');

  if (labelEl) labelEl.textContent = cur.title;
  if (stepsEl) stepsEl.textContent = formatInt(cur.steps);
  if (kmEl) kmEl.textContent = `${formatKm(cur.steps, settings.strideCm)} km`;
  if (badge) {
    badge.textContent = met ? `Goal Met · ${pct}%` : `${pct}% of goal`;
    badge.classList.toggle('met', met);
  }

  const svg = document.getElementById('chart-svg');
  if (!svg) return;

  const W = 340;
  const H = 148;
  const is4W = ui.period === 'monthly' && ui.monthlyMode === '4w';
  const goalVal = is4W ? settings.dailyGoal * 7.5 : settings.dailyGoal;
  const maxVal = Math.max(goalVal * 1.22, ...series.map((d) => d.steps));
  const goalY = H - (goalVal / maxVal) * H;
  const slot = W / series.length;
  const barW = series.length > 15 ? Math.max(5.5, slot * 0.64) : Math.min(28, slot * 0.52);
  const rx = series.length > 15 ? 2.5 : 7;

  const targetText = is4W
    ? 'TARGET'
    : `${(settings.dailyGoal / 1000).toFixed(settings.dailyGoal % 1000 === 0 ? 0 : 1)}k`;

  let out = `
    <line x1="0" y1="${H}" x2="${W}" y2="${H}" stroke="var(--border)" stroke-width="1" />
    <line x1="0" y1="${goalY.toFixed(1)}" x2="${W}" y2="${goalY.toFixed(1)}" stroke="var(--text-3)" stroke-width="1" stroke-dasharray="3 4" opacity="0.75" />
    <text x="${W}" y="${(goalY - 5).toFixed(1)}" text-anchor="end" fill="var(--text-3)" font-family="JetBrains Mono, monospace" font-size="9.5">${targetText}</text>
  `;

  series.forEach((d, i) => {
    const bH = Math.max(6, (d.steps / maxVal) * H);
    const x = i * slot + (slot - barW) / 2;
    const y = H - bH;
    const isSel = i === idx;
    const barMet = d.steps >= d.target;
    const fill = isSel
      ? barMet
        ? 'var(--sage)'
        : 'var(--accent)'
      : barMet
        ? 'rgba(129, 178, 154, 0.36)'
        : 'var(--bar-muted)';

    out += `
      <g data-bar-idx="${i}" style="cursor: pointer;">
        <rect x="${(i * slot).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${H + 32}" fill="transparent" />
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bH.toFixed(1)}" rx="${rx}" fill="${fill}" />
        ${d.tick ? `<text x="${(x + barW / 2).toFixed(1)}" y="${H + 22}" text-anchor="middle" fill="${isSel ? 'var(--text)' : 'var(--text-3)'}" font-family="JetBrains Mono, monospace" font-size="10" font-weight="${isSel ? 500 : 400}">${d.tick}</text>` : ''}
      </g>
    `;
  });

  svg.innerHTML = out;
  svg.querySelectorAll<SVGGElement>('[data-bar-idx]').forEach((el) => {
    el.addEventListener('click', () => {
      const i = Number(el.dataset.barIdx);
      onSelectBar(i);
    });
  });
}
