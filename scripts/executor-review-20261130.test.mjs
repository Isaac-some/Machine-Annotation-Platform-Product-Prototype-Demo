import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f);
const S = require('../src/components/sites/hawk/data/executor-streaming.ts');
const R = require('../src/components/sites/hawk/data/executor-runtime.ts');
const W = require('../src/components/sites/hawk/data/workspace-runtime.ts');
const { executorSettings } = require('../src/components/sites/hawk/data/executor-settings.ts');
const { withPhase2Examples } = require('../src/components/sites/hawk/data/phase2-examples.ts');
const { prepareDemoScenario, beginDemoScenario, DEMO_EXECUTOR_ID } = require('../src/components/sites/hawk/data/executor-demo-scenarios.ts');
const fresh = () => withPhase2Examples({ groups: [], projects: [], executors: [], batches: [] });
const id = 'phase2-reservoir', get = (w, key = id) => w.executors.find(e => e.id === key);
const run = (w, n = 80, key = id) => { for (let i = 0; i < n; i++) w = S.tickStream(w, key, 1000); return w; };

test('all three limits freeze queues, results, cost and time across reload; saving does not restart', () => {
 for (const kind of ['cost', 'input', 'target']) {
  let w = beginDemoScenario(prepareDemoScenario(fresh(), id, kind), DEMO_EXECUTOR_ID);
  w = run(w, 30, DEMO_EXECUTOR_ID); const e = get(w, DEMO_EXECUTOR_ID), s = e.stream;
  assert.equal(e.runtime.state, 'paused'); assert.equal(s.stopReason, kind); assert(s.queues.flat().length > 0);
  assert(w.batches.filter(b => b.executorId === e.id).every(b => b.status === '已暂停'));
  const serialized = JSON.stringify(w); w = run(JSON.parse(serialized), 50, DEMO_EXECUTOR_ID); assert.equal(JSON.stringify(w), serialized);
  w = S.setStreamLimits(w, e.id, {}); assert.equal(get(w, e.id).runtime.state, 'paused');
  assert.deepEqual(get(w, e.id).stream.queues, s.queues); assert.equal(get(w, e.id).stream.costCents, s.costCents);
  w = S.resumeStream(w, e.id); w = run(w, 3, e.id); assert(get(w, e.id).stream.costCents > s.costCents);
  const rows = w.batches.flatMap(b => b.results ?? []).map(r => r.id); assert.equal(new Set(rows).size, rows.length);
 }
});
test('stream configuration and start reject CSV; batch configuration keeps CSV', () => {
 const w = fresh(), e = get(w), before = JSON.stringify(w);
 const form = { resource: 'tos://demo/input.csv', count: 6, resourceType: 'video', settings: executorSettings(), runMode: 'stream', streamPolicy: { maxRetries: 0 } };
 assert.throws(() => R.configureExecutor(w, id, form), /仅支持 CID/); assert.equal(JSON.stringify(w), before);
 e.input = form.resource; assert.throws(() => S.startStream(w, id), /仅支持 CID/);
 assert.equal(get(R.configureExecutor(w, id, { ...form, runMode: 'batch' })).input, form.resource);
});
test('CID source provenance locks after start and only selected sources reject new data', () => {
 for (const cidSourceKind of ['ingestion', 'batch-output', 'selection']) {
  let w = fresh(), e = get(w);
  const form = { resource: e.input, count: e.inputCount, resourceType: 'video', cidSourceKind, settings: executorSettings(), runMode: 'stream', streamPolicy: e.streamPolicy };
  w = R.configureExecutor(w, id, form); w = S.startStream(w, id);
  if (cidSourceKind === 'selection') assert.throws(() => S.recordStreamSourceEvent(w, id, { kind: 'data', count: 1 }), /不支持持续灌入/);
  else assert.equal(get(S.recordStreamSourceEvent(w, id, { kind: 'data', count: 1 })).inputCount, form.count + 1);
  assert.throws(() => R.configureExecutor(w, id, { ...form, cidSourceKind: cidSourceKind === 'selection' ? 'ingestion' : 'selection' }), /已锁定/);
  const cloned = R.cloneExecutor(w, id, { id: 'review-clone', name: 'demo', includeInput: true, includeConfiguration: true });
  assert.equal(get(cloned, 'review-clone').cidSourceKind, cidSourceKind);
 }
});
test('duplicate RowKey blocks the batch and continuation without removing or silently skipping queued data', () => {
 let w = run(S.startStream(fresh(), id), 5); const before = structuredClone(get(w).stream);
 w = S.recordStreamSourceEvent(w, id, { kind: 'duplicate', rowkey: 'same-key', stage: 1 });
 assert.equal(get(w).runtime.state, 'paused'); assert.deepEqual(get(w).stream.queues, before.queues);
 assert(w.batches.find(b => b.id === get(w).runtime.batchIds[1]).batchIssues.some(i => i.code === 'duplicate-rowkey'));
 assert.throws(() => S.resumeStream(w, id), /阻断故障/); const snapshot = JSON.stringify(w); assert.equal(JSON.stringify(run(w)), snapshot);
});
test('manual end exports completed results of every batch without processing any pending queue', () => {
 let w = run(S.startStream(fresh(), id), 8); w = R.changeExecutorState(w, id, 'pause');
 const s = structuredClone(get(w).stream), ids = get(w).runtime.batchIds;
 assert(s.queues.flat().length); const results = w.batches.filter(b => ids.includes(b.id)).map(b => structuredClone(b.results ?? []));
 w = S.endStream(w, id);
 for (let i = 0; i < 12; i++) w = W.tickWorkspace(w, Date.now() + i * 1000, 1000);
 assert.equal(get(w).runtime.state, 'ended'); assert.equal(get(w).stream.costCents, s.costCents); assert.equal(get(w).stream.activeRunMs, s.activeRunMs);
 assert.deepEqual(get(w).stream.queues, s.queues);
 ids.forEach((bid, i) => { const b = w.batches.find(b => b.id === bid); assert.equal(b.finish.phase, 'done'); assert.deepEqual(b.results ?? [], results[i]); });
 assert(w.exportJobs.length > 0); assert(w.exportJobs.every(j => j.status === 'succeeded'));
 assert.throws(() => S.resumeStream(w, id)); assert.throws(() => S.toggleStreamStage(w, id, 1));
});
test('fixture migration changes only recognized demo inputs, without mutating source or reopening completed history', () => {
 const w = fresh(); get(w).input = 'tos://demo/production/inputs.csv';
 const custom = get(w, 'phase2-1441'); custom.input = 'CID://user-owned'; delete custom.cidSourceKind;
 const completed = get(w, 'phase2-cost'); completed.input = 'tos://demo/production/inputs.csv'; completed.runtime.state = 'completed';
 const before = JSON.stringify(w), next = withPhase2Examples(w);
 assert.equal(JSON.stringify(w), before); assert.match(get(next).input, /^CID:/);
 assert.equal(get(next, custom.id).input, custom.input); assert.equal(get(next, custom.id).cidSourceKind, undefined);
 assert.equal(get(next, completed.id).input, completed.input); assert.equal(get(next, completed.id).runtime.state, 'completed');
});
