import { strideBridge } from '../core/bridge';
import { formatHeaderDate, toLocalDateKey } from '../core/metrics';
import type {
  AnalyticsPeriod,
  Horizon,
  LogFilter,
  MonthlyMode,
  StrideSnapshot,
  TabName,
} from '../types/stride';
import { renderAnalytics, type AnalyticsUIState } from './analytics';
import {
  closeCalibrationModal,
  openCalibrationModal,
  syncCalibrationUI,
} from './calibration';
import { renderRecords, type RecordsUIState } from './records';
import { buildRingTicks } from './ring';
import { renderToday, type TodayUIState } from './today';

const SUN_SVG =
  '<circle cx="12" cy="12" r="4"></circle><line x1="12" y1="3" x2="12" y2="5"></line><line x1="12" y1="19" x2="12" y2="21"></line><line x1="3" y1="12" x2="5" y2="12"></line><line x1="19" y1="12" x2="21" y2="12"></line><line x1="5.64" y1="5.64" x2="7.05" y2="7.05"></line><line x1="16.95" y1="16.95" x2="18.36" y2="18.36"></line><line x1="5.64" y1="18.36" x2="7.05" y2="16.95"></line><line x1="16.95" y1="7.05" x2="18.36" y2="5.64"></line>';
const MOON_SVG =
  '<path d="M20.35 14.35A8.5 8.5 0 0 1 9.65 3.65a8.5 8.5 0 1 0 10.7 10.7z"></path>';

export class StrideApp {
  private snap!: StrideSnapshot;
  private activeTab: TabName = 'today';
  private todayUI: TodayUIState = { horizon: 'today' };
  private analyticsUI: AnalyticsUIState = {
    period: 'weekly',
    monthlyMode: '30d',
    selectedBarIdx: 6,
  };
  private recordsUI: RecordsUIState = {
    selectedHeatIdx: 29,
    logFilter: 'all',
    expandedDate: null,
  };
  private prevGoalMet: boolean | null = null;
  private unsubscribeUpdates: (() => void) | null = null;

  async init(): Promise<void> {
    buildRingTicks();
    this.bindEvents();

    this.snap = await strideBridge.getSnapshot();
    this.applyTheme(this.snap.settings.theme, false);
    this.renderAll();

    this.unsubscribeUpdates = await strideBridge.subscribeUpdates((nextSnap) => {
      this.onSnapshot(nextSnap);
    });

    // Request permissions once on very first launch (activity + notification + unrestricted battery).
    if (strideBridge.isNative && !localStorage.getItem('stride_first_prompt_v1')) {
      localStorage.setItem('stride_first_prompt_v1', '1');
      const next = await strideBridge.requestTrackingPermissions();
      this.onSnapshot(next);
    }

    // Refresh on visibility resume & check midnight rollover every 30s while visible.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.refresh();
      }
    });

    window.setInterval(() => {
      if (document.visibilityState === 'visible' && toLocalDateKey() !== this.snap.todayDate) {
        void this.refresh();
      }
    }, 30_000);
  }

  private async refresh(): Promise<void> {
    const next = await strideBridge.getSnapshot();
    this.onSnapshot(next);
  }

  private onSnapshot(next: StrideSnapshot): void {
    const todayRec = next.records.find((r) => r.date === next.todayDate);
    const steps = todayRec?.steps ?? 0;
    const met = steps >= next.settings.dailyGoal;

    if (this.prevGoalMet === false && met) {
      void strideBridge.triggerHaptic('goal');
    }
    this.prevGoalMet = met;

    const themeChanged = this.snap?.settings.theme !== next.settings.theme;
    this.snap = next;
    if (themeChanged) {
      this.applyTheme(next.settings.theme, false);
    }
    this.renderAll();
  }

  private applyTheme(theme: 'dark' | 'light', syncNative: boolean): void {
    const isLight = theme === 'light';
    document.body.classList.toggle('light', isLight);
    const themeSvg = document.getElementById('theme-svg');
    if (themeSvg) {
      themeSvg.innerHTML = isLight ? MOON_SVG : SUN_SVG;
    }
    if (syncNative) {
      void strideBridge.setThemeMode(theme);
    }
  }

  private renderAll(): void {
    const brandDate = document.getElementById('brand-date');
    if (brandDate) {
      brandDate.textContent = formatHeaderDate(this.snap.todayDate);
    }

    renderToday(this.snap, this.todayUI, strideBridge.isNative);

    if (this.activeTab === 'analytics') {
      renderAnalytics(this.snap, this.analyticsUI, (idx) => {
        this.analyticsUI.selectedBarIdx = idx;
        void strideBridge.triggerHaptic('tap');
        this.renderActiveView();
      });
    } else if (this.activeTab === 'records') {
      renderRecords(this.snap, this.recordsUI, {
        onSelectHeat: (idx) => {
          this.recordsUI.selectedHeatIdx = idx;
          void strideBridge.triggerHaptic('tap');
          this.renderActiveView();
        },
        onToggleLog: (date) => {
          this.recordsUI.expandedDate =
            this.recordsUI.expandedDate === date ? null : date;
          this.renderActiveView();
        },
      });
    }

    if (document.getElementById('calib-modal')?.classList.contains('open')) {
      syncCalibrationUI(this.snap, strideBridge.isNative);
    }
  }

  private renderActiveView(): void {
    if (this.activeTab === 'today') {
      renderToday(this.snap, this.todayUI, strideBridge.isNative);
    } else if (this.activeTab === 'analytics') {
      renderAnalytics(this.snap, this.analyticsUI, (idx) => {
        this.analyticsUI.selectedBarIdx = idx;
        void strideBridge.triggerHaptic('tap');
        this.renderActiveView();
      });
    } else {
      renderRecords(this.snap, this.recordsUI, {
        onSelectHeat: (idx) => {
          this.recordsUI.selectedHeatIdx = idx;
          void strideBridge.triggerHaptic('tap');
          this.renderActiveView();
        },
        onToggleLog: (date) => {
          this.recordsUI.expandedDate =
            this.recordsUI.expandedDate === date ? null : date;
          this.renderActiveView();
        },
      });
    }
  }

  private switchTab(tab: TabName): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    void strideBridge.triggerHaptic('tab');

    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.getElementById(`view-${tab}`)?.classList.add('active');

    document.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    this.renderActiveView();
  }

  private bindEvents(): void {
    // Bottom Navigation
    document.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as TabName | undefined;
        if (tab) this.switchTab(tab);
      });
    });

    // Header Actions
    document.getElementById('open-calib-btn')?.addEventListener('click', () => {
      openCalibrationModal(this.snap, strideBridge.isNative);
    });

    document.getElementById('theme-toggle-btn')?.addEventListener('click', async () => {
      const nextTheme = this.snap.settings.theme === 'dark' ? 'light' : 'dark';
      this.applyTheme(nextTheme, true);
      void strideBridge.triggerHaptic('tap');
      const next = await strideBridge.updateSettings({ theme: nextTheme });
      this.onSnapshot(next);
    });

    // Today View Controls
    document.getElementById('walk-btn')?.addEventListener('click', async () => {
      void strideBridge.triggerHaptic('tap');
      const next = await strideBridge.toggleWalk();
      this.onSnapshot(next);
    });

    document.getElementById('add-250-btn')?.addEventListener('click', async () => {
      void strideBridge.triggerHaptic('tap');
      const next = await strideBridge.addSteps(250);
      this.onSnapshot(next);
    });

    document.getElementById('sensor-grant-btn')?.addEventListener('click', async () => {
      const next = await strideBridge.requestTrackingPermissions();
      this.onSnapshot(next);
    });

    document.querySelectorAll<HTMLButtonElement>('[data-horizon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const h = btn.dataset.horizon as Horizon | undefined;
        if (!h) return;
        this.todayUI.horizon = h;
        document.querySelectorAll<HTMLButtonElement>('[data-horizon]').forEach((b) => {
          b.classList.toggle('active', b.dataset.horizon === h);
        });
        renderToday(this.snap, this.todayUI, strideBridge.isNative);
      });
    });

    // Analytics Controls
    document.getElementById('period-weekly')?.addEventListener('click', () => {
      this.setPeriod('weekly');
    });
    document.getElementById('period-monthly')?.addEventListener('click', () => {
      this.setPeriod('monthly');
    });
    document.getElementById('mode-30d')?.addEventListener('click', () => {
      this.setMonthlyMode('30d');
    });
    document.getElementById('mode-4w')?.addEventListener('click', () => {
      this.setMonthlyMode('4w');
    });

    // Records Filter Controls
    document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = btn.dataset.filter as LogFilter | undefined;
        if (!f) return;
        this.recordsUI.logFilter = f;
        document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) => {
          b.classList.toggle('active', b.dataset.filter === f);
        });
        this.renderActiveView();
      });
    });

    // Calibration Sheet Controls
    document.getElementById('calib-modal')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'calib-modal') {
        closeCalibrationModal();
      }
    });
    document.getElementById('calib-close-btn')?.addEventListener('click', () => {
      closeCalibrationModal();
    });
    document.getElementById('calib-save-btn')?.addEventListener('click', () => {
      closeCalibrationModal();
    });

    const goalSlider = document.getElementById('calib-goal-slider') as HTMLInputElement | null;
    goalSlider?.addEventListener('input', async () => {
      const next = await strideBridge.updateSettings({
        dailyGoal: Number(goalSlider.value),
      });
      this.onSnapshot(next);
    });

    document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const val = Number(btn.dataset.preset);
        const next = await strideBridge.updateSettings({ dailyGoal: val });
        this.onSnapshot(next);
      });
    });

    const strideSlider = document.getElementById('calib-stride-slider') as HTMLInputElement | null;
    strideSlider?.addEventListener('input', async () => {
      const next = await strideBridge.updateSettings({
        strideCm: Number(strideSlider.value),
      });
      this.onSnapshot(next);
    });

    document.getElementById('calib-perm-btn')?.addEventListener('click', async () => {
      const next = await strideBridge.requestTrackingPermissions();
      this.onSnapshot(next);
    });

    document.getElementById('calib-hc-btn')?.addEventListener('click', async () => {
      const next = await strideBridge.syncHealthConnect();
      this.onSnapshot(next);
    });

    document.getElementById('calib-quickadd-btn')?.addEventListener('click', async () => {
      const next = await strideBridge.updateSettings({
        devQuickAdd: !this.snap.settings.devQuickAdd,
      });
      this.onSnapshot(next);
    });
  }

  private setPeriod(p: AnalyticsPeriod): void {
    this.analyticsUI.period = p;
    document.getElementById('period-weekly')?.classList.toggle('active', p === 'weekly');
    document.getElementById('period-monthly')?.classList.toggle('active', p === 'monthly');
    document.getElementById('monthly-sub-row')?.classList.toggle('visible', p === 'monthly');
    this.analyticsUI.selectedBarIdx =
      p === 'weekly' ? 6 : this.analyticsUI.monthlyMode === '30d' ? 29 : 3;
    this.renderActiveView();
  }

  private setMonthlyMode(m: MonthlyMode): void {
    this.analyticsUI.monthlyMode = m;
    document.getElementById('mode-30d')?.classList.toggle('active', m === '30d');
    document.getElementById('mode-4w')?.classList.toggle('active', m === '4w');
    this.analyticsUI.selectedBarIdx = m === '30d' ? 29 : 3;
    this.renderActiveView();
  }

  destroy(): void {
    this.unsubscribeUpdates?.();
  }
}
