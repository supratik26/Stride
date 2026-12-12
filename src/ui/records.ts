import {
  buildWindow30Days,
  calcActiveMinutes,
  calcBurnKcal,
  formatFullDate,
  formatInt,
  formatKm,
} from '../core/metrics';
import type { LogFilter, StrideSnapshot } from '../types/stride';

export interface RecordsUIState {
  selectedHeatIdx: number;
  logFilter: LogFilter;
  expandedDate: string | null;
}

export function renderRecords(
  snap: StrideSnapshot,
  ui: RecordsUIState,
  callbacks: {
    onSelectHeat: (idx: number) => void;
    onToggleLog: (date: string) => void;
  },
): void {
  const { todayDate, records, settings, personalBest } = snap;

  // All-Time Personal Best Card
  const prStepsEl = document.getElementById('pr-steps');
  const prMetaEl = document.getElementById('pr-meta');
  if (prStepsEl && prMetaEl) {
    if (personalBest && personalBest.steps > 0) {
      prStepsEl.textContent = formatInt(personalBest.steps);
      prMetaEl.textContent = `${formatKm(personalBest.steps, settings.strideCm)} km · ${formatFullDate(personalBest.date)}`;
    } else {
      prStepsEl.textContent = '0';
      prMetaEl.textContent = '0.00 km · Walk to set your first record';
    }
  }

  // 30-Day Consistency Heatmap (6 x 5 matrix)
  const window30 = buildWindow30Days(todayDate, records, settings.dailyGoal);
  const grid = document.getElementById('heatmap-grid');
  if (grid) {
    grid.innerHTML = window30
      .map((r, i) => {
        let bg = 'var(--heat-0)';
        if (r.steps >= settings.dailyGoal) bg = 'var(--heat-3)';
        else if (r.steps >= settings.dailyGoal * 0.8) bg = 'var(--heat-2)';
        else if (r.steps >= settings.dailyGoal * 0.6) bg = 'var(--heat-1)';

        return `<button class="heat-cell ${i === ui.selectedHeatIdx ? 'selected' : ''}" data-heat-idx="${i}" style="background: ${bg};" aria-label="${r.monthDay}: ${r.steps} steps"></button>`;
      })
      .join('');

    grid.querySelectorAll<HTMLButtonElement>('[data-heat-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        callbacks.onSelectHeat(Number(btn.dataset.heatIdx));
      });
    });
  }

  const heatIdx = Math.max(0, Math.min(ui.selectedHeatIdx, window30.length - 1));
  const activeH = window30[heatIdx];
  const heatDateEl = document.getElementById('heat-date');
  const heatStatsEl = document.getElementById('heat-stats');
  if (heatDateEl) heatDateEl.textContent = `${activeH.dayShort}, ${activeH.monthDay}`;
  if (heatStatsEl) {
    heatStatsEl.textContent = `${formatInt(activeH.steps)} steps · ${formatKm(activeH.steps, settings.strideCm)} km`;
  }

  // Filterable Daily Steps Log (recent 14 days + any recorded days matching filter)
  let list = window30.slice(-14).reverse();
  if (ui.logFilter === 'met') {
    list = list.filter((r) => r.steps >= settings.dailyGoal);
  } else if (ui.logFilter === '15k') {
    list = list.filter((r) => r.steps >= 15000);
  }

  const logListEl = document.getElementById('log-list');
  if (!logListEl) return;

  if (list.length === 0) {
    logListEl.innerHTML =
      '<div class="session-empty">No days match this filter yet.</div>';
    return;
  }

  logListEl.innerHTML = list
    .map((r) => {
      const met = r.steps >= settings.dailyGoal;
      const pct = Math.round((r.steps / settings.dailyGoal) * 100);
      const delta = r.steps - settings.dailyGoal;
      const deltaText = delta >= 0 ? `+${formatInt(delta)}` : `${formatInt(delta)}`;
      const barW = Math.min(100, pct);
      const open = ui.expandedDate === r.date;
      const label = r.isToday ? `Today · ${r.monthDay}` : `${r.monthDay} · ${r.dayShort}`;

      return `
        <div class="log-item ${open ? 'open' : ''}">
          <button class="log-trigger" data-log-date="${r.date}">
            <div>
              <div class="log-date">${label}</div>
              <div class="log-km">${formatKm(r.steps, settings.strideCm)} km</div>
            </div>
            <div class="log-right">
              <span class="log-steps num-display">${formatInt(r.steps)}</span>
              <span class="goal-dot ${met ? 'met' : ''}"></span>
            </div>
          </button>
          <div class="log-drawer">
            <div class="drawer-box">
              <div class="drawer-stats">
                <div>
                  <span class="eyebrow">ACTIVE</span>
                  <div class="drawer-val">${calcActiveMinutes(r.steps)} min</div>
                </div>
                <div>
                  <span class="eyebrow">EST. BURN</span>
                  <div class="drawer-val" style="color: var(--sand);">${formatInt(calcBurnKcal(r.steps))} kcal</div>
                </div>
                <div>
                  <span class="eyebrow">DELTA</span>
                  <div class="drawer-val" style="color: ${met ? 'var(--sage)' : 'var(--text)'};">${deltaText}</div>
                </div>
              </div>
              <div class="progress-track">
                <div class="progress-fill ${met ? 'met' : ''}" style="width: ${barW}%;"></div>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  logListEl.querySelectorAll<HTMLButtonElement>('[data-log-date]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const date = btn.dataset.logDate;
      if (date) callbacks.onToggleLog(date);
    });
  });
}
