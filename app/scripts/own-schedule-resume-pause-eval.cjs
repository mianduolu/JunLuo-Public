const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const read = f => fs.readFileSync(path.join(__dirname, '../src', f + '.ts'), 'utf8');
const compile = s => ts.transpileModule(s, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText;
function evaluate(source, imports, globals = {}) {
  const module = { exports: {} }; vm.runInNewContext(compile(source), { module, exports: module.exports, ...globals,
    require: name => { assert(Object.hasOwn(imports, name), name); return imports[name]; } }); return module.exports;
}
const source = read('schedule/ownScheduleSave'), ast = ts.createSourceFile('save.ts', source, ts.ScriptTarget.Latest, true);
const resume = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'resumeOwnScheduleSaves'); assert(resume);
function fixture(config = {}) {
  const settings = { schemaVersion: 2, masterEnabled: true, dailyPlanningEnabled: true, ...config.settings };
  const state = { settingsReads: 0, saveCalls: 0, writes: 0, records: [], epoch: 1 };
  const autonomy = evaluate(read('life/autonomySettings'), { '../sync/misc/relationship/syncRelationshipAuthorizationStorageBridge': {
    relationshipAuthorizationStorageBridge: { getItem: async () => {
      state.settingsReads++; if (config.readFailure) throw Error('synthetic read failure');
      if (config.offAtRead === state.settingsReads) settings.dailyPlanningEnabled = false;
      return Object.hasOwn(config, 'raw') ? config.raw : JSON.stringify(settings);
    } },
  } });
  const record = { callId: 'synthetic-call', createdAt: 1, source: config.source ?? 'life_agent', scheduleSave: {
    stage: config.stage ?? 'pending', dataEpoch: config.dataEpoch ?? 1, updatedAt: 1, source: { id: 'synthetic' }, batch: { entries: [] },
  } };
  const modules = {
    '../tools/toolAuditStore': { loadRecentToolCalls: async () => [record], recordOwnScheduleSave: async (_call, value) => { state.records.push(value); } },
    '../reading/readingStore': { loadReadingLibraryStrict: async () => { if (config.pauseInBooks) settings.dailyPlanningEnabled = false; return []; } },
    './ownedDayPlanStore': { reconcileOwnedDayPlanBatch: async batch => batch },
  };
  const api = evaluate(resume.getText(ast), modules, {
    isOwnScheduleAutomationEnabled: autonomy.isOwnScheduleAutomationEnabled,
    canCommitBackupRestoreDataEpoch: epoch => epoch === state.epoch,
    ownScheduleSourceCurrent: async () => true,
    runBackupRestoreDataEpochCommit: async (_epoch, work) => work(),
    saveOwnScheduleToolBatch: async (_call, _entries, _epoch, current) => { state.saveCalls++; if (await current()) state.writes++; },
  });
  return { state, record, run: () => api.resumeOwnScheduleSaves(1) };
}
async function main() {
  let cases = 0;
  for (const [masterEnabled, dailyPlanningEnabled, expected] of [[true, true, 1], [true, false, 0], [false, true, 0], [false, false, 0]]) {
    const f = fixture({ settings: { masterEnabled, dailyPlanningEnabled } }); const before = JSON.stringify(f.record);
    await f.run(); assert.equal(f.state.writes, expected); if (!expected) { assert.equal(f.state.records.length, 0); assert.equal(JSON.stringify(f.record), before); } cases++;
  }
  for (const config of [{ readFailure: true }, { raw: '{' }, { raw: null }]) { const f = fixture(config); await f.run(); assert.equal(f.state.saveCalls, 0); assert.equal(f.state.records.length, 0); cases++; }
  const chat = fixture({ source: 'chat', settings: { masterEnabled: false, dailyPlanningEnabled: false } }); await chat.run();
  assert.equal(chat.state.writes, 1); assert.equal(chat.state.settingsReads, 0); cases++;
  for (const config of [{ dataEpoch: 2 }, { stage: 'complete' }]) { const f = fixture(config); await f.run(); assert.equal(f.state.saveCalls, 0); cases++; }
  const switched = fixture({ offAtRead: 2 }); await switched.run(); assert.equal(switched.state.saveCalls, 0); assert.equal(switched.state.writes, 0); cases++;
  const later = fixture({ pauseInBooks: true }); await later.run(); assert.equal(later.state.saveCalls, 1); assert.equal(later.state.writes, 0); cases++;
  console.log(`${cases} actual autonomy-reader/resume/callback cases passed; RAM ports only, save executor and device not exercised.`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
