import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import ts from 'typescript';

const load = createRequire(import.meta.url);
load.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { PIPELINE_GROUPS } = load('../src/components/sites/hawk/data/mock-pipelines.ts');
const { phase3Flows, withPhase3Example } = load('../src/components/sites/hawk/data/phase3-examples.ts');
const { canExecutorAction, changeExecutorState, executorBatches } = load('../src/components/sites/hawk/data/executor-runtime.ts');
const { branchLimitBlocks, retryPendingRoute, toggleBranchStage } = load('../src/components/sites/hawk/data/executor-branch-run.ts');
const { isExecutorTemplateSaved, removeExecutorTemplate, recommendedExecutorTemplates, saveExecutorTemplate, mappedValues, mappingOptions, topologyIssue, workflowTopology, workflowDescription } = load('../src/components/sites/hawk/data/executor-topology.ts');
const { tickWorkspace } = load('../src/components/sites/hawk/data/workspace-runtime.ts');
const { withNoticeHistory, visibleNotices } = load('../src/components/sites/hawk/data/message-center.ts');

const executor = w => w.executors[0];
const batches = w => executorBatches(w, executor(w));
const fixture = name => withPhase3Example({ groups: [], batches: [], executors: [], projects: [{ id: 234, name: '项目', owner: '刘备', participants: [] }] }, 'phase3-' + name);
const act = (w, action) => changeExecutorState(w, executor(w).id, action);
function tick(w, count = 1) {
  for (let i = 0; i < count; i++) {
    const now = (w.lastSimulationTick ?? Date.UTC(2026, 11, 22)) + 1200;
    w = { ...tickWorkspace(w, now, 1200), lastSimulationTick: now };
  }
  return w;
}

test('composer validates a sixth branch, multi-parent, disconnected workflows and cycles', () => {
  const flows = Array.from({ length: 7 }, (_, i) => ({ id: String(i), status: 'published' }));
  const links = flows.slice(1).map(flow => ({ from: '0', to: flow.id }));
  assert.match(topologyIssue(flows, links), /最多 5/);
  assert.equal(topologyIssue(flows.slice(0, 6), links.slice(0, 5)), undefined);
  assert.match(topologyIssue(phase3Flows, [{ from: 'phase3-a', to: 'phase3-c' }, { from: 'phase3-b', to: 'phase3-c' }]), /一个直接上游/);
  assert.match(topologyIssue(phase3Flows, []), /连到同一条/);
  assert.match(topologyIssue(phase3Flows, [{ from: 'phase3-a', to: 'phase3-b' }, { from: 'phase3-b', to: 'phase3-a' }]), /循环/);
});

test('templates retain version, topology and original typed mapping without inputs or runtime results', () => {
  const w = fixture('branch');
  const { executorTemplates: [template] } = saveExecutorTemplate(w, executor(w));
  assert.deepEqual(template.fieldMappings, executor(w).fieldMappings);
  assert.deepEqual(workflowTopology(template).parents, [undefined, 0, 0]);
  assert.equal(workflowDescription(template), 'A · 视频预处理 →（B · 片段处理 ∥ C · 视频质量复核）');
  assert.equal(template.flows[0].version, 1);
  assert.equal(template.runtime, undefined);
  assert.equal(template.input, undefined);
  assert.equal(mappedValues(executor(w), 1, { tos_path: 123 }).tos_path, 123);
  executor(w).fieldMappings = {};
  assert.equal(canExecutorAction(w, executor(w), 'start'), false);
});

test('template library separates recommended templates from project-owned templates and removes by source executor', () => {
  const w = fixture('branch');
  const saved = saveExecutorTemplate(w, executor(w));
  assert.equal(isExecutorTemplateSaved(saved, executor(w).id), true);
  assert.equal(saveExecutorTemplate(saved, executor(w)).executorTemplates.length, 1);
  assert.equal(saved.executorTemplates[0].source, 'saved');
  assert.equal(saved.executorTemplates[0].description, executor(w).description);
  const removed = removeExecutorTemplate(saved, executor(w).id);
  assert.equal(isExecutorTemplateSaved(removed, executor(w).id), false);
  const available = PIPELINE_GROUPS.flatMap(group => group.drafts);
  const recommendations = recommendedExecutorTemplates(available);
  assert.deepEqual(recommendations.map(template => template.flows.map(flow => flow.id)), [['p-103', 'p-102'], ['p-102']]);
  assert.ok(recommendations.every(template => template.source === 'recommended'));
  assert.deepEqual(recommendedExecutorTemplates(available.filter(flow => flow.id !== 'p-103')), [recommendations[1]]);
});

test('B stops at its own target while C continues to receive and process its own rows', () => {
  let w = act(fixture('branch'), 'start');
  for (let i = 0; i < 25 && !executor(w).branchRun.stages[1].targetReached; i++) w = tick(w);
  const before = executor(w).branchRun.stages[2].products;
  assert.equal(executor(w).branchRun.stages[1].products, 8);
  w = tick(w, 60);
  assert.equal(executor(w).branchRun.stages[1].products, 8);
  assert.ok(executor(w).branchRun.stages[2].products > before);
  assert.equal(batches(w)[2].inputFromBatchId, batches(w)[0].id);
  const b = new Set(batches(w)[1].results.map(row => row.values.source_rowkey));
  assert.ok(batches(w)[2].results.every(row => !b.has(row.values.source_rowkey)));
});

test('total 500 stops all branches although B is at 80/100', () => {
  const w = tick(act(fixture('total'), 'start'), 70);
  const e = executor(w);
  assert.deepEqual(e.branchRun.stages.map(stage => stage.products), [0, 80, 420]);
  assert.equal(e.branchRun.stop, '目标达成');
  assert.equal(e.runtime.state, 'paused');
  assert.deepEqual(branchLimitBlocks(e), ['总成品目标']);
});

test('pausing a batch blocks new receipts and keeps affected rows upstream until they are routed again', () => {
  let w = tick(act(fixture('pause'), 'start'), 3);
  const id = executor(w).id;
  const [source] = executor(w).flows;
  const before = executor(w).branchRun.stages[1];
  const sibling = executor(w).branchRun.stages[2].received;
  w = toggleBranchStage(w, id, 1);
  w = tick(w, 5);
  const [upstream, paused, active] = executor(w).branchRun.stages;
  assert.equal(batches(w)[1].status, '已暂停');
  assert.equal(paused.processed, before.processed);
  assert.equal(paused.received, before.received);
  assert.ok(active.received > sibling);
  assert.ok(upstream.pendingRoutes.length >= 2);
  assert.ok(upstream.pendingRoutes.every(record => record.blockedChild === 1));
  const [held, remaining] = upstream.pendingRoutes;
  const rejected = retryPendingRoute(w, id, source.id, held.row);
  assert.equal(rejected.routed, false);
  assert.equal(executor(rejected.workspace).branchRun.stages[1].received, before.received);
  const cleaned = retryPendingRoute(rejected.workspace, id, source.id, held.row, '1');
  assert.equal(cleaned.routed, true);
  w = cleaned.workspace;
  assert.equal(executor(w).branchRun.stages[2].received, active.received + 1);
  assert.ok(executor(w).branchRun.stages[2].pending.some(input => input.row === held.row));
  assert.equal(batches(w)[0].results.find(result => result.inputOrder === held.row).values.route_code, 0);
  assert.throws(() => retryPendingRoute(w, id, source.id, held.row, '1'), /已不在未处理列表/);
  w = tick(act(w, 'pause'));
  assert.equal(executor(w).runtime.state, 'paused');
  w = tick(act(w, 'resume'), 4);
  assert.ok(executor(w).branchRun.stages[1].processed > before.processed);
  assert.ok(executor(w).branchRun.stages[0].pendingRoutes.some(record => record.row === remaining.row));
  const restored = retryPendingRoute(w, id, source.id, remaining.row);
  assert.equal(restored.routed, true);
  assert.ok(tick(restored.workspace, 5).batches.some(batch => batch.id === batches(w)[1].id &&
    batch.results.some(result => result.inputOrder === remaining.row && result.values.source_rowkey === remaining.fields.source_rowkey)));
});

test('whole batch waits for upstream, cost stop drains dispatched rows while the stream cancels its queue', () => {
  let batch = tick(act(fixture('batch'), 'start'), 6);
  assert.ok(batches(batch)[0].success > 0);
  assert.equal(batches(batch)[1].success, 0);
  batch = tick(batch, 57);
  assert.equal(executor(batch).runtime.state, 'paused');
  assert.equal(executor(batch).branchRun.stop, '成本达限');
  assert.ok(executor(batch).branchRun.cost > 443);
  assert.ok(executor(batch).branchRun.stages.every(stage => !stage.dispatched.length));
  let stream = fixture('branch');
  executor(stream).streamPolicy.costLimitCents = 25;
  stream = tick(act(stream, 'start'), 20);
  assert.equal(executor(stream).runtime.state, 'paused');
  assert.ok(executor(stream).branchRun.cost >= 25 && executor(stream).branchRun.cost < 35);
  assert.ok(executor(stream).branchRun.stages.every(stage => !stage.dispatched.length));
  assert.ok(executor(stream).branchRun.stages.some(stage => stage.pending.length));
});

test('speed notices use sustained observation and comparable history, with a runtime detail link', () => {
  for (const name of ['speed', 'no-history']) {
    const w = withNoticeHistory(tick(act(fixture(name), 'start'), 24));
    assert.ok(executor(w).branchRun.stages[1].speed);
    const notices = visibleNotices(w, 'liubei').filter(item => item.notice.title.includes('处理速度'));
    assert.equal(notices.length, name === 'speed' ? 1 : 0);
    if (notices.length) assert.match(notices[0].links[0].href, /batchId=.+panel=throughput$/);
  }
});

 test('mapping accepts known compatible field types and rejects unknown or generic contracts', () => {
  const source = { outputs: ['legacy'], outputDefinitions: [
    { name: 'text', type: 'String' }, { name: 'unknown', type: 'Unknown' }, { name: 'any', type: 'Any' }
  ] };
  assert.deepEqual(mappingOptions(source, { name: 'input', type: 'string' }).map(field => field.name), ['text']);
  assert.deepEqual(mappingOptions(source, { name: 'input', type: 'Unknown' }), []);
  assert.deepEqual(mappingOptions(source, { name: 'input', type: 'Any' }), []);
 });

test('unit cost control waits for enough successful products and resumes after raising the reached line', () => {
  let w = fixture('branch');
  executor(w).branchTargets = {};
  executor(w).branchUnitLimits = { 'phase3-b': 10 };
  w = act(w, 'start');
  for (let i = 0; i < 80 && executor(w).branchRun.stages[1].products < 20; i++) {
    assert.equal(executor(w).branchRun.stop, undefined);
    w = tick(w);
  }
  w = tick(w, 8);
  const e = executor(w), stage = e.branchRun.stages[1];
  assert.ok(stage.products >= 20);
  assert.ok(stage.processed > stage.products);
  assert.ok(stage.cost / stage.products > 10);
  assert.equal(e.runtime.state, 'paused');
  assert.deepEqual(branchLimitBlocks(e), ['B · 片段处理成功单条成本上限']);
  assert.equal(canExecutorAction(w, e, 'resume'), false);
  const prior = stage.products;
  e.branchUnitLimits['phase3-b'] = 50;
  assert.equal(canExecutorAction(w, e, 'resume'), true);
  w = tick(act(w, 'resume'), 5);
  assert.ok(executor(w).branchRun.stages[1].products > prior);
});
