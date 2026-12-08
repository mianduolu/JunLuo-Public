// 记账页分区 · WalletDecisionCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text, AppTextInput as TextInput } from '../../../components/AppText';
import { colors } from '../../../theme/colors';
import { formatDate, formatFundDataWarning, formatMaybeNumber, formatMoney, formatNav } from '../formatters';
import { formatAllowedActions, formatDecisionNavSource, getAutoPickCandidateLabel, getAutoPickRowBadge, getAutoPickSummary, getDecisionActionLabel, getThoughtSignalLabel } from '../walletFormatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletDecisionCard({ walletLoading, walletDecisionNavInputs, walletDecisionNavMeta, walletDecisionNavLoadingId, walletAutoPickTrace, walletDecisionMessage, walletFocusDecisionId, expandedWalletDecisionIds, walletDecisionThoughtContexts, walletDecisionThoughtLoadingId, walletDecisionThoughtMessages, pendingWalletDecisions, openChatForWalletFund, toggleWalletDecisionThought, updateDecisionNavInput, refreshDecisionNav, createTestWalletDecision, clearDebugWalletDecisions, createRealWalletDecision, approveDecision, rejectDecision, deferDecision }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View>
        <View style={styles.walletInlineTitleRow}>
          <Text style={styles.sectionTitle}>待确认决定卡</Text>
          <Pressable onPress={() => void createRealWalletDecision()} style={styles.walletInlineButton}>
            <Text numberOfLines={1} style={styles.walletInlineButtonText}>
              {walletLoading ? '白云在看' : '看看'}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.walletHint}>从真实候选里挑一个，小仓鼠点头才作数。</Text>
      </View>
      {walletDecisionMessage ? <Text style={styles.walletHint}>{walletDecisionMessage}</Text> : null}
      {walletAutoPickTrace ? (
        <View style={styles.walletAutoPickPanel}>
          <View style={styles.watchlistItemHeader}>
            <Text style={styles.fundDetailTitle}>白云这次挑中</Text>
            <Text style={styles.watchlistBadge}>{walletAutoPickTrace.selectedName}</Text>
          </View>
          <Text style={styles.walletBodyText}>{getAutoPickSummary(walletAutoPickTrace)}</Text>
          {walletAutoPickTrace.poolSummaries.map((summary) => (
            <View key={summary.candidateType} style={styles.walletAutoPickRow}>
              <View style={styles.entryCopy}>
                <Text style={styles.entryNote}>{summary.label}</Text>
                <Text style={styles.entryMeta}>
                  看过 {summary.checkedCount} 只
                  {summary.topCandidate
                    ? ` · 本池挑出 ${summary.topCandidate.name} · ${getAutoPickCandidateLabel(summary.topCandidate)} · 规则分 ${formatMaybeNumber(summary.topCandidate.finalScore, 1)}`
                    : ''}
                </Text>
                {!summary.topCandidate && summary.skipReason ? (
                  <Text style={styles.walletAutoPickReason}>{formatFundDataWarning(summary.skipReason)}</Text>
                ) : null}
              </View>
              <Text numberOfLines={1} style={styles.walletAutoPickTag}>
                {getAutoPickRowBadge(walletAutoPickTrace, summary)}
              </Text>
            </View>
          ))}
          {walletAutoPickTrace.warnings.length ? (
            <Text style={styles.walletHint}>候选提醒：{formatFundDataWarning(walletAutoPickTrace.warnings[0])}</Text>
          ) : null}
          <Text style={styles.walletHint}>挑选时间：{formatDate(walletAutoPickTrace.createdAt)}</Text>
        </View>
      ) : null}
      {pendingWalletDecisions.length ? pendingWalletDecisions.map((decision) => {
        const isThoughtExpanded = expandedWalletDecisionIds.includes(decision.id);
        const navInput = walletDecisionNavInputs[decision.id] ?? (decision.suggestedNav ? formatNav(decision.suggestedNav) : '');
        const navMeta = walletDecisionNavMeta[decision.id];
        const navLoading = walletDecisionNavLoadingId === decision.id;
        const thoughtContext = walletDecisionThoughtContexts[decision.id];
        const thoughtMessage = walletDecisionThoughtMessages[decision.id];
        return (
        <View key={decision.id} style={[styles.decisionCard, walletFocusDecisionId === decision.id ? styles.decisionCardFocused : null]}>
          <View style={styles.decisionHeader}>
            <View style={styles.entryCopy}>
              <Text style={styles.decisionTitle}>{decision.fundName}</Text>
              <Text style={styles.entryMeta}>{decision.fundCode} · {decision.fundType || '基金'} · {getDecisionActionLabel(decision.action)}</Text>
            </View>
            <Text style={styles.decisionAmount}>{formatMoney(decision.amount)}</Text>
          </View>
          <Text style={styles.walletBodyText}>我为什么想这样试：{decision.reasoning}</Text>
          <Text style={styles.walletBodyText}>风险小铃铛：{decision.riskWarning}</Text>
          <Text style={styles.walletBodyText}>为什么不多买：{decision.whyNotMore}</Text>
          {decision.action === 'buy' ? (
            <View style={styles.walletNavPanel}>
              <View style={styles.walletInlineTitleRow}>
                <Text style={styles.fundDetailTitle}>确认买入净值</Text>
                <Pressable onPress={() => void refreshDecisionNav(decision)} style={styles.walletInlineButton}>
                  <Text numberOfLines={1} style={styles.walletInlineButtonText}>
                    {navLoading ? '读取中' : '刷新'}
                  </Text>
                </Pressable>
              </View>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateDecisionNavInput(decision.id, value)}
                placeholder="例如 1.0000"
                style={styles.input}
                value={navInput}
              />
              <Text style={styles.walletHint}>
                来源：{formatDecisionNavSource(navMeta?.source ?? decision.suggestedNavSource)}
                {navMeta?.manual ? ' · 手动确认' : ''}
                {navMeta?.message ? ` · ${navMeta.message}` : ''}
              </Text>
            </View>
          ) : null}
          <View style={styles.decisionActionRow}>
            <Pressable onPress={() => openChatForWalletFund(decision)} style={styles.walletGhostButton}>
              <Text style={styles.walletGhostButtonText}>去聊天问问白云小姐</Text>
            </Pressable>
            <Pressable onPress={() => void toggleWalletDecisionThought(decision)} style={styles.walletGhostButton}>
              <Text style={styles.walletGhostButtonText}>
                {isThoughtExpanded ? '收起来' : '看看白云怎么想'}
              </Text>
            </Pressable>
          </View>
          {isThoughtExpanded ? (
            <View style={styles.walletThoughtPanel}>
              {thoughtContext ? (
                <>
                  {thoughtContext.selectionTrace ? (
                    <View style={styles.walletThoughtBlock}>
                      <Text style={styles.fundDetailTitle}>白云小姐刚刚看过</Text>
                      <Text style={styles.entryMeta}>
                        最后停在 {thoughtContext.selectionTrace.selectedName}，一共看过 {thoughtContext.selectionTrace.poolSummaries.reduce((sum, item) => sum + item.checkedCount, 0)} 只候选。
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.walletThoughtBlock}>
                    <View style={styles.watchlistItemHeader}>
                      <Text style={styles.fundDetailTitle}>脑回路总结</Text>
                      <Text style={styles.watchlistBadge}>{getThoughtSignalLabel(thoughtContext.thoughtAnalysis.overallSignal)}</Text>
                    </View>
                    <Text style={styles.walletBodyText}>{thoughtContext.thoughtAnalysis.summary}</Text>
                    <View style={styles.watchlistTagRow}>
                      <Text style={styles.watchlistTag}>信心 {formatMaybeNumber(thoughtContext.thoughtAnalysis.overallConfidence, 0)}</Text>
                      <Text style={styles.watchlistTag}>可选动作 {formatAllowedActions(thoughtContext.riskAssessment.allowedActions)}</Text>
                      <Text style={styles.watchlistTag}>上限 {formatMoney(thoughtContext.riskAssessment.suggestedMaxAmount)}</Text>
                    </View>
                    {thoughtContext.riskAssessment.reasonCodes.length ? (
                      <Text style={styles.walletHint}>风险刹车原因：{thoughtContext.riskAssessment.reasonCodes.slice(0, 3).join(' / ')}</Text>
                    ) : null}
                  </View>
                  {thoughtContext.thoughtAnalysis.thoughtSignals.map((signal) => (
                    <View key={signal.thoughtId} style={styles.walletThoughtSignal}>
                      <View style={styles.watchlistItemHeader}>
                        <Text style={styles.entryNote}>{signal.label}</Text>
                        <Text style={styles.watchlistBadge}>{getThoughtSignalLabel(signal.signal)}</Text>
                      </View>
                      <Text style={styles.entryMeta}>信心 {formatMaybeNumber(signal.confidence, 0)} · 分数 {formatMaybeNumber(signal.score, 1)}</Text>
                      <Text style={styles.walletBodyText}>{signal.reasoning}</Text>
                      {signal.suggestedLimitNote ? <Text style={styles.walletHint}>{signal.suggestedLimitNote}</Text> : null}
                      {signal.warnings.length ? <Text style={styles.walletHint}>提醒：{signal.warnings[0]}</Text> : null}
                      {signal.blockReasons.length ? <Text style={styles.walletErrorText}>刹车：{signal.blockReasons[0]}</Text> : null}
                    </View>
                  ))}
                  {thoughtContext.warnings.length ? (
                    <Text style={styles.walletHint}>脑回路提醒：{thoughtContext.warnings[0]}</Text>
                  ) : null}
                  <Text style={styles.walletHint}>读取时间：{formatDate(thoughtContext.loadedAt)}</Text>
                </>
              ) : (
                <Text style={styles.walletHint}>
                  {walletDecisionThoughtLoadingId === decision.id ? '白云小姐正在把脑回路摊开看。' : (thoughtMessage || '这次脑回路没拿稳。')}
                </Text>
              )}
            </View>
          ) : null}
          <View style={styles.decisionActionRow}>
            <Pressable onPress={() => void deferDecision(decision.id)} style={styles.walletNeutralButton}>
              <Text style={styles.walletNeutralButtonText}>以后再说</Text>
            </Pressable>
            <Pressable onPress={() => void rejectDecision(decision.id)} style={styles.walletDismissButton}>
              <Text style={styles.walletDismissButtonText}>不买啦</Text>
            </Pressable>
            <Pressable onPress={() => void approveDecision(decision.id)} style={styles.walletSaveButton}>
              <Text style={styles.walletSaveButtonText}>同意记录</Text>
            </Pressable>
          </View>
        </View>
        );
      }) : (
        <Text style={styles.emptyText}>
          {walletDecisionMessage || '现在没有等决定的小卡片……'}
        </Text>
      )}
      <View style={styles.walletDebugPanel}>
        <Text style={styles.walletHint}>调试工具：只用来检查本地确认流程，日常小金库会优先看真实候选。</Text>
        <Pressable onPress={() => void createTestWalletDecision()} style={styles.walletGhostButton}>
          <Text style={styles.walletGhostButtonText}>调试：生成测试卡</Text>
        </Pressable>
        <Pressable onPress={() => void clearDebugWalletDecisions()} style={styles.walletGhostButton}>
          <Text style={styles.walletGhostButtonText}>调试：清理测试历史</Text>
        </Pressable>
      </View>
    </View>
  );
}
