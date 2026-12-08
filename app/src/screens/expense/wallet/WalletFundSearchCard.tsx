// 记账页分区 · WalletFundSearchCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text, AppTextInput as TextInput } from '../../../components/AppText';
import { colors } from '../../../theme/colors';
import { formatMaybeDateText, formatMaybeMoney, formatMaybeNav, formatMaybeNumber, formatMaybePercent, formatMaybeText, formatPlainPercent } from '../formatters';
import { formatFeeTableStatus, formatSourceTypeLabel, getFundPoolStatusLabel, hasProfileDetail } from '../walletFormatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletFundSearchCard({ fundSearchQuery, setFundSearchQuery, fundSearchResults, fundSearchCandidate, fundSearchProfile, fundSearchLoading, fundProfileLoading, fundSearchMessage, fundProfileMessage, searchWalletFunds, selectWalletFundSearchResult, openChatForWalletFund, analyzeSelectedWalletFund }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View>
        <View style={styles.walletInlineTitleRow}>
          <Text style={styles.sectionTitle}>找一只基金</Text>
          <Pressable onPress={() => void searchWalletFunds()} style={styles.walletInlineButton}>
            <Text numberOfLines={1} style={styles.walletInlineButtonText}>{fundSearchLoading ? '查找中' : '找基金'}</Text>
          </Pressable>
        </View>
        <Text style={styles.walletHint}>先查真实资料，再交给白云小姐分析。</Text>
      </View>
      <TextInput placeholderTextColor={colors.placeholder}
        onChangeText={setFundSearchQuery}
        placeholder="输入基金代码或名字，比如 000001"
        style={styles.input}
        value={fundSearchQuery}
      />
      {fundSearchMessage ? <Text style={styles.walletHint}>{fundSearchMessage}</Text> : null}
      {fundSearchResults.length ? (
        <View style={styles.fundSearchResultList}>
          {fundSearchResults.map((item) => (
            <Pressable
              key={item.code}
              onPress={() => void selectWalletFundSearchResult(item)}
              style={styles.walletListRow}
            >
              <View style={styles.entryCopy}>
                <Text style={styles.entryNote}>{item.name}</Text>
                <Text style={styles.entryMeta}>
                  {item.code} · {item.type || '基金'} · {item.pinyinShort || '-'}
                </Text>
              </View>
              <Text style={styles.walletGhostButtonText}>选这只</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {fundSearchCandidate ? (
        <View style={styles.decisionCard}>
          <View style={styles.decisionHeader}>
            <View style={styles.entryCopy}>
              <Text style={styles.decisionTitle}>{fundSearchProfile?.name ?? fundSearchCandidate.name}</Text>
              <Text style={styles.entryMeta}>
                {fundSearchCandidate.code} · {fundSearchProfile?.type || fundSearchCandidate.type || '基金'} · {formatSourceTypeLabel(fundSearchProfile?.sourceType ?? fundSearchCandidate.sourceType)}
              </Text>
            </View>
            <Text style={styles.watchlistBadge}>{getFundPoolStatusLabel(fundSearchCandidate.poolAssessment.status)}</Text>
          </View>
          <View style={styles.watchlistTagRow}>
            <Text style={styles.watchlistTag}>{fundSearchProfile?.purchaseStatus || fundSearchCandidate.purchaseStatus || '申购状态暂缺'}</Text>
            <Text style={styles.watchlistTag}>规则分 {formatMaybeNumber(fundSearchCandidate.score.finalScore, 1)}</Text>
            {fundProfileLoading ? <Text style={styles.watchlistTag}>资料读取中</Text> : null}
          </View>
          {fundProfileMessage ? <Text style={styles.walletHint}>{fundProfileMessage}</Text> : null}

          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>基础资料</Text>
            <View style={styles.fundDetailGrid}>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>基金公司</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.company ?? String(fundSearchCandidate.extra.company ?? ''))}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>基金经理</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.manager ?? String(fundSearchCandidate.extra.manager ?? ''))}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>成立日期</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeDateText(fundSearchProfile?.inceptionDate ?? String(fundSearchCandidate.extra.inceptionDate ?? ''))}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>基金规模</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeMoney(fundSearchProfile?.latestScale)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>跟踪标的</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.trackingTarget)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>跟踪方式</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.trackingMethod)}</Text>
              </View>
            </View>
          </View>

          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>交易资料</Text>
            <View style={styles.fundDetailGrid}>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>申购状态</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.purchaseStatus ?? fundSearchCandidate.purchaseStatus)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>赎回状态</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.redeemStatus ?? String(fundSearchCandidate.extra.redeemStatus ?? ''))}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>起购金额</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeMoney(fundSearchProfile?.minPurchaseAmount ?? Number(fundSearchCandidate.extra.minPurchaseAmount))}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>日限额</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeMoney(fundSearchProfile?.dailyLimit ?? Number(fundSearchCandidate.extra.dailyLimit))}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>手续费</Text>
                <Text style={styles.fundDetailValue}>{formatPlainPercent(fundSearchProfile?.feeRate ?? fundSearchCandidate.feeRate)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>净值日期</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeDateText(fundSearchProfile?.latestValueDate)}</Text>
              </View>
            </View>
          </View>

          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>表现与风险</Text>
            <View style={styles.fundDetailGrid}>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>最新净值</Text>
                <Text style={styles.fundDetailValue}>{formatMaybeNav(fundSearchProfile?.latestValue ?? fundSearchCandidate.latestValue)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>近1周</Text>
                <Text style={styles.fundDetailValue}>{formatMaybePercent(fundSearchCandidate.performance.return1w ?? fundSearchCandidate.return1w)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>近1月</Text>
                <Text style={styles.fundDetailValue}>{formatMaybePercent(fundSearchCandidate.performance.return1m ?? fundSearchCandidate.return1m)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>近3月</Text>
                <Text style={styles.fundDetailValue}>{formatMaybePercent(fundSearchCandidate.performance.return3m ?? fundSearchCandidate.return3m)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>近6月</Text>
                <Text style={styles.fundDetailValue}>{formatMaybePercent(fundSearchCandidate.performance.return6m ?? fundSearchCandidate.return6m)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>近1年</Text>
                <Text style={styles.fundDetailValue}>{formatMaybePercent(fundSearchCandidate.performance.return1y ?? fundSearchCandidate.return1y)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>最大回撤</Text>
                <Text style={styles.fundDetailValue}>{formatMaybePercent(fundSearchCandidate.performance.maxDrawdown1y)}</Text>
              </View>
              <View style={styles.fundDetailItem}>
                <Text style={styles.fundDetailLabel}>波动率</Text>
                <Text style={styles.fundDetailValue}>{formatPlainPercent(fundSearchCandidate.performance.volatility1y)}</Text>
              </View>
            </View>
          </View>

          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>经理公司评级</Text>
            {hasProfileDetail(fundSearchProfile) ? (
              <View style={styles.fundDetailGrid}>
                <View style={styles.fundDetailItem}>
                  <Text style={styles.fundDetailLabel}>评级摘要</Text>
                  <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.ratingInfo?.ratingSummary ?? fundSearchProfile?.rating)}</Text>
                </View>
                <View style={styles.fundDetailItem}>
                  <Text style={styles.fundDetailLabel}>五星家数</Text>
                  <Text style={styles.fundDetailValue}>{formatMaybeNumber(fundSearchProfile?.ratingInfo?.fiveStarCount, 0)}</Text>
                </View>
                <View style={styles.fundDetailItem}>
                  <Text style={styles.fundDetailLabel}>经理从业</Text>
                  <Text style={styles.fundDetailValue}>{formatMaybeText(fundSearchProfile?.managerInfo?.careerTime)}</Text>
                </View>
                <View style={styles.fundDetailItem}>
                  <Text style={styles.fundDetailLabel}>经理规模</Text>
                  <Text style={styles.fundDetailValue}>{formatMaybeMoney(fundSearchProfile?.managerInfo?.currentAssetScale)}</Text>
                </View>
                <View style={styles.fundDetailItem}>
                  <Text style={styles.fundDetailLabel}>公司规模</Text>
                  <Text style={styles.fundDetailValue}>{formatMaybeMoney(fundSearchProfile?.companyInfo?.totalAum)}</Text>
                </View>
                <View style={styles.fundDetailItem}>
                  <Text style={styles.fundDetailLabel}>基金/经理数</Text>
                  <Text style={styles.fundDetailValue}>
                    {formatMaybeNumber(fundSearchProfile?.companyInfo?.fundCount, 0)} / {formatMaybeNumber(fundSearchProfile?.companyInfo?.managerCount, 0)}
                  </Text>
                </View>
              </View>
            ) : (
              <Text style={styles.walletHint}>增强资料暂缺。</Text>
            )}
          </View>

          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>费率详情</Text>
            <View style={styles.watchlistTagRow}>
              <Text style={styles.watchlistTag}>交易状态 {formatFeeTableStatus(fundSearchProfile?.feeInfo?.tradeStatus)}</Text>
              <Text style={styles.watchlistTag}>申赎金额 {formatFeeTableStatus(fundSearchProfile?.feeInfo?.purchaseAmountRule)}</Text>
              <Text style={styles.watchlistTag}>运作费用 {formatFeeTableStatus(fundSearchProfile?.feeInfo?.operationFees)}</Text>
              <Text style={styles.watchlistTag}>申购费 {formatFeeTableStatus(fundSearchProfile?.feeInfo?.frontPurchaseFees)}</Text>
              <Text style={styles.watchlistTag}>赎回费 {formatFeeTableStatus(fundSearchProfile?.feeInfo?.redemptionFees)}</Text>
            </View>
            {fundSearchProfile?.feeInfo?.warnings.length ? (
              <Text style={styles.walletHint}>费率提醒：{fundSearchProfile.feeInfo.warnings[0]}</Text>
            ) : null}
          </View>

          <View style={styles.decisionActionRow}>
            <Pressable onPress={() => openChatForWalletFund(fundSearchCandidate)} style={styles.walletGhostButton}>
              <Text style={styles.walletGhostButtonText}>去聊天问问白云小姐</Text>
            </Pressable>
            <Pressable onPress={() => void analyzeSelectedWalletFund()} style={styles.walletPrimaryButton}>
              <Text style={styles.walletPrimaryButtonText}>
                {fundSearchLoading ? '白云在看' : '让白云小姐分析这只'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}
