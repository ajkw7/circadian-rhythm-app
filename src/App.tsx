import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar as NativeStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ALL_SERIES,
  COLORS,
  DAY_KEYS,
  DAY_LABELS,
  EVENT_META,
  GRAPH_HOURS,
  LEGACY_STORAGE_KEYS,
  SCHEDULE_ORDER,
  SERIES_META,
  STORAGE_KEY,
  buildCoreSleepIntervals,
  calculateCircadianLevels,
  clamp,
  clockHourToString,
  createDefaultSchedule,
  eventAbsoluteHour,
  formatEventDay,
  formatTimeInput,
  localDateString,
  makeId,
  normalizeConfig,
  parseClockTime,
  sanitizeSchedule,
  sleepDurationFor,
} from "./model";
import type {
  CircadianDatum,
  CircadianEvent,
  DayKey,
  DaySchedule,
  EventType,
  Interval,
  SeriesKey,
  SleepLog,
  SleepSchedule,
} from "./model";

const SectionHeading = ({
  title,
  detail,
}: {
  title: string;
  detail?: string;
}) => (
  <View style={styles.sectionHeading}>
    <View style={styles.sectionHeadingCopy}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}
    </View>
  </View>
);


const App = () => {
  const { width: windowWidth } = useWindowDimensions();
  const [schedule, setSchedule] = useState<SleepSchedule>(() => createDefaultSchedule());
  const [events, setEvents] = useState<CircadianEvent[]>([]);
  const [sleepLogs, setSleepLogs] = useState<SleepLog[]>([]);
  const [sleepLogDateOffset, setSleepLogDateOffset] = useState<0 | -1>(0);
  const [sleepLogStart, setSleepLogStart] = useState('23:00');
  const [sleepLogWake, setSleepLogWake] = useState('07:00');
  const [sleepLogError, setSleepLogError] = useState('');
  const [hasLoaded, setHasLoaded] = useState(false);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'error'>('saved');
  const [eventError, setEventError] = useState('');
  const [newEventType, setNewEventType] = useState<EventType>('caffeine');
  const [newEventTime, setNewEventTime] = useState('');
  const [newEventDuration, setNewEventDuration] = useState('');
  const [newEventDayOffset, setNewEventDayOffset] = useState<0 | 1>(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const todayWeekday = clockNow.getDay();
  const startHour = clockNow.getHours() + clockNow.getMinutes() / 60;
  const todayDate = localDateString(0, clockNow); // same instant as todayWeekday/startHour

  useEffect(() => {
    const interval = setInterval(() => setClockNow(new Date()), 60_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const load = async () => {
      try {
        let parsed = await AsyncStorage.getItem(STORAGE_KEY);
        if (!parsed) {
          for (const legacyKey of LEGACY_STORAGE_KEYS) {
            parsed = await AsyncStorage.getItem(legacyKey);
            if (parsed) break;
          }
        }
        if (parsed) {
          const config = normalizeConfig(JSON.parse(parsed));
          if (config && isMounted) {
            setSchedule(config.schedule);
            setSleepLogs(config.sleepLogs);
            setEvents(config.events);
          }
        }
      } catch {
        // Corrupt or unavailable saved data should not prevent a fresh start.
      } finally {
        if (isMounted) setHasLoaded(true);
      }
    };
    load();
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    if (!hasLoaded) return;
    const snapshot = JSON.stringify({ schedule, sleepLogs, events });
    setSaveStatus('saving');
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(() => AsyncStorage.setItem(STORAGE_KEY, snapshot))
      .then(() => setSaveStatus('saved'))
      .catch(() => setSaveStatus('error'));
  }, [hasLoaded, schedule, sleepLogs, events]);

  const safeSchedule = useMemo(() => sanitizeSchedule(schedule), [schedule]);
  const invalidDay = SCHEDULE_ORDER.find((day) => {
    const row = schedule[day];
    return !row || sleepDurationFor(row) === null;
  });
  const scheduleError = invalidDay
    ? `Check ${DAY_LABELS[invalidDay].toLowerCase()}: sleep start and wake time must define a 3–14 hour sleep period.`
    : '';

  const model = useMemo(
    () => calculateCircadianLevels(safeSchedule, todayWeekday, events, sleepLogs, startHour, todayDate),
    [safeSchedule, todayWeekday, events, sleepLogs, startHour, todayDate],
  );
  const orderedEvents = useMemo(
    () => [...events].sort((a, b) => eventAbsoluteHour(a, startHour, todayDate) - eventAbsoluteHour(b, startHour, todayDate)),
    [events, startHour, todayDate],
  );
  const chartWidth = Math.max(240, Math.min(700, windowWidth - 78));

  const updateSleepTime = (day: DayKey, field: keyof DaySchedule, value: string) => {
    const formatted = formatTimeInput(value);
    setSchedule((previous) => ({
      ...previous,
      [day]: { ...previous[day], [field]: formatted },
    }));
  };

  const addSleepLog = () => {
    const start = parseClockTime(sleepLogStart);
    const wake = parseClockTime(sleepLogWake);
    const duration = start === null || wake === null ? null : ((wake - start) % 24 + 24) % 24;
    if (start === null || wake === null || duration === null || duration < 3 || duration > 14) {
      setSleepLogError('Enter valid 24-hour times that define 3–14 hours of sleep.');
      return;
    }
    const date = localDateString(sleepLogDateOffset);
    setSleepLogs((previous) => [
      ...previous.filter((entry) => entry.date !== date),
      { id: makeId(), date, sleepTime: clockHourToString(start), wakeTime: clockHourToString(wake) },
    ].sort((a, b) => a.date.localeCompare(b.date)));
    setSleepLogError('');
  };

  const removeSleepLog = (id: string) => setSleepLogs((previous) => previous.filter((entry) => entry.id !== id));

  const addEvent = () => {
    const eventHour = parseClockTime(newEventTime);
    if (eventHour === null) {
      setEventError('Enter a valid event time, such as 14:30.');
      return;
    }
    const meta = EVENT_META[newEventType];
    let durationHours: number | undefined;
    if (meta.needsDuration) {
      const rawDuration = newEventDuration.trim() ? Number(newEventDuration) : meta.defaultDurationMin;
      if (!Number.isInteger(rawDuration) || rawDuration < 1 || rawDuration > meta.maxDurationMin) {
        setEventError(`Enter a duration from 1 to ${meta.maxDurationMin} minutes.`);
        return;
      }
      durationHours = rawDuration / 60;
    }
    const event: CircadianEvent = {
      id: makeId(),
      type: newEventType,
      time: clockHourToString(eventHour),
      date: localDateString(newEventDayOffset),
      durationHours,
    };

    if (newEventType === 'nap') {
      const start = eventAbsoluteHour(event, startHour, todayDate);
      const end = start + (durationHours ?? 0);
      const coreSleep = buildCoreSleepIntervals(safeSchedule, todayWeekday, sleepLogs, -8, 3, todayDate)
        .map((interval) => ({ start: interval.start - startHour, end: interval.end - startHour }));
      if (coreSleep.some((interval) => start < interval.end && end > interval.start)) {
        setEventError('This nap overlaps a scheduled sleep period. Change the time or duration.');
        return;
      }
      const overlapsAnotherNap = events.some((existing) => {
        if (existing.type !== 'nap') return false;
        const existingStart = eventAbsoluteHour(existing, startHour, todayDate);
        const existingEnd = existingStart + (existing.durationHours ?? 0);
        return start < existingEnd && end > existingStart;
      });
      if (overlapsAnotherNap) {
        setEventError('This nap overlaps another nap already on your timeline.');
        return;
      }
    }

    setEvents((previous) => [...previous, event]);
    setNewEventTime('');
    setNewEventDuration('');
    setEventError('');
  };

  const removeEvent = (eventId: string) => setEvents((previous) => previous.filter((event) => event.id !== eventId));
  const activeMeta = EVENT_META[newEventType];

  if (!hasLoaded) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.loadingScreen}>
          <NativeStatusBar barStyle="dark-content" />
          <ActivityIndicator size="large" color={COLORS.violet} />
          <Text style={styles.loadingText}>Loading your rhythm…</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
        <NativeStatusBar barStyle="dark-content" />
        <ScrollView
          style={styles.screen}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topBar}>
            <View style={styles.brandRow}>
              <View style={styles.brandMark}><Text style={styles.brandMarkText}>c</Text></View>
              <Text style={styles.brandName}>Circadian</Text>
            </View>
            <View style={styles.saveIndicator}>
              <View style={[styles.saveDot, saveStatus === 'error' && styles.saveDotError]} />
              <Text style={styles.saveText}>
                {saveStatus === 'saving' ? 'Saving' : saveStatus === 'error' ? 'Not saved' : 'Saved'}
              </Text>
            </View>
          </View>

          <View style={styles.introBlock}>
            <Text style={styles.heroTitle}>Your daily rhythm</Text>
            <Text style={styles.heroSubtitle}>A flexible 48-hour view shaped by your sleep times and logged habits.</Text>
          </View>

          <View style={styles.card}>
            <SectionHeading title="Next 48 hours" detail="Select a curve or touch the chart to inspect a time." />
            <CircadianGraph
              data={model.data}
              events={events}
              sleepIntervals={model.sleepIntervals}
              startHour={startHour}
              baseDate={todayDate}
              width={chartWidth}
            />
          </View>

          <View style={styles.card}>
            <SectionHeading title="Log actual sleep" detail="A dated sleep log overrides the usual weekday pattern for that date." />
            <View style={styles.fieldRow}>
              <View style={styles.fieldColumn}>
                <Text style={styles.fieldLabel}>Woke up on</Text>
                <View style={styles.dayChoiceRow}>
                  {([-1, 0] as const).map((offset) => (
                    <Pressable
                      key={offset}
                      onPress={() => {
                        setSleepLogDateOffset(offset);
                        const date = localDateString(offset);
                        const existing = sleepLogs.find((entry) => entry.date === date);
                        const weekday = new Date(`${date}T12:00:00`).getDay();
                        const row = existing ?? safeSchedule[DAY_KEYS[weekday]];
                        setSleepLogStart(row.sleepTime);
                        setSleepLogWake(row.wakeTime);
                        setSleepLogError('');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: sleepLogDateOffset === offset }}
                      style={[styles.dayChoice, sleepLogDateOffset === offset && styles.dayChoiceSelected]}
                    >
                      <Text style={[styles.dayChoiceText, sleepLogDateOffset === offset && styles.dayChoiceTextSelected]}>
                        {offset === -1 ? 'Yesterday' : 'Today'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View style={styles.fieldColumn}>
                <Text style={styles.fieldLabel}>Sleep started</Text>
                <View style={styles.inputShell}>
                  <TextInput
                    value={sleepLogStart}
                    onChangeText={(value) => { setSleepLogStart(formatTimeInput(value)); setSleepLogError(''); }}
                    style={styles.textInput}
                    keyboardType="number-pad"
                    placeholder="23:00"
                    placeholderTextColor={COLORS.subtle}
                    maxLength={5}
                    accessibilityLabel="Actual sleep start, 24-hour clock"
                  />
                </View>
              </View>
              <View style={styles.fieldColumn}>
                <Text style={styles.fieldLabel}>Woke at</Text>
                <View style={styles.inputShell}>
                  <TextInput
                    value={sleepLogWake}
                    onChangeText={(value) => { setSleepLogWake(formatTimeInput(value)); setSleepLogError(''); }}
                    style={styles.textInput}
                    keyboardType="number-pad"
                    placeholder="07:00"
                    placeholderTextColor={COLORS.subtle}
                    maxLength={5}
                    accessibilityLabel="Actual wake time, 24-hour clock"
                  />
                </View>
              </View>
            </View>
            {sleepLogError ? <Text style={styles.errorText}>{sleepLogError}</Text> : null}
            <Pressable onPress={addSleepLog} accessibilityRole="button" style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Save sleep log</Text>
            </Pressable>
            {sleepLogs.length > 0 ? (
              <View style={styles.sleepLogList}>
                {sleepLogs.slice().sort((a, b) => b.date.localeCompare(a.date)).map((entry) => (
                  <View key={entry.id} style={styles.sleepLogItem}>
                    <View style={styles.sleepLogCopy}>
                      <Text style={styles.eventListName}>{formatEventDay(entry.date, todayDate)}</Text>
                      <Text style={styles.eventListMeta}>{entry.sleepTime} → {entry.wakeTime}</Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove sleep log for ${entry.date}`}
                      hitSlop={10}
                      onPress={() => removeSleepLog(entry.id)}
                      style={styles.removeButton}
                    >
                      <Text style={styles.removeButtonText}>Remove</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          <View style={styles.card}>
            <SectionHeading title="Usual sleep pattern" detail="Each row sets the sleep start before that day and the wake time on that day." />
            <View style={styles.weekScheduleList}>
              {SCHEDULE_ORDER.map((day) => (
                <View key={day} style={styles.dayScheduleRow}>
                  <Text style={styles.dayScheduleName}>{DAY_LABELS[day].slice(0, 3)}</Text>
                  <View style={styles.dayTimeField}>
                    <Text style={styles.dayTimeLabel}>Sleep starts</Text>
                    <View style={styles.dayTimeInputShell}>
                      <TextInput
                        value={schedule[day]?.sleepTime ?? ''}
                        onChangeText={(value) => updateSleepTime(day, 'sleepTime', value)}
                        style={styles.dayTimeInput}
                        keyboardType="number-pad"
                        placeholder="23:00"
                        placeholderTextColor={COLORS.subtle}
                        maxLength={5}
                        accessibilityLabel={`${DAY_LABELS[day]} sleep start, 24-hour time`}
                      />
                    </View>
                  </View>
                  <View style={styles.dayTimeField}>
                    <Text style={styles.dayTimeLabel}>Wake</Text>
                    <View style={styles.dayTimeInputShell}>
                      <TextInput
                        value={schedule[day]?.wakeTime ?? ''}
                        onChangeText={(value) => updateSleepTime(day, 'wakeTime', value)}
                        style={styles.dayTimeInput}
                        keyboardType="number-pad"
                        placeholder="07:00"
                        placeholderTextColor={COLORS.subtle}
                        maxLength={5}
                        accessibilityLabel={`${DAY_LABELS[day]} wake time, 24-hour time`}
                      />
                    </View>
                  </View>
                  <Text style={styles.dayDuration}>
                    {sleepDurationFor(schedule[day] ?? safeSchedule[day]) === null
                      ? '—'
                      : `${sleepDurationFor(schedule[day] ?? safeSchedule[day])?.toFixed(1)}h`}
                  </Text>
                </View>
              ))}
            </View>
            {scheduleError ? <Text style={styles.errorText}>{scheduleError}</Text> : null}
            <Text style={styles.fieldHint}>Times use the 24-hour clock. A sleep period can cross midnight and must be 3–14 hours.</Text>
          </View>

          <View style={styles.card}>
            <SectionHeading title="Daily events" detail="Log activities on the day they happen; they are not repeated on later days." />
            <View style={styles.eventTypeGrid}>
              {(Object.keys(EVENT_META) as EventType[]).map((type) => {
                const meta = EVENT_META[type];
                const selected = type === newEventType;
                return (
                  <Pressable
                    key={type}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => { setNewEventType(type); setNewEventDuration(meta.needsDuration ? String(meta.defaultDurationMin) : ''); setEventError(''); }}
                    style={[styles.eventTypeChip, selected && { backgroundColor: `${meta.color}15`, borderColor: meta.color }]}
                  >
                    <Text style={[styles.eventTypeText, selected && { color: COLORS.ink }]}>{meta.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.eventDescription}>{activeMeta.description}</Text>
            <View style={styles.fieldRow}>
              <View style={styles.fieldColumn}>
                <Text style={styles.fieldLabel}>Day</Text>
                <View style={styles.dayChoiceRow}>
                  {([0, 1] as const).map((offset) => (
                    <Pressable
                      key={offset}
                      onPress={() => setNewEventDayOffset(offset)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: newEventDayOffset === offset }}
                      style={[styles.dayChoice, newEventDayOffset === offset && styles.dayChoiceSelected]}
                    >
                      <Text style={[styles.dayChoiceText, newEventDayOffset === offset && styles.dayChoiceTextSelected]}>
                        {offset === 0 ? 'Today' : 'Tomorrow'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View style={styles.fieldColumn}>
                <Text style={styles.fieldLabel}>Time</Text>
                <View style={styles.inputShell}>
                  <Text style={styles.inputPrefix}>◷</Text>
                  <TextInput
                    value={newEventTime}
                    onChangeText={(value) => { setNewEventTime(formatTimeInput(value)); setEventError(''); }}
                    style={styles.textInput}
                    keyboardType="number-pad"
                    placeholder="14:30"
                    placeholderTextColor={COLORS.subtle}
                    maxLength={5}
                    accessibilityLabel={`${activeMeta.label} time, 24-hour clock`}
                  />
                </View>
              </View>
              {activeMeta.needsDuration ? (
                <View style={styles.fieldColumn}>
                  <Text style={styles.fieldLabel}>Duration</Text>
                  <View style={styles.inputShell}>
                    <TextInput
                      value={newEventDuration}
                      onChangeText={(value) => { setNewEventDuration(value.replace(/\D/g, '').slice(0, 3)); setEventError(''); }}
                      style={[styles.textInput, styles.durationInput]}
                      keyboardType="number-pad"
                      placeholder={`${activeMeta.defaultDurationMin}`}
                      placeholderTextColor={COLORS.subtle}
                      maxLength={3}
                      accessibilityLabel={`${activeMeta.label} duration in minutes`}
                    />
                    <Text style={styles.inputSuffix}>min</Text>
                  </View>
                </View>
              ) : null}
            </View>
            {eventError ? <Text style={styles.errorText}>{eventError}</Text> : null}
            <Pressable onPress={addEvent} accessibilityRole="button" style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Add event</Text>
            </Pressable>

            <View style={styles.eventListHeader}>
              <Text style={styles.eventListTitle}>Logged events</Text>
              <Text style={styles.eventCount}>{events.length}</Text>
            </View>
            {orderedEvents.length > 0 ? (
              <View style={styles.eventList}>
                {orderedEvents.map((event) => {
                  const meta = EVENT_META[event.type];
                  return (
                    <View key={event.id} style={styles.eventListItem}>
                      <View style={[styles.eventListIcon, { backgroundColor: `${meta.color}20` }]}>
                        <Text style={[styles.eventListIconText, { color: meta.color }]}>{meta.short}</Text>
                      </View>
                      <View style={styles.eventListCopy}>
                        <Text style={styles.eventListName}>{meta.label}</Text>
                        <Text style={styles.eventListMeta}>
                          {formatEventDay(event.date, todayDate)} · {event.time}{event.durationHours ? ` · ${Math.round(event.durationHours * 60)} min` : ''}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${meta.label} on ${event.date} at ${event.time}`}
                        hitSlop={10}
                        onPress={() => removeEvent(event.id)}
                        style={styles.removeButton}
                      >
                        <Text style={styles.removeButtonText}>Remove</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={styles.emptyTimelineText}>No events added yet.</Text>
            )}
          </View>

          <View style={styles.disclaimerCard}>
            <Text style={styles.disclaimerTitle}>About these estimates</Text>
            <Text style={styles.disclaimerText}>
              This is an illustrative model, not a measurement or medical advice. Caffeine, meal and exercise adjustments use broad defaults because dose, meal size and workout intensity are not collected. Actual responses vary.
            </Text>
          </View>
          <Text style={styles.footerText}>Your settings are saved on this device.</Text>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
};

const CircadianGraph = ({
  data,
  events,
  sleepIntervals,
  startHour,
  baseDate,
  width,
}: {
  data: CircadianDatum[];
  events: CircadianEvent[];
  sleepIntervals: Interval[];
  startHour: number;
  baseDate: string;
  width: number;
}) => {
  const [visibleSeries, setVisibleSeries] = useState<Record<SeriesKey, boolean>>({
    alertness: true,
    sleepPressure: false,
    melatonin: false,
  });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [selectionMade, setSelectionMade] = useState(false);

  const height = 258;
  const left = 32;
  const right = 10;
  const top = 18;
  const bottom = 34;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const graphX = (index: number) => left + (index / (data.length - 1)) * plotWidth;
  const graphXAtHour = (hour: number) => left + (hour / GRAPH_HOURS) * plotWidth;
  const graphY = (value: number) => top + ((100 - value) / 100) * plotHeight;
  const selected = data[clamp(selectedIndex, 0, data.length - 1)] ?? data[0];

  const createPath = (key: SeriesKey) => data.map((datum, index) => {
    const x = graphX(index).toFixed(1);
    const y = graphY(datum[key]).toFixed(1);
    return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
  }).join(' ');

  const updateSelection = (x: number) => {
    const index = Math.round(((x - left) / plotWidth) * (data.length - 1));
    setSelectedIndex(clamp(index, 0, data.length - 1));
    setSelectionMade(true);
  };

  const formatDayTime = (dayOffset: number, clockHour: number) => {
    const time = clockHourToString(clockHour);
    if (dayOffset === 0) return `Today ${time}`;
    if (dayOffset === 1) return `Tomorrow ${time}`;
    return `+${dayOffset} days ${time}`;
  };

  const awakeData = data.filter((datum) => !datum.isAsleep);
  const highestAlertness = awakeData.reduce((best, datum) => datum.alertness > best.alertness ? datum : best, awakeData[0] ?? data[0]);
  const lowestAlertness = awakeData.reduce((best, datum) => datum.alertness < best.alertness ? datum : best, awakeData[0] ?? data[0]);
  const selectedTime = formatDayTime(selected.dayOffset, selected.clockHour);
  const xTicks = [0, 6, 12, 18, 24, 30, 36, 42, 48];

  return (
    <View style={styles.graphWrap}>
      {selectionMade ? (
        <View style={styles.readoutCard}>
          <View style={styles.readoutTimeBlock}>
            <Text style={styles.readoutLabel}>MODEL AT THIS TIME</Text>
            <Text style={styles.readoutTime}>{selectedTime}</Text>
          </View>
          <View style={styles.readoutValues}>
            {ALL_SERIES.filter((key) => visibleSeries[key]).map((key) => (
              <View key={key} style={styles.readoutValueItem}>
                <View style={[styles.readoutDot, { backgroundColor: SERIES_META[key].color }]} />
                <Text style={styles.readoutValueLabel}>{SERIES_META[key].label}</Text>
                <Text style={styles.readoutValue}>{Math.round(selected[key])}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      <View style={styles.chartFrame}>
        <View
          style={{ width, height }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={(event) => updateSelection(event.nativeEvent.locationX)}
          onResponderMove={(event) => updateSelection(event.nativeEvent.locationX)}
          onResponderTerminationRequest={() => false}
          accessibilityRole="image"
          accessibilityLabel="Interactive 48-hour estimate of alertness, sleep pressure and melatonin. Shaded areas show the variable sleep schedule. Touch or drag to inspect values."
        >
          <Svg width={width} height={height}>
            {sleepIntervals.filter((interval) => interval.end > 0 && interval.start < GRAPH_HOURS).map((interval, index) => {
              const from = clamp(interval.start, 0, GRAPH_HOURS);
              const to = clamp(interval.end, 0, GRAPH_HOURS);
              return (
                <Rect
                  key={`sleep-band-${index}`}
                  x={graphXAtHour(from)}
                  y={top}
                  width={Math.max(0, graphXAtHour(to) - graphXAtHour(from))}
                  height={plotHeight}
                  fill="#F0EEFF"
                />
              );
            })}
            {[0, 50, 100].map((value) => (
              <React.Fragment key={`grid-${value}`}>
                <Line
                  x1={left}
                  y1={graphY(value)}
                  x2={width - right}
                  y2={graphY(value)}
                  stroke="#E7EBF2"
                  strokeWidth="1"
                  strokeDasharray={value === 0 ? undefined : '3 5'}
                />
                <SvgText x={left - 7} y={graphY(value) + 3} textAnchor="end" fontSize="9" fill="#98A1B2">
                  {value}
                </SvgText>
              </React.Fragment>
            ))}
            {[24 - (startHour % 24), 48 - (startHour % 24)].filter((hour) => hour > 0 && hour < GRAPH_HOURS).map((hour) => (
              <Line key={`day-boundary-${hour}`} x1={graphXAtHour(hour)} y1={top} x2={graphXAtHour(hour)} y2={top + plotHeight} stroke="#CBD2DE" strokeDasharray="3 4" strokeWidth="1" />
            ))}
            {ALL_SERIES.map((key) => visibleSeries[key] ? (
              <Path
                key={key}
                d={createPath(key)}
                fill="none"
                stroke={SERIES_META[key].color}
                strokeWidth={key === 'alertness' ? '3' : '2.4'}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null)}
            {events.map((event) => {
              const hour = eventAbsoluteHour(event, startHour, baseDate);
              if (hour < 0 || hour > GRAPH_HOURS) return null;
              const x = graphXAtHour(hour);
              const meta = EVENT_META[event.type];
              return (
                <React.Fragment key={`marker-${event.id}`}>
                  <Line x1={x} y1={top} x2={x} y2={top + plotHeight} stroke={meta.color} strokeWidth="1" strokeDasharray="2 4" opacity="0.7" />
                  <Circle cx={x} cy={top + 3} r="7" fill={meta.color} />
                  <SvgText x={x} y={top + 6} textAnchor="middle" fontSize="8" fontWeight="700" fill="#FFFFFF">{meta.short}</SvgText>
                </React.Fragment>
              );
            })}
            {selectionMade ? (
              <>
                <Line
                  x1={graphX(selectedIndex)}
                  y1={top}
                  x2={graphX(selectedIndex)}
                  y2={top + plotHeight}
                  stroke="#26334B"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  opacity="0.55"
                />
                {ALL_SERIES.filter((key) => visibleSeries[key]).map((key) => (
                  <Circle key={`selected-${key}`} cx={graphX(selectedIndex)} cy={graphY(selected[key])} r="4" fill={SERIES_META[key].color} stroke="#FFFFFF" strokeWidth="1.5" />
                ))}
              </>
            ) : null}
            {xTicks.map((hour) => (
              <SvgText
                key={`tick-${hour}`}
                x={graphXAtHour(hour)}
                y={height - 11}
                textAnchor={hour === 0 ? 'start' : hour === 48 ? 'end' : 'middle'}
                fontSize="8"
                fill="#738097"
              >
                {clockHourToString(startHour + hour).slice(0, 2)}
              </SvgText>
            ))}
          </Svg>
        </View>
      </View>
      <View style={styles.chartAnnotationRow}>
        <View style={styles.sleepLegendSwatch} />
        <Text style={styles.chartAnnotationText}>Scheduled sleep</Text>
        <Text style={styles.chartAnnotationText}>·</Text>
        <Text style={styles.chartAnnotationText}>Today</Text>
        <Text style={styles.chartAnnotationText}>→</Text>
        <Text style={styles.chartAnnotationText}>Tomorrow</Text>
        <Text style={styles.chartAnnotationText}>→</Text>
        <Text style={styles.chartAnnotationText}>Following day</Text>
        <Text style={styles.chartAnnotationText}>·</Text>
        <Text style={styles.chartAnnotationText}>Tap or drag</Text>
      </View>
      <View style={styles.seriesLegend}>
        {ALL_SERIES.map((key) => {
          const active = visibleSeries[key];
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setVisibleSeries((previous) => {
                const activeCount = Object.values(previous).filter(Boolean).length;
                if (previous[key] && activeCount === 1) return previous;
                return { ...previous, [key]: !previous[key] };
              })}
              style={[styles.seriesLegendItem, !active && styles.seriesLegendItemInactive]}
            >
              <View style={[styles.seriesLegendLine, { backgroundColor: SERIES_META[key].color, opacity: active ? 1 : 0.35 }]} />
              <Text style={[styles.seriesLegendText, !active && styles.seriesLegendTextInactive]}>{SERIES_META[key].label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.highlightsRow}>
        <View style={styles.highlightItem}>
          <Text style={styles.highlightLabel}>Highest estimated alertness while awake</Text>
          <Text style={styles.highlightValue}>{formatDayTime(highestAlertness.dayOffset, highestAlertness.clockHour)} <Text style={styles.highlightScore}>· {Math.round(highestAlertness.alertness)}</Text></Text>
        </View>
        <View style={styles.highlightDivider} />
        <View style={styles.highlightItem}>
          <Text style={styles.highlightLabel}>Lowest estimated alertness while awake</Text>
          <Text style={styles.highlightValue}>{formatDayTime(lowestAlertness.dayOffset, lowestAlertness.clockHour)} <Text style={styles.highlightScore}>· {Math.round(lowestAlertness.alertness)}</Text></Text>
        </View>
      </View>
      <Text style={styles.chartFootnote}>Relative model indices, not measured biological values. The window starts now and uses your weekday pattern, actual sleep logs and dated events.</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F6F7FA' },
  screen: { flex: 1, backgroundColor: '#F6F7FA' },
  content: { paddingHorizontal: 18, paddingBottom: 36 },
  loadingScreen: { flex: 1, backgroundColor: '#F6F7FA', alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 14, color: '#778198', fontSize: 14 },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, marginBottom: 26 },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  brandMark: { width: 27, height: 27, borderRadius: 8, backgroundColor: '#1B2942', alignItems: 'center', justifyContent: 'center', marginRight: 9 },
  brandMarkText: { color: '#82E0CB', fontSize: 22, lineHeight: 24, fontWeight: '800', fontStyle: 'italic' },
  brandName: { color: '#17223B', fontSize: 14, fontWeight: '700', letterSpacing: -0.2 },
  saveIndicator: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 18, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: '#E8ECF3' },
  saveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#23866F', marginRight: 7 },
  saveDotError: { backgroundColor: '#C94A5B' },
  saveText: { fontSize: 11, color: '#778198', fontWeight: '600' },

  introBlock: { marginBottom: 20 },
  heroTitle: { color: '#17223B', fontSize: 32, lineHeight: 38, letterSpacing: -0.9, fontWeight: '700' },
  heroSubtitle: { color: '#778198', fontSize: 13, lineHeight: 20, marginTop: 8, maxWidth: 350 },

  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 17, marginBottom: 14, borderWidth: 1, borderColor: '#E9EDF3' },
  sectionHeading: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16 },
  sectionHeadingCopy: { flex: 1 },
  sectionTitle: { color: '#17223B', fontSize: 17, fontWeight: '700', letterSpacing: -0.25 },
  sectionDetail: { color: '#778198', fontSize: 11, lineHeight: 16, marginTop: 4 },

  fieldRow: { flexDirection: 'row', gap: 11 },
  fieldColumn: { flex: 1, minWidth: 0 },
  fieldLabel: { color: '#535F75', fontSize: 11, fontWeight: '600', marginBottom: 7 },
  inputShell: { minHeight: 46, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E1E6EE', borderRadius: 10, paddingHorizontal: 11, backgroundColor: '#FBFCFE' },
  inputPrefix: { color: '#8B7CF6', fontSize: 17, marginRight: 7, fontWeight: '600' },
  textInput: { flex: 1, minWidth: 0, paddingVertical: 9, color: '#17223B', fontSize: 15, fontWeight: '600' },
  durationInput: { textAlign: 'left' },
  inputSuffix: { color: '#778198', fontSize: 11, fontWeight: '600', marginLeft: 4 },
  fieldHint: { color: '#8791A4', fontSize: 10, marginTop: 9, lineHeight: 15 },
  weekScheduleList: { gap: 8 },
  dayScheduleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: '#F0F2F6' },
  dayScheduleName: { width: 34, color: '#26334B', fontSize: 11, fontWeight: '700', paddingBottom: 12 },
  dayTimeField: { flex: 1, minWidth: 0 },
  dayTimeLabel: { color: '#8791A4', fontSize: 8, marginBottom: 4 },
  dayTimeInputShell: { minHeight: 37, justifyContent: 'center', borderWidth: 1, borderColor: '#E1E6EE', borderRadius: 8, paddingHorizontal: 8, backgroundColor: '#FBFCFE' },
  dayTimeInput: { paddingVertical: 6, color: '#17223B', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  dayDuration: { width: 30, paddingBottom: 12, textAlign: 'right', color: '#8791A4', fontSize: 9, fontWeight: '600' },
  dayChoiceRow: { minHeight: 46, flexDirection: 'row', gap: 5 },
  dayChoice: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#E1E6EE', backgroundColor: '#FBFCFE' },
  dayChoiceSelected: { backgroundColor: '#F0EEFF', borderColor: '#8B7CF6' },
  dayChoiceText: { color: '#778198', fontSize: 11, fontWeight: '600' },
  dayChoiceTextSelected: { color: '#443B8F' },
  sleepLogList: { gap: 7, marginTop: 13, paddingTop: 11, borderTopWidth: 1, borderTopColor: '#EEF0F5' },
  sleepLogItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FBFCFE', borderRadius: 9, borderWidth: 1, borderColor: '#EEF0F5', paddingHorizontal: 9, paddingVertical: 8 },
  sleepLogCopy: { flex: 1 },
  errorText: { color: '#C94A5B', fontSize: 10, lineHeight: 15, marginTop: 9 },

  graphWrap: { width: '100%' },
  readoutCard: { backgroundColor: '#F7F8FC', borderRadius: 11, padding: 11, marginBottom: 10 },
  readoutTimeBlock: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 },
  readoutLabel: { color: '#8791A4', fontSize: 8, letterSpacing: 0.8, fontWeight: '700' },
  readoutTime: { color: '#17223B', fontSize: 13, fontWeight: '700' },
  readoutValues: { flexDirection: 'row', justifyContent: 'flex-start', flexWrap: 'wrap', columnGap: 14, rowGap: 7 },
  readoutValueItem: { flexDirection: 'row', alignItems: 'center' },
  readoutDot: { height: 6, width: 6, borderRadius: 3, marginRight: 5 },
  readoutValueLabel: { color: '#778198', fontSize: 9, marginRight: 5 },
  readoutValue: { color: '#17223B', fontSize: 10, fontWeight: '700', minWidth: 17, textAlign: 'right' },
  chartFrame: { width: '100%', alignItems: 'center', overflow: 'hidden' },
  chartAnnotationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: 1, marginBottom: 12, gap: 6 },
  sleepLegendSwatch: { width: 9, height: 9, borderRadius: 2, backgroundColor: '#DCD7FF' },
  chartAnnotationText: { color: '#8791A4', fontSize: 9 },
  seriesLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: 13, paddingTop: 11, borderTopWidth: 1, borderTopColor: '#EEF0F5' },
  seriesLegendItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  seriesLegendItemInactive: { opacity: 0.48 },
  seriesLegendLine: { height: 3, width: 15, borderRadius: 2, marginRight: 6 },
  seriesLegendText: { color: '#26334B', fontSize: 10, fontWeight: '600' },
  seriesLegendTextInactive: { color: '#8791A4' },
  highlightsRow: { flexDirection: 'row', marginTop: 13, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#EEF0F5' },
  highlightItem: { flex: 1 },
  highlightDivider: { width: 1, backgroundColor: '#E8ECF3', marginHorizontal: 11 },
  highlightLabel: { color: '#8791A4', fontSize: 9, lineHeight: 13, marginBottom: 5 },
  highlightValue: { color: '#17223B', fontSize: 12, fontWeight: '700' },
  highlightScore: { color: '#778198', fontSize: 10, fontWeight: '500' },
  chartFootnote: { color: '#8791A4', fontSize: 9, lineHeight: 14, marginTop: 10 },

  eventTypeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 9 },
  eventTypeChip: { minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: '#E6EAF0', backgroundColor: '#FFFFFF', paddingHorizontal: 11, paddingVertical: 7 },
  eventTypeText: { color: '#778198', fontSize: 10, fontWeight: '600' },
  eventDescription: { color: '#778198', fontSize: 10, lineHeight: 15, marginBottom: 14 },
  secondaryButton: { minHeight: 43, borderRadius: 10, backgroundColor: '#1B2942', alignItems: 'center', justifyContent: 'center', marginTop: 13 },
  secondaryButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  eventListHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, marginBottom: 9, paddingTop: 13, borderTopWidth: 1, borderTopColor: '#EEF0F5' },
  eventListTitle: { color: '#26334B', fontSize: 11, fontWeight: '700' },
  eventCount: { color: '#8791A4', fontSize: 10, fontWeight: '600' },
  eventList: { gap: 7 },
  eventListItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FBFCFE', borderRadius: 10, borderWidth: 1, borderColor: '#EEF0F5', paddingHorizontal: 9, paddingVertical: 8 },
  eventListIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginRight: 9 },
  eventListIconText: { fontSize: 10, fontWeight: '700' },
  eventListCopy: { flex: 1 },
  eventListName: { color: '#17223B', fontSize: 11, fontWeight: '700' },
  eventListMeta: { color: '#778198', fontSize: 10, marginTop: 2 },
  removeButton: { paddingVertical: 6, paddingHorizontal: 5 },
  removeButtonText: { color: '#C94A5B', fontSize: 10, fontWeight: '600' },
  emptyTimelineText: { color: '#8791A4', fontSize: 10, lineHeight: 15, paddingVertical: 5 },

  disclaimerCard: { backgroundColor: '#EEF4F3', borderRadius: 13, borderWidth: 1, borderColor: '#DFEBE8', padding: 13, marginTop: 1 },
  disclaimerTitle: { color: '#285F56', fontSize: 11, fontWeight: '700', marginBottom: 5 },
  disclaimerText: { color: '#567D77', fontSize: 10, lineHeight: 15 },
  footerText: { textAlign: 'center', color: '#A1A9B7', fontSize: 9, marginTop: 15 },
});

export default App;
