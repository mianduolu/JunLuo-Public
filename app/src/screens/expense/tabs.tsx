// 记账页分区 · 区间切换。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text } from '../../components/AppText';
import { styles } from './expenseStyles';
import { rangeOptions, type ExpenseRange } from './types';

type RangeTabsProps = {
  range: ExpenseRange;
  setRange: (range: ExpenseRange) => void;
};

export function RangeTabs({ range, setRange }: RangeTabsProps) {
  return (
    <View style={styles.rangeRow}>
      {rangeOptions.map((item) => (
        <Pressable
          key={item.value}
          onPress={() => setRange(item.value)}
          style={[styles.rangeButton, range === item.value && styles.rangeButtonActive]}
        >
          <Text style={[styles.rangeText, range === item.value && styles.rangeTextActive]}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
