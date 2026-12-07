#!/usr/bin/env node
/**
 * audit-raw-colors.mjs — 字面色静态审计（DESIGN_LANGUAGE.md §2 / §12.4）
 *
 * 目的：统计 app/src 下页面代码直接写死的颜色（#RGB[A] / #RRGGBB[AA]、rgb()/rgba()），
 * 与 raw-color-baseline.json 快照比较，阻止迁移过程中新增字面色。
 *
 * 用法：
 *   node scripts/audit-raw-colors.mjs           检查（默认，只读）
 *   node scripts/audit-raw-colors.mjs --write   以当前代码重新生成基线快照
 *
 * 扫描范围：app/src/**\/*.{ts,tsx}
 *   - 跳过 node_modules 与以 . 开头的目录；
 *   - 跳过测试文件（*.test.ts[x] / *.spec.ts[x]、__tests__、__mocks__）；
 *   - 跳过 app/src/theme/（colors.ts 等颜色定义文件本身是 token 的来源）。
 *
 * 匹配规则与误判过滤（均为逐行简单规则，不解析 AST）：
 *   1. 先剥离注释再计数：块注释（斜杠加星号）与行注释（双斜杠）都不计入，
 *      因此被注释掉的旧颜色不算；字符串内的双斜杠（如 https://）不当注释。
 *   2. 字面色匹配 /#[0-9A-Fa-f]{3,8}\b/ 与 /\brgba?\(/i；计数单位是“出现次数”。
 *      十六进制只接受 3/4/6/8 位（#5、#12345 这类非法长度不计）。
 *   3. # 的非颜色用途过滤：
 *      - HTML/XML 实体：紧挨 # 前面是 &（如 &#123;、&#x1F600;）；
 *      - URL 锚点：同一行 # 之前出现 http://、https://、ftp://、www.、mailto:；
 *      - 路径/片段：紧挨 # 前面是 / 或字母数字（如 a#b）；
 *      - 标记/编号：十六进制串后面紧跟 -（如模型消息标记 #5F2-1），不当颜色；
 *      - #section、#tag 这类锚点因含非十六进制字符，正则本身就不匹配。
 *   4. rgb()/rgba() 无锚点歧义，只跳过括号内为空或明显不是颜色的写法（如散文里的 “rgba(…)”）。
 *      模板字符串 rgba(${r},…) 与变量写法照常计入。
 *
 * 基线快照结构：
 *   { "generatedAt": ISO 时间, "commit": HEAD, "files": { "app/src/...": 次数 }, "total": 总数 }
 * 只记录次数大于 0 的文件；total 为全部次数之和。
 *
 * 退出码：0 通过；1 发现新增/增长；2 基线缺失或损坏。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(scriptDir, '..');
const repoDir = resolve(appDir, '..');
const srcDir = join(appDir, 'src');
const themeDir = join(srcDir, 'theme');
const baselinePath = join(scriptDir, 'raw-color-baseline.json');
const writeMode = process.argv.includes('--write');

const HEX_RE = /#[0-9A-Fa-f]{3,8}\b/g;
const RGB_RE = /\brgba?\(/gi;
const URL_BEFORE_HASH = /(?:https?:\/\/|ftp:\/\/|www\.|mailto:)[^\s'"`]*$/i;
const SKIP_DIRS = new Set(['node_modules', '__tests__', '__mocks__']);
const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx)$/;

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

/**
 * 逐字符剥离注释，保留字符串内容与换行。
 * 字符串（单/双引号、模板串）内的 // 不会被当成注释，避免截断 URL。
 */
function stripComments(source) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    // 行注释：双斜杠，且前一个字符不是冒号（保留 https://、ftp:// 等协议）。
    if (ch === '/' && next === '/' && source[i - 1] !== ':') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function isHashColor(line, match) {
  const index = match.index;
  const run = match[0].slice(1);
  if (![3, 4, 6, 8].includes(run.length)) return false;
  // 后面紧跟 - 的是标记/编号（如 #5F2-1），不是颜色。
  if (line[index + match[0].length] === '-') return false;
  const prev = index > 0 ? line[index - 1] : '';
  if (prev === '&' || prev === '/' || /[0-9A-Za-z]/.test(prev)) return false;
  if (URL_BEFORE_HASH.test(line.slice(0, index))) return false;
  return true;
}

function isRgbColor(line, index) {
  const prev = index > 0 ? line[index - 1] : '';
  if (/[0-9A-Za-z_]/.test(prev)) return false;
  let i = line.indexOf('(', index) + 1;
  while (i < line.length && /\s/.test(line[i])) i += 1;
  const first = line[i];
  return first !== undefined && first !== ')' && first !== ';' && first !== ',';
}

function countRawColors(source) {
  const code = stripComments(source);
  let count = 0;
  for (const line of code.split('\n')) {
    for (const match of line.matchAll(HEX_RE)) {
      if (isHashColor(line, match)) count += 1;
    }
    for (const match of line.matchAll(RGB_RE)) {
      if (isRgbColor(line, match.index)) count += 1;
    }
  }
  return count;
}

function toRepoPath(file) {
  return relative(repoDir, file).split(sep).join('/');
}

function collectCounts() {
  const counts = new Map();
  for (const file of walk(srcDir)) {
    if (file === join(themeDir, 'colors.ts') || file.startsWith(themeDir + sep)) continue;
    const count = countRawColors(readFileSync(file, 'utf8'));
    if (count > 0) counts.set(toRepoPath(file), count);
  }
  return counts;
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

function shortCommit(commit) {
  return typeof commit === 'string' && commit.length > 10 ? commit.slice(0, 10) : String(commit);
}

function printTop(counts, limit = 10) {
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit);
  if (top.length === 0) return;
  console.log(`\n前 ${top.length} 个字面色最多的文件：`);
  const width = String(top[0][1]).length;
  for (const [file, count] of top) console.log(`  ${String(count).padStart(width)}  ${file}`);
}

function summarize(counts) {
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  return { total, fileCount: counts.size };
}

const current = collectCounts();
const { total: currentTotal, fileCount: currentFileCount } = summarize(current);

if (writeMode) {
  const payload = {
    generatedAt: new Date().toISOString(),
    commit: currentCommit(),
    files: Object.fromEntries(current),
    total: currentTotal,
  };
  writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`已写入基线：${toRepoPath(baselinePath)}`);
  console.log(`  生成时间：${payload.generatedAt}`);
  console.log(`  commit：${payload.commit}`);
  console.log(`  ${currentFileCount} 个文件 / ${currentTotal} 处字面色`);
  printTop(current);
  process.exit(0);
}

let baseline;
try {
  baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
} catch (error) {
  console.error(`无法读取基线快照 ${toRepoPath(baselinePath)}：${error.message}`);
  console.error('先运行：node app/scripts/audit-raw-colors.mjs --write');
  process.exit(2);
}

const baselineFiles = baseline.files && typeof baseline.files === 'object' ? baseline.files : {};
const baselineTotal =
  typeof baseline.total === 'number'
    ? baseline.total
    : Object.values(baselineFiles).reduce((sum, n) => sum + (Number(n) || 0), 0);
const baselineFileCount = Object.keys(baselineFiles).length;
const baselineCommit = shortCommit(baseline.commit);
const headCommit = shortCommit(currentCommit());

console.log('字面色审计（DESIGN_LANGUAGE.md §2 / §12.4）');
console.log(`范围：app/src/**/*.{ts,tsx}（排除测试、app/src/theme、node_modules）`);
console.log(`口径：字面色出现次数；基线 ${toRepoPath(baselinePath)}`);
console.log(`基线：${baselineFileCount} 个文件 / ${baselineTotal} 处（commit ${baselineCommit}）`);
console.log(`当前：${currentFileCount} 个文件 / ${currentTotal} 处`);
if (baselineCommit !== headCommit && baselineCommit !== 'unknown' && headCommit !== 'unknown') {
  console.log(`提示：基线 commit 与当前 HEAD（${headCommit}）不同，比较结果可能包含其他改动。`);
}
printTop(current);

const violations = [];
for (const [file, count] of [...current.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const base = Number(baselineFiles[file] ?? 0);
  if (count > base) {
    violations.push({ file, base, count, kind: baselineFiles[file] === undefined ? 'new' : 'increase' });
  }
}
const cleared = Object.keys(baselineFiles).filter((file) => !current.has(file));

let failed = false;
if (violations.length > 0) {
  failed = true;
  const added = violations.reduce((sum, v) => sum + (v.count - v.base), 0);
  console.log(`\n✗ 发现 ${violations.length} 个文件新增字面色，共 +${added} 处（不得新增，先在 colors.ts 定义角色）：`);
  for (const v of violations) {
    const label = v.kind === 'new' ? '新增文件' : '次数增长';
    console.log(`  [${label}] ${v.file}  基线 ${v.base} → 当前 ${v.count}`);
  }
}

if (currentTotal < baselineTotal) {
  console.log(
    `\n↓ 总字面色 ${currentTotal} 处，低于基线 ${baselineTotal} 处：可更新基线以锁定下降（不算违规，运行 --write 锁定）。`,
  );
  if (cleared.length > 0) console.log(`  其中 ${cleared.length} 个基线文件已不再含字面色。`);
} else if (currentTotal > baselineTotal) {
  console.log(`\n↑ 总字面色 ${currentTotal} 处，高于基线 ${baselineTotal} 处（+${currentTotal - baselineTotal}）。`);
} else {
  console.log(`\n总字面色与基线持平：${baselineTotal} 处。`);
}

if (failed) {
  console.log('\n结论：未通过。请把颜色映射到 colors.ts 中的现有角色，或先新增角色再引用。');
  process.exit(1);
}
console.log('\n✓ 通过：没有新增或增长的字面色。');
