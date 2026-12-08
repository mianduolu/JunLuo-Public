#!/usr/bin/env node
/**
 * audit-ui-adoption.mjs — 自定义 chip / segment 样式、原生 Switch 与日期选择闸门
 *
 * 目的：
 *   1. 选中态的胶囊与分段控件必须走 src/ui 的 Chip / Segment，
 *      页面里不再各自定义 `chip*` / `segment*` 样式（DESIGN_LANGUAGE.md §4.3）；
 *   2. 开关必须走 src/ui 的 Toggle，页面里不再直接渲染原生 `<Switch>`（§4.6）；
 *   3. 日期 / 时间选择必须走 src/ui 的 DatePicker；富选择（范围、提醒、重复、
 *      农历、5 分钟步进）继续集中在 DateTimePickerSheet 一处，不得再新增
 *      另一套 DayPicker / WheelPicker / CalendarStrip 实现；
 *   4. 角色入口必须走 src/ui 的 CharacterButton（DESIGN_LANGUAGE.md §4.11）。
 *      这一项是**使用量统计**，不是违规闸门：新页面接入得越多越好，基线只用来
 *      显示增量。
 * 本脚本统计 `src/ui` 之外的这类实现，并与基线快照比较：数量不得增加，增加即失败。
 * CharacterButton 例外：只统计、不因增加而失败。
 *
 * 用法：
 *   node scripts/audit-ui-adoption.mjs           检查（默认，只读）
 *   node scripts/audit-ui-adoption.mjs --write   用当前代码重写基线
 *
 * 扫描范围：app/src/**\/*.{ts,tsx}
 *   - 跳过 node_modules 与以 . 开头的目录；
 *   - 跳过测试文件（*.test.ts[x] / *.spec.ts[x]、__tests__、__mocks__）；
 *   - 跳过 app/src/ui/（Chip / Segment / Toggle / DatePicker 原语自身就是唯一合法来源）。
 *
 * 匹配规则：
 *   - chip / segment：行首缩进不超过 6 个空格、键名以 chip / segment 开头的
 *     StyleSheet 样式定义（与 tools/arch-progress.cjs 口径一致）；
 *   - switch：任意 `<Switch` 开标签。只做文本匹配，不解析 AST；
 *   - picker：文件内出现 DateTimePicker / DayPicker / WheelPicker / CalendarStrip。
 *     按文件计数（与 tools/arch-progress.cjs 的 pickerFiles 口径一致）。
 *
 * 基线快照结构：
 *   {
 *     "generatedAt": ISO 时间,
 *     "commit": HEAD,
 *     "chip": { "files": [...], "total": n },
 *     "segment": { "files": [...], "total": n },
 *     "switch": { "files": [...], "total": n },
 *     "picker": { "files": [...], "total": n },
 *     "character": { "files": [...], "total": n }
 *   }
 *
 * 退出码：0 通过；1 数量增加或出现新文件；2 基线缺失或损坏。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, '..');
const repoDir = resolve(appDir, '..');
const srcDir = join(appDir, 'src');
const uiDir = join(srcDir, 'ui');
const baselinePath = join(scriptDir, 'ui-adoption-baseline.json');
const writeMode = process.argv.includes('--write');

const KINDS = [
  { key: 'chip', label: 'chip（Chip）', primitive: 'Chip', pattern: /^\s{0,6}(chip\w*)\s*:\s*\{/ },
  { key: 'segment', label: 'segment（Segment）', primitive: 'Segment', pattern: /^\s{0,6}(segment\w*)\s*:\s*\{/ },
  { key: 'switch', label: 'switch（Toggle）', primitive: 'Toggle', pattern: /<Switch\b/ },
  // Picker implementations are counted per file, matching tools/arch-progress.cjs.
  { key: 'picker', label: 'picker（DatePicker）', primitive: 'DatePicker', pattern: /(DateTimePicker|DayPicker|WheelPicker|CalendarStrip)/, once: true },
  // Adoption metric: each <CharacterButton> usage is a win, so growth is not a failure.
  { key: 'character', label: 'character（CharacterButton）', primitive: 'CharacterButton', pattern: /<(CharacterButton)\b/, adoption: true },
];

const SKIP_DIRS = new Set(['node_modules', '__tests__', '__mocks__', 'assets']);
const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx)$/;

// 已人工复核的例外：命中 chip*/segment* 启发式，但不是“选中态胶囊 / 分段控件”。
// key = `${仓库相对路径}:${样式名}`。只登记真误报；真问题必须改样式或接入原语。
// 仅参与 chip / segment 口径（picker / character 按文件或使用量计，不走样式键）。
// 登记项不再命中时打印 STALE，方便清理过期条目（与 audit-chip-wrap.mjs 同模式）。
const ALLOWED = new Map([
  ['app/src/screens/CameraObservationHistoryScreen.tsx:chips', '只读展示徽标行（画面可用性/把握度/人物），无选中态，不是选中态胶囊'],
  ['app/src/screens/CameraObservationHistoryScreen.tsx:chip', '相机观察只读徽标，领域紫色调，不是选中态胶囊'],
  ['app/src/camera/CameraVisionStructuredResultView.tsx:chips', '结构化结果只读展示徽标行，无选中态，不是选中态胶囊'],
  ['app/src/camera/CameraVisionStructuredResultView.tsx:chip', '相机结构化结果只读徽标，领域紫色调，不是选中态胶囊'],
  ['app/src/ai/assistantSharedExperienceRuntime.ts:segments', 'segments 是状态迁移数据字段（SharedExperienceBatch.segments），不是样式'],
  ['app/src/components/StartupSplash.tsx:segment', '开屏装饰分段（absolute Animated.View），不是分段控件'],
  ['app/src/reading/components/readingStyles.ts:segmentStatusRow', '阅读分段只读状态展示行，不是分段控件'],
  ['app/src/reading/components/readingStyles.ts:segmentStatusChip', '阅读分段状态徽标（theme.chip 着色），只读，不是分段控件'],
  ['app/src/reading/components/readingStyles.ts:segmentStatusText', '阅读分段状态文本，只读'],
  ['app/src/reading/components/readingStyles.ts:segmentStatusMeta', '阅读分段状态元文本，只读'],
]);

function walk(dir, out = []) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names.sort()) {
    if (name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(path, out);
    } else if ((name.endsWith('.ts') || name.endsWith('.tsx')) && !TEST_FILE_RE.test(name)) {
      out.push(path);
    }
  }
  return out;
}

function toRepoPath(file) {
  return relative(repoDir, file).split(sep).join('/');
}

function collect() {
  const result = Object.fromEntries(KINDS.map((kind) => [kind.key, { files: new Map(), total: 0 }]));
  const allowedHits = [];
  for (const file of walk(srcDir)) {
    if (file.startsWith(uiDir + sep)) continue;
    const repoPath = toRepoPath(file);
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    for (const kind of KINDS) {
      const entry = result[kind.key];
      if (kind.once) {
        const names = new Set();
        for (const line of lines) {
          const match = kind.pattern.exec(line);
          if (match) names.add(match[1] ?? match[0]);
        }
        if (names.size) {
          entry.total += 1;
          entry.files.set(repoPath, [...names]);
        }
        continue;
      }
      for (const line of lines) {
        const match = kind.pattern.exec(line);
        if (!match) continue;
        const styleKey = match[1] ?? 'Switch';
        if (kind.key === 'chip' || kind.key === 'segment') {
          const allowKey = `${repoPath}:${styleKey}`;
          if (ALLOWED.has(allowKey)) {
            allowedHits.push({ key: allowKey, reason: ALLOWED.get(allowKey) });
            continue;
          }
        }
        entry.total += 1;
        if (!entry.files.has(repoPath)) entry.files.set(repoPath, []);
        entry.files.get(repoPath).push(styleKey);
      }
    }
  }
  return { result, allowedHits };
}

function currentCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unknown';
  }
}

const collected = collect();
const current = collected.result;
const allowedHits = collected.allowedHits;
const matchedAllowedKeys = new Set(allowedHits.map((hit) => hit.key));
const staleAllowedKeys = [...ALLOWED.keys()].filter((key) => !matchedAllowedKeys.has(key));

if (allowedHits.length || staleAllowedKeys.length) {
  console.log(`已登记例外（chip / segment 口径）：命中 ${allowedHits.length} 处`);
  for (const hit of allowedHits) console.log(`  OK    ${hit.key}  ${hit.reason}`);
  for (const key of staleAllowedKeys) console.log(`  STALE ${key}  已登记例外不再命中，请删除该条登记`);
}

function summarize(entry) {
  return { files: [...entry.files.keys()].sort(), total: entry.total };
}

if (writeMode) {
  const payload = {
    generatedAt: new Date().toISOString(),
    commit: currentCommit(),
    ...Object.fromEntries(Object.entries(current).map(([key, entry]) => [key, summarize(entry)])),
  };
  writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`已写入基线：${toRepoPath(baselinePath)}`);
  console.log(`  commit：${payload.commit}`);
  for (const kind of KINDS) {
    const entry = payload[kind.key];
    console.log(`  ${kind.label}：${entry.files.length} 个文件 / ${entry.total} 处${kind.adoption ? '使用' : '定义'}`);
    for (const file of entry.files) console.log(`    ${file}`);
  }
  process.exit(0);
}

let baseline;
try {
  baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
} catch (error) {
  console.error(`无法读取基线快照 ${toRepoPath(baselinePath)}：${error.message}`);
  console.error('先运行：node app/scripts/audit-ui-adoption.mjs --write');
  process.exit(2);
}

console.log('自定义 chip / segment 样式、原生 Switch、日期选择与角色按钮审计（DESIGN_LANGUAGE.md §4.3、§4.6、§4.11）');
console.log('范围：app/src/**/*.{ts,tsx}（排除测试、src/ui、node_modules）');
console.log('口径：行首 ≤6 空格的 chip* / segment* 样式定义、任意 <Switch 开标签、按文件计的 picker 实现，以及 <CharacterButton 使用量');

let failed = false;
for (const kind of KINDS) {
  const entry = summarize(current[kind.key]);
  const base = baseline[kind.key] && typeof baseline[kind.key] === 'object'
    ? {
      files: Array.isArray(baseline[kind.key].files) ? baseline[kind.key].files : [],
      total: Number(baseline[kind.key].total ?? 0),
    }
    : { files: [], total: 0 };
  const baseFiles = new Set(base.files);

  if (kind.adoption) {
    const delta = entry.total - base.total;
    const change = delta > 0
      ? `↑ 新增 ${delta} 处使用`
      : delta < 0
        ? `↓ 减少 ${-delta} 处`
        : '与基线一致';
    console.log(
      `\n✓ ${kind.label}：${entry.files.length} 个文件 / ${entry.total} 处使用`
      + `（基线 ${base.files.length} 个文件 / ${base.total} 处，${change}）`,
    );
    for (const file of entry.files) {
      const names = current[kind.key].files.get(file);
      const flag = baseFiles.has(file) ? ' ' : ' NEW';
      console.log(`  ${flag} ${file}  ${names.join(', ')}`);
    }
    if (delta < 0) {
      console.log('  ↓ 使用量比基线少：确认没有页面退回自定义角色按钮，然后运行 --write 锁定。');
    }
    continue;
  }

  const newFiles = entry.files.filter((file) => !baseFiles.has(file));
  const grew = entry.total > base.total;

  const mark = grew || newFiles.length ? '✗' : '✓';
  console.log(
    `\n${mark} ${kind.label}：${entry.files.length} 个文件 / ${entry.total} 处定义`
    + `（基线 ${base.files.length} 个文件 / ${base.total} 处）`,
  );
  for (const file of entry.files) {
    const names = current[kind.key].files.get(file);
    const flag = baseFiles.has(file) ? ' ' : ' NEW';
    console.log(`  ${flag} ${file}  ${names.join(', ')}`);
  }
  if (grew) {
    failed = true;
    console.log(`  → 数量比基线多 ${entry.total - base.total} 处：请改用 src/ui 的 ${kind.primitive}，不要新增自定义实现。`);
  }
  if (newFiles.length) {
    failed = true;
    console.log(`  → 新增文件不在基线内：${newFiles.join(', ')}`);
  }
  if (!grew && entry.total < base.total) {
    console.log(`  ↓ 比基线少 ${base.total - entry.total} 处：可以运行 --write 锁定下降。`);
  }
}

if (failed) {
  console.log('\n结论：未通过。选中态胶囊 / 分段控件 / 开关 / 日期选择必须使用 src/ui 原语（Chip / Segment / Toggle / DatePicker）。');
  process.exit(1);
}
console.log('\n✓ 通过：src/ui 之外没有新增 chip / segment 样式、原生 Switch 或 picker 实现；CharacterButton 使用量已统计。');
