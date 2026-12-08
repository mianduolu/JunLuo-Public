// 记账页分区 · WalletLearningCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { formatMaybePercent } from '../formatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletLearningCard({ walletLoading, walletLearningSummary, refreshWalletDecisionReviewState }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View style={styles.walletSectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>复盘学习</Text>
          <Text style={styles.walletHint}>只回看过去的决定，不生成买卖建议。</Text>
        </View>
        <Pressable onPress={() => void refreshWalletDecisionReviewState()} style={styles.walletGhostButton}>
          <Text style={styles.walletGhostButtonText}>{walletLoading ? '复盘中' : '更新复盘'}</Text>
        </Pressable>
      </View>
      <Text style={styles.walletBodyText}>{walletLearningSummary.summary}</Text>
      <View style={styles.walletMetricGrid}>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>已复盘</Text>
          <Text style={styles.walletMetricValue}>{walletLearningSummary.reviewedCount}</Text>
        </View>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>等待复盘</Text>
          <Text style={styles.walletMetricValue}>{walletLearningSummary.pendingCount}</Text>
        </View>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>7天平均</Text>
          <Text style={styles.walletMetricValue}>{formatMaybePercent(walletLearningSummary.averageReturn7dPct)}</Text>
        </View>
        <View style={styles.walletMetricItem}>
          <Text style={styles.walletMetricLabel}>30天平均</Text>
          <Text style={styles.walletMetricValue}>{formatMaybePercent(walletLearningSummary.averageReturn30dPct)}</Text>
        </View>
      </View>
      {walletLearningSummary.bestReview ? (
        <Text style={styles.walletBodyText}>
          这次比较乖：{walletLearningSummary.bestReview.fundName}，目前复盘表现 {formatMaybePercent(walletLearningSummary.bestReview.return30dPct ?? walletLearningSummary.bestReview.return7dPct)}。
        </Text>
      ) : null}
      {walletLearningSummary.reflectionReview ? (
        <Text style={styles.walletBodyText}>
          需要多看一眼：{walletLearningSummary.reflectionReview.fundName}，最大浮亏 {formatMaybePercent(walletLearningSummary.reflectionReview.maxDrawdownPct)}。
        </Text>
      ) : null}
      {walletLearningSummary.notes.map((note) => (
        <Text key={note} style={styles.walletHint}>{note}</Text>
      ))}
      {walletLearningSummary.warnings.map((warning) => (
        <Text key={warning} style={styles.walletErrorText}>{warning}</Text>
      ))}
    </View>
  );
}
