// 记账页分区 · WalletPreferenceCard。
// 自 ExpenseScreen 原样抽出：样式、文案、交互与状态来源保持不变。
import { Pressable, View } from 'react-native';

import { AppText as Text, AppTextInput as TextInput } from '../../../components/AppText';
import { colors } from '../../../theme/colors';
import { walletAvoidTypeOptions, walletPreferredPoolOptions, walletRiskProfileOptions } from '../types';
import { formatMoney } from '../formatters';
import { formatWalletPreferenceSummary, formatWalletRiskProfileLabel } from '../walletFormatters';
import { styles } from '../expenseStyles';
import type { WalletController } from '../useExpenseWallet';

export function WalletPreferenceCard({ wallet, walletPreferences, walletPreferenceFormOpen, walletPreferenceForm, walletPreferenceMessage, walletLoading, openWalletPreferenceForm, closeWalletPreferenceForm, updateWalletPreferenceForm, toggleWalletPreferredPool, toggleWalletAvoidType, saveWalletPreferencePlan }: WalletController) {
  return (
    <View style={styles.walletCard}>
      <View style={styles.walletSectionHeader}>
        <View style={styles.entryCopy}>
          <Text style={styles.sectionTitle}>小钱钱计划</Text>
          <Text style={styles.walletHint}>只影响白云小姐怎么挑候选，不会放松风险刹车。</Text>
        </View>
        <Pressable
          onPress={walletPreferenceFormOpen ? closeWalletPreferenceForm : openWalletPreferenceForm}
          style={styles.walletGhostButton}
        >
          <Text style={styles.walletGhostButtonText}>{walletPreferenceFormOpen ? '收起' : '调整'}</Text>
        </Pressable>
      </View>
      <View style={styles.watchlistTagRow}>
        <Text style={styles.watchlistTag}>预算 {formatMoney(wallet?.totalBudget ?? 100)}</Text>
        <Text style={styles.watchlistTag}>偏好 {formatWalletRiskProfileLabel(wallet?.riskProfile)}</Text>
        <Text style={styles.watchlistTag}>
          单笔 {walletPreferences?.comfortSingleAmount ? formatMoney(walletPreferences.comfortSingleAmount) : '默认 10 元'}
        </Text>
      </View>
      <Text style={styles.walletBodyText}>{formatWalletPreferenceSummary(walletPreferences)}</Text>
      {walletPreferenceMessage ? <Text style={styles.walletHint}>{walletPreferenceMessage}</Text> : null}
      {walletPreferenceFormOpen ? (
        <View style={styles.walletPreferencePanel}>
          <View style={styles.walletSectionHeader}>
            <View style={styles.entryCopy}>
              <Text style={styles.fundDetailTitle}>自动挑候选</Text>
              <Text style={styles.walletHint}>关掉后，白云小姐不会自动写真实基金决定卡。</Text>
            </View>
            <Pressable
              onPress={() => updateWalletPreferenceForm('enabled', !walletPreferenceForm.enabled)}
              style={[styles.categoryChip, walletPreferenceForm.enabled ? styles.categoryChipActive : null]}
            >
              <Text style={walletPreferenceForm.enabled ? styles.categoryTextActive : styles.categoryText}>
                {walletPreferenceForm.enabled ? '开着' : '关着'}
              </Text>
            </Pressable>
          </View>
          <View style={styles.fundDetailGrid}>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>总预算</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateWalletPreferenceForm('budget', value)}
                placeholder="例如 100"
                style={styles.input}
                value={walletPreferenceForm.budget}
              />
            </View>
            <View style={styles.fundDetailItem}>
              <Text style={styles.fundDetailLabel}>舒服单笔金额</Text>
              <TextInput placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                onChangeText={(value) => updateWalletPreferenceForm('comfortSingleAmount', value)}
                placeholder="默认 10"
                style={styles.input}
                value={walletPreferenceForm.comfortSingleAmount}
              />
            </View>
          </View>
          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>风险偏好</Text>
            <View style={styles.categoryGrid}>
              {walletRiskProfileOptions.map((option) => (
                <Pressable
                  key={option.value}
                  onPress={() => updateWalletPreferenceForm('riskProfile', option.value)}
                  style={[styles.categoryChip, walletPreferenceForm.riskProfile === option.value ? styles.categoryChipActive : null]}
                >
                  <Text style={walletPreferenceForm.riskProfile === option.value ? styles.categoryTextActive : styles.categoryText}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>更想看的池子</Text>
            <View style={styles.categoryGrid}>
              {walletPreferredPoolOptions.map((option) => (
                <Pressable
                  key={option.value}
                  onPress={() => toggleWalletPreferredPool(option.value)}
                  style={[styles.categoryChip, walletPreferenceForm.preferredPools.includes(option.value) ? styles.categoryChipActive : null]}
                >
                  <Text style={walletPreferenceForm.preferredPools.includes(option.value) ? styles.categoryTextActive : styles.categoryText}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>暂时不想碰</Text>
            <View style={styles.categoryGrid}>
              {walletAvoidTypeOptions.map((option) => (
                <Pressable
                  key={option.value}
                  onPress={() => toggleWalletAvoidType(option.value)}
                  style={[styles.categoryChip, walletPreferenceForm.avoidTypes.includes(option.value) ? styles.categoryChipActive : null]}
                >
                  <Text style={walletPreferenceForm.avoidTypes.includes(option.value) ? styles.categoryTextActive : styles.categoryText}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.fundDetailSection}>
            <Text style={styles.fundDetailTitle}>最近的小钱钱计划</Text>
            <TextInput placeholderTextColor={colors.placeholder}
              multiline
              onChangeText={(value) => updateWalletPreferenceForm('tendency', value)}
              placeholder="例如：最近先稳一点，少看主题基金"
              style={[styles.input, styles.walletPlanTextArea]}
              value={walletPreferenceForm.tendency}
            />
          </View>
          <View style={styles.decisionActionRow}>
            <Pressable onPress={closeWalletPreferenceForm} style={styles.walletDismissButton}>
              <Text style={styles.walletDismissButtonText}>先不改</Text>
            </Pressable>
            <Pressable onPress={() => void saveWalletPreferencePlan()} style={styles.walletSaveButton}>
              <Text style={styles.walletSaveButtonText}>{walletLoading ? '保存中' : '保存计划'}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}
