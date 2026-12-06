#!/usr/bin/env node
// Curated self-contained checks for the public tree. Historical fixtures that
// require the private tree are intentionally not listed here; see UPSTREAM.md.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appDir, '..');
const scripts = [
  ['network-endpoint-policy-eval.cjs', appDir],
  ['connection-test-error-eval.cjs', appDir],
  ['chat-http-deadline-eval.cjs', appDir],
  ['chat-http-error-payload-eval.cjs', appDir],
  ['chat-care-card-end-eval.cjs', appDir],
  ['chat-notebook-markers-eval.cjs', appDir],
  ['letter-mailbox-snapshot-eval.cjs', appDir],
  ['letter-reply-direction-eval.cjs', appDir],
  ['letter-share-reply-eval.cjs', appDir],
  ['memory-match-parts-eval.cjs', appDir],
  ['memory-shiying-diagnostic-reasons-eval.cjs', appDir],
  ['shiying-pending-body-eval.cjs', appDir],
  ['own-schedule-resume-pause-eval.cjs', appDir],
  ['phone-primary-internal-execution-eval.cjs', appDir],
  ['phone-primary-side-effect-eval.cjs', appDir],
  ['body-signal-activity-resolver-eval.cjs', appDir],
  ['music-version-availability-eval.cjs', appDir],
  ['reply-heading-labels-eval.cjs', appDir],
  ['sleep-schedule-presentation-eval.cjs', appDir],
  ['wants-parse-diagnostics-eval.cjs', appDir],
  ['recovered-reply-chat-display-eval.cjs', appDir],
  ['share-expiry-awareness-eval.cjs', appDir],
  ['share-response-presentation-eval.cjs', appDir],
  ['sleep-greeting-shared-contact-eval.cjs', appDir],
  ['home-background-ai-presentation-eval.cjs', appDir],
  ['background-life-cache-eval.cjs', appDir],
  ['background-state-cache-order-eval.cjs', appDir],
  ['morning-natural-owner-eval.cjs', repoRoot],
  ['morning-fresh-handoff-eval.cjs', repoRoot],
];

let failed = 0;
for (const [script, cwd] of scripts) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [resolve(appDir, 'scripts', script)], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  if (result.status === 0) {
    console.log(`PASS ${script.padEnd(48)} ${elapsed}s`);
  } else {
    failed++;
    const tail = (result.stderr || result.stdout || '').trim().split('\n').slice(-3).join(' | ');
    console.log(`FAIL ${script.padEnd(48)} ${elapsed}s  ${tail.slice(0, 240)}`);
  }
}
console.log(`\n${scripts.length - failed}/${scripts.length} public eval scripts passed.`);
process.exitCode = failed ? 1 : 0;
