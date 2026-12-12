import {
  calcActiveMinutes,
  calcBurnKcal,
  calcDailyPace,
  formatInt,
  formatKm,
  formatSessionMeta,
} from '../core/metrics';
import type { Horizon, MovementSession, StrideSnapshot } from '../types/stride';

export interface TodayUIState {
  horizon: Horizon;
}

function getSessionIcon(session: MovementSession): string {
  if (session.source === 'live' && session.endedAt === null) {
    return '<circle cx="12" cy="12" r="7.5" opacity="0.3"></circle><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"></circle>';
  }
  if (session.source === 'live') {
    return '<path d="M13 3L4.5 13.5H12L11 21L19.5 10.5H12L13 3Z"></path>';
  }
  return '<circle cx="12" cy="12" r="8.25"></circle><polygon points="15.2 8.8 13.4 13.4 8.8 15.2 10.6 10.6 15.2 8.8"></polygon>';
}

export function renderToday(
  snap: StrideSnapshot,
  ui: TodayUIState,
  isNative: boolean,
): void {
  const { todayDate, settings, records, sessions, isWalking, streak, sensor } = snap;
  const todayRec = records.find((r) => r.date === todayDate);
  const steps = todayRec?.steps ?? 0;
  const goal = settings.dailyGoal;
  const pct = Math.round((steps / goal) * 100);
  const ratio = Math.min(steps / goal, 1);
  const met = steps >= goal;

  const circumference = 2 * Math.PI * 98;
  const ring = document.getElementById('progress-ring');
  if (ring) {
    ring.setAttribute('stroke-dasharray', circumference.toFixed(2));
    ring.setAttribute('stroke-dashoffset', (circumference * (1 - ratio)).toFixed(2));
    ring.setAttribute('stroke', met ? 'var(--sage)' : 'var(--accent)');
  }

  const heroSteps = document.getElementById('hero-steps');
  if (heroSteps) heroSteps.textContent = formatInt(steps);

  const heroGoal = document.getElementById('hero-goal');
  if (heroGoal) heroGoal.textContent = `of ${formatInt(goal)} goal`;

  const pctEl = document.getElementById('hero-pct');
  if (pctEl) {
    pctEl.textContent = `${pct}%`;
    pctEl.classList.toggle('met', met);
  }

  document.getElementById('goal-banner')?.classList.toggle('visible', met);

  // Permission notice only if native sensor exists and permission was denied/not granted.
  const sensorNotice = document.getElementById('sensor-notice');
  const sensorNoticeText = document.getElementById('sensor-notice-text');
  const showPermissionPrompt = isNative && sensor.available && !sensor.permissionGranted;
  if (sensorNotice && sensorNoticeText) {
    sensorNotice.classList.toggle('visible', showPermissionPrompt);
    if (showPermissionPrompt) {
      sensorNoticeText.textContent = 'Activity permission needed for live step counting.';
    }
  }

  // Walk button state
  const walkBtn = document.getElementById('walk-btn');
  const walkLabel = document.getElementById('walk-label');
  const walkIcon = document.getElementById('walk-icon');
  if (walkBtn && walkLabel && walkIcon) {
    walkBtn.classList.toggle('walking', isWalking);
    walkLabel.textContent = isWalking ? 'Pause Walk' : 'Start Walk';
    walkIcon.innerHTML = isWalking
      ? '<rect x="6" y="5" width="4.2" height="14" rx="1.4"></rect><rect x="13.8" y="5" width="4.2" height="14" rx="1.4"></rect>'
      : '<path d="M7.5 5.25c0-1.08 1.18-1.74 2.11-1.18l9.86 5.91c.9.54.9 1.84 0 2.38l-9.86 5.91c-.93.56-2.11-.1-2.11-1.18V5.25z"></path>';
  }

  // Show +250 quick-add only in dev mode, browser fallback, or when native sensor unavailable/denied.
  const showQuickAdd =
    settings.devQuickAdd || !isNative || !sensor.available || !sensor.permissionGranted;
  document.getElementById('add-250-btn')?.classList.toggle('hidden', !showQuickAdd);

  // 3-Column Telemetry Strip
  const statMin = document.getElementById('stat-min');
  const statKcal = document.getElementById('stat-kcal');
  const statStreak = document.getElementById('stat-streak');
  if (statMin) statMin.textContent = String(calcActiveMinutes(steps));
  if (statKcal) statKcal.textContent = formatInt(calcBurnKcal(steps));
  if (statStreak) statStreak.textContent = String(streak);

  renderDistance(snap, ui.horizon);
  renderSessions(sessions, settings.strideCm);
}

export function renderDistance(snap: StrideSnapshot, horizon: Horizon): void {
  const { todayDate, settings, records } = snap;
  const byDate = new Map(records.map((r) => [r.date, r.steps]));
  const todaySteps = byDate.get(todayDate) ?? 0;

  const sumRecent = (days: number): number => {
    const cutoff = new Date(`${todayDate}T00:00:00`);
    cutoff.setDate(cutoff.getDate() - (days - 1));
    let sum = 0;
    for (const r of records) {
      if (new Date(`${r.date}T00:00:00`) >= cutoff) {
        sum += r.steps;
      }
    }
    return sum;
  };

  let steps = todaySteps;
  let rightLabel = 'DAILY PACE';
  let rightVal = calcDailyPace(steps, settings.strideCm);
  let rightUnit = 'min/km';
  let footer = `Stride calibrated at ${settings.strideCm} cm · ~${calcActiveMinutes(steps)} min active`;

  if (horizon === '7d') {
    steps = sumRecent(7);
    rightLabel = 'DAILY AVG';
    rightVal = formatKm(steps / 7, settings.strideCm);
    rightUnit = 'km/day';
    footer = `Stride calibrated at ${settings.strideCm} cm · ${formatInt(steps)} steps in 7 days`;
  } else if (horizon === '30d') {
    steps = sumRecent(30);
    rightLabel = 'DAILY AVG';
    rightVal = formatKm(steps / 30, settings.strideCm);
    rightUnit = 'km/day';
    footer = `Stride calibrated at ${settings.strideCm} cm · ${formatInt(steps)} steps in 30 days`;
  } else if (horizon === 'all') {
    const recordedSum = records.reduce((acc, r) => acc + r.steps, 0);
    steps = settings.lifetimeOffsetSteps + recordedSum;
    const activeDays = Math.max(1, records.filter((r) => r.steps > 0).length);
    rightLabel = 'DAILY AVG';
    rightVal = formatKm(steps / activeDays, settings.strideCm);
    rightUnit = 'km/day';
    footer = `Stride calibrated at ${settings.strideCm} cm · ${formatInt(steps)} lifetime steps`;
  }

  const distKm = document.getElementById('dist-km');
  const rLabel = document.getElementById('dist-right-label');
  const rVal = document.getElementById('dist-right-val');
  const rUnit = document.getElementById('dist-right-unit');
  const foot = document.getElementById('dist-footer');

  if (distKm) distKm.textContent = formatKm(steps, settings.strideCm);
  if (rLabel) rLabel.textContent = rightLabel;
  if (rVal) rVal.textContent = rightVal;
  if (rUnit) rUnit.textContent = rightUnit;
  if (foot) foot.textContent = footer;
}

function renderSessions(sessions: MovementSession[], strideCm: number): void {
  const countEl = document.getElementById('session-count');
  const listEl = document.getElementById('session-list');
  if (!countEl || !listEl) return;

  countEl.textContent = `${sessions.length} ${sessions.length === 1 ? 'SESSION' : 'SESSIONS'}`;

  if (sessions.length === 0) {
    listEl.innerHTML =
      '<div class="session-empty">No walks logged yet today — tap Start Walk or begin moving.</div>';
    return;
  }

  listEl.innerHTML = sessions
    .map((s) => {
      const isLive = s.source === 'live' && s.endedAt === null;
      return `
        <div class="session-row">
          <div class="session-left">
            <div class="session-badge ${isLive ? 'live' : ''}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${getSessionIcon(s)}</svg>
            </div>
            <div style="min-width: 0;">
              <div class="session-name" style="${isLive ? 'color: var(--accent);' : ''}">${s.title}</div>
              <div class="session-time">${formatSessionMeta(s)}</div>
            </div>
          </div>
          <div class="session-right">
            <div class="session-steps num-display">${formatInt(s.steps)}</div>
            <div class="session-km">${formatKm(s.steps, strideCm)} km</div>
          </div>
        </div>
      `;
    })
    .join('');
}
