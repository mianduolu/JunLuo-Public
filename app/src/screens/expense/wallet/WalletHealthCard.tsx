// 记账页分区 · WalletHealthCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { formatDate } from '../formatters';
import { getWalletHealthStatusLabel } from '../walletFormatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletHealthCard({ walletHealthReport }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View style={styles.walletSectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>完整形态检查</Text>
          <Text style={styles.walletHint}>只做体检，不写决定卡，也不动小钱钱。</Text>
        </View>
        <Text style={styles.watchlistBadge}>{getWalletHealthStatusLabel(walletHealthReport.overallStatus)}</Text>
      </View>
      <Text style={styles.walletBodyText}>
        已就绪 {walletHealthReport.completedCapabilities.length} 项，提醒 {walletHealthReport.missingCapabilities.length} 项。
      </Text>
      {[...walletHealthReport.completedCapabilities, ...walletHealthReport.missingCapabilities].map((item) => (
        <View key={item.id} style={styles.walletListRow}>
          <View style={styles.entryCopy}>
            <Text style={styles.entryNote}>{item.label}</Text>
            <Text style={styles.entryMeta}>{item.detail}</Text>
          </View>
          <Text style={item.status === 'ok' ? styles.walletProfitPositive : styles.walletProfitNegative}>
            {getWalletHealthStatusLabel(item.status)}
          </Text>
        </View>
      ))}
      <View style={styles.watchlistTagRow}>
        {walletHealthReport.safeBoundaries.map((boundary) => (
          <Text key={boundary} style={styles.watchlistTag}>{boundary}</Text>
        ))}
      </View>
      {walletHealthReport.warnings.length ? (
        <Text style={styles.walletHint}>体检提醒：{walletHealthReport.warnings[0]}</Text>
      ) : (
        <Text style={styles.walletHint}>白云小姐的小金库路线已经收束成完整安全形态啦。</Text>
      )}
      <Text style={styles.walletHint}>检查时间：{formatDate(walletHealthReport.lastCheckedAt)}</Text>
    </View>
  );
}
