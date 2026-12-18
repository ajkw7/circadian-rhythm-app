const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  GRAPH_HOURS,
  TOTAL_STEPS,
  calculateCircadianLevels,
  clockHourToString,
  createDefaultSchedule,
  dateAtOffset,
  dateOffsetFrom,
  dateUtcValue,
  eventAbsoluteHour,
  localDateString,
  normalizeConfig,
  parseClockTime,
  sleepDurationFor,
} = require('../build-cli/model.js');

const cliPath = path.resolve(__dirname, '../scripts/circadian-cli.cjs');

function runCli(args) {
  return execFileSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runCliExpectError(args) {
  assert.throws(
    () => runCli(args),
    (err) => {
      assert.equal(err.status, 2);
      return true;
    },
  );
}

describe('time and date helpers', () => {
  it('parses and formats 24-hour clock times including midnight wrap', () => {
    assert.equal(parseClockTime('00:00'), 0);
    assert.equal(parseClockTime('23:59'), 23 + 59 / 60);
    assert.equal(parseClockTime('24:00'), null);
    assert.equal(parseClockTime('12:60'), null);
    assert.equal(parseClockTime('bad'), null);

    assert.equal(clockHourToString(0), '00:00');
    assert.equal(clockHourToString(-1), '23:00');
    assert.equal(clockHourToString(25.5), '01:30');
    assert.equal(clockHourToString(23.999), '00:00');
  });

  it('validates calendar dates and handles leap-year offsets', () => {
    assert.equal(dateUtcValue('2026-02-29'), null);
    assert.equal(dateUtcValue('2024-02-29') !== null, true);
    assert.equal(dateUtcValue('2026-99-99'), null);
    assert.equal(dateAtOffset('2024-02-28', 2), '2024-03-01');
    assert.equal(dateOffsetFrom('2024-03-01', '2024-02-28'), 2);
    assert.equal(localDateString(1, new Date(2026, 2, 7, 23, 30)), '2026-03-08');
  });

  it('computes sleep duration across midnight and enforces 3-14h bounds', () => {
    assert.equal(sleepDurationFor({ sleepTime: '23:00', wakeTime: '07:00' }), 8);
    assert.equal(sleepDurationFor({ sleepTime: '01:00', wakeTime: '07:00' }), 6);
    assert.equal(sleepDurationFor({ sleepTime: '23:00', wakeTime: '01:00' }), null);
    assert.equal(sleepDurationFor({ sleepTime: '20:00', wakeTime: '11:00' }), null);
  });
});

describe('normalizeConfig', () => {
  it('rejects non-objects, arrays, and objects without config keys', () => {
    assert.equal(normalizeConfig(null), null);
    assert.equal(normalizeConfig('str'), null);
    assert.equal(normalizeConfig([]), null);
    assert.equal(normalizeConfig([1, 2, 3]), null);
    assert.equal(normalizeConfig({}), null);
    assert.equal(normalizeConfig({ unrelated: true }), null);
  });

  it('accepts legacy wakeTime with numeric or string sleepDuration', () => {
    const numConfig = normalizeConfig({ wakeTime: '08:00', sleepDuration: 7 });
    assert.ok(numConfig);
    assert.equal(numConfig.schedule.mon.wakeTime, '08:00');
    assert.equal(numConfig.schedule.mon.sleepTime, '01:00');

    const strConfig = normalizeConfig({ wakeTime: '06:30', sleepDuration: '9' });
    assert.ok(strConfig);
    assert.equal(strConfig.schedule.mon.wakeTime, '06:30');
    assert.equal(strConfig.schedule.mon.sleepTime, '21:30');
  });
});

describe('calculateCircadianLevels', () => {
  it('produces 48 hours of bounded, finite data and respects baseDate', () => {
    const schedule = createDefaultSchedule('07:00', 8);
    const baseDate = '2026-12-18';
    const events = [
      { id: '1', type: 'caffeine', time: '10:00', date: baseDate },
      { id: '2', type: 'light', time: '22:30', date: baseDate },
      { id: '3', type: 'nap', time: '14:00', date: baseDate, durationHours: 0.5 },
    ];
    const { data, sleepIntervals } = calculateCircadianLevels(schedule, 5, events, [], 0, baseDate);
    assert.equal(data.length, TOTAL_STEPS + 1);
    assert.equal(data[0].hoursFromStart, 0);
    assert.equal(data[data.length - 1].hoursFromStart, GRAPH_HOURS);
    assert.ok(sleepIntervals.length > 0);
    for (const row of data) {
      assert.ok(Number.isFinite(row.sleepPressure) && row.sleepPressure >= 0 && row.sleepPressure <= 100);
      assert.ok(Number.isFinite(row.melatonin) && row.melatonin >= 0 && row.melatonin <= 100);
      assert.ok(Number.isFinite(row.alertness) && row.alertness >= 0 && row.alertness <= 100);
    }
    assert.equal(eventAbsoluteHour(events[0], 0, baseDate), 10);
  });
});

describe('circadian-cli', () => {
  it('outputs valid JSON and CSV for a given date and time', () => {
    const jsonOut = runCli(['--date', '2026-12-16', '--time', '06:00', '--format', 'json']);
    const parsed = JSON.parse(jsonOut);
    assert.equal(parsed.length, TOTAL_STEPS + 1);
    assert.equal(parsed[0].clockHour, 6);

    const csvOut = runCli(['--date', '2026-12-16', '--format', 'csv']);
    const lines = csvOut.trim().split('\n');
    assert.equal(lines.length, TOTAL_STEPS + 2);
    assert.equal(lines[0], 'hoursFromStart,dayOffset,clockTime,sleepPressure,melatonin,alertness,isAsleep');
  });

  it('reports clean validation errors for invalid dates and empty file flags', () => {
    assert.throws(
      () => runCli(['--date', '2026-99-99']),
      (err) => err.status === 2 && err.stderr.includes('--date must be a valid YYYY-MM-DD date'),
    );
    runCliExpectError(['--config', '']);
    runCliExpectError(['--output', '']);
  });

  it('rejects array or unrelated JSON configs and defaults missing/invalid event dates to --date', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'circadian-test-'));
    try {
      const arrayCfg = path.join(tmpDir, 'array.json');
      fs.writeFileSync(arrayCfg, '[]', 'utf8');
      runCliExpectError(['--config', arrayCfg]);

      const emptyObjCfg = path.join(tmpDir, 'empty.json');
      fs.writeFileSync(emptyObjCfg, '{"foo": 1}', 'utf8');
      runCliExpectError(['--config', emptyObjCfg]);

      const eventCfg = path.join(tmpDir, 'events.json');
      fs.writeFileSync(
        eventCfg,
        JSON.stringify({
          events: [
            { type: 'caffeine', time: '09:00' },
            { type: 'caffeine', time: '10:00', date: '' },
          ],
        }),
        'utf8',
      );
      const baseline = JSON.parse(runCli(['--date', '2026-06-15', '--format', 'json']));
      const withEvents = JSON.parse(runCli(['--date', '2026-06-15', '--config', eventCfg, '--format', 'json']));
      // At 11:00 (step 132), both caffeine events on 2026-06-15 should lift alertness vs baseline.
      assert.ok(withEvents[132].alertness > baseline[132].alertness);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
