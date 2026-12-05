const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const exportsForTest = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/ai/replyTransportFormatting.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
}).outputText, { exports: exportsForTest });
const clean = exportsForTest.cleanReplyTransportFormatting;
const label = '消息序号 74｜发送时间 2026-09-19 13:38';
let cases = 0;
for (const heading of ['消息正文：', '**消息正文：**', '**消息正文**：', '【消息正文】', '【消息正文】：']) {
  const raw = `${heading}\n${label}\n原话。\n\n第二段。`;
  assert.equal(clean(raw), `${heading}\n原话。\n\n第二段。`); cases++;
}
for (const raw of [`格式例子：\n${label}\n说明`, `说明\n消息正文：\n${label}\n原话`,
  `\x60\x60\x60text\n${label}\n\x60\x60\x60`, `    ${label}\n    缩进代码`,
  `正文提到${label}。`, '普通原话。', label]) {
  assert.equal(clean(raw), raw); cases++;
}
assert.equal(clean(`${label}\n第一段\n\n${label}\n第二段`), '第一段\n\n第二段'); cases++;
assert.equal(clean(JSON.stringify({ role: 'I', time: '2026-11-28 12:34:56 +08:00', content: '原话', status: '已发送' })), '原话'); cases++;
assert.equal(clean('（{"messages":["原话。"]}）'), '原话。'); cases++;
console.log(`${cases} actual display formatter cases passed; pure RAM, no history writes.`);
