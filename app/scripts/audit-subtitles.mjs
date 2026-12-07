#!/usr/bin/env node
// D3 subtitle audit: the owner-approved third-person subtitles must be present
// verbatim on the matching AppHeader. Copy is frozen; do not paraphrase.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');

const ROUTES = [
  ['settings', 'app/src/screens/SettingsScreen.tsx', '白云小姐在整理这些开关中'],
  ['backup', 'app/src/screens/BackupScreen.tsx', '白云小姐在整理这份搬家清单中'],
  ['assistant-diary', 'app/src/screens/AssistantDiaryScreen.tsx', '白云小姐在写今天的日记中'],
  ['appearance', 'app/src/screens/AppearanceSettingsScreen.tsx', '白云小姐在挑选今天的装扮中'],
  ['camera-observation-history', 'app/src/screens/CameraObservationHistoryScreen.tsx', '白云小姐在回看那些观察中'],
  ['camera-perception', 'app/src/screens/CameraPerceptionSettingsScreen.tsx', '白云小姐在按你设定的节奏观察中'],
  ['device-sync', 'app/src/screens/DeviceSyncSettingsScreen.tsx', '白云小姐在两台设备间对账中'],
  ['memory-maintenance', 'app/src/screens/MemoryDuplicateCleanupScreen.tsx', '白云小姐在找出重复的记忆中'],
  ['period', 'app/src/screens/PeriodScreen.tsx', '白云小姐在记下你的作息中'],
  ['prompt-diagnostics', 'app/src/screens/PromptDiagnosticsScreen.tsx', '白云小姐在检查这次的请求中'],
  ['schedule', 'app/src/screens/ScheduleScreen.tsx', '白云小姐在排这一天的事中'],
  ['secret-package', 'app/src/screens/SecretPackageScreen.tsx', '白云小姐在把凭据装进加密包中'],
  ['tool-settings', 'app/src/screens/ToolSettingsScreen.tsx', '白云小姐在给工具们排好权限中'],
  ['body-signal-activity', 'app/src/bodySignal/BodySignalActivityView.tsx', '白云小姐在看你今天走了多少中'],
  ['body-signal-sleep', 'app/src/bodySignal/BodySignalSleepView.tsx', '白云小姐在看你最近睡得怎么样中'],
  ['voice-call', 'app/src/screens/VoiceCallSettingsScreen.tsx', '音色、密钥、预算和测试来电'],
];

const failures = [];
for (const [route, path, subtitle] of ROUTES) {
  const text = read(path);
  const needle = `subtitle="${subtitle}"`;
  if (!text.includes(needle)) failures.push(`${route} (${path}) missing ${needle}`);
  if (!/<AppHeader\b/.test(text)) failures.push(`${route} has no AppHeader`);
}

if (failures.length) {
  console.error(`subtitle audit failed:\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`subtitle audit: ${ROUTES.length}/${ROUTES.length} owner-approved subtitles present verbatim`);
}
