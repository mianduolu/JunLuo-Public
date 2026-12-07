import type { ScreenName } from '../types/navigation';
import { colors } from '../theme/colors';

// Section groups used by the Settings screen. Order below is the display order
// inside each group; grouping never changes a route's destination.
export type AiSettingsGroup =
  | 'connection'
  | 'appearance-tools'
  | 'data-safety'
  | 'companion-life'
  | 'diagnostics';

// Six direct Settings entries, not another navigation hub.
export const aiSettingsSections = [
  { route: 'ai-settings', group: 'connection', title: '模型连接', description: '连接、模型分工与参数', accent: colors.familyConnection },
  { route: 'phone-manager', group: 'appearance-tools', title: '本机小管家', description: '手机权限、使用记录与名单', accent: colors.familySystem },
  { route: 'memory-settings', group: 'data-safety', title: '记忆设置', description: '主动记忆、检索与重排', accent: colors.familyCompanion },
  { route: 'proactive-settings', group: 'companion-life', title: '主动联系与生活', description: '主动消息、后台调用与生活开关', accent: colors.familyLife },
  { route: 'relationship-settings', group: 'companion-life', title: '相处与表情', description: '相处设定、关于我与表情包', accent: colors.familyCompanion },
  { route: 'ai-diagnostics', group: 'diagnostics', title: '答卷诊断与维护', description: '回复经过、坏卷与维护操作', accent: colors.familySystem },
] as const satisfies ReadonlyArray<{
  route: ScreenName;
  group: AiSettingsGroup;
  title: string;
  description: string;
  accent: string;
}>;

export type AiSettingsSection = typeof aiSettingsSections[number]['route'];

export function isAiSettingsSection(screen: ScreenName): screen is AiSettingsSection {
  return aiSettingsSections.some(section => section.route === screen);
}
