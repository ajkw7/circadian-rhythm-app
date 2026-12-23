#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const {
  MAX_SLEEP_DURATION,
  calculateCircadianLevels,
  clockHourToString,
  createDefaultSchedule,
  dateUtcValue,
  elapsedHours,
  localDateString,
  normalizeConfig,
  parseClockTime,
} = require('../build-cli/model.js');
const { isBackup, parseBackup } = require('../build-cli/backup.js');

function usage() {
  return `Usage: npm run cli -- [options]

Calculate the app's illustrative 48-hour curves and write CSV or JSON.

Options:
  --wake HH:MM              Daily wake time (default: 07:00)
  --sleep-duration HOURS    Daily sleep duration, above 0 and up to 14 (default: 8)
  --date YYYY-MM-DD         First day of the curve (default: today)
  --time HH:MM              Start time on that day (default: 00:00)
  --config FILE              Backup exported from the app, or a JSON object with
                             schedule/events/sleepLogs
  --format csv|json          Output format (default: csv)
  --output FILE              Output file (default: stdout)
  --help                     Show this help

Times are local. Set the TZ environment variable to use another time zone.

Example:
  npm run cli -- --wake 07:00 --sleep-duration 8 --date 2026-12-16 --time 06:00 --output curve.csv
`;
}

function parseArgs(argv) {
  const options = {
    wake: '07:00',
    sleepDuration: 8,
    date: localDateString(),
    time: '00:00',
    config: null,
    format: 'csv',
    output: null,
    help: false,
  };
  const names = {
    '--wake': 'wake',
    '--sleep-duration': 'sleepDuration',
    '--date': 'date',
    '--time': 'time',
    '--config': 'config',
    '--format': 'format',
    '--output': 'output',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const option = names[arg];
    if (!option) throw new Error(`Unknown option: ${arg}`);
    if (index + 1 >= argv.length) throw new Error(`Missing value after ${arg}`);
    options[option] = argv[++index];
  }
  if (options.config === '') throw new Error('--config must be a file path');
  if (options.output === '') throw new Error('--output must be a file path');
  if (typeof options.sleepDuration === 'string') {
    options.sleepDuration = options.sleepDuration.trim() === '' ? Number.NaN : Number(options.sleepDuration);
  }
  if (!Number.isFinite(options.sleepDuration) || options.sleepDuration * 60 < 1 || options.sleepDuration > MAX_SLEEP_DURATION) {
    throw new Error('--sleep-duration must be between 1 minute and 14 hours');
  }
  if (!['csv', 'json'].includes(options.format)) throw new Error('--format must be csv or json');
  if (dateUtcValue(options.date) === null) {
    throw new Error('--date must be a valid YYYY-MM-DD date');
  }
  if (parseClockTime(options.wake) === null) throw new Error('--wake must be a valid HH:MM time');
  if (parseClockTime(options.time) === null) throw new Error('--time must be a valid HH:MM time');
  return options;
}

function loadConfig(options) {
  if (!options.config) {
    return {
      schedule: createDefaultSchedule(options.wake, options.sleepDuration),
      events: [],
      sleepLogs: [],
    };
  }
  const configPath = path.resolve(options.config);
  const text = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
  const raw = JSON.parse(text);
  if (isBackup(raw)) {
    const backup = parseBackup(text);
    if (!backup.ok) throw new Error(`Cannot use the backup: ${backup.error}`);
    return backup.config;
  }
  if (raw && !Array.isArray(raw) && Array.isArray(raw.events)) {
    raw.events = raw.events.map((event) => (
      event && typeof event === 'object' && !Array.isArray(event)
        ? {
            ...event,
            date: typeof event.date === 'string' && dateUtcValue(event.date) !== null
              ? event.date
              : options.date,
          }
        : event
    ));
  }
  const config = normalizeConfig(raw);
  if (!config) throw new Error('Config must be a JSON object with a schedule, events, or sleep logs');
  return config;
}

function csvEscape(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function renderCsv(rows) {
  const columns = ['hoursFromStart', 'dayOffset', 'clockTime', 'sleepPressure', 'melatonin', 'alertness', 'isAsleep'];
  return [
    columns.join(','),
    ...rows.map((row) => columns.map((column) => csvEscape(
      column === 'clockTime' ? clockHourToString(row.clockHour) : row[column],
    )).join(',')),
  ].join('\n') + '\n';
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(usage());
      return 0;
    }
    const config = loadConfig(options);
    const startHour = elapsedHours(options.date, parseClockTime(options.time), options.date);
    const [year, month, day] = options.date.split('-').map(Number);
    const startWeekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const { data } = calculateCircadianLevels(
      config.schedule,
      startWeekday,
      config.events,
      config.sleepLogs,
      startHour,
      options.date,
    );
    const output = options.format === 'json'
      ? `${JSON.stringify(data, null, 2)}\n`
      : renderCsv(data);
    if (options.output) fs.writeFileSync(path.resolve(options.output), output, 'utf8');
    else process.stdout.write(output);
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    return 2;
  }
}

process.exitCode = main();
