#!/usr/bin/env node
// Static release-configuration checks for the public JunLuo tree.
// Run from app/: node scripts/verify-release-config.mjs
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
const exists = (path) => existsSync(resolve(repoRoot, path));

const DATABASES = [
  'junluo-memory.db', 'junluo-schedule.db', 'junluo-todo.db', 'junluo-expense.db',
  'junluo-focus.db', 'junluo-period.db', 'junluo-theater.db', 'junluo-phone-activity.db',
  'junluo-body-signal.db', 'junluo-shiying.db', 'junluo-camera-observation.db',
  'junluo-sync.db', 'junluo-sync-v2.db', 'RKStorage',
];

const USER_FILE_DIRECTORIES = [
  'voice-messages', 'gift-originals', 'post-images', 'together-walked', 'reading',
  'baiyun-stickers', 'shiying-media', 'tool-file-cache', 'junluo-sync-objects-v1',
  'backgrounds', 'memory-duplicate-cleanup-rollback', 'backup-snapshots',
];

const checks = [];
const warnings = [];
function check(name, fn) {
  try {
    const detail = fn();
    checks.push({ name, ok: true, detail: detail || 'ok' });
  } catch (error) {
    checks.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

check('backup-rules-cover-all-databases', () => {
  const legacy = read('app/android/app/src/main/res/xml/junluo_backup_rules.xml');
  const modern = read('app/android/app/src/main/res/xml/junluo_data_extraction_rules.xml');
  const missing = [];
  for (const db of DATABASES) {
    for (const sidecar of ['', '-wal', '-shm']) {
      const name = db + sidecar;
      if ((legacy.match(new RegExp(`path="${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g')) || []).length < 1) missing.push(`legacy:${name}`);
      if ((modern.match(new RegExp(`path="${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g')) || []).length < 2) missing.push(`modern:${name}`);
    }
  }
  if (missing.length) throw new Error(`missing excludes: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`);
  return `${DATABASES.length} databases × sidecars excluded from legacy and modern backup`;
});

check('backup-rules-cover-user-files', () => {
  const legacy = read('app/android/app/src/main/res/xml/junluo_backup_rules.xml');
  const modern = read('app/android/app/src/main/res/xml/junluo_data_extraction_rules.xml');
  const missing = [];
  for (const dir of USER_FILE_DIRECTORIES) {
    const needle = `domain="file" path="${dir}"`;
    if (!legacy.includes(needle)) missing.push(`legacy:${dir}`);
    if ((modern.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length < 2) missing.push(`modern:${dir}`);
  }
  if (missing.length) throw new Error(`missing file excludes: ${missing.slice(0, 8).join(', ')}`);
  return `${USER_FILE_DIRECTORIES.length} user-media/tool directories excluded from backup`;
});

check('abi-splits-enabled', () => {
  const gradle = read('app/android/app/build.gradle');
  if (!/splits\s*\{[\s\S]*?abi\s*\{[\s\S]*?universalApk\s+false/.test(gradle)) throw new Error('ABI splits with universalApk=false not found');
  for (const abi of ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64']) if (!gradle.includes(`'${abi}'`)) throw new Error(`missing ABI ${abi}`);
  return 'four ABI splits, no universal APK';
});

check('release-signing-not-debug', () => {
  const gradle = read('app/android/app/build.gradle');
  const buildTypes = /buildTypes\s*\{([\s\S]*?)\n\s*\}\s*\n\s*packagingOptions/.exec(gradle)?.[1] ?? '';
  const releaseIndex = buildTypes.indexOf('release {');
  if (releaseIndex < 0) throw new Error('release buildType not found');
  const releaseBlock = buildTypes.slice(releaseIndex);
  if (/signingConfigs\.debug/.test(releaseBlock)) throw new Error('release buildType still references signingConfigs.debug');
  if (!gradle.includes('junluoReleaseStoreFile')) throw new Error('junluoReleaseStoreFile hook missing');
  if (!gradle.includes('verifyReleaseSigning')) throw new Error('verifyReleaseSigning task missing');
  return 'release requires a local key; debug fallback removed';
});

check('node-version-pinned', () => {
  const nvmrc = read('.nvmrc').trim();
  const pkg = JSON.parse(read('app/package.json'));
  if (!/^2[0-2]$/.test(nvmrc)) throw new Error(`unexpected .nvmrc: ${nvmrc}`);
  if (!pkg.engines?.node) throw new Error('package.json engines.node missing');
  return `.nvmrc=${nvmrc}, engines=${pkg.engines.node}`;
});

check('single-lockfile', () => {
  if (exists('app/pnpm-lock.yaml')) throw new Error('pnpm-lock.yaml still present');
  if (!exists('app/package-lock.json')) throw new Error('package-lock.json missing');
  return 'npm lockfile only';
});

check('candidate-barrel-removed', () => {
  if (exists('app/src/sync/index.candidate.ts')) throw new Error('sync/index.candidate.ts still present');
  return 'no duplicate sync barrel';
});

check('native-templates-match-checked-in-sources', () => {
  const normalize = (text) => text
    .replace(/\r\n/g, '\n')
    .replace(/__PACKAGE_NAME__/g, 'com.anonymous.junluo')
    .replace(/\{packageName\}/g, 'com.anonymous.junluo')
    .trimEnd();
  const pairs = [];
  const camTemplateDir = resolve(repoRoot, 'app/plugins/withJunLuoCameraAndroid/templates/main');
  for (const file of readdirSync(camTemplateDir)) {
    if (file.endsWith('.kt')) pairs.push([
      `app/plugins/withJunLuoCameraAndroid/templates/main/${file}`,
      `app/android/app/src/main/java/com/anonymous/junluo/camera/${file}`,
    ]);
  }
  const recentTemplateDir = resolve(repoRoot, 'app/plugins/withJunLuoRecentDeviceUseAndroid/templates');
  for (const file of readdirSync(recentTemplateDir)) {
    if (file.endsWith('.kt')) pairs.push([
      `app/plugins/withJunLuoRecentDeviceUseAndroid/templates/${file}`,
      `app/android/app/src/main/java/com/anonymous/junluo/recentuse/${file}`,
    ]);
  }
  const callTemplateDir = resolve(repoRoot, 'app/plugins/incoming-call/android');
  for (const file of readdirSync(callTemplateDir)) {
    if (file.endsWith('.java')) pairs.push([
      `app/plugins/incoming-call/android/${file}`,
      `app/android/app/src/main/java/com/anonymous/junluo/incomingcall/${file}`,
    ]);
  }
  const drift = pairs.filter(([a, b]) => {
    if (!exists(b)) return true;
    const left = normalize(read(a));
    const right = normalize(read(b));
    return createHash('sha256').update(left).digest('hex') !== createHash('sha256').update(right).digest('hex');
  });
  if (drift.length) throw new Error(`template drift: ${drift.map(([a]) => relative(repoRoot, resolve(repoRoot, a))).join(', ')}`);
  return `${pairs.length} native template pairs normalized and matched`;
});

check('no-root-sync-barrel-imports', () => {
  const srcDir = resolve(repoRoot, 'app/src');
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'sync') walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const text = readFileSync(full, 'utf8');
        if (/from ['"](?:\.\.\/)+sync['"]/.test(text)) hits.push(relative(repoRoot, full));
      }
    }
  };
  walk(srcDir);
  if (hits.length) throw new Error(`root sync barrel imported by: ${hits.slice(0, 6).join(', ')}`);
  return 'app code imports sync modules directly; root 427-export barrel is not imported';
});

check('barrel-and-app-import-budget', () => {
  const barrel = read('app/src/sync/index.ts');
  const exports = (barrel.match(/^export \*/gm) || []).length;
  const app = read('app/App.tsx');
  const imports = (app.match(/^import /gm) || []).length;
  if (exports > 427) throw new Error(`sync barrel grew to ${exports} exports (budget 427)`);
  if (imports > 97) throw new Error(`App.tsx grew to ${imports} imports (budget 97; +3 for root sky layer, weather fact, sky registry; +1 for the sky readability context; +2 for the life/now hub screens)`);
  return `sync exports=${exports}/427, App imports=${imports}/97`;
});

check('runtime-single-foreground-clock', () => {
  const text = read('app/src/runtime/useAppRuntimeScheduler.ts');
  const intervals = (text.match(/setInterval\(/g) || []).length;
  if (intervals !== 1) throw new Error(`expected one foreground setInterval, found ${intervals}`);
  if (!text.includes('foregroundTickMs')) throw new Error('foreground tick accumulator missing');
  return 'one 2s clock; 60s/240s cadences derived from it';
});

check('tool-candidate-top-n', () => {
  const text = read('app/src/tools/toolCandidateSelector.ts');
  if (!/DEFAULT_MAX_TOOLS\s*=\s*6/.test(text)) throw new Error('tool candidate cap missing or changed');
  if (!/DEFAULT_MAX_SERIALIZED_CHARACTERS\s*=\s*8000/.test(text)) throw new Error('serialized tool budget missing');
  if (!/maxTools\s*=\s*Math\.max\(1, input\.maxTools \?\? DEFAULT_MAX_TOOLS\)/.test(text)) throw new Error('runtime maxTools override missing');
  return 'top-6 tools and 8000 serialized characters by default';
});

check('model-endpoint-policy-present', () => {
  if (!exists('app/src/ai/networkEndpointPolicy.ts')) throw new Error('networkEndpointPolicy.ts missing');
  const provider = read('app/src/ai/openAiCompatibleProvider.ts');
  const transport = read('app/src/ai/chatCompletionTransport.ts');
  if (!provider.includes('modelFetch')) throw new Error('provider does not route through modelFetch');
  if (!transport.includes('assertModelEndpointAllowed')) throw new Error('transport does not validate endpoint');
  if (!read('app/index.ts').includes('installModelEndpointFetchGuard')) throw new Error('process-wide model fetch guard not installed');
  return 'HTTPS or private-network HTTP only; provider, transport and process-wide fetch guarded';
});

check('bundled-font-is-subset', () => {
  const catalog = read('app/src/fonts/fontCatalog.ts');
  const subsetPath = resolve(repoRoot, 'app/assets/fonts/Xiaolai-Subset.ttf');
  if (!catalog.includes('Xiaolai-Subset.ttf')) throw new Error('fontCatalog does not reference the subset');
  if (catalog.includes('Xiaolai-Regular.ttf')) throw new Error('fontCatalog still bundles the full 21 MB font');
  if (!existsSync(subsetPath)) throw new Error('Xiaolai-Subset.ttf missing; run python scripts/subset-font.py');
  const mb = statSync(subsetPath).size / 1024 / 1024;
  if (mb > 8) throw new Error(`subset is ${mb.toFixed(1)} MB; expected <= 8 MB`);
  return `${mb.toFixed(1)} MB bundled (source remains for regeneration)`;
});

check('action-color-tokens', () => {
  const colors = read('app/src/theme/colors.ts');
  for (const key of ['actionPrimary', 'actionInfo', 'actionSuccess', 'actionDangerSoft', 'actionSurface']) {
    if (!colors.includes(`${key}:`)) throw new Error(`action color token ${key} missing`);
  }
  const required = [
    'app/src/screens/AppearanceSettingsScreen.tsx',
    'app/src/screens/BackupScreen.tsx',
    'app/src/screens/LetterScreen.tsx',
    'app/src/screens/NearbyWorldSettingsScreen.tsx',
    'app/src/screens/SecretPackageScreen.tsx',
    'app/src/screens/VoiceCallSettingsScreen.tsx',
  ];
  for (const path of required) {
    if (!read(path).includes('colors.action')) throw new Error(`${path} primary actions not tokenized`);
  }
  return '5 action roles; 6 representative screens tokenized';
});

check('full-screen-header-coverage', () => {
  const exceptions = ['ChatScreen.tsx', 'HomeScreen.tsx', 'FocusScreen.tsx'];
  const walkDir = (dir) => {
    const out = [];
    for (const name of readdirSync(resolve(repoRoot, dir))) {
      const p = join(dir, name);
      if (statSync(resolve(repoRoot, p)).isDirectory()) out.push(...walkDir(p));
      else if (p.endsWith('.tsx')) out.push(p);
    }
    return out;
  };
  const files = walkDir('app/src/screens');
  const screenFiles = files.filter(p => {
    const text = read(p);
    return /export function \w+Screen|export const \w+Screen/.test(text);
  });
  const delegates = ['BodySignalActivityView', 'BodySignalSleepView', 'ReadingLibraryView', 'BodyDataFeature', 'TheaterFeature', 'ShiyingFeature'];
  const uncovered = [];
  for (const path of screenFiles) {
    if (exceptions.some(e => path.endsWith(e))) continue;
    const text = read(path);
    if (!text.includes('<AppHeader') && !delegates.some(d => text.includes(d))) {
      uncovered.push(path.split('/').pop());
    }
  }
  if (uncovered.length) throw new Error(`screens without shared header: ${uncovered.join(', ')}`);
  return `${screenFiles.length - exceptions.length}/${screenFiles.length} screens covered; ${exceptions.length} documented exceptions`;
});

check('all-root-surfaces-tokenized', () => {
  const rootExceptions = ['ChatScreen.tsx', 'HomeScreen.tsx', 'FocusScreen.tsx', 'CoReadingScreen.tsx'];
  const walkDir = (dir) => {
    const out = [];
    for (const name of readdirSync(resolve(repoRoot, dir))) {
      const p = join(dir, name);
      if (statSync(resolve(repoRoot, p)).isDirectory()) out.push(...walkDir(p));
      else if (p.endsWith('.tsx')) out.push(p);
    }
    return out;
  };
  const files = walkDir('app/src/screens').filter(p => {
    const t = read(p);
    return /export function \w+Screen|export const \w+Screen/.test(t);
  });
  const raw = [];
  for (const path of files) {
    if (rootExceptions.some(e => path.endsWith(e))) continue;
    const text = read(path);
    for (const m of text.matchAll(/\b(?:page|root|screen|pageRoot)\s*:\s*\{[^}]*?backgroundColor:\s*'#[0-9A-Fa-f]{6}'/gs)) {
      raw.push(path.split('/').pop());
      break;
    }
  }
  if (raw.length) throw new Error(`screens with raw root background: ${raw.join(', ')}`);
  return `${files.length - rootExceptions.length}/${files.length} root surfaces tokenized`;
});

check('action-buttons-tokenized', () => {
  const walkDir = (dir) => {
    const out = [];
    for (const name of readdirSync(resolve(repoRoot, dir))) {
      const p = join(dir, name);
      if (statSync(resolve(repoRoot, p)).isDirectory()) out.push(...walkDir(p));
      else if (p.endsWith('.tsx')) out.push(p);
    }
    return out;
  };
  const files = walkDir('app/src');
  const offenders = [];
  for (const path of files) {
    const text = read(path);
    const re = /\b\w*(?:Button|Action|Confirm|Save|Primary|Delete|Remove|Grant|Stop|Retry|Refresh|Toggle|Segment|Chip|Add)[A-Za-z]*\s*:\s*\{[^}]*?backgroundColor:\s*'(#[0-9A-Fa-f]{6})'/g;
    for (const m of text.matchAll(re)) {
      if (m[1].toUpperCase() !== '#FFFFFF') {
        offenders.push(`${path.split('/').pop()}:${m[1]}`);
        break;
      }
    }
  }
  if (offenders.length) throw new Error(`action buttons with raw colors: ${offenders.slice(0,10).join(', ')}${offenders.length>10?'…':''}`);
  return `${files.length} source files scanned; action buttons use action* tokens`;
});

check('page-surface-tokens', () => {
  const colors = read('app/src/theme/colors.ts');
  for (const key of ['pageLight', 'pageWarm', 'pageNight']) {
    if (!colors.includes(`${key}:`)) throw new Error(`page surface token ${key} missing`);
  }
  const pages = {
    'app/src/screens/SettingsScreen.tsx': 'colors.pageLight',
    'app/src/screens/AssistantDiaryScreen.tsx': 'colors.pageLight',
    'app/src/screens/MemoryScreen.tsx': 'colors.pageWarm',
    'app/src/screens/ExpenseScreen.tsx': 'colors.pageWarm',
    'app/src/screens/FavoritesScreen.tsx': 'colors.pageLight',
  };
  for (const [path, token] of Object.entries(pages)) {
    if (!read(path).includes(token)) throw new Error(`${path} is not on an allowed page surface`);
  }
  return '3 allowed page surfaces; 5 sampled screens migrated';
});

check('perceptible-motion-durations', () => {
  const motion = read('app/src/theme/motion.ts');
  const forward = Number(motion.match(/forward:\s*(\d+)/)?.[1] ?? 0);
  const back = Number(motion.match(/back:\s*(\d+)/)?.[1] ?? 0);
  const slide = Number(motion.match(/slideForward:\s*(\d+)/)?.[1] ?? 0);
  const bubble = Number(motion.match(/bubble:\s*\{\s*duration:\s*(\d+)/)?.[1] ?? 0);
  if (forward < 500) throw new Error(`forward transition ${forward}ms is too short to perceive`);
  if (back < 400) throw new Error(`back transition ${back}ms is too short to perceive`);
  if (slide < 60) throw new Error(`forward slide ${slide}dp is too small to perceive`);
  if (bubble < 500) throw new Error(`bubble spring ${bubble}ms is too short to perceive`);
  return `forward=${forward}ms back=${back}ms slide=${slide}dp bubble=${bubble}ms`;
});

check('shared-app-header-adoption', () => {
  if (!exists('app/src/components/AppHeader.tsx')) throw new Error('AppHeader missing');
  const migrated = [
    'app/src/screens/SettingsScreen.tsx',
    'app/src/screens/AssistantDiaryScreen.tsx',
    'app/src/screens/ExpenseScreen.tsx',
    'app/src/screens/FavoritesScreen.tsx',
    'app/src/screens/TodayTimelineScreen.tsx',
    'app/src/reading/components/ReadingLibraryView.tsx',
    'app/src/screens/MemoryScreen.tsx',
    'app/src/screens/LetterScreen.tsx',
    'app/src/screens/PeriodScreen.tsx',
    'app/src/screens/ScheduleScreen.tsx',
    'app/src/screens/AiSettingsScreen.tsx',
    'app/src/screens/DeviceSyncSettingsScreen.tsx',
    'app/src/screens/ToolSettingsScreen.tsx',
    'app/src/screens/AppearanceSettingsScreen.tsx',
    'app/src/screens/VoiceCallSettingsScreen.tsx',
    'app/src/screens/PromptDiagnosticsScreen.tsx',
    'app/src/screens/BackupScreen.tsx',
    'app/src/screens/SecretPackageScreen.tsx',
    'app/src/screens/CameraPerceptionSettingsScreen.tsx',
    'app/src/screens/NearbyWorldSettingsScreen.tsx',
    'app/src/screens/BodySignalScreen.tsx',
  ];
  for (const path of migrated) if (!read(path).includes('<AppHeader')) throw new Error(`${path} not using shared AppHeader`);
  return `${migrated.length} sub screens on the shared header`;
});

check('sky-continuity-root-layer', () => {
  const app = read('app/App.tsx');
  if (!app.includes("from './src/components/sky/AppSkyLayer'")) throw new Error('root sky layer is not imported');
  const skyIndex = app.indexOf('<AppSkyLayer');
  const hostIndex = app.indexOf('<Animated.View style={[styles.transitionHost, transitionStyle]}>');
  if (skyIndex < 0) throw new Error('root sky layer is not mounted');
  if (hostIndex < 0) throw new Error('transition host does not use transitionStyle');
  if (skyIndex > hostIndex) throw new Error('root sky layer is inside the transition host and will move with screens');
  if (!/filter\(\(entry\) => !\('scale' in entry\)\)/.test(app)) {
    throw new Error('content transition still scales; owner decision 6 keeps slide + fade only');
  }
  if (!/transitioningRef\.current/.test(app) || !/pendingSkyRefreshRef/.test(app)) {
    throw new Error('sky refresh is not paused/deferred during transitions');
  }
  const layer = read('app/src/components/sky/AppSkyLayer.tsx');
  if (!layer.includes('BackgroundSurface')) throw new Error('root sky layer does not support image-background mode');
  if (!/: SkyTheme/.test(layer) || !/weatherKind/.test(layer)) throw new Error('root sky layer does not receive app-computed sky/weather');
  const scrim = read('app/src/components/sky/SkyScrim.tsx');
  if (!scrim.includes('SKY_CONTENT_SCRIM_OPACITY') || !scrim.includes('LinearGradient')) throw new Error('shared sky scrim is missing');
  if (!/fadeHeight = SKY_SCRIM_FADE_HEIGHT_DP/.test(scrim)) throw new Error('scrim fade height is not the shared constant');
  const registry = read('app/src/theme/skyPages.ts');
  const fadeDp = Number(/export const SKY_SCRIM_FADE_HEIGHT_DP\s*=\s*([\d.]+)/.exec(registry)?.[1]);
  if (!(fadeDp > 0 && fadeDp <= 160)) throw new Error(`scrim reaches full opacity at ${fadeDp}dp; expected <= 160dp`);
  return 'root sky outside transition host; slide+fade only; refresh deferred; scrim full by 160dp';
});

check('sky-header-readability-context', () => {
  const app = read('app/App.tsx');
  if (!app.includes("from './src/components/sky/SkyReadabilityContext'")) throw new Error('App does not import the sky readability provider');
  if (!/<SkyReadabilityProvider\b/.test(app) || !/value=\{skyReadability\}/.test(app)) {
    throw new Error('App does not provide <SkyReadabilityProvider value={skyReadability}>');
  }
  if (!/tone: \(homeReadability\.headerText === 'light' \? 'dark' : 'light'\)/.test(app)) {
    throw new Error('provider tone is not derived from App-computed sky readability');
  }
  const context = read('app/src/components/sky/SkyReadabilityContext.tsx');
  if (!context.includes('createContext') || !context.includes('useSkyReadability')) throw new Error('sky readability context is not a context module');
  const header = read('app/src/components/AppHeader.tsx');
  if (!/useSkyReadability\s*\(/.test(header)) throw new Error('AppHeader does not consume the sky readability context');
  if (!/tone\s*\?\?\s*readability\?\.tone/.test(header)) throw new Error('explicit AppHeader tone no longer wins over the context tone');
  if (!/resolveSkyHeaderSurface\s*\(/.test(header)) throw new Error('AppHeader no longer paints its own sky-readable plate');
  const surface = read('app/src/components/sky/skyHeaderSurface.ts');
  for (const token of ['readableOn', 'compositeOver', 'relativeLuminance']) {
    if (!surface.includes(token)) throw new Error(`header plate does not derive ink via ${token}`);
  }
  if (/\b(?:title|subtitle|glyph)\s*:\s*['"]#/.test(surface)) throw new Error('header ink is hardcoded');
  return 'App provides one sky readability value; AppHeader auto-tones and paints a derived plate';
});

check('startup-fish-animation', () => {
  if (!exists('app/src/components/StartupSplash.tsx')) throw new Error('StartupSplash component missing');
  const splash = read('app/src/components/StartupSplash.tsx');
  if (!splash.includes('FishSegment') || !splash.includes('withRepeat')) throw new Error('procedural fish chain/loop missing');
  if (!splash.includes('withDelay') || !splash.includes('useReducedMotion')) throw new Error('fish timing or reduced motion missing');
  const tokens = read('app/src/theme/motion.ts');
  if (!tokens.includes('export const splash')) throw new Error('splash timing tokens missing');
  const app = read('app/App.tsx');
  if (!app.includes('<StartupSplash') || !app.includes('splash.holdMs')) throw new Error('startup splash not mounted');
  return 'procedural fish warm-up with reduced-motion support';
});

check('ui-alignment-rules', () => {
  const home = read('app/src/screens/HomeScreen.tsx');
  if (!/height: HOME_ACTION_HEIGHT,[\s\S]*?minHeight: HOME_ACTION_HEIGHT,/.test(home)) throw new Error('home primary action is not a 56dp target');
  if (!/numberOfLines=\{compactHeight \? 1 : 2\}/.test(home)) throw new Error('greeting status is not clamped to the greeting card');
  if (!/Math\.min\(cellW, cellH\) \* HOME_ZONE_ICON_RATIO/.test(home)) throw new Error('zone icons are not sized from the measured cell');
  const settings = read('app/src/screens/SettingsScreen.tsx');
  if (!/sectionTitle: \{[\s\S]*?marginLeft: 0,/.test(settings)) throw new Error('section title is indented from list items');
  const chatStyles = read('app/src/screens/ChatScreen.styles.ts');
  if (!/drawerHeading: \{[\s\S]*?paddingHorizontal: 0,/.test(chatStyles)) throw new Error('drawer heading is indented from buttons');
  if (!/chatTools: \{[\s\S]*?marginRight: 14,/.test(chatStyles)) throw new Error('secondary buttons are not aligned to the app bar margin');
  if (!/headerButton: \{\s*width: 48,\s*height: 48,/.test(chatStyles)) throw new Error('app bar touch target is below 48dp');
  if (!/headerActions: \{\s*width: 96,/.test(chatStyles)) throw new Error('app bar action width does not match 48dp targets');
  if (!/backgroundColor: colors\.drawerSurface,/.test(chatStyles)) throw new Error('drawer panel is translucent and leaks background text');
  return '56dp action, adaptive zone icons, clamped greeting status';
});

check('nonlinear-motion-system', () => {
  if (!exists('app/src/theme/motion.ts')) throw new Error('motion token module missing');
  const tokens = read('app/src/theme/motion.ts');
  for (const key of ['curve', 'springSpec', 'transition', 'entrance']) {
    if (!tokens.includes(`export const ${key}`)) throw new Error(`motion token ${key} missing`);
  }
  const nav = read('app/src/navigation/navigation.tsx');
  if (!nav.includes('useScreenTransition') || !nav.includes('Easing.bezier')) throw new Error('screen transitions are not nonlinear');
  if (!nav.includes('isReduceMotionEnabled')) throw new Error('screen transitions ignore reduced motion');
  const chat = read('app/src/chat/ChatEntrance.tsx');
  if (!chat.includes('withSpring') || !chat.includes('useReducedMotion')) throw new Error('chat entrance lacks spring/reduced-motion support');
  const drawer = read('app/src/chat/ChatDrawer.tsx');
  if (!drawer.includes('springSpec.panel')) throw new Error('drawer still uses linear timing');
  return 'bezier transitions, spring panel and reduced-motion-aware chat entrances';
});

let failed = 0;
for (const item of checks) {
  if (!item.ok) failed++;
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name.padEnd(42)} ${item.detail}`);
}
for (const warning of warnings) console.log(`WARN  ${warning}`);
console.log(`\n${checks.length - failed}/${checks.length} checks passed${warnings.length ? `, ${warnings.length} warning(s)` : ''}.`);
process.exitCode = failed ? 1 : 0;
