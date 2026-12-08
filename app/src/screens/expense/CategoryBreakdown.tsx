// 记账页分区 · 分类占比与环形图。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppText as Text } from '../../components/AppText';
import type { ExpenseEntryType } from '../../expense/expenseStore';
import { styles } from './expenseStyles';
import { formatMoney } from './formatters';
import type { ExpenseLedger } from './useExpenseLedger';
import type { CategoryTotal } from './types';

function polarToCartesian(center: number, radius: number, angleInDegrees: number) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180;
  return {
    x: center + radius * Math.cos(angleInRadians),
    y: center + radius * Math.sin(angleInRadians),
  };
}

function describeDonutSegment(center: number, outerRadius: number, innerRadius: number, startAngle: number, endAngle: number) {
  const outerStart = polarToCartesian(center, outerRadius, endAngle);
  const outerEnd = polarToCartesian(center, outerRadius, startAngle);
  const innerStart = polarToCartesian(center, innerRadius, startAngle);
  const innerEnd = polarToCartesian(center, innerRadius, endAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 0 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerStart.x} ${innerStart.y}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 1 ${innerEnd.x} ${innerEnd.y}`,
    'Z',
  ].join(' ');
}

function DonutChart({ data }: { data: CategoryTotal[] }) {
  const size = 132;
  const center = size / 2;
  const outerRadius = 58;
  const innerRadius = 40;
  let startAngle = 0;

  if (!data.length) {
    return (
      <View style={styles.emptyChart}>
        <View style={styles.emptyRing} />
        <Text style={styles.emptyChartText}>还没有数据</Text>
      </View>
    );
  }

  return (
    <Svg height={size} width={size}>
      {data.map((item) => {
        const sweep = Math.max(0.5, item.percent * 360);
        const endAngle = Math.min(359.99, startAngle + sweep);
        const path = describeDonutSegment(center, outerRadius, innerRadius, startAngle, endAngle);
        startAngle = endAngle;
        return (
          <Path
            key={item.category}
            d={path}
            fill={item.color}
          />
        );
      })}
    </Svg>
  );
}

export function CategoryBreakdown({ chartType, setChartType, categoryTotals, chartTotal }: ExpenseLedger) {
  return (
    <View style={styles.reportCard}>
      <View style={styles.reportHeader}>
        <View>
          <Text style={styles.sectionTitle}>分类占比</Text>
          <Text style={styles.reportHint}>{chartType === 'expense' ? '看看钱花去了哪里' : '看看钱从哪里来'}</Text>
        </View>
        <View style={styles.chartTypeRow}>
          {(['expense', 'income'] as ExpenseEntryType[]).map((item) => (
            <Pressable
              key={item}
              onPress={() => setChartType(item)}
              style={[styles.chartTypeButton, chartType === item && styles.chartTypeButtonActive]}
            >
              <Text style={[styles.chartTypeText, chartType === item && styles.chartTypeTextActive]}>
                {item === 'expense' ? '支出' : '收入'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.chartRow}>
        <View style={styles.chartWrap}>
          <DonutChart data={categoryTotals} />
          {categoryTotals.length ? (
            <View style={styles.chartCenter}>
              <Text style={styles.chartCenterLabel}>{chartType === 'expense' ? '支出' : '收入'}</Text>
              <Text style={styles.chartCenterAmount}>{formatMoney(chartTotal)}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.categoryList}>
          {categoryTotals.length ? categoryTotals.map((item) => (
            <View key={item.category} style={styles.categoryTotalRow}>
              <View style={[styles.categoryDot, { backgroundColor: item.color }]} />
              <View style={styles.categoryTotalCopy}>
                <Text style={styles.categoryTotalName}>{item.category}</Text>
                <Text style={styles.categoryPercent}>{Math.round(item.percent * 100)}%</Text>
              </View>
              <Text style={styles.categoryTotalAmount}>{formatMoney(item.amount)}</Text>
            </View>
          )) : (
            <Text style={styles.emptyText}>
              {chartType === 'expense' ? '这个范围还没有支出记录。' : '这个范围还没有收入记录。'}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}
