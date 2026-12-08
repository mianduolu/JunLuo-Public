// Renders the interaction tree: zone -> entry -> route(s) -> in-page features.
// Data mirrors src/navigation/entries.ts and the 40 routes after the N4 split.
const fs = require('fs');
const path = require('path');

const OUT_SVG = path.resolve(__dirname, '..', '..', 'app', 'assets', 'diagrams', 'entry-tree.svg');

const C = {
  bg: '#F7FBFA',
  ink: '#384052',
  muted: '#697184',
  coral: '#FF9A8B',
  coralInk: '#AE4437',
  line: '#C9CFDA',
  zone: ['#F3F4F7', '#FFF1EC', '#EAF4FF', '#E8F6EB', '#F1EFF8'],
  zoneBorder: ['#8C94A6', '#FF9A8B', '#8FB3D9', '#7FB89A', '#8C94A6'],
};

// entry -> one or more routes, each with its own feature list
const TREE = [
  {
    zone: '根', note: '启动',
    entries: [
      { name: '首页', routes: [{ id: 'home', features: ['四区入口', '白云问候卡', '来说说话吧'] }] },
    ],
  },
  {
    zone: '白云', note: '陪伴',
    entries: [
      { name: '聊天', routes: [{ id: 'chat', features: ['消息收发', '聊天抽屉', '爱心语料', '搜索记录', '整理回忆', '工具回执', '语音通话'] }] },
      { name: '问候卡', routes: [{ id: 'assistant-diary', features: ['今日作息', '睡前记录', '此刻心情', '和你的关系', '此刻想要'] }] },
      { name: '爱心语料', routes: [{ id: 'favorites', features: ['按轮收藏', '打包导出'] }] },
      { name: '草稿箱', routes: [{ id: 'social-drafts', features: ['待看看', '归档', '发布'] }] },
      { name: '主动联系', routes: [{ id: 'proactive-settings', features: ['聊天通知', '后台模型', '省钱时段'] }] },
      { name: '相处与表情', routes: [{ id: 'relationship-settings', features: ['角色设定', '补充设定', '关于我', '表情包'] }] },
    ],
  },
  {
    zone: '生活', note: '记录',
    entries: [
      { name: '往来', routes: [{ id: 'letter', features: ['全部动态', '筛选', '标签', '发布', '待确认记忆'] }] },
      { name: '记忆', routes: [
        { id: 'memory', features: ['日历 · 钉住 · 活跃 · 全部 · 时间轴', '语义搜索'] },
        { id: 'memory-current-states', features: ['近况'] },
        { id: 'memory-understandings', features: ['认识 · 小仓鼠 / 自己'] },
        { id: 'memory-pending', features: ['待确认'] },
      ] },
      { name: '记账', routes: [{ id: 'expense', features: ['账本', '小金库', '本月 / 上月 / 近30天', '分类占比', '手动记一笔'] }] },
      { name: '日程', routes: [{ id: 'schedule', features: ['四象限', '清单', '模板', '习惯', '任务编辑', '提醒'] }] },
      { name: '共读', routes: [{ id: 'co-reading', features: ['书架', '节目单', '阅读器', '共读', '导出'] }] },
      {
        name: '与你', routes: [
          { id: 'period', features: ['身体日记', '纪念日', '交出手机'] },
          { id: 'theater', features: ['设定', '后台', '对话', '生成', '历史', '搜索', '锚点', '总结', '共创选择'] },
          { id: 'shiying', features: ['拾影', '记录', '回顾', '回填'] },
        ],
      },
      {
        name: '身体', routes: [
          { id: 'body', features: ['心率', '活动', '睡眠', '身体信号', '穿戴设备'] },
          { id: 'body-signal', features: ['扫描设备', '连接状态', '后台找回'] },
          { id: 'body-signal-activity', features: ['七天趋势', '24 小时记录'] },
          { id: 'body-signal-sleep', features: ['睡眠趋势', '心率参考'] },
        ],
      },
      {
        name: '感知', routes: [
          { id: 'camera-perception', features: ['待命观察', '开启预览', '单次动作'] },
          { id: 'camera-observation-history', features: ['观察记录'] },
          { id: 'nearby-world', features: ['附近世界', '一起状态', '后台心跳'] },
        ],
      },
    ],
  },
  {
    zone: '此刻', note: '当下模式',
    entries: [
      { name: '一起专注', routes: [{ id: 'focus', features: ['番茄钟 / 倒计时 / 正计时', '标签', '专注历史', '本次总结'] }] },
      { name: '现在该做', routes: [{ id: 'today-timeline', features: ['今日时间轴', '日期切换'] }] },
    ],
  },
  {
    zone: '我的', note: '配置与维护（设置是唯一入口，下挂 13 个路由）',
    entries: [
      {
        name: '设置',
        routes: [
          { id: 'settings', features: ['连接', '外观与工具', '数据与安全', '陪伴与生活', '诊断'] },
          { id: 'ai-settings', features: ['账号余额', '连接抽屉', '用途分工', '本地模型'] },
          { id: 'voice-call-settings', features: ['总开关', '来电能力', '音色与预算'] },
          { id: 'device-sync', features: ['双端同步', '后端地址', '同步身份'] },
          { id: 'appearance', features: ['字体', '背景模式', '时间文字', '标签文字'] },
          { id: 'tool-settings', features: ['37 个工具包', '筛选', '网页搜索测试'] },
          { id: 'phone-manager', features: ['读取权限', '小管家运行', '暂停'] },
          { id: 'backup', features: ['备份体检', '导出', '恢复'] },
          { id: 'secret-package', features: ['导出加密包', '导入'] },
          { id: 'ai-diagnostics', features: ['聊天答卷', '历史坏卷'] },
          { id: 'prompt-diagnostics', features: ['统一主动联系', '临时取证', '内在状态'] },
          { id: 'memory-settings', features: ['向量检索', '语义索引', '重排'] },
          { id: 'memory-maintenance', features: ['重复候选', '合并'] },
        ],
      },
    ],
  },
];

const W = 2560;
const rowH = 38;
const padX = 56;
const cols = { zone: padX, entry: 350, route: 676, feature: 1000 };
const ZONE_GAP = 46;

let y = 168;
const entryBlocks = [];
const zoneBlocks = [];

for (const zone of TREE) {
  const zoneStart = y;
  for (const entry of zone.entries) {
    const entryStart = y;
    const routeHeights = entry.routes.map((r) => Math.max(1, r.features.length) * rowH);
    const h = routeHeights.reduce((a, b) => a + b, 0) + (entry.routes.length - 1) * 10;
    entryBlocks.push({ entry, y: entryStart, h, routeHeights });
    y += h + 18;
  }
  zoneBlocks.push({ zone, startY: zoneStart, endY: y - 18 });
  y += ZONE_GAP;
}

const H = y + 56;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const textWidth = (s) => {
  let w = 0;
  for (const ch of s) w += /[\u4e00-\u9fa5]/.test(ch) ? 15 : 8.2;
  return w;
};

const p = [];
p.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="'Noto Sans CJK SC','Microsoft YaHei','PingFang SC',sans-serif">`);
p.push(`<rect width="${W}" height="${H}" fill="${C.bg}"/>`);
p.push(`<text x="${padX}" y="64" font-size="34" font-weight="700" fill="${C.ink}">君落 · 交互入口到功能</text>`);
p.push(`<text x="${padX}" y="98" font-size="17" fill="${C.muted}">四区（白云 / 生活 / 此刻 / 我的）→ 入口 → 路由 → 页内功能；40 个路由全量覆盖。</text>`);

// legend
p.push(`<g transform="translate(${W - 560},52)">`);
p.push(`<rect x="0" y="0" width="520" height="64" rx="12" fill="#FFFFFF" opacity="0.75" stroke="${C.line}"/>`);
p.push(`<circle cx="26" cy="22" r="4" fill="${C.coral}"/><text x="40" y="27" font-size="14" fill="${C.muted}">入口</text>`);
p.push(`<text x="110" y="27" font-size="14" font-family="ui-monospace,Consolas,monospace" fill="${C.coralInk}">route</text><text x="168" y="27" font-size="14" fill="${C.muted}">路由</text>`);
p.push(`<circle cx="226" cy="22" r="2.6" fill="${C.muted}"/><text x="238" y="27" font-size="14" fill="${C.muted}">页内功能</text>`);
p.push(`<text x="26" y="50" font-size="13" fill="${C.muted}">色块 = 信息架构区；线 = 可达关系（含过渡入口）</text>`);
p.push(`</g>`);

for (const [i, block] of zoneBlocks.entries()) {
  const top = block.startY - 26;
  const h = block.endY - block.startY + 46;
  p.push(`<rect x="${padX - 20}" y="${top}" width="${W - padX * 2 + 40}" height="${h}" rx="20" fill="${C.zone[i]}" opacity="0.6"/>`);
  p.push(`<rect x="${padX - 20}" y="${top}" width="6" height="${h}" rx="3" fill="${C.zoneBorder[i]}"/>`);
  p.push(`<text x="${cols.zone}" y="${block.startY + 2}" font-size="27" font-weight="700" fill="${C.ink}">${esc(block.zone.zone)}</text>`);
  p.push(`<text x="${cols.zone}" y="${block.startY + 28}" font-size="15" fill="${C.muted}">${esc(block.zone.note)}</text>`);
}

for (const [x, label] of [[cols.entry, '入口'], [cols.route, '路由'], [cols.feature, '页内功能']]) {
  p.push(`<text x="${x}" y="140" font-size="13" letter-spacing="1.5" fill="${C.muted}">${label}</text>`);
}

const link = (x1, y1, x2, y2, color, width) =>
  `<path d="M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}" fill="none" stroke="${color}" stroke-width="${width}" opacity="0.7"/>`;

for (const block of entryBlocks) {
  const { entry, y: ey, h, routeHeights } = block;
  const centerY = ey + h / 2 - rowH / 2 + 11;

  p.push(`<circle cx="${cols.entry - 14}" cy="${centerY}" r="4" fill="${C.coral}"/>`);
  p.push(`<text x="${cols.entry}" y="${centerY + 7}" font-size="19" font-weight="600" fill="${C.ink}">${esc(entry.name)}</text>`);

  // entry -> one spine, routes branch from it
  const spineX = cols.entry - 34;
  p.push(link(cols.entry - 12, centerY, spineX + 6, centerY, C.line, 1.8));
  if (entry.routes.length > 1) {
    p.push(`<path d="M${spineX},${centerY} L${spineX},${ey + 11} M${spineX},${centerY} L${spineX},${ey + h - rowH + 11}" stroke="${C.line}" stroke-width="1.6" opacity="0.7"/>`);
  }

  let ry = ey;
  entry.routes.forEach((route, ri) => {
    const rh = routeHeights[ri];
    const rCenter = ry + rh / 2 - rowH / 2 + 11;
    const fromX = entry.routes.length > 1 ? spineX : cols.entry - 12;
    p.push(link(fromX, rCenter, cols.route - 10, rCenter, C.line, 1.8));
    p.push(`<text x="${cols.route}" y="${rCenter + 6}" font-size="15.5" font-family="ui-monospace,Consolas,monospace" fill="${C.coralInk}">${esc(route.id)}</text>`);

    route.features.forEach((f, i) => {
      const fy = ry + i * rowH + 11;
      p.push(link(cols.route + textWidth(route.id) + 16, rCenter, cols.feature - 10, fy, C.line, 1.1));
      p.push(`<circle cx="${cols.feature - 10}" cy="${fy}" r="2.4" fill="${C.muted}"/>`);
      p.push(`<text x="${cols.feature}" y="${fy + 5}" font-size="15" fill="${C.muted}">${esc(f)}</text>`);
    });
    ry += rh + 10;
  });
}

p.push(`<text x="${padX}" y="${H - 24}" font-size="13" fill="${C.muted}">依据 src/navigation/entries.ts、types/navigation.ts（40 路由）、N4 拆分与页内组件清单生成；页内功能为端到端可见操作，不等同于文件数。</text>`);
p.push('</svg>');

fs.mkdirSync(path.dirname(OUT_SVG), { recursive: true });
fs.writeFileSync(OUT_SVG, p.join('\n'), 'utf8');
const featureTotal = TREE.flatMap((z) => z.entries).reduce((a, e) => a + e.routes.reduce((b, r) => b + r.features.length, 0), 0);
console.log(`wrote ${OUT_SVG} (${W}x${H}) entries=${entryBlocks.length} routes=${TREE.flatMap((z) => z.entries).reduce((a, e) => a + e.routes.length, 0)} features=${featureTotal}`);
