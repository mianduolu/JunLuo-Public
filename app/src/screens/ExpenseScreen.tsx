import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText as Text } from '../components/AppText';
import { AppHeader } from '../components/AppHeader';
import { SkyPageBody, SkyScrim } from '../components/sky/SkyScrim';
import { colors } from '../theme/colors';
import type { Navigate } from '../types/navigation';
import { CategoryBreakdown } from './expense/CategoryBreakdown';
import { styles } from './expense/expenseStyles';
import { LedgerList } from './expense/LedgerList';
import { ManualEntryForm } from './expense/ManualEntryForm';
import { SummaryCard } from './expense/SummaryCard';
import { RangeTabs } from './expense/tabs';
import type { ExpenseTab } from './expense/types';
import { useExpenseLedger } from './expense/useExpenseLedger';
import { useExpenseWallet } from './expense/useExpenseWallet';
import { WalletAccountCard } from './expense/wallet/WalletAccountCard';
import { WalletBoundaryCard } from './expense/wallet/WalletBoundaryCard';
import { WalletDecisionCard } from './expense/wallet/WalletDecisionCard';
import { WalletFundSearchCard } from './expense/wallet/WalletFundSearchCard';
import { WalletHealthCard } from './expense/wallet/WalletHealthCard';
import { WalletHistoryCard } from './expense/wallet/WalletHistoryCard';
import { WalletHoldingsCard } from './expense/wallet/WalletHoldingsCard';
import { WalletLearningCard } from './expense/wallet/WalletLearningCard';
import { WalletObservationCard } from './expense/wallet/WalletObservationCard';
import { WalletPreferenceCard } from './expense/wallet/WalletPreferenceCard';
import { WalletReviewCard } from './expense/wallet/WalletReviewCard';
import { WalletWatchlistCard } from './expense/wallet/WalletWatchlistCard';

// 容器自己的布局骨架：注册过的天空透明根，加上标签组。
// 暖色页面身份挂在标签组上，而不是页面根（SKY_DECISIONS.md 决定 3）。
const shellStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  mainTabRow: {
    backgroundColor: colors.pageWarm,
    borderRadius: 18,
    flexDirection: 'row',
    gap: 6,
    padding: 5,
  },
  mainTabButton: { alignItems: 'center', borderRadius: 14, flex: 1, paddingVertical: 9 },
  mainTabButtonActive: { backgroundColor: colors.actionPrimary },
  mainTabText: { color: colors.muted, fontSize: 14, fontWeight: '800' },
  mainTabTextActive: { color: colors.text },
});

export function ExpenseScreen({ navigate }: { navigate: Navigate }) {
  const [activeExpenseTab, setActiveExpenseTab] = useState<ExpenseTab>('ledger');
  const ledger = useExpenseLedger();
  const wallet = useExpenseWallet({ navigate, setActiveExpenseTab });

  useEffect(() => {
    if (activeExpenseTab === 'wallet') {
      void wallet.refreshWalletState();
    }
  }, [activeExpenseTab]);

  useEffect(() => {
    if (activeExpenseTab === 'wallet' && wallet.walletObservationReport.shouldAutoRefresh && !wallet.walletObservationLoading) {
      void wallet.runWalletObservationCheck(true);
    }
  }, [activeExpenseTab, wallet.walletObservationReport.shouldAutoRefresh, wallet.walletObservationLoading]);

  return (
    <View style={shellStyles.root}>
      <SkyScrim />
      <View style={{ paddingHorizontal: 18 }}>
        <AppHeader
          title="小账本"
          subtitle="把日常花销轻轻记下来"
          variant="back"
          onNavigateBack={() => navigate('home')}
        />
      </View>

      {/* SKY-D1: keep the first content block below the 72–160dp scrim fade band. */}
      <SkyPageBody topPadding={72}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} style={styles.contentScroll}>
        <View style={shellStyles.mainTabRow}>
          {([
            { label: '账本', value: 'ledger' },
            { label: '小金库', value: 'wallet' },
          ] as Array<{ label: string; value: ExpenseTab }>).map((item) => (
            <Pressable
              key={item.value}
              onPress={() => setActiveExpenseTab(item.value)}
              style={[shellStyles.mainTabButton, activeExpenseTab === item.value && shellStyles.mainTabButtonActive]}
            >
              <Text style={[shellStyles.mainTabText, activeExpenseTab === item.value && shellStyles.mainTabTextActive]}>{item.label}</Text>
            </Pressable>
          ))}
        </View>

        {activeExpenseTab === 'wallet' ? <WalletBoundaryCard /> : null}

        {activeExpenseTab === 'ledger' ? (
          <>
            <RangeTabs range={ledger.range} setRange={ledger.setRange} />
            <SummaryCard {...ledger} />
            <CategoryBreakdown {...ledger} />
            <ManualEntryForm {...ledger} />
            <LedgerList {...ledger} />
          </>
        ) : (
          <>
            <WalletAccountCard {...wallet} />
            <WalletObservationCard {...wallet} />
            <WalletPreferenceCard {...wallet} />
            <WalletReviewCard {...wallet} />
            <WalletWatchlistCard {...wallet} />
            <WalletFundSearchCard {...wallet} />
            <WalletDecisionCard {...wallet} />
            <WalletHoldingsCard {...wallet} />
            <WalletHistoryCard {...wallet} />
            <WalletLearningCard {...wallet} />
            <WalletHealthCard {...wallet} />
          </>
        )}
      </ScrollView>
      </SkyPageBody>
    </View>
  );
}
