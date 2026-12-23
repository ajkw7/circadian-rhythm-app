// Pure circadian model and shared schedule/event helpers.
export const DEFAULT_WAKE_TIME = '07:00';
export const DEFAULT_SLEEP_DURATION = 8;
export const STORAGE_KEY = 'circadian-rhythm-config-v4';
export const LEGACY_STORAGE_KEYS = ['circadian-rhythm-config-v3', 'circadian-rhythm-config-v2'];
export const BACKUP_STORAGE_KEY = `${STORAGE_KEY}-backup`;
export const STEPS_PER_HOUR = 12;
export const HOURS_PER_DAY = 24;
export const GRAPH_HOURS = 48;
export const TOTAL_STEPS = GRAPH_HOURS * STEPS_PER_HOUR;

// These are educational model parameters, not clinical thresholds or measured biological values.
export const TAU_RISE = 18.2;
export const TAU_DECAY = 4.2;
export const S_RESIDUAL = 20;
export const S_SATURATION = 100;
export const S_FLOOR = 12;
export const LIGHT_MAX_SUPPRESSION_FRACTION = 0.65;

export const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export const SCHEDULE_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayKey = typeof DAY_KEYS[number];
export type DaySchedule = { sleepTime: string; wakeTime: string };
export type SleepSchedule = Record<DayKey, DaySchedule>;

// The row named for a day describes the sleep before that day and the wake time on that day.
export const DAY_LABELS: Record<DayKey, string> = {
  sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday',
  thu: 'Thursday', fri: 'Friday', sat: 'Saturday',
};

// These are deliberately presented as educational model parameters rather than clinical thresholds.

// Days an event can be logged for, relative to today. Yesterday matters after midnight.
export const EVENT_DAY_OFFSETS = [-1, 0, 1] as const;
export type EventDayOffset = typeof EVENT_DAY_OFFSETS[number];
export const MAX_SLEEP_DURATION = 14;

export type EventType = 'nap' | 'food' | 'caffeine' | 'exercise' | 'light';
export type EventMeta = {
  label: string;
  short: string;
  color: string;
  description: string;
  needsDuration: boolean;
  defaultDurationMin: number;
  maxDurationMin: number;
};
export type CircadianEvent = {
  id: string;
  type: EventType;
  time: string;
  date: string;
  durationHours?: number;
};
// `noSleep` marks the night before `date` as sleepless; its times are empty.
export type SleepLog = { id: string; date: string; sleepTime: string; wakeTime: string; noSleep?: true };
export type Interval = { start: number; end: number };
export type SeriesKey = 'alertness' | 'sleepPressure' | 'melatonin';
export type CircadianDatum = {
  hoursFromStart: number;
  clockHour: number;
  dayOffset: number;
  sleepPressure: number;
  melatonin: number;
  alertness: number;
  isAsleep: boolean;
};
export type AppConfig = {
  schedule: SleepSchedule;
  sleepLogs: SleepLog[];
  events: CircadianEvent[];
};

export const COLORS = {
  ink: '#17223B',
  subtle: '#A0A8B8',
  violet: '#8B7CF6',
  rose: '#F0788B',
  teal: '#36AFA2',
  gold: '#D8A84D',
  danger: '#C94A5B',
  success: '#23866F',
};

export const EVENT_META: Record<EventType, EventMeta> = {
  nap: {
    label: 'Nap', short: 'N', color: '#8B7CF6', description: 'A nap lowers the modelled sleep-pressure curve for the remaining day.',
    needsDuration: true, defaultDurationMin: 25, maxDurationMin: 240,
  },
  food: {
    label: 'Meal', short: 'M', color: '#D79A55', description: 'Adds a small, short-lived post-meal dip to the illustrative alertness estimate.',
    needsDuration: false, defaultDurationMin: 0, maxDurationMin: 0,
  },
  caffeine: {
    label: 'Caffeine', short: 'C', color: '#98704D', description: 'Adds a temporary alertness lift using a generic serving assumption; dose is not captured.',
    needsDuration: false, defaultDurationMin: 0, maxDurationMin: 0,
  },
  exercise: {
    label: 'Exercise', short: 'E', color: '#319B76', description: 'Adds a short-lived alertness lift; workout intensity is not captured.',
    needsDuration: true, defaultDurationMin: 45, maxDurationMin: 360,
  },
  light: {
    label: 'Bright light', short: 'L', color: '#C79A36', description: 'Temporarily lowers the modelled melatonin signal; brightness and spectrum are not measured.',
    needsDuration: false, defaultDurationMin: 0, maxDurationMin: 0,
  },
};

export const SERIES_META: Record<SeriesKey, { label: string; color: string }> = {
  alertness: { label: 'Estimated alertness', color: COLORS.teal },
  sleepPressure: { label: 'Sleep pressure', color: COLORS.rose },
  melatonin: { label: 'Melatonin signal', color: COLORS.gold },
};
export const ALL_SERIES: SeriesKey[] = ['alertness', 'sleepPressure', 'melatonin'];

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const formatTimeInput = (value: string): string => {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (!digits) return '';
  if (digits.length <= 2) return digits;
  return digits.length === 3
    ? `${digits.slice(0, 1)}:${digits.slice(1)}`
    : `${digits.slice(0, 2)}:${digits.slice(2)}`;
};

export const parseClockTime = (value: string): number | null => {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour + minute / 60;
};

export const clockHourToString = (hour: number): string => {
  const minutes = Math.round((((hour % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};

// Local calendar date of `now` (shifted by whole days), formatted YYYY-MM-DD.
export const localDateString = (offsetDays = 0, now: Date = new Date()): string => {
  const date = new Date(now.getTime());
  date.setHours(12, 0, 0, 0); // noon avoids DST edge cases when shifting days
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const dateUtcValue = (value: string): number | null => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const stamp = Date.UTC(year, month - 1, day);
  const check = new Date(stamp);
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day ? stamp : null;
};

export const dateOffsetFromToday = (date: string): number => {
  const stamp = dateUtcValue(date);
  const today = dateUtcValue(localDateString());
  return stamp === null || today === null ? 0 : Math.round((stamp - today) / 86400000);
};

export const dateAtOffset = (baseDate: string, offsetDays: number): string => {
  const stamp = dateUtcValue(baseDate);
  if (stamp === null) return localDateString(offsetDays);
  const shifted = new Date(stamp + offsetDays * 86400000);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
};

export const dateOffsetFrom = (date: string, baseDate: string): number => {
  const stamp = dateUtcValue(date);
  const baseStamp = dateUtcValue(baseDate);
  return stamp === null || baseStamp === null ? 0 : Math.round((stamp - baseStamp) / 86400000);
};

// The instant a local wall clock shows `clockHour` on `date`. A time skipped by a daylight-saving change
// moves forward by the skipped hour; a repeated time means its first occurrence.
const localInstant = (date: string, clockHour: number): number => {
  const [year, month, day] = date.split('-').map(Number);
  const minutes = Math.round(clockHour * 60);
  return new Date(year, month - 1, day, Math.floor(minutes / 60), minutes % 60).getTime();
};

// Hours that really pass between the start of `baseDate` and a local clock time on `date`. Days with a
// daylight-saving change are 23 or 25 hours long. The model runs on these hours, not on clock hours.
export const elapsedHours = (date: string, clockHour: number, baseDate: string): number => {
  const valid = dateUtcValue(date) !== null && dateUtcValue(baseDate) !== null;
  return valid ? (localInstant(date, clockHour) - localInstant(baseDate, 0)) / 3600000 : clockHour;
};

// Hours since the start of the local day, to the minute. Unlike the clock time, this tells the two
// passes through a repeated hour apart.
export const elapsedHoursToday = (now: Date): number =>
  Math.floor((now.getTime() - localInstant(localDateString(0, now), 0)) / 60000) / 60;

// `startHour` here and below is counted in elapsed hours since the start of `baseDate`.
export const eventAbsoluteHour = (event: CircadianEvent, startHour = 0, baseDate = localDateString()): number =>
  elapsedHours(event.date, parseClockTime(event.time) ?? 0, baseDate) - startHour;

export const formatEventDay = (date: string, baseDate = localDateString()): string => {
  const offset = dateOffsetFrom(date, baseDate);
  if (offset === -1) return 'Yesterday';
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  return date;
};

export const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
export const isEventType = (value: unknown): value is EventType =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(EVENT_META, value);

export const createDefaultSchedule = (wakeTime = DEFAULT_WAKE_TIME, sleepDuration = DEFAULT_SLEEP_DURATION): SleepSchedule => {
  const wake = parseClockTime(wakeTime) ?? 7;
  const bed = clockHourToString(wake - sleepDuration);
  return DAY_KEYS.reduce((result, day) => {
    result[day] = { sleepTime: bed, wakeTime: clockHourToString(wake) };
    return result;
  }, {} as SleepSchedule);
};

export const sleepDurationFor = (entry: DaySchedule): number | null => {
  const bedtime = parseClockTime(entry.sleepTime);
  const wake = parseClockTime(entry.wakeTime);
  if (bedtime === null || wake === null) return null;
  const duration = ((wake - bedtime) % 24 + 24) % 24;
  // Equal times could mean no sleep or a full day, so they are not accepted; see SleepLog.noSleep.
  return duration > 0 && duration <= MAX_SLEEP_DURATION ? duration : null;
};

export const sanitizeSchedule = (value: unknown, legacyWake?: string, legacyDuration?: number): SleepSchedule => {
  const fallback = createDefaultSchedule(legacyWake ?? DEFAULT_WAKE_TIME, legacyDuration ?? DEFAULT_SLEEP_DURATION);
  if (!value || typeof value !== 'object') return fallback;
  const candidate = value as Partial<SleepSchedule>;
  const result = {} as SleepSchedule;
  DAY_KEYS.forEach((day) => {
    const row = candidate[day];
    const sleepTime = row && typeof row.sleepTime === 'string' && parseClockTime(row.sleepTime) !== null
      ? clockHourToString(parseClockTime(row.sleepTime) ?? 23)
      : fallback[day].sleepTime;
    const wakeTime = row && typeof row.wakeTime === 'string' && parseClockTime(row.wakeTime) !== null
      ? clockHourToString(parseClockTime(row.wakeTime) ?? 7)
      : fallback[day].wakeTime;
    const entry = { sleepTime, wakeTime };
    result[day] = sleepDurationFor(entry) !== null ? entry : fallback[day];
  });
  return result;
};

export const sanitizeEvents = (value: unknown): CircadianEvent[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): CircadianEvent[] => {
    if (!entry || typeof entry !== 'object') return [];
    const candidate = entry as Partial<CircadianEvent>;
    if (!isEventType(candidate.type) || typeof candidate.time !== 'string' || parseClockTime(candidate.time) === null) return [];
    const meta = EVENT_META[candidate.type];
    let durationHours: number | undefined;
    if (meta.needsDuration) {
      const supplied = typeof candidate.durationHours === 'number' && Number.isFinite(candidate.durationHours)
        ? candidate.durationHours * 60
        : meta.defaultDurationMin;
      durationHours = clamp(supplied, 1, meta.maxDurationMin) / 60;
    }
    const date = typeof candidate.date === 'string' && dateUtcValue(candidate.date) !== null
      ? candidate.date
      : localDateString();
    return [{
      id: typeof candidate.id === 'string' && candidate.id.length > 0 ? candidate.id : makeId(),
      type: candidate.type,
      time: clockHourToString(parseClockTime(candidate.time) ?? 0),
      date,
      durationHours,
    }];
  });
};

export const createNoSleepLog = (date: string, id = makeId()): SleepLog =>
  ({ id, date, sleepTime: '', wakeTime: '', noSleep: true });

export const sanitizeSleepLogs = (value: unknown): SleepLog[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): SleepLog[] => {
    if (!entry || typeof entry !== 'object') return [];
    const candidate = entry as Partial<SleepLog>;
    if (typeof candidate.date !== 'string' || dateUtcValue(candidate.date) === null) return [];
    if (candidate.noSleep === true) {
      return [createNoSleepLog(candidate.date, typeof candidate.id === 'string' && candidate.id ? candidate.id : makeId())];
    }
    if (typeof candidate.sleepTime !== 'string' || typeof candidate.wakeTime !== 'string') return [];
    const parsedSleep = parseClockTime(candidate.sleepTime);
    const parsedWake = parseClockTime(candidate.wakeTime);
    if (parsedSleep === null || parsedWake === null) return [];
    const record = {
      id: typeof candidate.id === 'string' && candidate.id ? candidate.id : makeId(),
      date: candidate.date,
      sleepTime: clockHourToString(parsedSleep),
      wakeTime: clockHourToString(parsedWake),
    };
    return sleepDurationFor({ sleepTime: record.sleepTime, wakeTime: record.wakeTime }) !== null ? [record] : [];
  });
};

export const normalizeConfig = (value: unknown): AppConfig | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<AppConfig> & { wakeTime?: unknown; sleepDuration?: unknown };
  const hasKnownKey = ['schedule', 'sleepLogs', 'events', 'wakeTime', 'sleepDuration'].some((key) =>
    Object.prototype.hasOwnProperty.call(candidate, key),
  );
  if (!hasKnownKey) return null;
  const legacyWake = typeof candidate.wakeTime === 'string' && parseClockTime(candidate.wakeTime) !== null
    ? candidate.wakeTime
    : DEFAULT_WAKE_TIME;
  const rawDuration = typeof candidate.sleepDuration === 'number'
    ? candidate.sleepDuration
    : typeof candidate.sleepDuration === 'string' && candidate.sleepDuration.trim() !== ''
      ? Number(candidate.sleepDuration)
      : DEFAULT_SLEEP_DURATION;
  const legacyDuration = Number.isFinite(rawDuration) && rawDuration * 60 >= 1 && rawDuration <= MAX_SLEEP_DURATION ? rawDuration : DEFAULT_SLEEP_DURATION;
  return {
    schedule: sanitizeSchedule(candidate.schedule, legacyWake, legacyDuration),
    sleepLogs: sanitizeSleepLogs(candidate.sleepLogs),
    events: sanitizeEvents(candidate.events),
  };
};

export type ConfigStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

// Loads the newest readable config. `failed` means at least one stored value could not be read,
// so the caller must not save over it without the user's involvement.
export const loadStoredConfig = async (
  storage: ConfigStorage,
): Promise<{ config: AppConfig | null; failed: boolean }> => {
  let failed = false;
  for (const key of [STORAGE_KEY, ...LEGACY_STORAGE_KEYS]) {
    try {
      const raw = await storage.getItem(key);
      if (!raw) continue;
      const config = normalizeConfig(JSON.parse(raw));
      if (config) return { config, failed };
      failed = true;
    } catch {
      failed = true;
    }
  }
  return { config: null, failed };
};

// Copies the raw stored value aside. Rejects if that is impossible, so callers can avoid overwriting it.
export const backupStoredConfig = async (storage: ConfigStorage): Promise<void> => {
  const raw = await storage.getItem(STORAGE_KEY);
  if (raw) await storage.setItem(BACKUP_STORAGE_KEY, raw);
};

// A row is complete once both times are full HH:MM values. While typing or deleting, "22:30" passes
// through "2:23", which parses but is not what the user meant.
export const isCompleteRow = (row: DaySchedule | undefined): row is DaySchedule =>
  row !== undefined && row.sleepTime.length === 5 && row.wakeTime.length === 5 && sleepDurationFor(row) !== null;

export const keepCompleteRows = (schedule: SleepSchedule, lastComplete: SleepSchedule): SleepSchedule =>
  DAY_KEYS.reduce((result, day) => {
    result[day] = isCompleteRow(schedule[day]) ? schedule[day] : lastComplete[day];
    return result;
  }, {} as SleepSchedule);

type Night = Interval & { slept: boolean };

// A night logged as sleepless keeps the usual weekday times, which still set the body-clock signals.
const buildNights = (
  schedule: SleepSchedule,
  startWeekday: number,
  sleepLogs: SleepLog[],
  firstWakeDay: number,
  lastWakeDay: number,
  baseDate: string,
): Night[] => {
  const nights: Night[] = [];
  for (let wakeDay = firstWakeDay; wakeDay <= lastWakeDay; wakeDay += 1) {
    const weekday = ((startWeekday + wakeDay) % 7 + 7) % 7;
    const date = dateAtOffset(baseDate, wakeDay);
    const loggedSleep = sleepLogs.find((entry) => entry.date === date);
    const slept = !loggedSleep?.noSleep;
    const row = loggedSleep && slept ? loggedSleep : schedule[DAY_KEYS[weekday]];
    const duration = sleepDurationFor(row) ?? DEFAULT_SLEEP_DURATION;
    const wakeHour = parseClockTime(row.wakeTime) ?? 7;
    const end = elapsedHours(date, wakeHour, baseDate);
    const bedHour = wakeHour - duration;
    const start = bedHour < 0
      ? elapsedHours(dateAtOffset(date, -1), bedHour + 24, baseDate)
      : elapsedHours(date, bedHour, baseDate);
    // A short sleep around a skipped hour can otherwise start after it ends.
    nights.push({ start: Math.min(start, end), end, slept });
  }
  return nights;
};

export const buildCoreSleepIntervals = (
  schedule: SleepSchedule,
  startWeekday: number,
  sleepLogs: SleepLog[] = [],
  firstWakeDay = -8,
  lastWakeDay = 3,
  baseDate = localDateString(),
): Interval[] =>
  buildNights(schedule, startWeekday, sleepLogs, firstWakeDay, lastWakeDay, baseDate)
    .filter((night) => night.slept)
    .map(({ start, end }) => ({ start, end }));

export const localPulse = (time: number, peakAt: number, sigmaBefore: number, sigmaAfter: number): number => {
  const delta = time - peakAt;
  const sigma = delta < 0 ? sigmaBefore : sigmaAfter;
  return Math.exp(-(delta * delta) / (2 * sigma * sigma));
};

export const calculateCircadianLevels = (
  schedule: SleepSchedule,
  startWeekday: number,
  events: CircadianEvent[],
  sleepLogs: SleepLog[],
  startHour: number,
  baseDate = localDateString(),
): { data: CircadianDatum[]; sleepIntervals: Interval[] } => {
  const nights = buildNights(schedule, startWeekday, sleepLogs, -8, 3, baseDate)
    .map((night) => ({ ...night, start: night.start - startHour, end: night.end - startHour }));
  const coreSleep = nights.filter((night) => night.slept).map(({ start, end }): Interval => ({ start, end }));
  const timedEvents = events.map((event) => ({ event, at: eventAbsoluteHour(event, startHour, baseDate) }));
  const napIntervals = timedEvents.flatMap(({ event, at }): Interval[] => {
    if (event.type !== 'nap') return [];
    return [{ start: at, end: at + (event.durationHours ?? 0.4) }];
  });
  const sleepIntervals = [...coreSleep, ...napIntervals];
  // Wake times follow the nights so logged sleep shifts the cortisol pulse too.
  const wakeTimes = nights.map((night) => night.end);
  const lightEvents = timedEvents.filter(({ event }) => event.type === 'light').map(({ at }) => at);
  const baseInstant = localInstant(dateUtcValue(baseDate) === null ? localDateString() : baseDate, 0);

  // Settle the homeostatic pressure state over the preceding week, then retain the next 48 hours.
  let pressure = S_RESIDUAL;
  const dt = 1 / STEPS_PER_HOUR;
  const outputPressure: number[] = [];
  const firstStep = -7 * 24 * STEPS_PER_HOUR;
  for (let step = firstStep; step <= TOTAL_STEPS; step += 1) {
    const time = step / STEPS_PER_HOUR;
    const asleep = sleepIntervals.some((interval) => time >= interval.start && time < interval.end);
    const target = asleep ? S_FLOOR : S_SATURATION;
    const tau = asleep ? TAU_DECAY : TAU_RISE;
    pressure = target + (pressure - target) * Math.exp(-dt / tau);
    if (step >= 0) outputPressure.push(pressure);
  }

  const data = Array.from({ length: TOTAL_STEPS + 1 }, (_, index): CircadianDatum => {
    const time = index / STEPS_PER_HOUR;
    const instant = new Date(baseInstant + Math.round((startHour + time) * 3600000));
    const clockHour = instant.getHours() + instant.getMinutes() / 60;
    const dayOffset = dateOffsetFrom(localDateString(0, instant), localDateString(0, new Date(baseInstant)));
    const asleep = sleepIntervals.some((interval) => time >= interval.start && time < interval.end);
    const pressureValue = clamp((outputPressure[index] ?? S_RESIDUAL) / S_SATURATION * 100, 0, 100);

    const cortisolPulse = wakeTimes.reduce(
      (largest, wakeAt) => Math.max(largest, localPulse(time, wakeAt + 0.75, 1.2, 6.5)), 0,
    );
    const cortisol = clamp(cortisolPulse * 100, 0, 100);

    const melatoninPulse = nights.reduce((largest, night) => {
      const midpoint = (night.start + night.end) / 2;
      return Math.max(largest, localPulse(time, midpoint, 3, 1.8));
    }, 0);
    let melatonin = clamp(melatoninPulse * 100, 0, 100);
    const lightFactor = lightEvents.reduce((largest, eventAt) => {
      const offset = time - eventAt;
      if (offset < -2.5 || offset > 5) return largest;
      const sigma = offset < 0 ? 0.8 : 1.8;
      return Math.max(largest, Math.exp(-(offset * offset) / (2 * sigma * sigma)));
    }, 0);
    melatonin *= 1 - LIGHT_MAX_SUPPRESSION_FRACTION * lightFactor;

    let caffeineLift = 0;
    let mealDip = 0;
    let exerciseLift = 0;
    timedEvents.forEach(({ event, at }) => {
      const elapsed = time - at;
      if (elapsed < 0) return;
      if (event.type === 'caffeine' && elapsed <= 12) {
        caffeineLift += 14 * Math.exp(-elapsed / 3.5);
      } else if (event.type === 'food' && elapsed <= 4) {
        const distance = (elapsed - 1.2) / 0.9;
        mealDip += 8 * Math.exp(-(distance * distance) / 2);
      } else if (event.type === 'exercise') {
        const duration = event.durationHours ?? 0.75;
        const afterExercise = elapsed - duration;
        if (elapsed <= duration + 6) {
          exerciseLift += afterExercise < 0 ? 5 : 10 * Math.exp(-afterExercise / 1.8);
        }
      }
    });

    const alertness = clamp(
      67 - pressureValue * 0.46 + cortisol * 0.24 - melatonin * 0.14
        + caffeineLift + exerciseLift - mealDip,
      0,
      100,
    );

    return {
      hoursFromStart: time,
      clockHour,
      dayOffset,
      sleepPressure: pressureValue,
      melatonin,
      alertness,
      isAsleep: asleep,
    };
  });
  return { data, sleepIntervals };
};
