import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText as Text } from '../components/AppText';
import { AppHeader } from '../components/AppHeader';
import { colors } from '../theme/colors';
import type { Navigate } from '../types/navigation';
import { activityCoverageLabel, type ActivityDayView } from './bodySignalActivitySummary';
import type { BodySignalActivityOverview } from './bodySignalActivityOverview';
import { useBodySignalActivitySnapshot } from './useBodySignalActivitySnapshot';

const count = (value?: number) => value === undefined ? '--' : value.toLocaleString('zh-CN');
const time = (value?: number) => value === undefined ? '暂无记录' : new Date(value).toLocaleString('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

export function ActivityDayMetrics({ day, tone = 'light' }: { day: ActivityDayView; tone?: 'light' | 'dark' }) {
  const s = tone === 'dark' ? darkStyles : styles;
  return <View style={s.metrics}>
    <Text style={s.label}>{day.dateKey} · 已记录步数</Text>
    <Text style={s.value}>{count(day.steps)}<Text style={s.unit}> 步</Text></Text>
    <Text style={s.note}>{activityCoverageLabel[day.coverage]}</Text>
    <Text style={s.note}>有步数的分钟：{count(day.steppingMinutes)}</Text>
    <Text style={s.note}>记录覆盖：{count(day.coveredMinutes)} 分钟{day.expectedMinutes ? ` / 全天 ${count(day.expectedMinutes)} 分钟` : ''}</Text>
    <Text style={s.note}>记录至：{time(day.lastRecordedAt)}</Text>
  </View>;
}

export function BodySignalActivitySummary({ navigate }: { navigate: Navigate }) {
  const { data, loading, error } = useBodySignalActivitySnapshot();
  const device = data?.devices.find(item => item.id === data.deviceProfileId);
  return <View style={styles.summary}>
    <View style={styles.headingRow}>
      <Text style={styles.heading}>今日活动</Text>
      <Pressable accessibilityRole="button" onPress={() => navigate('body-signal-activity')} style={styles.link}>
        <Text style={styles.linkText}>活动详情 ›</Text>
      </Pressable>
    </View>
    {loading ? <ActivityIndicator color="#648B70" /> : <>
      <Text style={styles.label}>{device?.displayName ?? '暂无穿戴活动记录'}</Text>
      <Text style={styles.value}>{count(data?.today.steps)}<Text style={styles.unit}> 步已记录</Text></Text>
      <Text style={styles.note}>{data?.today.dateKey} · 记录至 {time(data?.today.lastRecordedAt)}</Text>
    </>}
    {error ? <Text style={styles.error}>{error}{data ? '，显示上次读取结果' : ''}</Text> : null}
  </View>;
}

export function BodySignalActivityView({ data, loading, error, navigate, selectDevice, embedded = false, selection, onSelection, retry, goBack, tone = 'light' }: {
  data?: BodySignalActivityOverview; loading: boolean; error?: string; navigate: Navigate;
  selectDevice(id: string): void;
  embedded?: boolean;
  selection?: { date?: string; hour?: number };
  onSelection?(selection: { date?: string; hour?: number }): void;
  retry?(): void;
  goBack?(): void;
  tone?: 'light' | 'dark';
}) {
  const dark = tone === 'dark';
  const s = dark ? darkStyles : styles;
  const [localDate, setLocalDate] = useState<string>();
  const [localHour, setLocalHour] = useState<number>();
  const selectedDate = selection ? selection.date : localDate;
  const selectedHour = selection ? selection.hour : localHour;
  const setSelectedDate = (date: string) => onSelection ? onSelection({ ...selection, date }) : setLocalDate(date);
  const setSelectedHour = (hour: number) => onSelection ? onSelection({ ...selection, hour }) : setLocalHour(hour);
  const [menuOpen, setMenuOpen] = useState(false);
  const day = data?.days.find(item => item.dateKey === selectedDate) ?? data?.today;
  const device = data?.devices.find(item => item.id === data.deviceProfileId);
  const hourDetail = data?.hours.find(item => item.startedAt === selectedHour);
  const maximum = Math.max(1, ...(data?.days.map(item => item.steps ?? 0) ?? []));
  const hourMaximum = Math.max(1, ...(data?.hours.map(item => item.steps ?? 0) ?? []));
  const Container = embedded ? View : ScrollView;
  return <View style={embedded ? s.embedded : s.root}>
    {!embedded ? <View style={{ paddingHorizontal: 18 }}>
      {/* s.root paints opaque #F7FAF5, not the sky: pin light (SKY-D2). */}
      <AppHeader tone="light" title="活动记录" subtitle="白云小姐在看你今天走了多少中" variant="back" onNavigateBack={goBack ?? (() => navigate('body'))} />
    </View> : null}
    <Container {...(embedded ? {} : { contentContainerStyle: s.content })}>
      {!embedded ? <Pressable accessibilityRole="button" accessibilityLabel="选择历史设备" disabled={!data?.devices.length}
        onPress={() => setMenuOpen(true)} style={s.device}>
        <Text style={s.deviceText}>{device?.displayName ?? '暂无穿戴活动记录'}{device?.isPrimary ? ' · 主设备' : ''}</Text>
        <Text style={s.note}>⌄</Text>
      </Pressable> : null}
      {loading ? <ActivityIndicator color={dark ? colors.actionSuccess : '#648B70'} /> : null}
      {error ? <Text style={s.error}>{error}{data ? '，显示上次读取结果' : ''}</Text> : null}
      {error && retry ? <Pressable accessibilityRole="button" onPress={retry} style={s.link}><Text style={s.linkText}>重试读取本地记录</Text></Pressable> : null}
      {data ? <>
        {!embedded ? <ActivityDayMetrics day={data.today} tone={tone} /> : null}
        <View style={s.section}>
          <Text style={s.heading}>最近七天</Text>
          <ScrollView horizontal contentContainerStyle={s.week}>
            {data.days.map(item => <Pressable key={item.dateKey} accessibilityRole="button"
              accessibilityLabel={`${item.dateKey}，${item.steps === undefined ? '暂无记录' : `已记录 ${item.steps} 步`}，${activityCoverageLabel[item.coverage]}`}
              accessibilityState={{ selected: day?.dateKey === item.dateKey }} onPress={() => setSelectedDate(item.dateKey)}
              style={[s.dayColumn, day?.dateKey === item.dateKey && s.selected]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={s.barNumber}>{count(item.steps)}</Text>
              <View style={s.barTrack}>
                {item.steps === undefined ? <Text style={s.missing}>缺</Text> :
                  <View style={[s.dayBar, { height: Math.max(2, item.steps / maximum * 100) },
                    item.coverage !== 'complete' && s.partialBar]} />}
              </View>
              <Text style={s.barDate}>{item.dateKey.slice(5).replace('-', '/')}</Text>
            </Pressable>)}
          </ScrollView>
          {day ? <ActivityDayMetrics day={day} tone={tone} /> : null}
        </View>
        <View style={s.section}>
          <Text style={s.heading}>最近24小时</Text>
          <View style={s.hours} accessibilityLabel="每小时已记录步数">
            {data.hours.map(hour => <Pressable key={hour.startedAt} accessibilityRole="button"
              accessibilityState={{ selected: selectedHour === hour.startedAt }}
              onPress={() => setSelectedHour(hour.startedAt)}
              accessibilityLabel={`${time(hour.startedAt)} 至 ${time(hour.endedAt)}，${hour.steps === undefined ? '暂无记录' : `${hour.steps} 步，覆盖 ${hour.coveredMinutes} 分钟`}`}
              style={[s.hourTrack, selectedHour === hour.startedAt && s.selected]}>
              <View style={[s.hourBar, { height: hour.steps === undefined ? 0 : Math.max(2, hour.steps / hourMaximum * 76) }]} />
              {hour.steps === undefined ? <View style={s.hourMissing} /> : null}
            </Pressable>)}
          </View>
          <View style={s.axis}><Text style={s.note}>{time(data.hours[0]?.startedAt)}</Text>
            <Text style={s.note}>{time(data.hours[23]?.endedAt)}</Text></View>
          <Text style={s.note}>已覆盖 {data.hours.reduce((sum, item) => sum + item.coveredMinutes, 0)} 分钟 · 灰点为缺记录</Text>
          {hourDetail ? <Text style={s.note}>{time(hourDetail.startedAt)} 至 {time(hourDetail.endedAt)}：
            {hourDetail.steps === undefined ? '暂无记录' : `${count(hourDetail.steps)} 步 · 覆盖 ${hourDetail.coveredMinutes} 分钟`}</Text> : null}
        </View>
      </> : !loading ? <Text style={s.note}>暂无活动摘要</Text> : null}
      {!embedded ? <Pressable accessibilityRole="button" onPress={() => navigate('body-signal')} style={s.settings}>
        <Text style={s.linkText}>设备与同步 ›</Text>
      </Pressable> : null}
    </Container>
    <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
      <View style={s.shade}><View style={s.menu}>
        <Text style={s.heading}>历史设备</Text>
        <ScrollView>{data?.devices.map((option, index) => <Pressable key={option.id} accessibilityRole="radio"
          accessibilityState={{ selected: option.id === data.deviceProfileId }} style={s.option}
          onPress={() => { setMenuOpen(false); selectDevice(option.id); }}>
          <Text style={s.deviceText}>{option.id === data.deviceProfileId ? '● ' : '○ '}{option.displayName}
            {data.devices.filter(other => other.displayName === option.displayName).length > 1 ? ` · 记录 ${index + 1}` : ''}
            {option.isPrimary ? ' · 主设备' : ''}</Text>
        </Pressable>)}</ScrollView>
        <Pressable accessibilityRole="button" accessibilityLabel="关闭设备选择" onPress={() => setMenuOpen(false)} style={s.link}>
          <Text style={s.linkText}>关闭</Text>
        </Pressable>
      </View></View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  embedded: { gap: 12 },
  root: { flex: 1, backgroundColor: '#F7FAF5' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  back: { width: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  backText: { fontSize: 34, color: colors.ink },
  title: { flex: 1, textAlign: 'center', fontSize: 22, fontWeight: '700', color: colors.ink },
  content: { paddingHorizontal: 20, paddingBottom: 32, width: '100%', maxWidth: 680, alignSelf: 'center' },
  summary: { backgroundColor: colors.cardStrong, borderTopWidth: 1, borderTopColor: '#CBD8D1', paddingHorizontal: 16, paddingVertical: 16, marginVertical: 12 },
  headingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 18, color: colors.ink, fontWeight: '700', flexShrink: 1 },
  label: { fontSize: 14, lineHeight: 21, color: colors.muted },
  value: { fontSize: 32, lineHeight: 44, color: colors.ink, fontWeight: '700', flexShrink: 1 },
  unit: { fontSize: 15, fontWeight: '400' },
  note: { fontSize: 13, lineHeight: 21, color: colors.muted, flexShrink: 1 },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  linkText: { color: '#456D57', fontSize: 15, lineHeight: 23, fontWeight: '600' },
  error: { color: '#8B5247', fontSize: 13, lineHeight: 22, marginVertical: 8 },
  metrics: { paddingVertical: 16, gap: 4 },
  device: { flexDirection: 'row', gap: 10, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#D9E0DB', paddingVertical: 16 },
  deviceText: { flex: 1, fontSize: 15, lineHeight: 24, color: colors.ink, flexShrink: 1 },
  section: { borderTopWidth: 1, borderTopColor: '#D9E0DB', paddingTop: 20, marginTop: 8 },
  week: { flexGrow: 1, paddingTop: 16, paddingBottom: 8, gap: 4 },
  dayColumn: { flex: 1, minWidth: 44, paddingHorizontal: 3, paddingVertical: 8, borderRadius: 4 },
  selected: { backgroundColor: '#E6EEE7', borderWidth: 2, borderColor: colors.actionPrimary },
  barNumber: { fontSize: 12, lineHeight: 18, textAlign: 'center', color: colors.ink },
  barTrack: { height: 110, justifyContent: 'flex-end', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#BBC9C0' },
  dayBar: { width: 20, backgroundColor: '#547B67' },
  partialBar: { backgroundColor: '#92B19D' },
  missing: { color: colors.muted, fontSize: 12, marginBottom: 8 },
  barDate: { fontSize: 12, lineHeight: 20, textAlign: 'center', color: colors.ink, marginTop: 6 },
  hours: { flexDirection: 'row', gap: 3, marginTop: 16, height: 88 },
  hourTrack: { flex: 1, minWidth: 0, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: '#CBD8D1' },
  hourBar: { width: '100%', maxWidth: 12, backgroundColor: '#7997B3' },
  hourMissing: { width: 3, height: 3, borderRadius: 2, backgroundColor: '#B7BEC0' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingVertical: 8 },
  settings: { borderTopWidth: 1, borderTopColor: '#D9E0DB', marginTop: 24, minHeight: 52, justifyContent: 'center' },
  shade: { flex: 1, backgroundColor: 'rgba(30,40,35,0.35)', justifyContent: 'center', padding: 24 },
  menu: { padding: 20, backgroundColor: '#FFFFFF', borderRadius: 8, maxHeight: '75%' },
  option: { minHeight: 52, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#E3E9E5' },
});

// Dark variant for the registered night surfaces (DESIGN_LANGUAGE.md D8).
const darkStyles = StyleSheet.create({
  ...styles,
  heading: { ...styles.heading, color: colors.surfaceStrong },
  label: { ...styles.label, color: colors.nightTextMuted },
  value: { ...styles.value, color: colors.surfaceStrong },
  note: { ...styles.note, color: colors.nightTextMuted },
  linkText: { ...styles.linkText, color: colors.actionPrimary },
  error: { ...styles.error, color: '#FFC7BD' },
  device: { ...styles.device, borderBottomColor: colors.nightBorder },
  deviceText: { ...styles.deviceText, color: colors.surfaceStrong },
  section: { ...styles.section, borderTopColor: colors.nightBorder },
  selected: { ...styles.selected, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 2, borderColor: colors.actionPrimary },
  barNumber: { ...styles.barNumber, color: colors.surfaceStrong },
  barTrack: { ...styles.barTrack, borderBottomColor: 'rgba(255,255,255,0.24)' },
  dayBar: { ...styles.dayBar, backgroundColor: '#8FD3AE' },
  partialBar: { ...styles.partialBar, backgroundColor: '#6FA184' },
  missing: { ...styles.missing, color: colors.nightTextMuted },
  barDate: { ...styles.barDate, color: colors.surfaceStrong },
  hourTrack: { ...styles.hourTrack, borderBottomColor: colors.nightBorder },
  hourBar: { ...styles.hourBar, backgroundColor: '#8FB3D9' },
  hourMissing: { ...styles.hourMissing, backgroundColor: '#7B8496' },
  settings: { ...styles.settings, borderTopColor: colors.nightBorder },
});
