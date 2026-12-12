const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
const source = process.argv.includes('--runtime-source-stdin') ? fs.readFileSync(0, 'utf8')
  : fs.readFileSync(path.join(__dirname, '../src/bodySignal/miBand6SleepRuntime.ts'), 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } });
let passed = 0;
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const savedHeartRate = { kind: 'heart_rate', sourceProvider: 'standard_gatt', deviceProfileId: 'band', confidence: 'high', measuredAt: 123 };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject }; };
async function check(name, run) { await run(); passed++; console.log(`PASS ${name}`); }

async function checkStoredSleepMatch() {
  const filename = path.join(__dirname, '../src/bodySignal/miBand6SleepStore.ts');
  const tree = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  const algorithm = tree.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
    .find(node => node.name.getText(tree) === 'ALGORITHM_VERSION');
  const query = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'containsMiBand6SleepHeartRateSample');
  assert.ok(algorithm && query);
  const compiled = ts.transpileModule(`const ${algorithm.getText(tree)};\n${query.getText(tree)}`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  }).outputText;
  const schema = fs.readFileSync(path.join(__dirname, '../src/bodySignal/bodySignalSchema.ts'), 'utf8');
  const db = new DatabaseSync(':memory:');
  try {
    for (const table of ['body_signal_devices', 'body_signal_sleep_sessions']) {
      const definition = schema.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\);`));
      assert.ok(definition);
      db.exec(definition[0]);
    }
    db.exec("INSERT INTO body_signal_devices (id, display_name, family, created_at, updated_at) VALUES ('band', 'Fixture', 'mi_band_6', 1, 1)");
    db.prepare(`INSERT INTO body_signal_sleep_sessions
      (id,device_profile_id,source_provider,started_at,ended_at,total_minutes,confidence,algorithm_version,context_eligible,created_at,updated_at)
      VALUES ('sleep','band','mi_band_6',100,200,1,'high',?,0,1,1)`).run(algorithm.initializer.text);
    const exportsPort = {};
    new Function('exports', 'require', compiled)(exportsPort, id => {
      assert.equal(id, './bodySignalStore');
      return { getBodySignalDatabase: async () => ({ getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) }) };
    });
    const match = exportsPort.containsMiBand6SleepHeartRateSample;
    for (const [device, time, expected] of [['band', 99, false], ['band', 100, true], ['band', 199, true],
      ['band', 200, false], ['other', 150, false]]) assert.equal(await match(device, time), expected);
    db.exec('UPDATE body_signal_sleep_sessions SET context_eligible = 1');
    assert.equal(await match('band', 150), false);
    db.exec("UPDATE body_signal_sleep_sessions SET context_eligible = 0, algorithm_version = 'legacy'");
    assert.equal(await match('band', 150), false);
    console.log('PASS 7 exact read-only query checks on the public schema');
  } finally { db.close(); }
}
function harness(initialState = 'active') {
  const channels = Object.fromEntries(['reading', 'sleep', 'connection', 'guardian', 'activity', 'foreground'].map(name => [name, new Set()]));
  const timers = new Map(), intervals = new Map(), derivations = [], automatic = [];
  let id = 0, prunes = 0, cancels = 0, busy = false, pruneFailure = false;
  const subscribe = name => callback => { channels[name].add(callback); return () => channels[name].delete(callback); };
  const emit = (name, value) => { for (const callback of [...channels[name]]) callback(value); };
  const appState = { currentState: initialState, addEventListener(event, callback) {
    assert.equal(event, 'change'); const remove = subscribe('foreground')(callback); return { remove }; } };
  const mocks = {
    'react-native': { AppState: appState },
    './colmi/colmiConnection': { subscribeColmiConnection: subscribe('connection') },
    './bodySignalGuardianRuntime': { subscribeBodySignalGuardianState: subscribe('guardian'), subscribeGuardianActivitySaved: subscribe('activity') },
    './bodySignalStore': { subscribeBodySignalReadingSaved: subscribe('reading') },
    './miBand6SleepStore': {
      pruneMiBand6SleepHistory() { prunes++; return pruneFailure ? Promise.reject(new Error('local prune failed')) : Promise.resolve(); },
      async containsMiBand6SleepHeartRateSample(profile, measuredAt) { return profile === 'band' && measuredAt === 123; },
    },
    './miBand6SleepSync': {
      subscribeMiBand6SleepSync: subscribe('sleep'), getMiBand6SleepSyncState: () => ({ busy }),
      cancelMiBand6SleepSync() { cancels++; },
      syncMiBand6SleepHistory(reason) { automatic.push(reason); return Promise.resolve(); },
    },
    './sleepHeartRateStore': { refreshSleepHeartRateHistory(now, signal) {
      assert.ok(Number.isFinite(now)); assert.ok(signal instanceof AbortSignal);
      const flight = { ...deferred(), signal }; derivations.push(flight); return flight.promise;
    } },
  };
  const module = { exports: {} };
  vm.runInNewContext(output.outputText, { module, exports: module.exports, Date, AbortController,
    require(name) { assert.ok(name in mocks, `Unexpected dependency ${name}`); return mocks[name]; },
    setTimeout(callback, delay) { const key = ++id; timers.set(key, { callback, delay }); return key; },
    clearTimeout(key) { timers.delete(key); },
    setInterval(callback, delay) { const key = ++id; intervals.set(key, { callback, delay }); return key; },
    clearInterval(key) { intervals.delete(key); },
  }, { filename: 'miBand6SleepRuntime.ts' });
  return { start: module.exports.startMiBand6SleepRuntime, channels, timers, intervals, derivations, automatic, emit,
    get prunes() { return prunes; }, get cancels() { return cancels; },
    failPrune() { pruneFailure = true; },
    sleepState(next) { busy = next; emit('sleep'); },
    state(next) { appState.currentState = next; emit('foreground', next); },
    tickTimeout() { const next = timers.entries().next().value; assert.ok(next, 'Expected old automatic debounce');
      const [key, timer] = next; timers.delete(key); timer.callback(); },
    tickInterval() { for (const timer of intervals.values()) timer.callback(); },
  };
}
async function main() {
  await check('startup accumulates locally and preserves the existing automatic schedule', async () => {
    const h = harness(), stop = h.start(); await flush();
    assert.equal(h.prunes, 1); assert.equal(h.derivations.length, 1); assert.equal(h.automatic.length, 0);
    assert.deepEqual([...h.intervals.values()].map(t => t.delay), [60000]);
    assert.deepEqual([...h.timers.values()].map(t => t.delay), [2000]);
    h.tickTimeout(); await flush(); assert.deepEqual(h.automatic, ['automatic']);
    stop(); h.derivations[0].resolve(); await flush();
  });
  await check('duplicate runtime start adds no subscriptions or timers', async () => {
    const h = harness(), stop = h.start(), duplicateStop = h.start(); await flush(); duplicateStop();
    assert.ok(Object.values(h.channels).every(channel => channel.size === 1));
    assert.equal(h.intervals.size, 1); assert.equal(h.timers.size, 1); assert.equal(h.derivations.length, 1);
    stop(); h.derivations[0].resolve(); await flush();
  });
  await check('only an eligible saved heart rate inside recorded sleep refreshes the local summary', async () => {
    const h = harness(), stop = h.start(); await flush(); h.derivations[0].resolve(); await flush();
    h.emit('reading', { kind: 'battery' }); await flush(); assert.equal(h.derivations.length, 1);
    h.emit('reading', { ...savedHeartRate, measuredAt: 500 }); await flush(); assert.equal(h.derivations.length, 1);
    h.emit('reading', savedHeartRate); await flush(); assert.equal(h.derivations.length, 2);
    assert.equal(h.automatic.length, 0); assert.equal(h.timers.size, 1); assert.equal(h.intervals.size, 1);
    stop(); h.derivations[1].resolve(); await flush();
  });
  await check('sleep completion refreshes locally, while busy notifications do not', async () => {
    const h = harness(), stop = h.start(); await flush(); h.derivations[0].resolve(); await flush();
    h.sleepState(true); await flush(); assert.equal(h.derivations.length, 1);
    h.sleepState(false); await flush(); assert.equal(h.derivations.length, 2);
    assert.equal(h.automatic.length, 0); assert.equal(h.timers.size, 1);
    stop(); h.derivations[1].resolve(); await flush();
  });
  await check('in-flight triggers coalesce into exactly one subsequent local refresh', async () => {
    const h = harness(), stop = h.start(); await flush();
    for (let i = 0; i < 12; i++) { h.emit('reading', savedHeartRate); h.sleepState(false); }
    await flush(); assert.equal(h.derivations.length, 1);
    h.derivations[0].resolve(); await flush(); assert.equal(h.derivations.length, 2);
    h.derivations[1].resolve(); await flush(); assert.equal(h.derivations.length, 2);
    assert.equal(h.automatic.length, 0); stop();
  });
  await check('a failed derivation can retry on the next existing event without extra scheduling', async () => {
    const h = harness(), stop = h.start(); await flush();
    h.derivations[0].reject(new Error('SQLite busy')); await flush();
    assert.equal(h.derivations.length, 1); assert.equal(h.timers.size, 1); assert.equal(h.intervals.size, 1);
    h.emit('reading', savedHeartRate); await flush(); assert.equal(h.derivations.length, 2);
    h.derivations[1].resolve(); await flush(); stop();
  });
  await check('a queued refresh still follows a failed first flight', async () => {
    const h = harness(), stop = h.start(); await flush(); h.sleepState(false);
    h.derivations[0].reject(new Error('SQLite busy')); await flush(); assert.equal(h.derivations.length, 2);
    h.derivations[1].resolve(); await flush(); stop();
  });
  await check('background aborts local work, clears pending debounce and suppresses accumulation', async () => {
    const h = harness(), stop = h.start(); await flush(); h.emit('reading', { kind: 'heart_rate' });
    h.state('background'); assert.equal(h.derivations[0].signal.aborted, true); assert.equal(h.timers.size, 0);
    assert.equal(h.cancels, 1); h.emit('reading', { kind: 'heart_rate' }); h.sleepState(false); h.tickInterval();
    h.derivations[0].resolve(); await flush(); assert.equal(h.derivations.length, 1); assert.equal(h.automatic.length, 0);
    assert.equal(h.timers.size, 0); stop();
  });
  await check('foreground performs local maintenance and uses the same old automatic debounce', async () => {
    const h = harness(), stop = h.start(); await flush(); h.state('background'); h.derivations[0].resolve(); await flush();
    h.state('active'); await flush(); assert.equal(h.prunes, 2); assert.equal(h.derivations.length, 2);
    assert.equal(h.timers.size, 1); assert.equal(h.intervals.size, 1); assert.equal(h.automatic.length, 0);
    stop(); h.derivations[1].resolve(); await flush();
  });
  await check('background-to-foreground before old cancellation settles does not run parallel derivation', async () => {
    const h = harness(), stop = h.start(); await flush(); h.state('background'); h.state('active'); await flush();
    assert.equal(h.derivations.length, 1); assert.equal(h.derivations[0].signal.aborted, true);
    h.derivations[0].resolve(); await flush(); assert.equal(h.derivations.length, 2);
    assert.equal(h.derivations[1].signal.aborted, false); stop(); h.derivations[1].resolve(); await flush();
  });
  await check('stop cancels and detaches all listeners/timers, including queued local work', async () => {
    const h = harness(), stop = h.start(); await flush(); h.emit('reading', { kind: 'heart_rate' }); stop();
    assert.equal(h.derivations[0].signal.aborted, true);
    assert.ok(Object.values(h.channels).every(channel => channel.size === 0));
    assert.equal(h.timers.size, 0); assert.equal(h.intervals.size, 0); assert.equal(h.cancels, 1);
    h.derivations[0].resolve(); h.emit('reading', { kind: 'heart_rate' }); h.sleepState(false); h.state('active');
    await flush(); assert.equal(h.derivations.length, 1); assert.equal(h.automatic.length, 0);
  });
  await check('stopping before startup maintenance resolves prevents a late first derivation', async () => {
    const h = harness(), stop = h.start(); stop(); await flush();
    assert.equal(h.derivations.length, 0); assert.equal(h.timers.size, 0); assert.equal(h.intervals.size, 0);
  });
  await check('cold start in background waits for foreground before accumulating', async () => {
    const h = harness('background'), stop = h.start(); await flush();
    assert.equal(h.derivations.length, 0); assert.equal(h.timers.size, 0);
    h.state('active'); await flush(); assert.equal(h.derivations.length, 1); assert.equal(h.timers.size, 1);
    stop(); h.derivations[0].resolve(); await flush();
  });
  await check('prune failure does not suppress independent local derivation', async () => {
    const h = harness(); h.failPrune(); const stop = h.start(); await flush();
    assert.equal(h.derivations.length, 1); stop(); h.derivations[0].resolve(); await flush();
  });
  await check('connection, activity, guardian and minute ticks still share one automatic debounce', async () => {
    const h = harness(), stop = h.start(); await flush(); h.derivations[0].resolve(); await flush();
    h.tickTimeout(); await flush(); assert.equal(h.automatic.length, 1);
    h.emit('connection'); h.emit('guardian'); h.emit('activity'); h.tickInterval();
    assert.equal(h.timers.size, 1); assert.equal(h.intervals.size, 1); assert.equal(h.derivations.length, 1);
    h.tickTimeout(); await flush(); assert.equal(h.automatic.length, 2);
    h.emit('reading', { kind: 'heart_rate' }); h.sleepState(false); await flush();
    assert.equal(h.automatic.length, 2); assert.equal(h.timers.size, 0); assert.equal(h.intervals.size, 1);
    stop(); h.derivations[1].resolve(); await flush();
  });
  console.log(`Sleep heart-rate runtime evaluation passed: ${passed} checks.`);
  await checkStoredSleepMatch();
}
main().catch(error => { console.error(error); process.exitCode = 1; });
