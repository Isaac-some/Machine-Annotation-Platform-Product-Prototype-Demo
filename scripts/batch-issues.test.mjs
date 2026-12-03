import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { evaluateAlarm, hasBlockingBatchIssues, newAlarm } = require('../src/components/sites/hawk/data/batch-common.ts');
const { canExecutorAction } = require('../src/components/sites/hawk/data/executor-runtime.ts');
const { withAsyncNoticeExamples } = require('../src/components/sites/hawk/data/message-center.ts');

test('batch level blockers stop start/resume while warnings and cleared issues do not', () => {
  assert.equal(hasBlockingBatchIssues({ batchIssues: [{ code: 'header', title: '缺少表头', message: 'rowkey' }] }), true);
  assert.equal(hasBlockingBatchIssues({ batchIssues: [{ code: 'notice', title: '提醒', message: '检查输入', blocking: false }] }), false);
  assert.equal(hasBlockingBatchIssues({ batchIssues: [] }), false);
});

test('executor start is blocked by batch level diagnostics and becomes available after they clear', () => {
  const batch = { id: 1, batchIssues: [{ code: 'duplicate-rowkey', title: 'rowkey 重复', message: '请检查输入' }] };
  const executor = { id: 'demo', runMode: 'stream', input: 'tos://demo/input.csv', inputCount: 500, streamPolicy: { maxRetries: 0 }, runtime: { batchIds: [1], state: 'ready' } };
  const workspace = { executors: [executor], batches: [batch] };
  assert.equal(canExecutorAction(workspace, executor, 'start'), false);
  batch.batchIssues = [];
  assert.equal(canExecutorAction(workspace, executor, 'start'), true);
});

test('refresh replaces the old three-alert sample and keeps alerts sent in separate windows', () => {
  const day = time => Date.parse(`2026-12-03T${time}:00+08:00`);
  const oldExample = {
    highestSent: 80, pending: 0,
    sent: [20, 50, 80].map((level, index) => ({ level, at: day(['10:08', '10:14', '10:18'][index]) })),
  };
  const sample = { id: 5801, projectId: 234, alarmDemo: oldExample };
  const workspace = { batches: [sample] };
  const corrected = withAsyncNoticeExamples(workspace);
  assert.deepEqual(corrected.batches[0].alarmDemo.sent, [{ level: 80, at: day('10:18') }]);
  assert.equal(withAsyncNoticeExamples(corrected), corrected);

  const start = day('12:00');
  let alarm = evaluateAlarm(newAlarm(), 20, true, start);
  alarm = evaluateAlarm(alarm, 50, true, start + 60_000);
  alarm = evaluateAlarm(alarm, 80, true, start + 90_000);
  alarm = evaluateAlarm(alarm, 80, true, start + 120_000);
  assert.deepEqual(alarm.sent, [{ level: 20, at: start + 60_000 }, { level: 80, at: start + 120_000 }]);
  const observed = { batches: [{ ...sample, alarmDemo: alarm }] };
  assert.equal(withAsyncNoticeExamples(observed), observed);
});
