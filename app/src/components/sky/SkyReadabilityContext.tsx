import { createContext, useContext, type ReactNode } from 'react';

import type { SkyTheme } from '../../utils/sky';

/**
 * AppHeader 的文字色调：`light` = 深色文字压浅底，`dark` = 浅色文字压深底。
 * 与 `AppHeader` 既有的 `tone` 属性同一套语义。
 */
export type SkyHeaderTone = 'light' | 'dark';

export type SkyReadabilityValue = {
  /** 当前天空下页头应使用的 tone；页面不得自行计算天空。 */
  tone: SkyHeaderTone;
  /** App 根层唯一一份天空主题；页头据此推导自身底色与文字色。 */
  skyTheme: SkyTheme;
  /** 当前路由内容区纱幕不透明度（来自 `theme/skyPages.ts` 登记表）。 */
  scrimOpacity: number;
};

const SkyReadabilityContext = createContext<SkyReadabilityValue | null>(null);

/**
 * 天空可读性下发（SKY-C，`SKY_DECISIONS.md` §六 决定 7）。
 *
 * 由 `App.tsx` 在根层提供一次：`sky`、`weatherKind`、`readability` 只在 App
 * 计算（审计禁止页面自算天空），子页通过 `AppHeader` / `useSkyReadability`
 * 消费同一份结果。
 *
 * 没有 Provider 时（组件单测、独立预览）`useSkyReadability()` 返回 `null`，
 * `AppHeader` 退回既有的 `tone="light"` 行为，不改变 28 个已接入页面的调用。
 */
export function SkyReadabilityProvider({
  value,
  children,
}: {
  value: SkyReadabilityValue;
  children: ReactNode;
}) {
  return <SkyReadabilityContext.Provider value={value}>{children}</SkyReadabilityContext.Provider>;
}

export function useSkyReadability(): SkyReadabilityValue | null {
  return useContext(SkyReadabilityContext);
}
