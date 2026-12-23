const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { BACKUP_VERSION, backupFileName, createBackup, parseBackup } = require('../build-cli/backup.js');
const { createDefaultSchedule, createNoSleepLog, normalizeConfig } = require('../build-cli/model.js');

const root = path.resolve(__dirname, '..');
const sample = () => ({
  schedule: { ...createDefaultSchedule(), sat: { sleepTime: '01:15', wakeTime: '09:45' } },
  sleepLogs: [
    { id: 'log-1', date: '2026-12-15', sleepTime: '00:10', wakeTime: '06:40' },
    createNoSleepLog('2026-12-16', 'log-2'),
  ],
  events: [
    { id: 'event-1', type: 'caffeine', time: '09:00', date: '2026-12-16' },
    { id: 'event-2', type: 'nap', time: '14:00', date: '2026-12-16', durationHours: 25 / 60 },
  ],
});

describe('backup format', () => {
  it('returns exactly the exported data', () => {
    const result = parseBackup(createBackup(sample(), new Date('2026-12-24T08:15:00Z')));
    assert.deepEqual(result, { ok: true, exportedAt: '2026-12-24T08:15:00.000Z', config: sample() });
    assert.equal(parseBackup(`\uFEFF${createBackup(sample())}`).ok, true);
  });

  it('accepts every duration the app can store', () => {
    for (const [type, longest] of [['nap', 240], ['exercise', 360]]) {
      for (let minutes = 1; minutes <= longest; minutes += 1) {
        const event = { id: 'a', type, time: '14:00', date: '2026-12-16', durationHours: minutes / 60 };
        assert.equal(parseBackup(createBackup({ ...sample(), events: [event] })).ok, true, `${type} ${minutes}`);
      }
    }
  });

  it('can import an export of older saved data that repeats an id', () => {
    const event = { id: 'same', type: 'food', time: '12:00', date: '2026-12-16' };
    const config = normalizeConfig({ events: [event, { ...event, time: '18:00' }] });
    const result = parseBackup(createBackup(config));
    assert.equal(result.ok, true);
    assert.deepEqual(result.config.events.map((entry) => entry.time), ['12:00', '18:00']);
    assert.notEqual(result.config.events[0].id, result.config.events[1].id);
  });

  it('rejects a file with anything wrong in it and says where', () => {
    const cases = [
      [(b) => { b.format = 'other'; }, 'not a Circadian backup'],
      [(b) => { b.version = BACKUP_VERSION + 1; }, 'newer version'],
      [(b) => { b.version = '1'; }, 'version number'],
      [(b) => { delete b.exportedAt; }, 'exportedAt'],
      [(b) => { delete b.config; }, 'config must'],
      [(b) => { delete b.config.schedule.wed; }, 'config.schedule.wed'],
      [(b) => { b.config.schedule.mon.wakeTime = '25:00'; }, 'config.schedule.mon.wakeTime'],
      [(b) => { b.config.schedule.mon = { sleepTime: '07:00', wakeTime: '07:00' }; }, 'config.schedule.mon'],
      [(b) => { delete b.config.sleepLogs; }, 'config.sleepLogs'],
      [(b) => { b.config.sleepLogs[0].date = '2026-02-30'; }, 'config.sleepLogs[0].date'],
      [(b) => { b.config.sleepLogs[1].noSleep = 'yes'; }, 'config.sleepLogs[1].noSleep'],
      [(b) => { b.config.sleepLogs[1].id = 'log-1'; }, 'config.sleepLogs[1].id'],
      [(b) => { b.config.events = {}; }, 'config.events'],
      [(b) => { b.config.events[0] = null; }, 'config.events[0]'],
      [(b) => { b.config.events[0].type = 'toString'; }, 'config.events[0].type'],
      [(b) => { delete b.config.events[1].durationHours; }, 'config.events[1].durationHours'],
      [(b) => { b.config.events[1].durationHours = 5; }, 'config.events[1].durationHours'],
      [(b) => { b.config.events[1].id = ''; }, 'config.events[1].id'],
    ];
    for (const [damage, message] of cases) {
      const backup = JSON.parse(createBackup(sample()));
      damage(backup);
      const result = parseBackup(JSON.stringify(backup));
      assert.equal(result.ok, false, message);
      assert.ok(result.error.includes(message), `${result.error} should mention ${message}`);
    }
    for (const text of ['', '{', 'null', '[]', '{}', JSON.stringify(sample())]) {
      assert.equal(parseBackup(text).ok, false, text);
    }
  });

  it('names files by local date and time', () => {
    assert.equal(backupFileName(new Date(2026, 0, 2, 3, 4, 5)), 'circadian-backup-2026-01-02-030405.json');
  });
});

describe('circadian-cli --config with a backup', () => {
  const run = (config) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'circadian-backup-'));
    try {
      const file = path.join(directory, 'config.json');
      fs.writeFileSync(file, config, 'utf8');
      return spawnSync(process.execPath, [
        path.join(root, 'scripts/circadian-cli.cjs'), '--date', '2026-12-16', '--format', 'json', '--config', file,
      ], { encoding: 'utf8' });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  };

  it('gives the same curves as the same data without the backup wrapper', () => {
    const fromBackup = run(createBackup(sample()));
    assert.equal(fromBackup.status, 0, fromBackup.stderr);
    assert.equal(fromBackup.stdout, run(JSON.stringify(sample())).stdout);
    assert.notEqual(fromBackup.stdout, run('{"events":[]}').stdout);
  });

  it('rejects a damaged backup instead of falling back to defaults', () => {
    const backup = JSON.parse(createBackup(sample()));
    backup.config.schedule.mon.wakeTime = 'late';
    const result = run(JSON.stringify(backup));
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes('config.schedule.mon.wakeTime'));
  });
});

describe('app.json images', () => {
  const { expo } = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const splash = expo.plugins.find((plugin) => plugin[0] === 'expo-splash-screen')[1].image;
  const { foregroundImage, monochromeImage } = expo.android.adaptiveIcon;

  it('exist as square 1024 px PNG files, with transparency only where it is allowed', () => {
    for (const [file, colorType] of [[expo.icon, 2], [foregroundImage, 6], [monochromeImage, 6], [splash, 6]]) {
      const png = fs.readFileSync(path.join(root, file));
      assert.equal(png.toString('latin1', 1, 4), 'PNG', file);
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 1024], file);
      assert.equal(png[25], colorType, file);
    }
  });
});
