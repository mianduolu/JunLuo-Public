#!/usr/bin/env node
// The postinstall scripts rewrite six native dependency trees. Fail fast when a
// dependency bump makes those rewrites unsafe instead of silently no-op'ing.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ifInstalled = process.argv.includes('--if-installed');
const modulesDir = join(appDir, 'node_modules');

if (!existsSync(modulesDir)) {
  if (ifInstalled) {
    console.log('SKIP dependency assertion: node_modules is not installed yet.');
    process.exit(0);
  }
  console.error('FAIL node_modules missing; run npm ci first.');
  process.exit(1);
}

const expectations = [
  ['react-native', /^0\.81\.5$/, 'ReactContext lifecycle patch pins 0.81.5'],
  ['expo', /^54\./, 'Expo SDK 54'],
  ['expo-sqlite', /^16\./, 'expo-sqlite lifecycle patch'],
  ['expo-modules-core', /^3\./, 'Expo runtime/JNI patches'],
  ['react-native-reanimated', /^3\.19\./, 'Reanimated teardown patch'],
  ['@shopify/react-native-skia', /^2\.2\.6$/, 'Skia view teardown patch'],
  ['@livekit/react-native', /^2\./, 'LiveKit audio lifecycle patch'],
  ['@livekit/react-native-webrtc', /^144\./, 'WebRTC audio lifecycle patch'],
];

let failed = 0;
for (const [name, expected, why] of expectations) {
  const manifest = join(modulesDir, name, 'package.json');
  if (!existsSync(manifest)) {
    console.log(`FAIL  ${name.padEnd(38)} missing (${why})`);
    failed++;
    continue;
  }
  const version = JSON.parse(readFileSync(manifest, 'utf8')).version;
  const ok = expected.test(version);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(38)} ${version}  ${ok ? '' : '(expected ' + expected + ')'}`);
}

if (failed) {
  console.error(`\n${failed} dependency version(s) violate the local patch set. Update the patches and this table together.`);
  process.exit(1);
}
console.log(`\n${expectations.length}/${expectations.length} patched dependency versions match.`);
