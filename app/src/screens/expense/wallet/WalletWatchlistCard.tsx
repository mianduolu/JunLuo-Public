// 记账页分区 · WalletWatchlistCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text } from '../../../components/AppText';
import { walletWatchlistCopy } from '../../../expense/walletWatchlistCopy';
import { formatDate, formatMaybeDateText, formatMaybeMoney, formatMaybeNav, formatMaybePercent, formatMaybeText, formatPlainPercent } from '../formatters';
import { watchlistCompany, watchlistDetailMessage, watchlistFeeRate, watchlistLatestValue, watchlistManager, watchlistMinPurchase, watchlistProfileCompleteness, watchlistPurchaseStatus, watchlistRatingOrScale, watchlistReturn } from '../walletFormatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletWatchlistCard({ walletLoading, walletWatchlist, expandedWatchlistGroups, expandedWatchlistItemCodes, watchlistCompareCodes, watchlistProfileByCode, watchlistProfileLoadingCode, watchlistProfileMessages, watchlistCompareItems, watchlistComparisonRows, refreshWalletWatchlistState, toggleWatchlistGroup, toggleWatchlistItemDetail, toggleWatchlistCompare, clearWatchlistCompare }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View>
        <View style={styles.walletInlineTitleRow}>
          <Text style={styles.sectionTitle}>{walletWatchlistCopy.title}</Text>
          <Pressable onPress={() => void refreshWalletWatchlistState()} style={styles.walletInlineButton}>
            <Text numberOfLines={1} style={styles.walletInlineButtonText}>
              {walletLoading ? '整理中' : '刷新'}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.walletHint}>只整理观察名单，不生成买入决定。</Text>
      </View>
      {walletWatchlist?.stale ? <Text style={styles.walletHint}>{walletWatchlistCopy.stale}</Text> : null}
      {walletWatchlist?.groups.some((group) => group.items.length) ? (
        <>
          {watchlistCompareCodes.length ? (
            <View style={styles.watchlistComparePanel}>
              <View style={styles.watchlistItemHeader}>
                <Text style={styles.fundDetailTitle}>基金对比</Text>
                <Pressable onPress={clearWatchlistCompare} style={styles.walletInlineButton}>
                  <Text numberOfLines={1} style={styles.walletInlineButtonText}>清空</Text>
                </Pressable>
              </View>
              <View style={styles.watchlistTagRow}>
                {watchlistCompareItems.map((item) => (
                  <Text key={`compare-chip-${item.candidate.code}`} style={styles.watchlistTag}>{item.candidate.name}</Text>
                ))}
              </View>
              {watchlistCompareItems.length < 2 ? (
                <Text style={styles.walletHint}>再选一只基金，白云小姐就能把它们并排给小仓鼠看。</Text>
              ) : (
                <View style={styles.watchlistCompareRows}>
                  {watchlistComparisonRows.map((row) => (
                    <View key={row.label} style={styles.watchlistCompareRow}>
                      <Text style={styles.watchlistCompareLabel}>{row.label}</Text>
                      <View style={styles.watchlistCompareValues}>
                        {row.values.map((value) => (
                          <Text key={`${row.label}-${value.code}`} numberOfLines={2} style={styles.watchlistCompareValue}>{value.value}</Text>
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          ) : null}
          {walletWatchlist.groups.map((group) => {
            const isGroupExpanded = expandedWatchlistGroups.includes(group.id);
            const visibleItems = isGroupExpanded ? group.items.slice(0, 5) : group.items.slice(0, 2);
            return (
              <View key={group.id} style={styles.watchlistGroup}>
                <View style={styles.watchlistGroupHeader}>
                  <View style={styles.entryCopy}>
                    <Text style={styles.watchlistGroupTitle}>{group.title}</Text>
                    <Text style={styles.walletHint}>整理出 {group.items.length} 只</Text>
                  </View>
                  <Pressable onPress={() => toggleWatchlistGroup(group.id)} style={styles.walletInlineButton}>
                    <Text numberOfLines={1} style={styles.walletInlineButtonText}>{isGroupExpanded ? '收起' : '展开'}</Text>
                  </Pressable>
                </View>
                {visibleItems.length ? visibleItems.map((item) => {
                  const detailExpanded = expandedWatchlistItemCodes.includes(item.candidate.code);
                  const compareSelected = watchlistCompareCodes.includes(item.candidate.code);
                  const profile = watchlistProfileByCode[item.candidate.code];
                  const profileMessage = watchlistProfileMessages[item.candidate.code];
                  const profileLoading = watchlistProfileLoadingCode === item.candidate.code;
                  return (
                    <View key={item.candidate.code} style={styles.watchlistItem}>
                      <View style={styles.entryCopy}>
                        <View style={styles.watchlistItemHeader}>
                          <Text style={styles.entryNote}>{item.candidate.name}</Text>
                          <Text style={styles.watchlistBadge}>{item.observeOnly ? walletWatchlistCopy.onlyObserve : '观察'}</Text>
                        </View>
                        <Text style={styles.entryMeta}>
                          {item.candidate.code} · {item.heatLabel} · 规则分 {item.displayScore !== null ? item.displayScore.toFixed(1) : '-'}
                        </Text>
                        <Text style={styles.entryMeta}>{item.metricLine}</Text>
                        <Text style={styles.walletBodyText}>{item.reason}</Text>
                        {item.riskLabels.length ? (
                          <View style={styles.watchlistTagRow}>
                            {item.riskLabels.map((label) => (
                              <Text key={`${item.candidate.code}-${label}`} style={styles.watchlistTag}>{label}</Text>
                            ))}
                          </View>
                        ) : null}
                        <View style={styles.watchlistActionRow}>
                          <Pressable onPress={() => toggleWatchlistItemDetail(item.candidate)} style={styles.walletGhostButton}>
                            <Text style={styles.walletGhostButtonText}>{detailExpanded ? '收起详情' : '详情'}</Text>
                          </Pressable>
                          <Pressable onPress={() => toggleWatchlistCompare(item.candidate)} style={compareSelected ? styles.walletNeutralButton : styles.walletDismissButton}>
                            <Text style={compareSelected ? styles.walletNeutralButtonText : styles.walletDismissButtonText}>
                              {compareSelected ? '移出对比' : '加入对比'}
                            </Text>
                          </Pressable>
                        </View>
                        {detailExpanded ? (
                          <View style={styles.watchlistDetailPanel}>
                            <Text style={styles.walletHint}>{profileLoading ? '完整资料读取中...' : (profileMessage || watchlistDetailMessage(item.candidate, profile))}</Text>
                            <View style={styles.fundDetailGrid}>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>申购状态</Text>
                                <Text style={styles.fundDetailValue}>{watchlistPurchaseStatus(item.candidate, profile)}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>起购金额</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybeMoney(watchlistMinPurchase(item.candidate, profile))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>手续费</Text>
                                <Text style={styles.fundDetailValue}>{formatPlainPercent(watchlistFeeRate(item.candidate, profile))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>最新净值/价格</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybeNav(watchlistLatestValue(item.candidate, profile))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>净值日期</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybeDateText(profile?.latestValueDate)}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>近1月</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybePercent(watchlistReturn(item.candidate, 'return1m'))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>近3月</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybePercent(watchlistReturn(item.candidate, 'return3m'))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>近1年</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybePercent(watchlistReturn(item.candidate, 'return1y'))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>最大回撤</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybePercent(item.candidate.performance.maxDrawdown1y)}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>波动率</Text>
                                <Text style={styles.fundDetailValue}>{formatPlainPercent(item.candidate.performance.volatility1y)}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>基金经理</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybeText(watchlistManager(item.candidate, profile))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>基金公司</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybeText(watchlistCompany(item.candidate, profile))}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>跟踪标的</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybeText(profile?.trackingTarget)}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>跟踪方式</Text>
                                <Text style={styles.fundDetailValue}>{formatMaybeText(profile?.trackingMethod)}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>评级/规模</Text>
                                <Text style={styles.fundDetailValue}>{watchlistRatingOrScale(profile)}</Text>
                              </View>
                              <View style={styles.fundDetailItem}>
                                <Text style={styles.fundDetailLabel}>资料完整度</Text>
                                <Text style={styles.fundDetailValue}>{watchlistProfileCompleteness(item.candidate, profile)}</Text>
                              </View>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  );
                }) : (
                  <Text style={styles.walletHint}>这一组今天还没整理出可看的名单。</Text>
                )}
              </View>
            );
          })}
        </>
      ) : (
        <Text style={styles.emptyText}>{walletWatchlist?.warnings[0] ?? walletWatchlistCopy.empty}</Text>
      )}
      {walletWatchlist?.warnings.length ? (
        <Text style={styles.walletHint}>观察池提醒：{walletWatchlist.warnings[0]}</Text>
      ) : null}
      {walletWatchlist ? <Text style={styles.walletHint}>整理时间：{formatDate(walletWatchlist.updatedAt)}</Text> : null}
    </View>
  );
}
