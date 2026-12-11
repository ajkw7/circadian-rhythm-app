# Circadian

Educational circadian rhythm and sleep-pressure visualizer built with Expo, React Native, TypeScript, and `react-native-svg`. **Educational model only** — model parameters are illustrative rather than clinical thresholds or measured biological values.

## Quick Start

```sh
npm install
npm start             # Expo dev server (also: npm run android | ios | web)
npm run typecheck     # tsc --noEmit
```

The same model can run from the command line and export its 5-minute samples as CSV or JSON:

```sh
npm run cli -- --wake 07:00 --sleep-duration 8 --date 2026-12-16 --time 06:00 --output curve.csv
npm run cli -- --config my_schedule.json --format json --output curve.json
```

The config file uses the app's saved JSON shape (`schedule`, `sleepLogs`, and `events`). This remains an educational model, not a clinical prediction.

## Model and Features

- **48-hour curves**: Plots `alertness`, `sleepPressure`, and `melatonin` at 12 steps/hour across a 48-hour window.
- **Two-process constants**: Uses `TAU_RISE = 18.2`, `TAU_DECAY = 4.2`, `S_RESIDUAL = 20`, `S_SATURATION = 100`, `S_FLOOR = 12`, and `LIGHT_MAX_SUPPRESSION_FRACTION = 0.65`.
- **Schedule & logs**: Supports a per-day weekly sleep schedule (valid sleep duration `3`–`14` h) and dated sleep logs.
- **Events**: Supports five event types (`nap`, `food`, `caffeine`, `exercise`, `light`) that apply temporary modelled offsets to sleep pressure, alertness, or melatonin.
- **Persistence**: Saves configuration locally via `AsyncStorage` under key `circadian-rhythm-config-v4` (migrating legacy `v2`/`v3` keys).

## Layout

- `App.tsx` — root entry wrapper.
- `src/App.tsx` — circadian model, SVG graph (`CircadianGraph`), schedule/log/event editors, and `AsyncStorage` persistence.
- `app.json` — Expo app configuration (`Circadian`, portrait, iOS/Android/Web).
- `package.json` — scripts and dependencies.
