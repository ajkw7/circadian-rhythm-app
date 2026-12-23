# Circadian

Circadian rhythm and sleep-pressure visualizer (Expo, React Native, TypeScript, `react-native-svg`). **Educational model only** — not clinical thresholds or measured values.

Plots 48-hour `alertness`, `sleepPressure`, and `melatonin` curves with weekly schedules, dated sleep logs, and events (`nap`, `food`, `caffeine`, `exercise`, `light`); saves locally via `AsyncStorage` (`src/App.tsx`). Events can be logged for yesterday, today or tomorrow.

## Quick start

```sh
npm install
npm start             # Expo dev server (also: npm run android | ios | web)
npm run assets        # redraw the icon and splash images in assets/
```

## Command line

Export 5-minute model samples from the CLI:

```sh
npm run cli -- --wake 07:00 --sleep-duration 8 --date 2026-12-16 --time 06:00 --output curve.csv
npm run cli -- --config my_schedule.json --format json --output curve.json
npm run cli -- --config circadian-backup-2026-12-24-081500.json --output curve.csv
```

## Backups

**Back up your data** in the app exports the sleep pattern, sleep logs and events to a JSON file in a folder you choose, and imports such a file again. `--config` also accepts these files. An import replaces the current data after you confirm. A file with any invalid entry, or from a newer format version, is rejected and changes nothing.

```json
{
  "format": "circadian-rhythm-backup",
  "version": 1,
  "exportedAt": "2026-12-24T08:15:00.000Z",
  "config": { "schedule": { "mon": { "sleepTime": "23:00", "wakeTime": "07:00" } }, "sleepLogs": [], "events": [] }
}
```

`schedule` needs all seven days (`sun` to `sat`; shortened here). Hand-written `--config` files without `format` are still read leniently: missing or invalid parts fall back to defaults.

## Model assumptions

- Any sleep period up to 14 hours is accepted. A short sleep uses the same curves as a long one; nothing extra is modelled for sleep loss.
- A night can be logged as sleepless (`{ "date": "2026-12-16", "noSleep": true }` in `sleepLogs`, where `date` is the morning after). Sleep pressure then keeps rising. The melatonin signal and the morning alertness pulse stay at the usual weekday times, because the model assumes one missed night does not move the body clock.
- Curves run on elapsed hours in the device's time zone (`TZ` for the CLI), so a night or day with a daylight-saving change is an hour shorter or longer. A skipped clock time counts as an hour later; a repeated one means its first occurrence. The body clock is assumed to follow the new local time at once.

## Testing

```sh
npm test
npm run typecheck     # tsc --noEmit
```

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
