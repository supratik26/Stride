<div align="center">
  <img src="./public/icon.svg" alt="Stride icon" width="76" height="76" />
  <h1>Stride</h1>
  <p>
    Editorial AMOLED step &amp; kilometer distance tracker for Android.<br />
    Built with TypeScript, Vite, Capacitor 9, and native Kotlin foreground sensors + Health Connect.
  </p>
  <p>
    <a href="https://github.com/supratik26/Stride/releases/tag/latest"><strong>Download Latest APK →</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/supratik26/Stride/actions/workflows/build-apk.yml">
      <img src="https://github.com/supratik26/Stride/actions/workflows/build-apk.yml/badge.svg" alt="Build Stride APK Status" align="center" />
    </a>
  </p>
</div>

---

## Overview

**Stride** pairs a high-contrast editorial AMOLED interface (with a warm paper light theme) with a native Android hardware step-counter service so daily steps, distance in kilometers, walk sessions, and streaks stay accurate offline without draining battery.

### Features

- **Today View** — Precision SVG radial step ring with tick marks, daily goal banner, Start/Pause Walk session control, segmented distance horizons (`Today`, `7D`, `30D`, `All`), daily pace estimate, active time, calorie burn, and streak counter.
- **Analytics View** — Interactive weekly (`7D`) and monthly (`30 Days` / `4 Weeks`) SVG bar charts, narrative daily insights, total steps/distance, daily averages, and goal hit rate.
- **Records View** — All-time step record card, `6 × 5` 30-day consistency heatmap, and filterable daily steps log.
- **Calibration & Dual Themes** — True-black AMOLED (`#000000`) default + Warm Paper (`#F7F4EE`) light mode using `Fraunces` / `Instrument Serif`, `Plus Jakarta Sans`, and `JetBrains Mono`; adjustable daily step goals and stride calibration (`cm`).

---

## Native Android Engine

| Component | Responsibility |
| :--- | :--- |
| **`StepCounterService.kt`** | Foreground service reading hardware `TYPE_STEP_COUNTER` with adaptive FIFO sensor batching (`1s` active UI / `10s` background) and throttled walk notifications |
| **`StrideDatabaseHelper.kt`** | Local SQLite persistence (`stride.db`) for daily step records, walk sessions, calibration settings, and Health Connect merges |
| **`HealthConnectHelper.kt`** | 30-day `StepsRecord` aggregate sync with Android Health Connect |
| **`StridePlugin.kt`** | Custom `StrideNative` Capacitor plugin bridging live broadcasts, runtime activity/notification/battery permissions, and haptic goal celebrations |

---

## Repository Structure

```text
├── src/
│   ├── core/        # Capacitor bridge + pure distance/pace/streak math (metrics.ts)
│   ├── styles/      # AMOLED & Warm Paper CSS tokens and font configuration
│   ├── types/       # Shared snapshot, record, and settings TypeScript interfaces
│   └── ui/          # Today, Analytics, Records, Ring, and Calibration views
├── tests/           # Vitest unit tests for distance, pace, windows, and formatting
├── android/         # Capacitor 9 Android project + Kotlin sensor/SQLite/Health Connect services
└── .github/workflows/build-apk.yml  # CI running Vitest, Gradle unit tests, and signed Release APK
```

---

## Build & Test

### Web & Unit Tests

```bash
pnpm install
pnpm test        # Run Vitest unit tests
pnpm build       # Type-check (tsc --noEmit) and build dist/
```

### Android APK (`minSdk 26`, `compileSdk 37`)

```bash
pnpm exec cap sync android
cd android
./gradlew :app:testDebugUnitTest :app:assembleRelease
```

Prebuilt signed release APKs (`Stride.apk`) are published automatically on push to `main` via [**Releases → Stride v1.0.0**](https://github.com/supratik26/Stride/releases/tag/latest).
