// 记账页分区 · 小金库安全边界说明。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { walletProductName, walletSafetyBoundaries, walletSafetySummary } from '../../../expense/walletSafety';
import { styles } from '../expenseStyles';

export function WalletBoundaryCard() {
  return (
    <View style={styles.walletBoundaryCard}>
      <View style={styles.walletBoundaryHeader}>
        <Text style={styles.walletBoundaryEyebrow}>☁️ 白云的小钱钱约定</Text>
        <Text style={styles.walletBoundaryBadge}>你点头才算数 ✨</Text>
      </View>
      <Text style={styles.walletBoundaryTitle}>{walletProductName}正在铺小软垫</Text>
      <Text style={styles.walletBoundarySummary}>{walletSafetySummary}</Text>
      <View style={styles.walletBoundaryList}>
        {walletSafetyBoundaries.map((item) => (
          <View key={item} style={styles.walletBoundaryItem}>
            <View style={styles.walletBoundaryDot} />
            <Text style={styles.walletBoundaryText}>{item}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
