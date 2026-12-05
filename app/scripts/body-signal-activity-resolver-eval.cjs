const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { performance } = require('node:perf_hooks');
const ts = require('typescript');

const exportsForTest = {};
new Function('exports', ts.transpileModule(readFileSync('src/bodySignal/bodySignalContext.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
}).outputText)(exportsForTest);
const { activeBodySignalActivityAt, createBodySignalActivityResolver, BODY_SIGNAL_ACTIVITY_MAX_AGE_MS: AGE,
  BODY_SIGNAL_RESTING_EXIT_GRACE_MS: GRACE } = exportsForTest;
const activities = ['still', 'walking', 'running', 'on_bicycle', 'in_vehicle', 'unknown'];
const movement = activity => ['walking', 'running', 'on_bicycle', 'in_vehicle'].includes(activity);
// Independent copy of the pre-change production function, used as the oracle.
function original(at, observations, bootSessionId, requireCurrentBoot = false) {
  const state = new Map();
  let recentlyExitedStill, recentlyExitedStillAt;
  const ordered = observations
    .filter(item => !requireCurrentBoot || !bootSessionId || item.bootSessionId === bootSessionId)
    .filter(item => item.startedAt <= at && item.startedAt >= at - AGE)
    .sort((left, right) => left.startedAt - right.startedAt);
  for (const item of ordered) {
    if (item.transition === 'exit') {
      const previous = state.get(item.activity);
      state.delete(item.activity);
      if (item.activity === 'still' && previous && at - item.startedAt <= GRACE) {
        recentlyExitedStill = previous; recentlyExitedStillAt = item.startedAt;
      }
      continue;
    }
    if (item.transition !== 'enter') continue;
    state.set(item.activity, item);
    if (movement(item.activity)) {
      recentlyExitedStill = undefined; recentlyExitedStillAt = undefined; state.delete('still');
    }
  }
  const active = [...state.values()].sort((left, right) => right.startedAt - left.startedAt)[0];
  if (active) return active;
  if (!recentlyExitedStill || recentlyExitedStillAt === undefined) return undefined;
  return { ...recentlyExitedStill, endedAt: recentlyExitedStillAt };
}
const at = 1_800_000_000_000;
const observation = (id, startedAt, activity = 'still', transition = 'enter', bootSessionId = 'boot-a') => ({
  id, startedAt, activity, transition, bootSessionId, source: 'activity_transition', context: 'unknown',
  confidence: 0.85, createdAt: startedAt, expiresAt: startedAt + AGE,
});
let comparisons = 0;
function compare(observations, times) {
  const snapshot = observations.slice();
  const resolve = createBodySignalActivityResolver(observations);
  for (const time of times) for (const boot of [undefined, 'boot-a', 'boot-b']) for (const requireBoot of [false, true]) {
    const expected = original(time, observations, boot, requireBoot);
    assert.deepEqual(resolve(time, boot, requireBoot), expected);
    assert.deepEqual(activeBodySignalActivityAt(time, observations, boot, requireBoot), expected);
    comparisons++;
  }
  assert.deepEqual(observations, snapshot, 'preparation must not reorder its input');
}
compare([], [at, NaN, Infinity, -Infinity]);
compare([
  observation('old-edge', at - AGE), observation('too-old', at - AGE - 1),
  observation('enter', at - 300_000), observation('exit', at - GRACE, 'still', 'exit'),
  observation('future', at + 1, 'running'), observation('boot-b', at - 10, 'walking', 'enter', 'boot-b'),
], [at - 1, at, at + 1, at + AGE, at + GRACE + 1]);
compare([
  observation('a', at - 5, 'still'), observation('b', at, 'still', 'exit'),
  observation('c', at, 'walking'), observation('d', at, 'walking', 'exit'),
  observation('e', at, 'still'), observation('f', at, 'still', 'exit'),
], [at, at + GRACE, at + GRACE + 1]);
compare([
  observation('nan', NaN), observation('inf', Infinity), observation('-inf', -Infinity), observation('normal', at),
], [at, NaN, Infinity, -Infinity]);
let seed = 0x6a09e667;
const random = max => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
for (let batch = 0; batch < 120; batch++) {
  const observations = Array.from({ length: random(512) }, (_, index) => observation(`${batch}:${index}`,
    at - 3 * AGE + random(5 * AGE / 1000) * 1000, activities[random(activities.length)],
    ['enter', 'exit', undefined][random(3)], ['boot-a', 'boot-b', undefined][random(3)]));
  compare(observations, Array.from({ length: 16 }, () => at - AGE + random(3 * AGE)));
}

// Query instrumentation counts actual record access; only preparation sorts full evidence.
let reads = 0;
const history = Array.from({ length: 512 }, (_, index) => observation(`h:${index}`,
  at - 28 * 86_400_000 + Math.floor(index * 28 * 86_400_000 / 512), activities[index % activities.length], index % 3 ? 'enter' : 'exit'));
const counted = history.map(item => ({ ...item, get startedAt() { reads++; return item.startedAt; } }));
const resolveCounted = createBodySignalActivityResolver(counted);
reads = 0;
const sort = Array.prototype.sort;
let fullSorts = 0;
try {
  Array.prototype.sort = function (...args) { if (this.length > activities.length) fullSorts++; return sort.apply(this, args); };
  for (let index = 0; index < 1000; index++) resolveCounted(at - index * 60_000);
} finally { Array.prototype.sort = sort; }
assert.equal(fullSorts, 0, 'query must not sort the full activity evidence again');
assert(reads < 1000 * history.length / 8, `queries must not scan full evidence (${reads} timestamp reads)`);

const times = Array.from({ length: 40_320 }, (_, index) => at - 28 * 86_400_000 + index * 60_000);
const resolveHistory = createBodySignalActivityResolver(history);
for (const time of times) { assert.deepEqual(resolveHistory(time), original(time, history)); comparisons++; }
function measure(query) {
  const start = performance.now(); let checksum = 0;
  for (const time of times) checksum += query(time)?.id.length ?? 0;
  return { ms: performance.now() - start, checksum };
}
const oldRuns = [], newRuns = [];
for (let repeat = 0; repeat < 3; repeat++) {
  const old = measure(time => original(time, history));
  const fresh = createBodySignalActivityResolver(history);
  const next = measure(fresh);
  assert.equal(next.checksum, old.checksum);
  oldRuns.push(old.ms); newRuns.push(next.ms);
}
const median = values => values.sort((a, b) => a - b)[1];
const runtimeSource = readFileSync('src/bodySignal/bodySignalCareRuntime.ts', 'utf8');
assert(runtimeSource.includes('activityAt: createBodySignalActivityResolver(activity)'));
assert.equal((runtimeSource.match(/cache\.activityAt\(/g) ?? []).length, 3);
assert(!runtimeSource.includes('activeBodySignalActivityAt('));
console.log(`PASS ${comparisons} oracle comparisons; 1000 queries: ${reads} record timestamp reads, ${fullSorts} full-evidence sorts`);
console.log(`RAM benchmark: 512 activity records / ${times.length} historical queries; old median ${median(oldRuns).toFixed(2)} ms, new median ${median(newRuns).toFixed(2)} ms (3 runs, Node only)`);
