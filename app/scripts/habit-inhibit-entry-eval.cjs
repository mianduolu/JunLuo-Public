'use strict';
// Production entry callbacks, manager render callbacks and SQLite management read;
// all records stay in RAM, with no device, model or application database access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
const read = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023, jsx: ts.JsxEmit.React } }).outputText;
function evaluate(source, ports) {
  const exports = {};
  new Function('exports', ...Object.keys(ports), compile(source))(exports, ...Object.values(ports));
  return exports;
}
function variable(file, name) {
  const ast = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found;
  const visit = node => { if (ts.isVariableDeclaration(node) && node.name.getText(ast) === name) found = node; ts.forEachChild(node, visit); };
  visit(ast); assert(found); return `const ${found.getText(ast)};`;
}
async function main() {
  let sheet, doing = 0, reset = 0, visible = false, typeRef = { current: null }, selectedType, date;
  const open = evaluate(variable('screens/ScheduleScreen.tsx', 'openHabitCreator') + '\nexports.open = openHabitCreator;', {
    useStableCallback: value => value, setDrawerVisible() {}, setChoiceSheet: value => { sheet = value; },
    openDoingHabitCreator: () => { doing++; }, resetQuickAdd: () => { reset++; },
    setNewTodoType: value => { selectedType = value; }, newTodoTypeRef: typeRef,
    setNewTodoDate: value => { date = value; }, dateKey: () => '2026-12-06',
    setQuickAddVisible: value => { visible = value; },
  }).open;
  open(); assert.deepEqual(sheet.options.map(option => option.label), ['做一件事', '不做一件事']);
  sheet.options[0].onSelect(); assert.equal(doing, 1); assert.equal(visible, false);
  sheet.options[1].onSelect(); assert.equal(reset, 1); assert.equal(selectedType, 'inhibit');
  assert.equal(typeRef.current, 'inhibit'); assert.equal(visible, true); assert.equal(date, '2026-12-06');

  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE todo_items (id TEXT, todo_type TEXT, status TEXT, created_at INTEGER, inhibit_active_from TEXT, inhibit_ended_at INTEGER, updated_at INTEGER DEFAULT 0)');
  const insert = db.prepare('INSERT INTO todo_items (id,todo_type,status,created_at,inhibit_active_from,inhibit_ended_at) VALUES (?, ?, ?, ?, ?, ?)');
  insert.run('today', 'inhibit', 'today', 1, '2026-12-06', null);
  insert.run('future', 'inhibit', 'today', 2, '2027-01-01', null);
  insert.run('ended', 'inhibit', 'today', 3, '2026-11-01', 123);
  insert.run('cancelled', 'inhibit', 'cancelled', 4, '2026-11-01', null);
  insert.run('ordinary', 'normal', 'today', 5, null, null);
  const store = read('schedule/todoStore.ts');
  const ast = ts.createSourceFile('store.ts', store, ts.ScriptTarget.Latest, true);
  const load = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'loadInhibitTodosForManagement');
  assert(load);
  const rows = await evaluate(load.getText(ast), { getDatabase: async () => ({ getAllAsync: async sql => db.prepare(sql).all() }), fromRow: row => row }).loadInhibitTodosForManagement();
  assert.deepEqual(rows.map(row => row.id), ['today', 'future', 'ended']);
  const cancel = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'cancelTodoItem');
  const cancelTodoItem = evaluate(cancel.getText(ast), { getDatabase: async () => ({ runAsync: async (sql, ...args) => db.prepare(sql).run(...args) }) }).cancelTodoItem;
  assert.equal(await cancelTodoItem('today'), true);
  assert.equal(await cancelTodoItem('ended'), true);
  const remaining = await evaluate(load.getText(ast), { getDatabase: async () => ({ getAllAsync: async sql => db.prepare(sql).all() }), fromRow: row => row }).loadInhibitTodosForManagement();
  assert.deepEqual(remaining.map(row => row.id), ['future']);
  assert.equal(db.prepare("SELECT status FROM todo_items WHERE id='ordinary'").get().status, 'today'); db.close();

  let hook = 0, states = ['habit', false, false], opened, created = 0;
  const react = { memo: fn => fn, useState: initial => { const index = hook++; return [states[index] ?? initial, value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }]; } };
  const createElement = (type, props, ...children) => ({ type, props: { ...props, children } });
  const manager = evaluate(read('screens/schedule/HabitManagerScreen.tsx'), {
    React: { createElement, Fragment: 'Fragment' },
    require: name => name === 'react' ? react : name === 'react-native' ? { Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value } }
      : name.includes('safe-area') ? { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }
      : name.includes('AppText') ? { AppText: 'Text' } : name.includes('taskMeta') ? { categoryConfig: [], habitFrequencyLabels: {} }
      : name.includes('managerStyles') ? { managerStyles: {} } : name.includes('colors') ? { colors: {} } : {},
  }).HabitManagerScreen;
  const inhibits = [{ id: 'today', title: 'RAM current' }, { id: 'future', title: 'RAM future', inhibitActiveFrom: '2027-01-01' }, { id: 'ended', title: 'RAM ended', inhibitEndedAt: 123 }];
  const render = () => { hook = 0; return manager({ challenges: [], goals: [], habits: [], inhibits, onOpenInhibit: todo => { opened = todo; }, onCreate: () => { created++; } }); };
  const flatten = tree => Array.isArray(tree) ? tree.flatMap(flatten) : tree && typeof tree === 'object' ? [tree, ...flatten(tree.props?.children)] : [];
  const text = node => (node.props?.children ?? []).flat(Infinity).filter(value => typeof value === 'string').join('');
  let nodes = flatten(render());
  assert(nodes.some(node => text(node).includes('记下了 2 个小方向')));
  assert(nodes.some(node => text(node) === 'RAM future'));
  assert(!nodes.some(node => text(node) === 'RAM ended'));
  const pressableContaining = label => nodes.find(node => node.type === 'Pressable' && flatten(node).some(child => text(child) === label));
  pressableContaining('RAM current').props.onPress(); assert.equal(opened, inhibits[0]);
  pressableContaining('新建习惯').props.onPress(); assert.equal(created, 1);
  nodes.find(node => node.type === 'Pressable' && node.props.accessibilityState?.expanded === false).props.onPress();
  nodes = flatten(render()); assert(nodes.some(node => text(node) === 'RAM ended'));
  pressableContaining('RAM ended').props.onPress(); assert.equal(opened, inhibits[2]);
  const taskSheet = evaluate(read('screens/schedule/TaskEditSheet.tsx'), {
    React: { createElement, Fragment: 'Fragment' },
    require: name => name === 'react' ? react : name === 'react-native' ? { Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View', Modal: 'Modal', Platform: { OS: 'android' }, StyleSheet: { create: value => value } }
      : name.includes('AppText') ? { AppText: 'Text', AppTextInput: 'Input' }
      : name.includes('taskMeta') ? { categoryConfig: [], quadrantConfig: [], priorityLabels: {} }
      : name.includes('colors') ? { colors: {} } : {},
  }).TaskEditSheet;
  for (const ended of [undefined, 123]) {
    let deletes = 0, ends = 0;
    const tree = taskSheet({ draft: { type: 'inhibit', title: 'RAM', notes: '' }, todo: { type: 'inhibit', inhibitEndedAt: ended }, goals: [], onDelete: () => { deletes++; }, onEndInhibit: () => { ends++; } });
    const children = flatten(tree);
    const remove = children.filter(node => node.type === 'Pressable' && flatten(node).some(child => text(child) === '删除'));
    assert.equal(remove.length, 1); remove[0].props.onPress(); assert.equal(deletes, 1); assert.equal(ends, 0);
    assert.equal(children.filter(node => node.type === 'Pressable' && flatten(node).some(child => text(child) === '结束持续提醒')).length, ended === undefined ? 1 : 0);
  }
  let alertOptions, removed;
  const deleteFromEditor = evaluate(variable('screens/ScheduleScreen.tsx', 'deleteEditingTodo') + '\nexports.remove = deleteEditingTodo;', {
    useStableCallback: value => value, editingTodo: { id: 'target', type: 'inhibit', title: 'RAM' },
    Alert: { alert: (_title, _message, options) => { alertOptions = options; } }, deleteTodo: id => { removed = id; },
  }).remove;
  await deleteFromEditor(); assert.equal(removed, undefined); assert.equal(alertOptions[0].style, 'cancel');
  alertOptions.find(option => option.style === 'destructive').onPress(); assert.equal(removed, 'target');
  console.log('PASS habit creation choices, original save-route setup, SQLite current/future/history selection, manager counts, edit callbacks and history toggle; no network or persisted data writes.');
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
