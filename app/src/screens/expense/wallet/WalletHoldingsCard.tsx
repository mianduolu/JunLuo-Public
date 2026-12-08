// 记账页分区 · WalletHoldingsCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text, AppTextInput as TextInput } from '../../../components/AppText';
import { colors } from '../../../theme/colors';
import { formatMoney, formatNav } from '../formatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletHoldingsCard({ walletHoldings, walletLoading, manualHoldingFormOpen, manualHoldingForm, manualHoldingMessage, openManualHoldingForm, closeManualHoldingForm, updateManualHoldingForm, saveManualHolding }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View style={styles.walletSectionHeader}>
        <View style={styles.entryCopy}>
          <Text style={styles.sectionTitle}>当前持仓</Text>
          <Text style={styles.walletHint}>可以把外部平台已经买过的基金手动搬进来。</Text>
        </View>
        <Pressable onPress={openManualHoldingForm} style={styles.walletGhostButton}>
          <Text style={styles.walletGhostButtonText}>我已经买了</Text>
        </Pressable>
      </View>
      {manualHoldingMessage ? <Text style={styles.walletHint}>{manualHoldingMessage}</Text> : null}
      {manualHoldingFormOpen ? (
        <View style={styles.decisionCard}>
          <View style={styles.decisionHeader}>
            <View style={styles.entryCopy}>
              <Text style={styles.decisionTitle}>帮我记一只真实持仓</Text>
              <Text style={styles.entryMeta}>会占用小金库预算，只做本地记录，不是真实下单。</Text>
            </View>
          </View>
          <Text style={styles.walletHint}>基金代码</Text>
          <TextInput placeholderTextColor={colors.placeholder}
            onChangeText={(value) => updateManualHoldingForm('fundCode', value)}
            placeholder="例如 002234"
            style={styles.input}
            value={manualHoldingForm.fundCode}
          />
          <Text style={styles.walletHint}>基金名称</Text>
          <TextInput placeholderTextColor={colors.placeholder}
            onChangeText={(value) => updateManualHoldingForm('fundName', value)}
            placeholder="例如 泰信天天收益货币B"
            style={styles.input}
            value={manualHoldingForm.fundName}
          />
          <Text style={styles.walletHint}>基金类型</Text>
          <TextInput placeholderTextColor={colors.placeholder}
            onChangeText={(value) => updateManualHoldingForm('fundType', value)}
            placeholder="例如 money / bond / index"
            style={styles.input}
            value={manualHoldingForm.fundType}
          />
          <View style={styles.fundDetailGrid}>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>持有份额</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateManualHoldingForm('shares', value)}
                placeholder="例如 10.0000"
                style={styles.input}
                value={manualHoldingForm.shares}
              />
            </View>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>平均成本净值</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateManualHoldingForm('avgCostNav', value)}
                placeholder="例如 1.0000"
                style={styles.input}
                value={manualHoldingForm.avgCostNav}
              />
            </View>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>总成本</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateManualHoldingForm('totalCost', value)}
                placeholder="例如 10.00"
                style={styles.input}
                value={manualHoldingForm.totalCost}
              />
            </View>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>最新净值</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateManualHoldingForm('latestNav', value)}
                placeholder="例如 1.0000"
                style={styles.input}
                value={manualHoldingForm.latestNav}
              />
            </View>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>下跌提醒线</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                onChangeText={(value) => updateManualHoldingForm('warnDownPct', value)}
                placeholder="例如 -3"
                style={styles.input}
                value={manualHoldingForm.warnDownPct}
              />
            </View>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>上涨复盘线</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateManualHoldingForm('warnUpPct', value)}
                placeholder="例如 15"
                style={styles.input}
                value={manualHoldingForm.warnUpPct}
              />
            </View>
          </View>
          <Text style={styles.walletHint}>份额、平均成本净值、总成本里至少填两个，白云小姐会帮你补第三个。</Text>
          <View style={styles.decisionActionRow}>
            <Pressable onPress={closeManualHoldingForm} style={styles.walletNeutralButton}>
              <Text style={styles.walletNeutralButtonText}>先不记</Text>
            </Pressable>
            <Pressable onPress={() => void saveManualHolding()} style={styles.walletSaveButton}>
              <Text style={styles.walletSaveButtonText}>{walletLoading ? '记录中' : '保存持仓'}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {walletHoldings.length ? walletHoldings.map((holding) => (
        <View key={holding.id} style={styles.walletListRow}>
          <View style={styles.entryCopy}>
            <Text style={styles.entryNote}>{holding.fundName}</Text>
            <Text style={styles.entryMeta}>
              {holding.fundCode} · 份额 {holding.shares.toFixed(4)} · 净值 {formatNav(holding.latestNav)}
            </Text>
            <Text style={styles.entryMeta}>
              预警线 {holding.warnDownPct ?? '-'}% / +{holding.warnUpPct ?? '-'}%
            </Text>
          </View>
          <View style={styles.walletRowNumbers}>
            <Text style={styles.walletRowStrong}>{formatMoney(holding.marketValue)}</Text>
            <Text style={holding.floatingProfit >= 0 ? styles.walletProfitPositive : styles.walletProfitNegative}>
              {holding.floatingProfit >= 0 ? '+' : ''}{formatMoney(holding.floatingProfit)}
            </Text>
          </View>
        </View>
      )) : (
        <Text style={styles.emptyText}>还没有持仓。可以同意一张买入卡，也可以把外部平台已经买过的基金手动搬进来。</Text>
      )}
    </View>
  );
}
