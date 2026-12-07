import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText as Text } from '../components/AppText';
import { colors } from '../theme/colors';
import { readableOn } from '../theme/contrast';
import { radius, space, type as typeTokens } from '../theme/tokens';
import { Sheet } from './Sheet';
import { tonePalette, type Tone } from './tone';

const SELECTED_INK = readableOn(colors.actionPrimary);

const ITEM_HEIGHT = 48;
const VISIBLE_ITEMS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ITEMS;
const WHEEL_PADDING = ((VISIBLE_ITEMS - 1) / 2) * ITEM_HEIGHT;

const WEEKDAY_LABELS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const;

export type DatePickerValue =
  | { mode: 'date'; date: Date }
  | { mode: 'time'; hour: number; minute: number }
  | { mode: 'weekday'; weekday: number };

type Props = {
  visible: boolean;
  value: DatePickerValue;
  onClose: () => void;
  onConfirm: (value: DatePickerValue) => void;
  tone?: Tone;
  title?: string;
  /** 0 = Sunday (default), 1 = Monday. */
  weekStartsOn?: 0 | 1;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function isSameDay(left: Date, right: Date) {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function formatDateLabel(date: Date) {
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

type WheelProps = {
  label: string;
  values: readonly string[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  tone: Tone;
  width?: number;
};

/**
 * One snapped wheel column. The coral band is fixed at the centre; only the
 * labels move. Shared by time and weekday modes, so both behave identically.
 */
function WheelColumn({ label, values, selectedIndex, onSelectIndex, tone, width = 96 }: WheelProps) {
  const palette = tonePalette(tone);
  const scrollRef = useRef<ScrollView>(null);
  const activeIndex = clamp(selectedIndex, 0, Math.max(0, values.length - 1));

  const scrollTo = (index: number) => {
    scrollRef.current?.scrollTo({ y: index * ITEM_HEIGHT, animated: false });
  };

  useEffect(() => {
    scrollTo(activeIndex);
  }, [activeIndex]);

  const commit = (offsetY: number) => {
    const index = clamp(Math.round(offsetY / ITEM_HEIGHT), 0, Math.max(0, values.length - 1));
    if (index !== activeIndex) onSelectIndex(index);
  };

  const step = (delta: number) => {
    const next = clamp(activeIndex + delta, 0, Math.max(0, values.length - 1));
    if (next === activeIndex) return;
    onSelectIndex(next);
    scrollTo(next);
  };

  return (
    <View style={[styles.wheel, { width }]}>
      <View pointerEvents="none" style={styles.wheelBand} />
      <ScrollView
        accessibilityActions={[
          { name: 'increment', label: '增加' },
          { name: 'decrement', label: '减少' },
        ]}
        accessibilityLabel={label}
        accessibilityRole="adjustable"
        accessibilityValue={{ text: values[activeIndex] ?? '' }}
        contentContainerStyle={styles.wheelContent}
        decelerationRate="fast"
        nestedScrollEnabled
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') step(1);
          else if (event.nativeEvent.actionName === 'decrement') step(-1);
        }}
        onContentSizeChange={() => scrollTo(activeIndex)}
        onLayout={() => scrollTo(activeIndex)}
        onMomentumScrollEnd={(event) => commit(event.nativeEvent.contentOffset.y)}
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        style={styles.wheelScroll}
      >
        {values.map((value, index) => (
          <View key={`${value}-${index}`} style={styles.wheelItem}>
            <Text
              numberOfLines={1}
              style={[
                styles.wheelText,
                index === activeIndex ? styles.wheelTextActive : { color: palette.textSecondary },
              ]}
            >
              {value}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * Date / time / weekday picker. Date mode is a calendar; time and weekday modes
 * are the same snapped wheel. It owns the sheet chrome and the confirm footer.
 */
export function DatePicker({
  visible,
  value,
  onClose,
  onConfirm,
  tone = 'light',
  title,
  weekStartsOn = 0,
}: Props) {
  const palette = tonePalette(tone);
  const mode = value.mode;
  const baseDate = mode === 'date' ? value.date : new Date();
  const [draftDate, setDraftDate] = useState(baseDate);
  const [month, setMonth] = useState(() => startOfMonth(baseDate));
  const [hour, setHour] = useState(mode === 'time' ? clamp(value.hour, 0, 23) : 9);
  const [minute, setMinute] = useState(mode === 'time' ? clamp(value.minute, 0, 59) : 0);
  const [weekday, setWeekday] = useState(mode === 'weekday' ? clamp(value.weekday, 0, 6) : 0);

  const valueKey = value.mode === 'date'
    ? `date:${value.date.getTime()}`
    : value.mode === 'time'
      ? `time:${value.hour}:${value.minute}`
      : `weekday:${value.weekday}`;

  useEffect(() => {
    if (!visible) return;
    if (value.mode === 'date') {
      setDraftDate(value.date);
      setMonth(startOfMonth(value.date));
    } else if (value.mode === 'time') {
      setHour(clamp(value.hour, 0, 23));
      setMinute(clamp(value.minute, 0, 59));
    } else {
      setWeekday(clamp(value.weekday, 0, 6));
    }
  }, [valueKey, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const hours = useMemo(() => Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')), []);
  const minutes = useMemo(() => Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')), []);
  const weekdayHeaders = weekStartsOn === 0
    ? ['日', '一', '二', '三', '四', '五', '六']
    : ['一', '二', '三', '四', '五', '六', '日'];

  const cells = useMemo(() => {
    const first = startOfMonth(month);
    const offset = (first.getDay() - weekStartsOn + 7) % 7;
    return Array.from({ length: 42 }, (_, index) => (
      new Date(first.getFullYear(), first.getMonth(), 1 - offset + index)
    ));
  }, [month, weekStartsOn]);

  const handleConfirm = () => {
    if (value.mode === 'date') onConfirm({ mode: 'date', date: draftDate });
    else if (value.mode === 'time') onConfirm({ mode: 'time', hour, minute });
    else onConfirm({ mode: 'weekday', weekday });
    onClose();
  };

  const defaultTitle = mode === 'date' ? '选择日期' : mode === 'time' ? '选择时间' : '选择星期';

  const footer = (
    <View style={styles.footer}>
      <Pressable
        accessibilityLabel="取消"
        accessibilityRole="button"
        onPress={onClose}
        style={[styles.footerButton, { backgroundColor: palette.card, borderColor: palette.border, borderWidth: 1 }]}
      >
        <Text style={[styles.footerText, { color: palette.text }]}>取消</Text>
      </Pressable>
      <Pressable
        accessibilityLabel="确定"
        accessibilityRole="button"
        onPress={handleConfirm}
        style={[styles.footerButton, styles.confirmButton]}
      >
        <Text style={[styles.footerText, styles.confirmText]}>确定</Text>
      </Pressable>
    </View>
  );

  return (
    <Sheet
      footer={footer}
      onClose={onClose}
      scrollable={false}
      title={title ?? defaultTitle}
      tone={tone}
      visible={visible}
    >
      {mode === 'date' ? (
        <View>
          <View style={styles.calendarHeader}>
            <Pressable
              accessibilityLabel="上个月"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setMonth((current) => addMonths(current, -1))}
              style={styles.calendarArrowButton}
            >
              <Text style={[styles.calendarArrow, { color: palette.text }]}>‹</Text>
            </Pressable>
            <Text style={[styles.calendarTitle, { color: palette.text }]}>
              {`${month.getFullYear()}年${month.getMonth() + 1}月`}
            </Text>
            <Pressable
              accessibilityLabel="下个月"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setMonth((current) => addMonths(current, 1))}
              style={styles.calendarArrowButton}
            >
              <Text style={[styles.calendarArrow, { color: palette.text }]}>›</Text>
            </Pressable>
          </View>
          <View style={styles.weekRow}>
            {weekdayHeaders.map((label) => (
              <View key={label} style={styles.weekdayCell}>
                <Text style={[styles.weekdayText, { color: palette.textSecondary }]}>{label}</Text>
              </View>
            ))}
          </View>
          <View style={styles.grid}>
            {cells.map((cell) => {
              const outside = cell.getMonth() !== month.getMonth();
              const selected = isSameDay(cell, draftDate);
              const today = isSameDay(cell, new Date());
              return (
                <Pressable
                  accessibilityLabel={formatDateLabel(cell)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  key={cell.getTime()}
                  onPress={() => setDraftDate(cell)}
                  style={styles.dayCell}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      { borderColor: palette.border },
                      selected ? styles.dayCircleSelected : null,
                      today && !selected ? styles.dayCircleToday : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        outside ? { color: palette.textSecondary } : { color: palette.text },
                        today && !selected ? styles.dayTextToday : null,
                        selected ? styles.dayTextSelected : null,
                      ]}
                    >
                      {cell.getDate()}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {mode === 'time' ? (
        <View style={styles.timeRow}>
          <WheelColumn
            label="小时"
            onSelectIndex={setHour}
            selectedIndex={hour}
            tone={tone}
            values={hours}
          />
          <Text style={[styles.colon, { color: palette.text }]}>:</Text>
          <WheelColumn
            label="分钟"
            onSelectIndex={setMinute}
            selectedIndex={minute}
            tone={tone}
            values={minutes}
          />
        </View>
      ) : null}

      {mode === 'weekday' ? (
        <View style={styles.weekdayWheelRow}>
          <WheelColumn
            label="星期"
            onSelectIndex={setWeekday}
            selectedIndex={weekday}
            tone={tone}
            values={WEEKDAY_LABELS}
            width={160}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  calendarHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  calendarArrowButton: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  calendarArrow: {
    fontSize: 28,
    fontWeight: '600',
    lineHeight: 32,
  },
  calendarTitle: {
    ...typeTokens.subtitle,
  },
  weekRow: {
    flexDirection: 'row',
    paddingTop: space.xs,
  },
  weekdayCell: {
    alignItems: 'center',
    height: 32,
    justifyContent: 'center',
    width: '14.2857%',
  },
  weekdayText: {
    ...typeTokens.caption,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: '14.2857%',
  },
  dayCircle: {
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  dayCircleSelected: {
    backgroundColor: colors.actionPrimary,
    borderColor: colors.actionPrimary,
  },
  dayCircleToday: {
    borderColor: colors.actionPrimaryInk,
    borderWidth: 1.5,
  },
  dayText: {
    ...typeTokens.body,
    fontWeight: '600',
  },
  dayTextSelected: {
    color: SELECTED_INK,
  },
  dayTextToday: {
    color: colors.actionPrimaryInk,
  },
  timeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space.lg,
    justifyContent: 'center',
    paddingVertical: space.md,
  },
  colon: {
    ...typeTokens.title,
    fontSize: 28,
    lineHeight: 34,
  },
  weekdayWheelRow: {
    alignItems: 'center',
    paddingVertical: space.md,
  },
  wheel: {
    alignItems: 'center',
  },
  wheelBand: {
    backgroundColor: colors.actionPrimary,
    borderRadius: radius.pill,
    height: ITEM_HEIGHT,
    left: 0,
    position: 'absolute',
    right: 0,
    top: WHEEL_PADDING,
  },
  wheelScroll: {
    height: WHEEL_HEIGHT,
    width: '100%',
  },
  wheelContent: {
    paddingVertical: WHEEL_PADDING,
  },
  wheelItem: {
    alignItems: 'center',
    height: ITEM_HEIGHT,
    justifyContent: 'center',
  },
  wheelText: {
    ...typeTokens.title,
    fontWeight: '500',
  },
  wheelTextActive: {
    color: SELECTED_INK,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    gap: space.md,
  },
  footerButton: {
    alignItems: 'center',
    borderRadius: radius.pill,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: space.lg,
  },
  confirmButton: {
    backgroundColor: colors.actionPrimary,
    borderColor: colors.actionPrimary,
    borderWidth: 1,
  },
  footerText: {
    ...typeTokens.label,
  },
  confirmText: {
    color: SELECTED_INK,
  },
});
