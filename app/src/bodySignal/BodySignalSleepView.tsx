import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText as Text } from '../components/AppText';
import { AppHeader } from '../components/AppHeader';
import { colors } from '../theme/colors';
import type { BodySignalDeviceProfile } from './device/bodySignalDeviceTypes';
import type { BodySignalSleepSummary, SleepTrendDay } from './bodySignalSleepSummary';
import { miBand6SleepPercentages } from './miBand6SleepStages';

const CHART_HEIGHT = 180;
const duration = (minutes: number) => `${Math.floor(minutes / 60)}小时${minutes % 60}分`;
function hasStages(day: SleepTrendDay) {
  return day.deepMinutes !== undefined && day.lightMinutes !== undefined;
}
function dayLabel(day: SleepTrendDay) {
  const stages = hasStages(day) ? `，深睡${duration(day.deepMinutes!)}，浅睡${duration(day.lightMinutes!)}`
    : day.totalMinutes !== undefined ? '，仅有时长' : '';
  return `${day.dateKey}，${day.text}${stages}${day.note ? `，${day.note}` : ''}`;
}

export function BodySignalSleepView({ data, devices, loading, error, retry, selectDevice, goBack, renderHeartRate, embedded = false, selectedDate: controlledDate, onSelectDate, tone = 'light' }: {
  data?: BodySignalSleepSummary;
  devices: BodySignalDeviceProfile[];
  loading: boolean;
  error?: string;
  retry(): void;
  selectDevice(id: string): void;
  goBack(): void;
  renderHeartRate?(dateKey: string): ReactNode;
  embedded?: boolean;
  selectedDate?: string;
  onSelectDate?(date: string): void;
  tone?: 'light' | 'dark';
}) {
  const dark = tone === 'dark';
  const s = dark ? darkStyles : styles;
  const [localDate, setLocalDate] = useState<string>();
  const selectedDate = onSelectDate ? controlledDate : localDate;
  const setSelectedDate = onSelectDate ?? setLocalDate;
  const day = data?.days.find(item => item.dateKey === selectedDate)
    ?? data?.days.find(item => item.dateKey === data.defaultDateKey);
  const percentages = day && hasStages(day) ? miBand6SleepPercentages(day.deepMinutes!, day.lightMinutes!) : undefined;
  const Container = embedded ? View : ScrollView;
  return <View style={embedded ? s.embedded : s.root}>
    {!embedded ? <View style={{ paddingHorizontal: 18 }}>
      {/* s.root paints opaque #F7FAF5, not the sky: pin light (SKY-D2). */}
      <AppHeader tone="light" title="睡眠趋势" subtitle="白云小姐在看你最近睡得怎么样中" variant="back" onNavigateBack={goBack} />
    </View> : null}
    <Container {...(embedded ? { style: s.embedded } : { contentContainerStyle: s.content })}>
      <Text style={s.heading}>近七天 · 主要睡眠</Text>
      <Text style={s.note}>按醒来日期记录 · 日期按东八区（UTC+8）</Text>
      {!embedded ? <View style={s.devices}>{devices.map((device, index) => <Pressable key={device.id}
        accessibilityRole="button" accessibilityState={{ selected: data?.deviceProfileId === device.id }}
        onPress={() => selectDevice(device.id)} style={[s.device, data?.deviceProfileId === device.id && s.selected]}>
        <Text style={s.note}>{data?.deviceProfileId === device.id ? '✓ ' : ''}{device.displayName}
          {devices.filter(item => item.displayName === device.displayName).length > 1 ? ` · 记录 ${index + 1}` : ''}
          {device.isPrimary ? ' · 主设备' : ''}</Text>
      </Pressable>)}</View> : null}
      {loading ? <ActivityIndicator accessibilityLabel="正在读取本地睡眠记录" color={dark ? colors.actionSuccess : "#526E59"} /> : null}
      {error ? <View style={s.section}>
        <Text style={s.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={retry} style={s.device}><Text style={s.link}>重试读取本地记录</Text></Pressable>
      </View> : null}
      {!loading && !error && !data ? <Text style={s.note}>暂无可用的穿戴设备档案</Text> : null}
      {data ? <>
        {!embedded ? <View style={s.section}>
          <Text style={s.note}>已有记录的平均主要睡眠时长</Text>
          {data.averageMinutes !== undefined ? <Text style={s.average}>{duration(data.averageMinutes)}</Text> : null}
          <Text style={s.note}>{data.recordedNights ? `按 ${data.recordedNights} 晚记录计算` : '暂无已保存记录'}</Text>
          {data.unreviewedNights > 0 ? <Text style={s.note}>包含 {data.unreviewedNights} 晚本次尚未复核的记录</Text> : null}
        </View> : null}
        <View style={s.legend}>
          <View style={s.legendItem}><View style={[s.swatch, s.deep]} /><Text style={s.note}>深睡</Text></View>
          <View style={s.legendItem}><View style={[s.swatch, s.light]} /><Text style={s.note}>浅睡</Text></View>
          <View style={s.legendItem}><View style={[s.swatch, s.durationOnly]} /><Text style={s.note}>仅有时长</Text></View>
        </View>
        <View style={s.chart}>
          <View style={s.axis} accessible={false} importantForAccessibility="no-hide-descendants">
            <Text style={s.axisText}>{data.axisHours}小时</Text>
            <Text style={s.axisText}>{data.axisHours / 2}小时</Text>
            <Text style={s.axisText}>0小时</Text>
          </View>
          <ScrollView horizontal style={s.chartScroll} contentContainerStyle={s.columns}>
            {data.days.map(item => <Pressable key={item.dateKey} testID={`sleep-day-${item.dateKey}`}
              accessibilityRole="button" accessibilityLabel={dayLabel(item)}
              accessibilityState={{ selected: item.dateKey === day?.dateKey }}
              onPress={() => setSelectedDate(item.dateKey)} style={[s.column, item.dateKey === day?.dateKey && s.selected]}>
              <View style={s.track} accessible={false} importantForAccessibility="no-hide-descendants">
                {item.totalMinutes !== undefined ? <View style={s.stack}>
                  {hasStages(item) ? <>
                    <View testID={`sleep-deep-${item.dateKey}`} style={[s.deep, { height: item.deepMinutes! / (data.axisHours * 60) * CHART_HEIGHT }]} />
                    <View testID={`sleep-light-${item.dateKey}`} style={[s.light, { height: item.lightMinutes! / (data.axisHours * 60) * CHART_HEIGHT }]} />
                  </> : <View testID={`sleep-duration-${item.dateKey}`} style={[s.durationOnly, { height: item.totalMinutes / (data.axisHours * 60) * CHART_HEIGHT }]} />}
                </View> : <Text style={s.note}>—</Text>}
              </View>
              <Text style={s.date}>{item.dateKey.slice(5).replace('-', '/')}</Text>
              <Text style={s.columnNote}>{item.totalMinutes === undefined ? '暂无记录' : hasStages(item) ? '深／浅' : '仅有时长'}</Text>
            </Pressable>)}
          </ScrollView>
        </View>
        <Text style={s.note}>点选日期查看详情；没有记录的日期不计入平均。</Text>
        {day ? <View testID="sleep-selected-day" style={s.section}>
          <Text style={s.heading}>{day.dateKey} · 主要睡眠</Text>
          <Text style={s.average}>{day.text}</Text>
          {percentages ? <>
            <Text style={s.note}>深睡 {duration(day.deepMinutes!)} · {percentages.deep}%</Text>
            <Text style={s.note}>浅睡 {duration(day.lightMinutes!)} · {percentages.light}%</Text>
          </> : day.totalMinutes !== undefined ? <Text style={s.note}>仅有时长</Text> : null}
          {day.note ? <Text style={s.note}>{day.note}</Text> : null}
        </View> : null}
        {day ? renderHeartRate?.(day.dateKey) : null}
      </> : null}
      <Text style={s.note}>深浅睡为设备算法估计，仅供参考。</Text>
      <Text style={s.note}>当天等待记录完整后再保存；暂未包含午睡和补觉合计。没有记录不表示没有睡。</Text>
    </Container>
  </View>;
}

const styles = StyleSheet.create({
  embedded: { gap: 12 },
  root: { flex: 1, backgroundColor: '#F7FAF5' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  back: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 34, color: '#455348' }, title: { flex: 1, fontSize: 22, fontWeight: '700', textAlign: 'center', color: '#455348' },
  content: { padding: 20, paddingBottom: 32, gap: 12, maxWidth: 680, width: '100%', alignSelf: 'center' },
  heading: { fontSize: 18, fontWeight: '700', color: '#455348', flexShrink: 1 },
  note: { fontSize: 13, lineHeight: 21, color: '#667466', flexShrink: 1 },
  average: { fontSize: 24, lineHeight: 34, fontWeight: '700', color: '#455348', flexShrink: 1 },
  section: { paddingVertical: 14, gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#DCE3D8' },
  devices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  device: { padding: 10, minHeight: 44, borderRadius: 8, backgroundColor: '#EEF2EB' },
  selected: { backgroundColor: colors.actionPrimary}, error: { color: '#8B5247', fontSize: 14, lineHeight: 22 },
  link: { color: '#456D57', fontSize: 15, lineHeight: 23 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  deep: { backgroundColor: '#526E59' }, light: { backgroundColor: '#B5C9A9' }, durationOnly: { backgroundColor: '#929BA5' },
  chart: { flexDirection: 'row', gap: 6 }, chartScroll: { flex: 1 },
  axis: { height: CHART_HEIGHT, width: 56, justifyContent: 'space-between' },
  axisText: { fontSize: 12, color: '#667466' },
  columns: { flexGrow: 1, gap: 4 }, column: { flex: 1, minWidth: 60, paddingHorizontal: 6, paddingBottom: 8, borderRadius: 6 },
  track: { height: CHART_HEIGHT, justifyContent: 'flex-end', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#C3CFC1' },
  stack: { width: 30, flexDirection: 'column-reverse' },
  date: { fontSize: 13, lineHeight: 22, color: '#455348', textAlign: 'center', marginTop: 6 },
  columnNote: { fontSize: 12, lineHeight: 19, color: '#667466', textAlign: 'center' },
});

// Dark variant for the registered night surfaces (DESIGN_LANGUAGE.md D8).
const darkStyles = StyleSheet.create({
  ...styles,
  heading: { ...styles.heading, color: colors.surfaceStrong },
  note: { ...styles.note, color: colors.nightTextMuted },
  average: { ...styles.average, color: colors.surfaceStrong },
  section: { ...styles.section, borderTopColor: colors.nightBorder },
  device: { ...styles.device, backgroundColor: 'rgba(255,255,255,0.08)' },
  selected: { ...styles.selected, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 2, borderColor: colors.actionPrimary },
  error: { ...styles.error, color: '#FFC7BD' },
  link: { ...styles.link, color: colors.actionPrimary },
  deep: { ...styles.deep, backgroundColor: '#7FB89A' },
  light: { ...styles.light, backgroundColor: '#C9E3B8' },
  axisText: { ...styles.axisText, color: colors.nightTextMuted },
  track: { ...styles.track, borderBottomColor: 'rgba(255,255,255,0.24)' },
  date: { ...styles.date, color: colors.surfaceStrong },
  columnNote: { ...styles.columnNote, color: colors.nightTextMuted },
});
