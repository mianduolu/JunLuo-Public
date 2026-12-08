import type { ScreenName } from '../types/navigation';

/**
 * 导航入口的单一数据源。
 *
 * 四区（HOME_REDESIGN.md）：首页只保留四个入口，旧九宫格落在
 * `life` / `now` 两个枢纽页里。
 *
 * - `HOME_ZONES` 是首页四区：白云 `chat`、生活 `life`、此刻 `now`、我的 `settings`。
 *   每项带 `hint`（首页卡片的第二行）与 `icon`（`assets/vector/images/` 下的
 *   文件名，不含扩展名）。
 * - `HOME_ENTRIES` 仍是 `nav-graph.cjs` 读取的首页入口数组；N2 完成前保持旧
 *   九项，首页替换为四区后与 `HOME_ZONES` 同源。
 * - `LIFE_HUB_ENTRIES` / `NOW_HUB_ENTRIES` 是两个枢纽页的行数据。枢纽页用
 *   文字行承载旧入口，不再复制首页插画卡片。
 * - `SUB_PAGES` 是每个路由的**直接下游**（深度 1），由
 *   `node app/tools/nav-graph.cjs` 生成。导航变化后重新运行该工具，把
 *   “paste into entries.ts” 一段贴回；工具会打印与本文件的漂移。
 *
 * 统计（2026-12-08，加入 `life` / `now` 两个枢纽后）：
 *   路由 42 个，全部映射到页面组件。
 *   首页四区（大图标 + 小图标行，共 9 种原手绘插画，见 HOME_REDESIGN.md）：
 *     白云 chat      icon-chat-bubble                       直接下游 10
 *     生活 life      icon-memory + 往来/记账/日程/共读      直接下游 10
 *     此刻 now       icon-focus + icon-timeline             直接下游 2
 *     我的 settings  icon-profile-gear（手绘齿轮）          直接下游 18
 *   生活枢纽：往来 letter、记忆 memory、记账 expense、日程 schedule、共读
 *   co-reading、与你 period、身体 body、感知（白云的视线 camera-perception、
 *   观测历史 camera-observation-history、附近世界 nearby-world）。
 *   此刻枢纽：一起专注 focus、现在该做 / 今天的时间轴 today-timeline。
 */

/**
 * 首页可见的九种原手绘图标。旧九宫格的每个入口都在首页保留自己的插画：
 * 白云（聊天）、记忆、往来、记账、日程、共读、专注、时间轴、手绘齿轮。
 */
export type HomeIconName =
  | 'icon-chat-bubble'
  | 'icon-memory'
  | 'icon-correspondence'
  | 'icon-wallet'
  | 'icon-schedule'
  | 'icon-gift'
  | 'icon-focus'
  | 'icon-timeline'
  | 'icon-profile-gear';

export type HomeEntry = {
  key: string;
  label: string;
  target: ScreenName;
  icon: string;
  group: 'zone' | 'grid' | 'tool' | 'primary';
};

export type HomeZoneKey = 'baiyun' | 'life' | 'now' | 'profile';

export type HomeZone = HomeEntry & {
  key: HomeZoneKey;
  /** 卡内大图标（该区的代表入口）。 */
  icon: HomeIconName;
  /** 卡内小图标行：该区直接承载的其余入口，全部用原 SVG。 */
  subIcons: readonly HomeIconName[];
  group: 'zone';
  /** 首页卡片第二行；极矮屏会隐藏。 */
  hint: string;
};

/**
 * 首页四区，顺序就是屏幕上的顺序（2×2 阅读顺序 / 1×4 横排）。
 * 大图标 + 小图标行合计 9 种不同插画，保住旧九宫格每个入口的辨识度。
 */
export const HOME_ZONES: readonly HomeZone[] = [
  {
    key: 'baiyun',
    label: '白云',
    target: 'chat',
    icon: 'icon-chat-bubble',
    subIcons: [],
    group: 'zone',
    hint: '说说话',
  },
  {
    key: 'life',
    label: '生活',
    target: 'life',
    icon: 'icon-memory',
    subIcons: ['icon-correspondence', 'icon-wallet', 'icon-schedule', 'icon-gift'],
    group: 'zone',
    hint: '记录与身体',
  },
  {
    key: 'now',
    label: '此刻',
    target: 'now',
    icon: 'icon-focus',
    subIcons: ['icon-timeline'],
    group: 'zone',
    hint: '专注与时间',
  },
  {
    key: 'profile',
    label: '我的',
    target: 'settings',
    icon: 'icon-profile-gear',
    subIcons: [],
    group: 'zone',
    hint: '设置与外观',
  },
];

/**
 * `nav-graph.cjs` 的首页入口数组。首页已替换为四区，所以本数组与
 * `HOME_ZONES` 同源（同源避免注册表与屏幕各自维护一份）。
 */
export const HOME_ENTRIES: readonly HomeEntry[] = HOME_ZONES;

// ---------------------------------------------------------------- 生活枢纽

export const LIFE_HUB_SECTIONS = [
  { key: 'records', label: '生活中留下的' },
  { key: 'together', label: '和你一起的' },
  { key: 'perception', label: '白云看到的' },
] as const;

export type LifeHubSection = (typeof LIFE_HUB_SECTIONS)[number]['key'];

export type LifeHubKey =
  | 'letter'
  | 'memory'
  | 'expense'
  | 'schedule'
  | 'co-reading'
  | 'period'
  | 'body'
  | 'camera-perception'
  | 'camera-observation-history'
  | 'nearby-world';

export type LifeHubEntry = {
  key: LifeHubKey;
  label: string;
  description: string;
  target: ScreenName;
  icon: string;
  section: LifeHubSection;
};

/**
 * 生活枢纽的直接入口。图标复用现有矢量图：往来/记忆/记账/日程/共读/与你
 * 各有原图标；身体沿用“与你”，感知沿用专注（视线）/ 时间轴（观测历史）/
 * 记忆（附近世界），不新增第三方图标。
 */
export const LIFE_HUB_ENTRIES: readonly LifeHubEntry[] = [
  {
    key: 'letter',
    label: '往来',
    description: '收到的信、写出去的话',
    target: 'letter',
    icon: 'icon-correspondence',
    section: 'records',
  },
  {
    key: 'memory',
    label: '记忆',
    description: '近况、认识与待确认',
    target: 'memory',
    icon: 'icon-memory',
    section: 'records',
  },
  {
    key: 'expense',
    label: '记账',
    description: '小账本和日常花销',
    target: 'expense',
    icon: 'icon-wallet',
    section: 'records',
  },
  {
    key: 'schedule',
    label: '日程',
    description: '安排、提醒和今天的事',
    target: 'schedule',
    icon: 'icon-schedule',
    section: 'records',
  },
  {
    key: 'co-reading',
    label: '共读',
    description: '一起读过的书和书架',
    target: 'co-reading',
    icon: 'icon-gift',
    section: 'records',
  },
  {
    key: 'period',
    label: '与你',
    description: '相处、身体日记和小剧场',
    target: 'period',
    icon: 'icon-with-you',
    section: 'together',
  },
  {
    key: 'body',
    label: '身体',
    description: '手环传来的身体数据',
    target: 'body',
    icon: 'icon-with-you',
    section: 'together',
  },
  {
    key: 'camera-perception',
    label: '白云的视线',
    description: '镜头感知与观察权限',
    target: 'camera-perception',
    icon: 'icon-focus',
    section: 'perception',
  },
  {
    key: 'camera-observation-history',
    label: '观测历史',
    description: '白云看过并留下的观察',
    target: 'camera-observation-history',
    icon: 'icon-timeline',
    section: 'perception',
  },
  {
    key: 'nearby-world',
    label: '附近世界',
    description: '附近的地点与天气',
    target: 'nearby-world',
    icon: 'icon-memory',
    section: 'perception',
  },
];

// ---------------------------------------------------------------- 此刻枢纽

export type NowHubKey = 'focus' | 'today-timeline';

export type NowHubEntry = {
  key: NowHubKey;
  label: string;
  description: string;
  target: ScreenName;
  icon: string;
  section: 'now';
};

/**
 * 此刻枢纽：一起专注，以及“现在该做 / 今天的时间轴”同一个页面。
 */
export const NOW_HUB_ENTRIES: readonly NowHubEntry[] = [
  {
    key: 'focus',
    label: '一起专注',
    description: '和白云小姐一起安静做一件事',
    target: 'focus',
    icon: 'icon-focus',
    section: 'now',
  },
  {
    key: 'today-timeline',
    label: '现在该做',
    description: '今天已经发生和还没发生的时间轴',
    target: 'today-timeline',
    icon: 'icon-timeline',
    section: 'now',
  },
];

export const SUB_PAGES: Record<ScreenName, ScreenName[]> = {
  home: ['life', 'now', 'chat', 'focus', 'assistant-diary', 'settings'],
  life: ['home', 'letter', 'memory', 'expense', 'period', 'body', 'schedule', 'co-reading', 'camera-perception', 'camera-observation-history', 'nearby-world'],
  now: ['home', 'focus', 'today-timeline'],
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
