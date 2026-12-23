// The versioned JSON file used to export and import the app's data. The CLI's --config reads it too.
import {
  DAY_KEYS,
  EVENT_META,
  MAX_SLEEP_DURATION,
  clockHourToString,
  createNoSleepLog,
  dateUtcValue,
  isEventType,
  makeId,
  parseClockTime,
  sleepDurationFor,
} from './model';
import type { AppConfig, CircadianEvent, DaySchedule, SleepLog, SleepSchedule } from './model';

export const BACKUP_FORMAT = 'circadian-rhythm-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 5_000_000;

export type BackupResult =
  | { ok: true; config: AppConfig; exportedAt: string }
  | { ok: false; error: string };

type JsonObject = Record<string, unknown>;

class BackupError extends Error {}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isBackup = (value: unknown): boolean =>
  isObject(value) && Object.prototype.hasOwnProperty.call(value, 'format');

// Saved data from older versions may repeat an id, which an import rejects, so repeats get a new one.
const withUniqueIds = <T extends { id: string }>(entries: T[]): T[] => {
  const seen = new Set<string>();
  return entries.map((entry) => {
    const id = seen.has(entry.id) ? makeId() : entry.id;
    seen.add(id);
    return { ...entry, id };
  });
};

export const createBackup = (config: AppConfig, now: Date = new Date()): string => `${JSON.stringify({
  format: BACKUP_FORMAT,
  version: BACKUP_VERSION,
  exportedAt: now.toISOString(),
  config: {
    schedule: config.schedule,
    sleepLogs: withUniqueIds(config.sleepLogs),
    events: withUniqueIds(config.events),
  },
}, null, 2)}\n`;

export const backupFileName = (now: Date = new Date()): string => {
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `circadian-backup-${day}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
};

const readObject = (value: unknown, where: string): JsonObject => {
  if (!isObject(value)) throw new BackupError(`${where} must be an object.`);
  return value;
};

const readList = (value: unknown, where: string): JsonObject[] => {
  if (!Array.isArray(value)) throw new BackupError(`${where} must be a list.`);
  const seen = new Set<unknown>();
  return value.map((item: unknown, index) => {
    const entry = readObject(item, `${where}[${index}]`);
    if (typeof entry.id !== 'string' || entry.id === '') throw new BackupError(`${where}[${index}].id must be text.`);
    if (seen.has(entry.id)) throw new BackupError(`${where}[${index}].id is used twice.`);
    seen.add(entry.id);
    return entry;
  });
};

const readTime = (value: unknown, where: string): string => {
  const hour = typeof value === 'string' ? parseClockTime(value) : null;
  if (hour === null) throw new BackupError(`${where} must be a 24-hour time such as 07:00.`);
  return clockHourToString(hour);
};

const readDate = (value: unknown, where: string): string => {
  if (typeof value !== 'string' || dateUtcValue(value) === null) {
    throw new BackupError(`${where} must be a date such as 2026-12-16.`);
  }
  return value;
};

const readSleepTimes = (entry: JsonObject, where: string): DaySchedule => {
  const times = {
    sleepTime: readTime(entry.sleepTime, `${where}.sleepTime`),
    wakeTime: readTime(entry.wakeTime, `${where}.wakeTime`),
  };
  if (sleepDurationFor(times) === null) {
    throw new BackupError(`${where}: the two times must differ and be at most ${MAX_SLEEP_DURATION} hours apart.`);
  }
  return times;
};

const readSchedule = (value: unknown): SleepSchedule => {
  const schedule = readObject(value, 'config.schedule');
  return DAY_KEYS.reduce((result, day) => {
    const where = `config.schedule.${day}`;
    result[day] = readSleepTimes(readObject(schedule[day], where), where);
    return result;
  }, {} as SleepSchedule);
};

const readSleepLogs = (value: unknown): SleepLog[] =>
  readList(value, 'config.sleepLogs').map((entry, index) => {
    const where = `config.sleepLogs[${index}]`;
    const id = entry.id as string;
    const date = readDate(entry.date, `${where}.date`);
    if (entry.noSleep !== undefined && typeof entry.noSleep !== 'boolean') {
      throw new BackupError(`${where}.noSleep must be true or false.`);
    }
    return entry.noSleep ? createNoSleepLog(date, id) : { id, date, ...readSleepTimes(entry, where) };
  });

const readEvents = (value: unknown): CircadianEvent[] =>
  readList(value, 'config.events').map((entry, index) => {
    const where = `config.events[${index}]`;
    if (!isEventType(entry.type)) {
      throw new BackupError(`${where}.type must be one of ${Object.keys(EVENT_META).join(', ')}.`);
    }
    const event: CircadianEvent = {
      id: entry.id as string,
      type: entry.type,
      time: readTime(entry.time, `${where}.time`),
      date: readDate(entry.date, `${where}.date`),
    };
    const meta = EVENT_META[entry.type];
    if (meta.needsDuration) {
      const hours = entry.durationHours;
      const minutes = typeof hours === 'number' ? hours * 60 : Number.NaN;
      // The tolerance covers minutes stored as a fraction of an hour.
      if (!(minutes >= 1 - 1e-6 && minutes <= meta.maxDurationMin + 1e-6)) {
        throw new BackupError(`${where}.durationHours must be from 1 to ${meta.maxDurationMin} minutes, in hours.`);
      }
      event.durationHours = hours as number;
    }
    return event;
  });

// Accepts a backup completely or not at all: nothing is repaired, defaulted or skipped.
export const parseBackup = (text: string): BackupResult => {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  try {
    if (!isObject(value) || value.format !== BACKUP_FORMAT) throw new BackupError('The file is not a Circadian backup.');
    const { version, exportedAt } = value;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw new BackupError('The backup has no valid version number.');
    }
    if (version > BACKUP_VERSION) {
      throw new BackupError(`The backup uses format version ${version}, which needs a newer version of the app.`);
    }
    if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) {
      throw new BackupError('exportedAt must be a date and time.');
    }
    const config = readObject(value.config, 'config');
    return {
      ok: true,
      exportedAt,
      config: {
        schedule: readSchedule(config.schedule),
        sleepLogs: readSleepLogs(config.sleepLogs),
        events: readEvents(config.events),
      },
    };
  } catch (error) {
    if (error instanceof BackupError) return { ok: false, error: error.message };
    throw error;
  }
};
