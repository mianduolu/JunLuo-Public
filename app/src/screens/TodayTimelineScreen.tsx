import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAiConfigPreferences } from '../ai/AiConfigPreferences';
import { refreshAssistantLifeState } from '../ai/assistantLife';
import { getAssistantPortrait, type AssistantCloudForm, type AssistantMoodId } from '../ai/assistantState';
import {
  ensureAssistantLifeDay,
  getLocalDateKey,
  listAssistantLifeDays,
  loadAssistantLifeDay,
  type AssistantLifeDay,
  type AssistantLifeSegment,
  type AssistantTimelineEntry,
} from '../ai/assistantLifeTimeline';
import type { BackgroundSettings } from '../backgrounds/BackgroundPreferences';
import { AppText as Text } from '../components/AppText';
import { AppHeader } from '../components/AppHeader';
import { BackgroundSurface } from '../components/BackgroundSurface';
import { loadPhoneActivityLogsForDate, type PhoneActivityLog } from '../phoneActivity/phoneActivityStore';
import { isVisiblePhoneActivityLog } from '../phoneActivity/phoneActivityVisibility';
import { colors } from '../theme/colors';
import type { Navigate } from '../types/navigation';
import type { SkyTheme } from '../utils/sky';

type Props = {
  backgroundSettings: BackgroundSettings;
  navigate: Navigate;
  skyTheme: SkyTheme;
};

type HourSection = {
  endAt: number;
  hour: number;
  isCurrent: boolean;
  label: string;
  startAt: number;
};

const MAX_ITEMS_PER_COLUMN = 3;

function startOfTodayMs(now = new Date()) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function formatClock(time: number) {
  return new Date(time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function parseLocalDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map((value) => Number(value));
  return new Date(year, month - 1, day);
}

function formatDateLabel(dateKey: string) {
  return parseLocalDateKey(dateKey).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
}

function buildHourSections(dateKey: string, now = Date.now()): HourSection[] {
  const selectedDate = parseLocalDateKey(dateKey);
  const isToday = dateKey === getLocalDateKey(new Date(now));
  const start = startOfTodayMs(selectedDate);
  const latestHour = isToday ? new Date(now).getHours() : 23;

  return Array.from({ length: latestHour + 1 }, (_, index) => {
    const hour = latestHour - index;
    const startAt = start + hour * 60 * 60 * 1000;
    const endAt = isToday ? Math.min(now, startAt + 60 * 60 * 1000) : startAt + 60 * 60 * 1000;
    return {
      endAt,
      hour,
      isCurrent: isToday && hour === latestHour,
      label: `${String(hour).padStart(2, '0')}:00`,
      startAt,
    };
  });
}

function entryTime(entry: AssistantTimelineEntry | PhoneActivityLog) {
  if ('at' in entry) return entry.at;
  return entry.started_at ?? entry.created_at;
}

function inHour(time: number, section: HourSection) {
  return time >= section.startAt && time < section.startAt + 60 * 60 * 1000;
}


function sourceLabel(entry: AssistantTimelineEntry) {
  if (entry.source === 'chat-afterglow') return '聊天余韵';
  if (entry.source === 'deviation') return '小偏移';
  return '日常';
}

function MoodDot({ moodId, cloudForm }: { moodId: AssistantMoodId; cloudForm?: AssistantCloudForm }) {
  return <Image source={getAssistantPortrait(moodId, cloudForm)} resizeMode="contain" style={styles.moodDot} />;
}

function phoneTitle(log: PhoneActivityLog) {
  return log.title?.trim() || log.source?.trim() || '手机活动';
}

function phoneSummary(log: PhoneActivityLog) {
  return log.summary?.trim() || log.source?.trim() || '这条日志没有可展示的摘要。';
}

function hourRange(section: HourSection) {
  return section.isCurrent ? `${section.label} - 现在` : `${section.label} - ${String(section.hour + 1).padStart(2, '0')}:00`;
}

function AssistantCard({
  entries,
  segments,
}: {
  entries: AssistantTimelineEntry[];
  segments: AssistantLifeSegment[];
}) {
  if (!entries.length) return null;

  return (
    <View style={styles.assistantEntries}>
      {entries.map((entry) => {
        const entryPlace = segments.find((item) => item.id === entry.segmentId)?.place;
        return (
          <View key={entry.id} style={styles.noteItem}>
            <View style={styles.noteHeaderRow}>
              <View style={styles.notePortraitColumn}>
                <Text style={styles.noteTime}>{formatClock(entry.at)}</Text>
                <MoodDot moodId={entry.moodId} cloudForm={entry.cloudForm} />
              </View>
              <View style={styles.noteCopy}>
                <Text style={styles.noteTitle}>{entry.title}</Text>
                <View style={styles.noteMetaRow}>
                  {entryPlace ? <Text style={styles.notePlace}>在{entryPlace}</Text> : null}
                  <Text style={styles.noteSource}>{sourceLabel(entry)}</Text>
                </View>
              </View>
            </View>
            <Text style={[styles.noteBody, styles.assistantNoteBody]}>{entry.activity}</Text>
          </View>
        );
      })}
    </View>
  );
}

function PhoneCard({
  logs,
}: {
  logs: PhoneActivityLog[];
}) {
  const visibleLogs = logs.slice(0, MAX_ITEMS_PER_COLUMN);
  const extraCount = logs.length - visibleLogs.length;

  if (!visibleLogs.length) return null;

  return (
    <View style={[styles.sideCard, styles.phoneCard]}>
      <Text style={styles.columnTitle}>我的手机</Text>
      {visibleLogs.map((log) => (
        <View key={log.id} style={styles.phoneItem}>
          <Text style={styles.noteTime}>{formatClock(entryTime(log))}</Text>
          <Text style={styles.noteTitle}>{phoneTitle(log)}</Text>
          <Text style={styles.noteBody}>{phoneSummary(log)}</Text>
        </View>
      ))}
      {extraCount > 0 ? <Text style={styles.moreText}>还有 {extraCount} 条活动</Text> : null}
    </View>
  );
}

export function TodayTimelineScreen({ backgroundSettings, navigate, skyTheme }: Props) {
  const { chatConnection, chatKey, lifeCreativeConnection, lifeCreativeKey, profile } = useAiConfigPreferences();
  const lifeCreativeConnectionForUse = lifeCreativeConnection ?? chatConnection;
  const lifeCreativeKeyForUse = lifeCreativeConnection ? lifeCreativeKey : chatKey;
  const insets = useSafeAreaInsets();
  const [now, setNow] = useState(Date.now());
  const [dateKeys, setDateKeys] = useState<string[]>([getLocalDateKey()]);
  const [selectedDateKey, setSelectedDateKey] = useState(getLocalDateKey());
  const [day, setDay] = useState<AssistantLifeDay | null>(null);
  const [phoneLogs, setPhoneLogs] = useState<PhoneActivityLog[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [readError, setReadError] = useState('');
  const loadGeneration = useRef(0);

  const sections = useMemo(() => buildHourSections(selectedDateKey, now), [now, selectedDateKey]);
  const assistantTimelineEntries = useMemo(() => day?.timelineEntries ?? [], [day]);

  const loadLocalTimeline = useCallback(async (targetDateKey: string, targetNow: number, canCommit: () => boolean) => {
    const today = getLocalDateKey(new Date(targetNow));
    const readPhone = async () => {
      const showLogs = (logs: PhoneActivityLog[]) => {
        if (canCommit()) setPhoneLogs(logs.filter(log => log.sensitive_level !== 'blocked' && isVisiblePhoneActivityLog(log)));
      };
      try { showLogs(await loadPhoneActivityLogsForDate(targetDateKey, 100, true)); }
      catch { /* The original native-import read can still recover a failed cached read. */ }
      if (canCommit()) showLogs(await loadPhoneActivityLogsForDate(targetDateKey));
    };
    const readDay = async () => {
      if (targetDateKey === today) await ensureAssistantLifeDay(targetNow);
      if (!canCommit()) return;
      const nextDay = await loadAssistantLifeDay(targetDateKey);
      if (canCommit()) setDay(nextDay);
    };
    const results = await Promise.allSettled([
      listAssistantLifeDays(14).then(keys => {
        if (canCommit()) setDateKeys(keys.includes(today) ? keys : [today, ...keys].slice(0, 14));
      }),
      readDay(),
      readPhone(),
    ]);
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
  }, []);

  const reload = useCallback(async () => {
    const generation = ++loadGeneration.current;
    const canCommit = () => generation === loadGeneration.current;
    setIsRefreshing(true);
    setReadError('');
    const nextNow = Date.now();
    setNow(nextNow);
    try {
      await loadLocalTimeline(selectedDateKey, nextNow, canCommit);
      if (canCommit() && selectedDateKey === getLocalDateKey(new Date(nextNow))) {
        await refreshAssistantLifeState({ apiKey: lifeCreativeKeyForUse, connection: lifeCreativeConnectionForUse, now: nextNow, profile });
        const refreshedNow = Date.now();
        if (canCommit()) {
          setNow(refreshedNow);
          await loadLocalTimeline(selectedDateKey, refreshedNow, canCommit);
        }
      }
    } catch {
      if (canCommit()) setReadError('部分记录读取失败，已有记录保留，请点刷新重试。');
    } finally {
      if (canCommit()) setIsRefreshing(false);
    }
  }, [lifeCreativeConnectionForUse, lifeCreativeKeyForUse, loadLocalTimeline, profile, selectedDateKey]);

  useEffect(() => {
    void reload();
    return () => { loadGeneration.current += 1; };
  }, [reload]);

  return (
    <BackgroundSurface settings={backgroundSettings} skyTheme={skyTheme}>
      <View style={styles.root}>
        <View style={{ paddingHorizontal: 18 }}>
          <AppHeader
            title="今日时间轴"
            subtitle={`${formatDateLabel(selectedDateKey)} · ${selectedDateKey === getLocalDateKey() ? '从现在向下回看' : '从夜晚向下回看'}`}
            variant="back"
            tone="dark"
            actionLabel={isRefreshing ? '刷新中' : '刷新'}
            actionTone="quiet"
            onAction={() => void reload()}
            onNavigateBack={() => navigate('home')}
          />
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayTabs}>
            {dateKeys.map((dateKey) => {
              const selected = dateKey === selectedDateKey;
              return (
                <Pressable
                  key={dateKey}
                  onPress={() => {
                    if (dateKey === selectedDateKey) return;
                    loadGeneration.current += 1;
                    setDay(null); setPhoneLogs([]); setReadError(''); setSelectedDateKey(dateKey);
                  }}
                  style={[styles.dayTab, selected && styles.dayTabActive]}
                >
                  <Text style={[styles.dayTabText, selected && styles.dayTabTextActive]}>
                    {dateKey === getLocalDateKey() ? '今天' : dateKey.slice(5)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {readError ? <Text accessibilityRole="alert" style={styles.moreText}>{readError}</Text> : null}

          {sections.map((section) => {
            const assistantEntries = assistantTimelineEntries
              .filter((entry) => inHour(entry.at, section))
              .sort((left, right) => right.at - left.at);
            const logs = phoneLogs
              .filter((log) => inHour(entryTime(log), section))
              .sort((left, right) => entryTime(right) - entryTime(left));

            return (
              <View key={section.hour} style={styles.hourRow}>
                <View style={styles.leftSide}>
                  <AssistantCard entries={assistantEntries} segments={day?.segments ?? []} />
                </View>
                <View style={styles.timelineRail}>
                  <View style={[styles.vineLine, section.isCurrent && styles.vineLineCurrent]} />
                  <View style={[styles.vineDot, section.isCurrent && styles.vineDotCurrent]} />
                  <Text style={[styles.hourLabel, section.isCurrent && styles.hourLabelCurrent]}>{hourRange(section)}</Text>
                  {section.isCurrent ? <Text style={styles.currentPill}>正在长出来</Text> : null}
                </View>
                <View style={styles.rightSide}>
                  <PhoneCard logs={logs} />
                </View>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </BackgroundSurface>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.pageNight,
  },
  header: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,248,238,0.74)',
    flexDirection: 'row',
    paddingBottom: 12,
    paddingHorizontal: 18,
  },
  backButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  backText: {
    color: colors.ink,
    fontSize: 38,
    lineHeight: 40,
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    color: colors.ink,
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 30,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  refreshButton: {
    backgroundColor: colors.actionSurface,
    borderColor: '#FFE0CA',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  refreshText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  content: {
    paddingBottom: 34,
    paddingHorizontal: 8,
  },
  dayTabs: {
    gap: 8,
    paddingBottom: 10,
    paddingTop: 10,
  },
  dayTab: {
    backgroundColor: colors.nightCard,
    borderWidth: 1,
    borderColor: colors.nightBorder,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  dayTabActive: {
    backgroundColor: colors.actionPrimary,
    borderColor: colors.actionPrimary,
  },
  dayTabText: {
    color: colors.surfaceStrong,
    fontSize: 13,
    fontWeight: '500',
  },
  dayTabTextActive: {
    color: '#FFFFFF',
  },
  hourRow: {
    alignItems: 'stretch',
    flexDirection: 'row',
    gap: 4,
    minHeight: 176,
    position: 'relative',
  },
  leftSide: {
    flex: 1,
    paddingBottom: 14,
    paddingTop: 16,
  },
  rightSide: {
    flex: 1,
    paddingBottom: 14,
    paddingTop: 16,
  },
  timelineRail: {
    alignItems: 'center',
    minHeight: 176,
    position: 'relative',
    width: 54,
  },
  vineLine: {
    backgroundColor: '#A9D8B8',
    bottom: 0,
    position: 'absolute',
    top: 0,
    width: 3,
  },
  vineLineCurrent: {
    backgroundColor: '#68BF81',
  },
  vineDot: {
    backgroundColor: '#FFFFFF',
    borderColor: '#87C99D',
    borderRadius: 9,
    borderWidth: 3,
    height: 18,
    marginTop: 22,
    width: 18,
  },
  vineDotCurrent: {
    backgroundColor: '#DDF5E4',
    borderColor: '#43A967',
  },
  hourLabel: {
    backgroundColor: colors.nightCard,
    borderColor: colors.nightBorder,
    borderRadius: 11,
    borderWidth: 1,
    color: colors.surfaceStrong,
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 14,
    marginTop: 8,
    overflow: 'hidden',
    paddingHorizontal: 5,
    paddingVertical: 3,
    textAlign: 'center',
  },
  hourLabelCurrent: {
    borderColor: 'rgba(127,184,154,0.7)',
    color: '#B8E8C4',
  },
  currentPill: {
    backgroundColor: '#DDF5E4',
    borderRadius: 12,
    color: '#2F8450',
    fontSize: 9,
    fontWeight: '700',
    marginTop: 5,
    overflow: 'hidden',
    paddingHorizontal: 5,
    paddingVertical: 3,
    textAlign: 'center',
  },
  sideCard: {
    borderRadius: 18,
    borderWidth: 1,
    minHeight: 124,
    padding: 10,
  },
  assistantEntries: {
    gap: 6,
  },
  phoneCard: {
    backgroundColor: colors.nightCard,
    borderColor: colors.nightBorder,
  },
  columnTitle: {
    color: colors.surfaceStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    marginBottom: 7,
  },

  noteItem: {
    backgroundColor: colors.nightCard,
    borderWidth: 1,
    borderColor: colors.nightBorder,
    borderRadius: 13,
    padding: 8,
  },
  noteHeaderRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 7,
  },
  notePortraitColumn: {
    alignItems: 'center',
    width: 34,
  },
  moodDot: {
    height: 30,
    marginTop: 3,
    width: 30,
  },
  noteCopy: {
    flex: 1,
    minWidth: 0,
  },
  noteMetaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 2,
  },
  notePlace: {
    color: colors.actionPrimary,
    flexShrink: 1,
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 14,
  },
  noteSource: {
    backgroundColor: 'rgba(255,242,188,0.16)',
    borderRadius: 8,
    color: '#F4E7B8',
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 13,
    overflow: 'hidden',
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  phoneItem: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 13,
    marginTop: 6,
    padding: 8,
  },
  noteTime: {
    color: colors.actionPrimary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 15,
  },
  noteTitle: {
    color: colors.surfaceStrong,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 1,
  },
  noteBody: {
    color: colors.nightTextMuted,
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 16,
    marginTop: 6,
  },
  assistantNoteBody: {
    paddingHorizontal: 4,
  },

  moreText: {
    color: colors.nightTextMuted,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 16,
    marginTop: 6,
  },
});
