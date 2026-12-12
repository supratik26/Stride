export type ThemeMode = 'dark' | 'light';
export type TabName = 'today' | 'analytics' | 'records';
export type Horizon = 'today' | '7d' | '30d' | 'all';
export type AnalyticsPeriod = 'weekly' | 'monthly';
export type MonthlyMode = '30d' | '4w';
export type LogFilter = 'all' | 'met' | '15k';
export type SessionSource = 'auto' | 'live';

export interface DailyRecord {
  date: string; // YYYY-MM-DD (local calendar day)
  steps: number;
  goalAtDate: number;
  activeMinutes: number;
  updatedAt: string;
}

export interface MovementSession {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  startedAt: string; // ISO
  endedAt: string | null; // ISO or null when live
  steps: number;
  source: SessionSource;
}

export interface UserSettings {
  dailyGoal: number;
  strideCm: number;
  theme: ThemeMode;
  lifetimeOffsetSteps: number;
  devQuickAdd: boolean;
}

export interface SensorStatus {
  available: boolean;
  permissionGranted: boolean;
  healthConnectAvailable: boolean;
  healthConnectGranted: boolean;
  trackingActive: boolean;
  statusText: string;
}

export interface StrideSnapshot {
  todayDate: string;
  settings: UserSettings;
  records: DailyRecord[];
  sessions: MovementSession[];
  isWalking: boolean;
  activeSessionId: string | null;
  streak: number;
  personalBest: DailyRecord | null;
  sensor: SensorStatus;
}
