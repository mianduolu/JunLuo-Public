#!/usr/bin/env node
// Unit checks for app/src/theme/contrast.ts (DESIGN_LANGUAGE.md 2.4).
// Node cannot import the app's extensionless TS graph directly, so transpile the
// two small modules with the TypeScript compiler and evaluate them in-memory.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function transpile(path) {
  const source = readFileSync(path, 'utf8');
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;
}

function evaluate(path, requireMap = {}) {
  const module = { exports: {} };
  const require = (id) => {
    if (id in requireMap) return requireMap[id];
    throw new Error(`unexpected require(${id}) from ${path}`);
  };
  new Function('module', 'exports', 'require', transpile(path))(module, module.exports, require);
  return module.exports;
}

const { colors } = evaluate(resolve(appDir, 'src/theme/colors.ts'));
const contrast = evaluate(resolve(appDir, 'src/theme/contrast.ts'), { './colors': { colors } });

const failures = [];
function close(label, actual, expected, epsilon = 0.02) {
  if (Math.abs(actual - expected) > epsilon) {
    failures.push(`${label}: ${actual.toFixed(3)} (expected ${expected.toFixed(3)})`);
  }
}
function equal(label, actual, expected) {
  if (actual !== expected) failures.push(`${label}: ${actual} (expected ${expected})`);
}

close('luminance(white)', contrast.relativeLuminance('#FFFFFF'), 1);
close('luminance(black)', contrast.relativeLuminance('#000000'), 0);
close('contrast(text, actionPrimary)', contrast.contrastRatio(colors.text, colors.actionPrimary), 5.06);
close('contrast(onPrimary, actionPrimary)', contrast.contrastRatio(colors.onPrimary, colors.actionPrimary), 2.05);
equal('readableOn(actionPrimary)', contrast.readableOn(colors.actionPrimary), colors.text);
equal('readableOn(actionInfo)', contrast.readableOn(colors.actionInfo), colors.text);
equal('readableOn(actionSuccess)', contrast.readableOn(colors.actionSuccess), colors.text);
equal('readableOn(actionDangerSoft)', contrast.readableOn(colors.actionDangerSoft), colors.text);
equal('readableOn(pageNight)', contrast.readableOn(colors.pageNight), colors.onPrimary);
equal('readableOn(ink)', contrast.readableOn(colors.ink), colors.onPrimary);
equal('compositeOver(white 50%, black)', contrast.compositeOver('rgba(255,255,255,0.5)', '#000000'), '#808080');
for (const background of [colors.onPrimary, colors.pageLight, colors.pageWarm, colors.primarySoft]) {
  const ratio = contrast.contrastRatio(colors.actionPrimaryInk, background);
  if (ratio < 4.5) failures.push(`actionPrimaryInk on ${background}: ${ratio.toFixed(2)}:1 < 4.5:1`);
}

if (failures.length) {
  console.error(`contrast unit checks failed:\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log('contrast unit: relativeLuminance / contrastRatio / compositeOver / readableOn / actionPrimaryInk pass (15 assertions)');
}
