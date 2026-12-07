import type { ScreenName } from '../types/navigation';

/**
 * 九个首页入口的单一数据源（W1-b）。
 *
 * - `label` / `target` / `icon` 就是首页今天渲染的值；`icon` 是
 *   `assets/vector/images/` 下的文件名（不含扩展名）。
 * - `group` 对应首页的三块布局：`grid`（六个功能卡片）、`tool`（专注与
 *   现在该做）、`primary`（聊天）。
 * - `SUB_PAGES` 是每个路由的**直接下游**（深度 1），由
 *   `node app/tools/nav-graph.cjs` 生成。导航变化后重新运行该工具，把
 *   “paste into entries.ts” 一段贴回；工具会打印与本文件的漂移。
 *
 * 统计（2026-12-08，N4-a 拆出 body/theater/shiying 之后）：
 *   路由 40 个，全部映射到页面组件；直接跳转边 116 条。
 *   九个入口：
 *     往来 letter      icon-correspondence  grid     直达 2   可达 36  深度 5
 *     记忆 memory      icon-memory          grid     直达 5   可达 36  深度 4
 *     与你 period      icon-with-you        grid     直达 6   可达 36  深度 4
 *     记账 expense     icon-wallet          grid     直达 2   可达 36  深度 5
 *     日程 schedule    icon-schedule        grid     直达 3   可达 36  深度 5
 *     共读 co-reading  icon-gift            grid     直达 2   可达 36  深度 5
 *     专注 focus       icon-focus           tool     直达 1   可达 1   深度 1
 *     现在该做 today-timeline icon-timeline tool     直达 1   可达 1   深度 1
 *     聊天 chat        icon-chat-bubble     primary  直达 10  可达 36  深度 4
 *   共享：有下游的 37 个路由全部被至少两个入口共享（单个入口可达 36 个，
 *   不含自身），没有只属于一个入口的路由。
 *   两个中转站是聊天抽屉（五个目标：近况、认识、爱心语料、记忆本、返回主页）
 *   与设置页（18 个目标）。N1-a 已把抽屉里的往来/与你/日程/模型连接移除；
 *   它们仍可从首页到达（三项是首页网格入口，模型连接经首页 → 设置）。
 *   聊天页自身仍直达 expense/letter/schedule/assistant-diary（会话内动作，
 *   不是抽屉入口），因此 chat 行的直达数高于抽屉目标数。
 *   不属于任何入口下游：focus、today-timeline（本身是入口，只从主页进入）、
 *   body-signal-sleep（全仓库没有 navigate('body-signal-sleep')）。
 *   N4-a 后，“与你”抽屉里的身体数据 / 小剧场 / 拾荧改为跳转独立路由
 *   （period 直达 3 个新路由；body 直达 period / body-signal*）。
 *   统计规则：home 只作为返回根，不作为中转继续展开，否则九个入口互相可达。
 */
export type HomeEntry = {
  key: string;
  label: string;
  target: ScreenName;
  icon: string;
  group: 'grid' | 'tool' | 'primary';
};

export const HOME_ENTRIES: readonly HomeEntry[] = [
  { key: 'letter', label: '往来', target: 'letter', icon: 'icon-correspondence', group: 'grid' },
  { key: 'memory', label: '记忆', target: 'memory', icon: 'icon-memory', group: 'grid' },
  { key: 'period', label: '与你', target: 'period', icon: 'icon-with-you', group: 'grid' },
  { key: 'expense', label: '记账', target: 'expense', icon: 'icon-wallet', group: 'grid' },
  { key: 'schedule', label: '日程', target: 'schedule', icon: 'icon-schedule', group: 'grid' },
  { key: 'co-reading', label: '共读', target: 'co-reading', icon: 'icon-gift', group: 'grid' },
  { key: 'focus', label: '专注', target: 'focus', icon: 'icon-focus', group: 'tool' },
  { key: 'today-timeline', label: '现在该做', target: 'today-timeline', icon: 'icon-timeline', group: 'tool' },
  { key: 'chat', label: '聊天', target: 'chat', icon: 'icon-chat-bubble', group: 'primary' },
];

export const SUB_PAGES: Record<ScreenName, ScreenName[]> = {
  home: ['chat', 'memory', 'expense', 'period', 'focus', 'letter', 'co-reading', 'schedule', 'assistant-diary', 'today-timeline', 'settings'],
  chat: ['home', 'favorites', 'memory', 'memory-current-states', 'memory-understandings', 'expense', 'letter', 'schedule', 'assistant-diary', 'ai-settings'],
  favorites: ['chat'],
  memory: ['home', 'chat', 'memory-maintenance', 'memory-current-states', 'memory-understandings', 'memory-pending', 'letter', 'ai-settings'],
  'memory-maintenance': ['settings'],
  'memory-current-states': ['chat', 'memory'],
  'memory-understandings': ['chat', 'memory'],
  'memory-pending': ['chat', 'memory'],
  expense: ['home', 'chat'],
  period: ['home', 'chat', 'body', 'theater', 'shiying', 'phone-manager'],
  body: ['period', 'body-signal', 'body-signal-activity'],
  theater: ['period'],
  shiying: ['period'],
  focus: ['home'],
  letter: ['home', 'chat'],
  'co-reading': ['home', 'chat'],
  schedule: ['home', 'chat', 'co-reading'],
  'assistant-diary': ['home'],
  'social-drafts': ['settings'],
  'today-timeline': ['home'],
  settings: ['home', 'memory-maintenance', 'social-drafts', 'device-sync', 'tool-settings', 'appearance', 'ai-settings', 'ai-diagnostics', 'phone-manager', 'memory-settings', 'proactive-settings', 'relationship-settings', 'voice-call-settings', 'camera-perception', 'nearby-world', 'body-signal', 'backup', 'secret-package'],
  'device-sync': ['settings', 'tool-settings'],
  'tool-settings': ['settings'],
  appearance: ['settings'],
  'ai-settings': ['period', 'settings', 'prompt-diagnostics'],
  'ai-diagnostics': ['period', 'settings', 'prompt-diagnostics'],
  'phone-manager': ['period', 'settings', 'prompt-diagnostics'],
  'memory-settings': ['period', 'settings', 'prompt-diagnostics'],
  'proactive-settings': ['period', 'settings', 'prompt-diagnostics'],
  'relationship-settings': ['period', 'settings', 'prompt-diagnostics'],
  'prompt-diagnostics': ['ai-diagnostics'],
  'voice-call-settings': ['settings'],
  'camera-perception': ['chat', 'settings', 'camera-observation-history'],
  'camera-observation-history': ['camera-perception'],
  'nearby-world': ['settings'],
  'body-signal': ['body', 'settings'],
  'body-signal-activity': ['period', 'body'],
  'body-signal-sleep': ['period', 'body'],
  backup: ['settings'],
  'secret-package': ['settings'],
};
