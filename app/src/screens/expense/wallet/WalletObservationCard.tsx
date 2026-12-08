// 记账页分区 · WalletObservationCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletObservationCard({ walletObservationLoading, walletObservationMessage, walletObservationReport, runWalletObservationCheck }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View style={styles.walletSectionHeader}>
        <View style={styles.entryCopy}>
          <Text style={styles.sectionTitle}>{'\u767d\u4e91\u4eca\u65e5\u5c0f\u63d0\u9192'}</Text>
          <Text style={styles.walletHint}>
            {walletObservationReport.dateKey} · {walletObservationReport.isLegalWorkday ? "\u9002\u5408\u770b\u57fa\u91d1" : "\u5148\u8f7b\u8f7b\u89c2\u5bdf"}
          </Text>
        </View>
        <Pressable
          disabled={walletObservationLoading}
          onPress={() => void runWalletObservationCheck(false)}
          style={styles.walletGhostButton}
        >
          <Text style={styles.walletGhostButtonText}>{walletObservationLoading ? "\u770b\u7740\u5462" : "\u767d\u4e91\u8f7b\u8f7b\u770b\u4e00\u773c"}</Text>
        </Pressable>
      </View>
      <Text style={styles.walletBodyText}>{walletObservationReport.summary}</Text>
      <View style={styles.watchlistTagRow}>
        <Text style={styles.watchlistTag}>{walletObservationReport.isLegalWorkday ? "\u4ea4\u6613\u65e5\u53e3\u5f84" : "\u975e\u4ea4\u6613\u63d0\u9192"}</Text>
        <Text style={styles.watchlistTag}>{walletObservationReport.calendarSource === "schedule_calendar_rules" ? "\u65e5\u7a0b\u65e5\u5386" : "\u666e\u901a\u5de5\u4f5c\u65e5"}</Text>
        <Text style={styles.watchlistTag}>{walletObservationReport.shouldAutoRefresh ? "\u53ef\u8f7b\u5237" : "\u4e0d\u7528\u6025"}</Text>
      </View>
      {walletObservationReport.items.map((item) => (
        <View key={item.id} style={styles.fundDetailSection}>
          <View style={styles.watchlistItemHeader}>
            <Text style={styles.fundDetailTitle}>{item.label}</Text>
            <Text style={styles.watchlistTag}>{item.status === "ok" ? "\u7a33\u7a33" : item.status === "due" ? "\u5f85\u770b" : "\u63d0\u9192"}</Text>
          </View>
          <Text style={styles.walletHint}>{item.detail}</Text>
        </View>
      ))}
      {walletObservationMessage ? <Text style={styles.walletHint}>{walletObservationMessage}</Text> : null}
      {walletObservationReport.warnings.map((warning) => (
        <Text key={warning} style={styles.walletHint}>{warning}</Text>
      ))}
    </View>
  );
}
