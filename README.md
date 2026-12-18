# Circadian

Circadian rhythm and sleep-pressure visualizer (Expo, React Native, TypeScript, `react-native-svg`). **Educational model only** — not clinical thresholds or measured values.

```sh
npm install
npm start             # Expo dev server (also: npm run android | ios | web)
npm run typecheck     # tsc --noEmit
```

Export 5-minute model samples from the CLI:

```sh
npm run cli -- --wake 07:00 --sleep-duration 8 --date 2026-12-16 --time 06:00 --output curve.csv
npm run cli -- --config my_schedule.json --format json --output curve.json
```

Plots 48-hour `alertness`, `sleepPressure`, and `melatonin` curves with weekly schedules, dated sleep logs, and events (`nap`, `food`, `caffeine`, `exercise`, `light`); saves locally via `AsyncStorage` (`src/App.tsx`).
