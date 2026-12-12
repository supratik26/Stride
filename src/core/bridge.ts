import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type {
  DailyRecord,
  MovementSession,
  StrideSnapshot,
  ThemeMode,
  UserSettings,
} from '../types/stride';
import {
  calcActiveMinutes,
  computeStreak,
  toLocalDateKey,
} from './metrics';

export type HapticKind = 'tab' | 'goal' | 'tap';

interface StrideNativePlugin {
  getSnapshot(): Promise<StrideSnapshot>;
  updateSettings(settings: Partial<UserSettings>): Promise<StrideSnapshot>;
  toggleWalk(): Promise<StrideSnapshot>;
  addSteps(opts: { amount: number }): Promise<StrideSnapshot>;
  requestTrackingPermissions(): Promise<StrideSnapshot>;
  syncHealthConnect(): Promise<StrideSnapshot>;
  setThemeMode(opts: { theme: ThemeMode }): Promise<void>;
  triggerHaptic(opts: { kind: HapticKind }): Promise<void>;
  addListener(
    eventName: 'stepUpdate',
    listenerFunc: (snapshot: StrideSnapshot) => void,
  ): Promise<PluginListenerHandle>;
}

const StrideNative = registerPlugin<StrideNativePlugin>('StrideNative');

const WEB_STORAGE_KEY = 'stride_pwa_v1';

interface WebStoredState {
  settings: UserSettings;
  records: DailyRecord[];
  sessions: MovementSession[];
  activeSessionId: string | null;
}

const DEFAULT_SETTINGS: UserSettings = {
  dailyGoal: 15000,
  strideCm: 76,
  theme: 'dark',
  lifetimeOffsetSteps: 0,
  devQuickAdd: false,
};

function loadWebState(): WebStoredState {
  try {
    const raw = localStorage.getItem(WEB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WebStoredState>;
      return {
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        records: Array.isArray(parsed.records) ? parsed.records : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        activeSessionId: parsed.activeSessionId ?? null,
      };
    }
  } catch {
    // Ignore corrupt localStorage and start clean.
  }
  return {
    settings: { ...DEFAULT_SETTINGS },
    records: [],
    sessions: [],
    activeSessionId: null,
  };
}

function saveWebState(state: WebStoredState): void {
  localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(state));
}

function ensureTodayRecord(state: WebStoredState, today: string): DailyRecord {
  let rec = state.records.find((r) => r.date === today);
  if (!rec) {
    rec = {
      date: today,
      steps: 0,
      goalAtDate: state.settings.dailyGoal,
      activeMinutes: 0,
      updatedAt: new Date().toISOString(),
    };
    state.records.push(rec);
  }
  return rec;
}

function buildWebSnapshot(state: WebStoredState): StrideSnapshot {
  const today = toLocalDateKey();
  ensureTodayRecord(state, today);

  // Close orphaned active live session from previous day on rollover.
  if (state.activeSessionId) {
    const active = state.sessions.find((s) => s.id === state.activeSessionId);
    if (active && active.date !== today) {
      active.endedAt = new Date().toISOString();
      state.activeSessionId = null;
    }
  }

  let personalBest: DailyRecord | null = null;
  for (const r of state.records) {
    if (r.steps > 0 && (!personalBest || r.steps > personalBest.steps)) {
      personalBest = r;
    }
  }

  return {
    todayDate: today,
    settings: { ...state.settings },
    records: [...state.records].sort((a, b) => a.date.localeCompare(b.date)),
    sessions: state.sessions
      .filter((s) => s.date === today)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    isWalking: state.activeSessionId !== null,
    activeSessionId: state.activeSessionId,
    streak: computeStreak(today, state.records, state.settings.dailyGoal),
    personalBest,
    sensor: {
      available: false,
      permissionGranted: false,
      healthConnectAvailable: false,
      healthConnectGranted: false,
      trackingActive: state.activeSessionId !== null,
      statusText: 'Web Fallback Mode',
    },
  };
}

class StrideBridge {
  private webWalkTimer: number | null = null;
  private webListener: ((snap: StrideSnapshot) => void) | null = null;

  get isNative(): boolean {
    return Capacitor.isNativePlatform();
  }

  async getSnapshot(): Promise<StrideSnapshot> {
    if (this.isNative) {
      return StrideNative.getSnapshot();
    }
    const state = loadWebState();
    const snap = buildWebSnapshot(state);
    saveWebState(state);
    return snap;
  }

  async updateSettings(partial: Partial<UserSettings>): Promise<StrideSnapshot> {
    if (this.isNative) {
      return StrideNative.updateSettings(partial);
    }
    const state = loadWebState();
    state.settings = { ...state.settings, ...partial };
    const todayRec = ensureTodayRecord(state, toLocalDateKey());
    todayRec.goalAtDate = state.settings.dailyGoal;
    todayRec.updatedAt = new Date().toISOString();
    saveWebState(state);
    return buildWebSnapshot(state);
  }

  async toggleWalk(): Promise<StrideSnapshot> {
    if (this.isNative) {
      return StrideNative.toggleWalk();
    }
    const state = loadWebState();
    const today = toLocalDateKey();
    ensureTodayRecord(state, today);

    if (state.activeSessionId) {
      const s = state.sessions.find((x) => x.id === state.activeSessionId);
      if (s) s.endedAt = new Date().toISOString();
      state.activeSessionId = null;
      this.stopWebTimer();
    } else {
      const id = crypto.randomUUID ? crypto.randomUUID() : `walk-${Date.now()}`;
      state.sessions.unshift({
        id,
        date: today,
        title: 'Live Walk Session',
        startedAt: new Date().toISOString(),
        endedAt: null,
        steps: 0,
        source: 'live',
      });
      state.activeSessionId = id;
      this.startWebTimer();
    }

    saveWebState(state);
    return buildWebSnapshot(state);
  }

  async addSteps(amount: number): Promise<StrideSnapshot> {
    if (this.isNative) {
      return StrideNative.addSteps({ amount });
    }
    const state = loadWebState();
    const today = toLocalDateKey();
    const rec = ensureTodayRecord(state, today);
    rec.steps += amount;
    rec.activeMinutes = calcActiveMinutes(rec.steps);
    rec.updatedAt = new Date().toISOString();

    if (state.activeSessionId) {
      const active = state.sessions.find((s) => s.id === state.activeSessionId);
      if (active) active.steps += amount;
    } else {
      const nowIso = new Date().toISOString();
      const manual = state.sessions.find(
        (s) => s.date === today && s.source === 'auto' && s.title === 'Manual Entry',
      );
      if (manual) {
        manual.steps += amount;
        manual.endedAt = nowIso;
      } else {
        state.sessions.unshift({
          id: crypto.randomUUID ? crypto.randomUUID() : `manual-${Date.now()}`,
          date: today,
          title: 'Manual Entry',
          startedAt: nowIso,
          endedAt: nowIso,
          steps: amount,
          source: 'auto',
        });
      }
    }

    saveWebState(state);
    return buildWebSnapshot(state);
  }

  async requestTrackingPermissions(): Promise<StrideSnapshot> {
    if (this.isNative) {
      return StrideNative.requestTrackingPermissions();
    }
    return this.getSnapshot();
  }

  async syncHealthConnect(): Promise<StrideSnapshot> {
    if (this.isNative) {
      return StrideNative.syncHealthConnect();
    }
    return this.getSnapshot();
  }

  async setThemeMode(theme: ThemeMode): Promise<void> {
    if (this.isNative) {
      await StrideNative.setThemeMode({ theme });
    }
  }

  async triggerHaptic(kind: HapticKind): Promise<void> {
    if (this.isNative) {
      await StrideNative.triggerHaptic({ kind });
    } else if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(kind === 'goal' ? [18, 40, 24] : 10);
    }
  }

  async subscribeUpdates(cb: (snapshot: StrideSnapshot) => void): Promise<() => void> {
    if (this.isNative) {
      const handle = await StrideNative.addListener('stepUpdate', cb);
      return () => {
        void handle.remove();
      };
    }
    this.webListener = cb;
    return () => {
      this.webListener = null;
      this.stopWebTimer();
    };
  }

  private startWebTimer(): void {
    this.stopWebTimer();
    this.webWalkTimer = window.setInterval(async () => {
      const delta = Math.floor(Math.random() * 4) + 2;
      const snap = await this.addSteps(delta);
      this.webListener?.(snap);
    }, 700);
  }

  private stopWebTimer(): void {
    if (this.webWalkTimer !== null) {
      clearInterval(this.webWalkTimer);
      this.webWalkTimer = null;
    }
  }
}

export const strideBridge = new StrideBridge();
