const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  BACKUP_STORAGE_KEY,
  EVENT_DAY_OFFSETS,
  GRAPH_HOURS,
  LEGACY_STORAGE_KEYS,
  STORAGE_KEY,
  TOTAL_STEPS,
  backupStoredConfig,
  buildCoreSleepIntervals,
  calculateCircadianLevels,
  clockHourToString,
  createDefaultSchedule,
  createNoSleepLog,
  dateAtOffset,
  dateOffsetFrom,
  dateUtcValue,
  elapsedHoursToday,
  eventAbsoluteHour,
  keepCompleteRows,
  loadStoredConfig,
  localDateString,
  normalizeConfig,
  parseClockTime,
  sleepDurationFor,
} = require('../build-cli/model.js');

const cliPath = path.resolve(__dirname, '../scripts/circadian-cli.cjs');

// Runs `check` as if the device were in `zone`.
function inTimeZone(zone, check) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try {
    assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, zone);
    check();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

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

  it('computes sleep duration across midnight and enforces the upper bound', () => {
    assert.equal(sleepDurationFor({ sleepTime: '23:00', wakeTime: '07:00' }), 8);
    assert.equal(sleepDurationFor({ sleepTime: '01:00', wakeTime: '07:00' }), 6);
    assert.equal(sleepDurationFor({ sleepTime: '23:00', wakeTime: '01:00' }), 2);
    assert.equal(sleepDurationFor({ sleepTime: '07:00', wakeTime: '07:00' }), null);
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

function memoryStorage(initial, failingReads = []) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: async (key) => {
      if (failingReads.includes(key)) throw new Error('read failed');
      return values.get(key) ?? null;
    },
    setItem: async (key, value) => { values.set(key, value); },
  };
}

describe('stored config', () => {
  const legacy = JSON.stringify({ wakeTime: '06:30', sleepDuration: 9 });

  it('loads the current value without reporting a failure', async () => {
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ wakeTime: '08:00' }), [LEGACY_STORAGE_KEYS[0]]: legacy });
    const { config, failed } = await loadStoredConfig(storage);
    assert.equal(failed, false);
    assert.equal(config.schedule.mon.wakeTime, '08:00');
    assert.deepEqual(await loadStoredConfig(memoryStorage({})), { config: null, failed: false });
  });

  it('falls back to legacy keys and reports a corrupt, unusable or unreadable current value', async () => {
    for (const raw of ['{"schedule":', '[]']) {
      const { config, failed } = await loadStoredConfig(memoryStorage({ [STORAGE_KEY]: raw, [LEGACY_STORAGE_KEYS[0]]: legacy }));
      assert.equal(failed, true);
      assert.equal(config.schedule.mon.wakeTime, '06:30');
    }
    const unreadable = memoryStorage({ [STORAGE_KEY]: '{}' }, [STORAGE_KEY]);
    assert.deepEqual(await loadStoredConfig(unreadable), { config: null, failed: true });
  });

  it('copies the raw value aside, and rejects when it cannot be read', async () => {
    const storage = memoryStorage({ [STORAGE_KEY]: '{"schedule":' });
    await backupStoredConfig(storage);
    assert.equal(storage.values.get(BACKUP_STORAGE_KEY), '{"schedule":');
    assert.equal(storage.values.get(STORAGE_KEY), '{"schedule":');
    await assert.rejects(backupStoredConfig(memoryStorage({}, [STORAGE_KEY])));
  });

  it('keeps the last complete schedule row while a time is half typed', () => {
    const saved = createDefaultSchedule('06:00', 7);
    for (const sleepTime of ['', '2', '22', '2:23']) {
      const kept = keepCompleteRows({ ...saved, mon: { sleepTime, wakeTime: '06:00' } }, saved);
      assert.deepEqual(kept, saved);
    }
    const edited = { ...saved, mon: { sleepTime: '22:30', wakeTime: '06:00' } };
    assert.deepEqual(keepCompleteRows(edited, saved), edited);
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

describe('events logged for yesterday', () => {
  it('offers yesterday and carries the previous evening into the current curve', () => {
    assert.deepEqual([...EVENT_DAY_OFFSETS], [-1, 0, 1]);
    const baseDate = '2026-12-18';
    const schedule = createDefaultSchedule('07:00', 8);
    // 00:30, with coffee at 22:00 and a nap at 19:00 the evening before.
    const levels = (events) => calculateCircadianLevels(schedule, 5, events, [], 0.5, baseDate).data[0];
    const plain = levels([]);
    const date = dateAtOffset(baseDate, -1);
    assert.ok(levels([{ id: '1', type: 'caffeine', time: '22:00', date }]).alertness > plain.alertness);
    assert.ok(levels([{ id: '2', type: 'nap', time: '19:00', date, durationHours: 1 }]).sleepPressure < plain.sleepPressure);
  });
});

describe('short and sleepless nights', () => {
  const baseDate = '2026-12-18';
  const schedule = createDefaultSchedule('07:00', 8);
  const shortLog = { id: 's', date: baseDate, sleepTime: '05:00', wakeTime: '07:00' };
  const levelsAt = (hour, sleepLogs) =>
    calculateCircadianLevels(schedule, 5, [], sleepLogs, 0, baseDate).data[hour * 12];

  it('keeps short and sleepless logs through a save and reload, and drops equal times', () => {
    const logs = [shortLog, createNoSleepLog('2026-12-17', 'n'), { ...shortLog, id: 'x', wakeTime: '05:00' }];
    const config = normalizeConfig(JSON.parse(JSON.stringify({ schedule, sleepLogs: logs })));
    assert.deepEqual(config.sleepLogs, logs.slice(0, 2));
    const shortRow = { sleepTime: '04:30', wakeTime: '06:30' };
    assert.deepEqual(normalizeConfig({ schedule: { ...schedule, mon: shortRow } }).schedule.mon, shortRow);
  });

  it('models the logged night instead of a normal one', () => {
    const night = (logs) => buildCoreSleepIntervals(schedule, 5, logs, 0, 0, baseDate);
    assert.deepEqual(night([shortLog]), [{ start: 5, end: 7 }]);
    assert.deepEqual(night([createNoSleepLog(baseDate)]), []);

    const [normal, short, none] = [[], [shortLog], [createNoSleepLog(baseDate)]].map((logs) => levelsAt(8, logs));
    assert.ok(normal.sleepPressure < short.sleepPressure && short.sleepPressure < none.sleepPressure);
    assert.ok(none.alertness < normal.alertness);
  });

  it('keeps the usual body-clock signals after a sleepless night', () => {
    const none = levelsAt(3, [createNoSleepLog(baseDate)]);
    assert.equal(none.isAsleep, false);
    assert.equal(none.melatonin, levelsAt(3, []).melatonin);
  });
});

describe('daylight-saving changes', () => {
  const schedule = createDefaultSchedule('07:00', 8);
  const dayAndNight = (baseDate) => {
    const weekday = new Date(dateUtcValue(baseDate)).getUTCDay();
    const [night] = buildCoreSleepIntervals(schedule, weekday, [], 0, 0, baseDate);
    const { data } = calculateCircadianLevels(schedule, weekday, [], [], 0, baseDate);
    return { night: night.end - night.start, data };
  };
  const coffee = (date) => ({ id: 'c', type: 'caffeine', time: '12:00', date });

  for (const [zone, spring, autumn] of [
    ['Europe/London', '2026-03-29', '2026-10-25'],
    ['America/New_York', '2026-03-08', '2026-11-01'],
  ]) {
    it(`handles both changes in ${zone}`, () => inTimeZone(zone, () => {
      const short = dayAndNight(spring);
      assert.equal(short.night, 7);
      assert.equal(eventAbsoluteHour(coffee(spring), 0, spring), 11);
      assert.equal(eventAbsoluteHour(coffee(dateAtOffset(spring, 1)), 0, spring), 35);
      assert.equal(short.data[6 * 12].clockHour, 7);
      assert.equal(short.data[6 * 12].isAsleep, false);
      assert.deepEqual([short.data[23 * 12].dayOffset, short.data[23 * 12].clockHour], [1, 0]);

      const long = dayAndNight(autumn);
      assert.equal(long.night, 9);
      assert.equal(eventAbsoluteHour(coffee(autumn), 0, autumn), 13);
      assert.equal(eventAbsoluteHour(coffee(dateAtOffset(autumn, -1)), 0, autumn), -12);
      assert.equal(long.data[8 * 12].clockHour, 7);
      assert.equal(long.data[8 * 12 - 1].isAsleep, true);
      assert.deepEqual([long.data[24 * 12].dayOffset, long.data[24 * 12].clockHour], [0, 23]);
    }));
  }

  it('tells the two passes through a repeated hour apart, and never ends a sleep before it starts', () =>
    inTimeZone('Europe/London', () => {
      assert.equal(elapsedHoursToday(new Date('2026-10-25T00:30:00Z')), 1.5);
      assert.equal(elapsedHoursToday(new Date('2026-10-25T01:30:00Z')), 2.5);
      const log = { id: 's', date: '2026-03-29', sleepTime: '01:45', wakeTime: '02:15' };
      const [interval] = buildCoreSleepIntervals(schedule, 0, [log], 0, 0, '2026-03-29');
      assert.ok(interval.start <= interval.end);
    }));

  it('leaves days without a change at 24 hours', () => inTimeZone('Europe/London', () => {
    const { night, data } = dayAndNight('2026-06-15');
    assert.equal(night, 8);
    assert.deepEqual([data[24 * 12].dayOffset, data[24 * 12].clockHour], [1, 0]);
  }));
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
    runCliExpectError(['--sleep-duration', '0']);
    runCliExpectError(['--sleep-duration', '15']);
    assert.ok(runCli(['--sleep-duration', '2']).startsWith('hoursFromStart'));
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
