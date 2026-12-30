import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import ts from 'typescript';

const load = createRequire(import.meta.url);
load.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { withPhase3Example } = load('../src/components/sites/hawk/data/phase3-examples.ts');
const { canExecutorAction, changeExecutorState, cloneExecutor, initializeExecutor, setExecutorInput } = load('../src/components/sites/hawk/data/executor-runtime.ts');
const { applyBranchAction, tickBranchRun } = load('../src/components/sites/hawk/data/executor-branch-run.ts');
const { relayIssue, saveExecutorTemplate, mappingOptions, incompatibleInput, withBatchOutputs, workflowDisplayOrder, workflowTopology } = load('../src/components/sites/hawk/data/executor-topology.ts');

const example = (id = 'phase3-branch') => withPhase3Example({ groups: [], batches: [], executors: [], projects: [] }, id);
const executor = workspace => workspace.executors[0];
const start = workspace => changeExecutorState(workspace, executor(workspace).id, 'start');
const rowNumbers = batch => batch.results.map(row => row.inputOrder);
const advance = (workspace, ticks = 12) => {
  for (let index = 0; index < ticks; index++) {
    if (executor(workspace).runtime.state !== 'running') break;
    const now = (workspace.lastSimulationTick ?? Date.UTC(2026, 11, 24)) + 1000;
    workspace = tickBranchRun(workspace, executor(workspace).id, 1000, now);
    workspace.lastSimulationTick = now;
  }
  return workspace;
};
function fixture() {
  return setExecutorInput(example(), 'phase3-branch', 'CID://demo/relay', 8);
}
function setSuffixes(workspace, values) {
  executor(workspace).links.forEach(({ relay }, index) => {
    Object.assign(relay, { field: 'file_name', mode: 'suffix', value: values[index] });
  });
}

test('fresh input demo starts in batch mode and has no preselected resource', () => {
  const workspace = example('phase3-input');
  const item = executor(workspace);
  assert.equal(item.runMode, 'batch');
  assert.equal(item.input, undefined);
  assert.equal(workspace.batches[0].inputResource, '');
  assert.equal(canExecutorAction(workspace, item, 'start'), false);
  assert.equal(withPhase3Example(workspace, item.id), workspace);
});

test('a fork must have a usable common source and complete, unique conditions before start', () => {
  for (const invalidate of [
    links => { for (const link of links) delete link.relay; },
    links => { delete links[1].relay; },
    links => { links[1].relay.value = ' '; },
    links => { links[1].relay.value = ' 0 '; },
    links => { links[1].relay.value = 'pdf'; },
    links => { links[1].relay.field = 'file_name'; },
    links => { links[1].relay.mode = 'suffix'; },
    links => { links[1].relay.id = 'other'; },
    links => { links[1].to = 'missing'; },
    links => { for (const link of links) link.relay.field = 'missing'; },
    links => { for (const link of links) link.relay.sourceNodeId = 'missing'; },
  ]) {
    const workspace = fixture();
    const item = executor(workspace);
    invalidate(item.links);
    assert.ok(relayIssue(item));
    assert.equal(canExecutorAction(workspace, item, 'start'), false);
    assert.throws(() => applyBranchAction(workspace, item.id, 'start'));
    assert.equal(item.runtime.started, false);
  }
  const workspace = fixture();
  setSuffixes(workspace, ['.CSV', 'csv']);
  assert.match(relayIssue(executor(workspace)), /重复/);
});

test('changing branch values reverses destinations without changing upstream results', () => {
  const original = fixture();
  const swapped = structuredClone(original);
  executor(swapped).links.forEach(({ relay }, index) => { relay.value = String(1 - index); });
  const first = advance(start(original));
  const second = advance(start(swapped));
  assert.deepEqual(first.batches[0].results, second.batches[0].results);
  assert.deepEqual(first.batches[0].results.map(row => row.values.route_code), [0, 1, 0, 1, 0, 1, 0, 1]);
  assert.deepEqual(rowNumbers(second.batches[1]), [2, 4, 6, 8]);
  assert.deepEqual(rowNumbers(second.batches[2]), [1, 3, 5, 7]);
  assert.equal(executor(second).branchRun.stages[0].unmatched, 0);
});

test('file suffixes assign records once and retain unmatched records for cleanup', () => {
  const workspace = fixture();
  setSuffixes(workspace, ['.CSV', 'pdf']);
  const result = advance(start(workspace));
  const [source, csv, pdf] = result.batches;
  const [root, left, right] = executor(result).branchRun.stages;
  assert.deepEqual(rowNumbers(csv), [1, 5]);
  assert.deepEqual(rowNumbers(pdf), [2, 6]);
  assert.equal(root.unmatched, 4);
  assert.ok(root.pendingRoutes.every(record => record.reason === 'unmatched' && record.fields.file_name));
  assert.equal(left.received + right.received + root.unmatched, source.success);
  assert.deepEqual(root.pendingRoutes.map(record => record.row), [3, 4, 7, 8]);
  assert.equal(executor(result).runtime.state, 'completed');
});

test('a second relay reads the field mapped from its own parent, independent of display order', () => {
  const item = executor(fixture());
  const [root, left, right] = item.flows;
  const leaf = id => ({ id, name: id, status: 'published', outputs: [] });
  const field = { name: 'document', type: 'String', required: true };
  Object.assign(left, { inputs: [field], outputs: ['document'], outputDefinitions: [field] });
  item.fieldMappings[left.id] = { document: 'file_name' };
  item.flows = [leaf('txt'), right, root, leaf('csv'), left];
  item.flowIds = item.flows.map(flow => flow.id);
  item.runtime = undefined;
  item.branchTargets = undefined;
  for (const to of ['csv', 'txt']) {
    item.links.push({ from: left.id, to, relay: {
      id: 'second', sourceNodeId: left.id, sourceLabel: left.name, field: 'document', mode: 'suffix', value: to,
    } });
  }
  const workspace = initializeExecutor({ groups: [], batches: [], projects: [], executors: [item] }, item.id, {});
  const result = advance(start(workspace));
  assert.deepEqual(rowNumbers(result.batches[0]), [3, 7]);
  assert.deepEqual(rowNumbers(result.batches[1]), [2, 4, 6, 8]);
  assert.deepEqual(rowNumbers(result.batches[3]), [1, 5]);
  assert.equal(executor(result).runtime.state, 'completed');
});

test('ordinary serial edges work without a relay and forward every successful record', () => {
  const workspace = fixture();
  const item = executor(workspace);
  const [root, first, second] = item.flows;
  item.links = [{ from: root.id, to: first.id }, { from: first.id, to: second.id }];
  assert.equal(relayIssue(item), undefined);
  const result = advance(start(workspace));
  assert.deepEqual(rowNumbers(result.batches[2]), rowNumbers(result.batches[0]));
});

test('empty and missing values stay unprocessed while matched records continue', () => {
  const workspace = advance(start(fixture()), 1);
  const item = executor(workspace);
  workspace.batches[0].outputFields = ['tos_path'];
  item.branchRun.stages[0].dispatched[0].fields = { route_code: '' };
  item.branchRun.stages[0].dispatched[1].fields = { route_code: 1 };
  const result = advance(workspace);
  const [root, left, right] = executor(result).branchRun.stages;
  assert.equal(root.unmatched, 7);
  assert.equal(root.pendingRoutes[0].fields.route_code, '');
  assert.equal(left.received, 0);
  assert.equal(right.received, 1);
  assert.deepEqual(rowNumbers(result.batches[2]), [2]);
  assert.deepEqual(root.pendingRoutes.map(record => record.row), [1, 3, 4, 5, 6, 7, 8]);
  assert.equal(result.batches[0].status, '已完成');
  assert.equal(executor(result).runtime.state, 'completed');
});

test('existing in-progress demonstrations keep old routing, while unstarted copies require rules', () => {
  const workspace = advance(start(fixture()), 2);
  const item = executor(workspace);
  delete item.branchRun.routing;
  for (const link of item.links) delete link.relay;
  const result = advance(workspace);
  assert.deepEqual(rowNumbers(result.batches[1]), [1, 3, 5, 7]);
  assert.deepEqual(rowNumbers(result.batches[2]), [2, 4, 6, 8]);
  const copy = cloneExecutor(result, item.id, { id: 'copy', name: '复用旧配置', includeConfiguration: true, includeInput: true });
  assert.equal(canExecutorAction(copy, copy.executors.at(-1), 'start'), false);
});

test('published canvas node references survive template and clone without sharing editable state', () => {
  const workspace = fixture();
  const item = executor(workspace);
  item.source = 'canvas';
  item.flows[0].internalGroup = true;
  for (const link of item.links) link.relay.sourceNodeId = 'original-node-123';
  assert.equal(relayIssue(item), undefined);
  const template = saveExecutorTemplate(workspace, item).executorTemplates[0];
  const clone = cloneExecutor(workspace, item.id, { id: 'copy', name: '克隆', includeConfiguration: true, includeInput: true }).executors.at(-1);
  assert.deepEqual(template.links, item.links);
  assert.deepEqual(clone.links, item.links);
  item.links[0].relay.value = 'new';
  assert.equal(template.links[0].relay.value, '0');
  assert.equal(clone.links[0].relay.value, '0');
  assert.equal(clone.runtime.started, false);
});

test('urgent reminder reflects the configured preference only on a pause requiring action', () => {
  for (const urgentReminder of [true, false]) {
    for (const reason of ['成本达限', '取入达限', '批次异常']) {
      const workspace = fixture();
      const item = executor(workspace);
      item.settings = { urgentReminder };
      if (reason === '成本达限') item.streamPolicy.costLimitCents = 10;
      if (reason === '取入达限') item.streamPolicy.inputLimit = 3;
      const running = start(workspace);
      if (reason === '批次异常') running.batches[1].batchIssues = [{ blocking: true }];
      const paused = advance(running);
      const current = executor(paused);
      assert.equal(current.runtime.state, 'paused');
      assert.equal(current.branchRun.stop, reason);
      assert.equal(current.runtime.urgent, urgentReminder);
      if (reason === '取入达限') assert.equal(current.branchRun.admitted, 3);
      const ended = advance(changeExecutorState(paused, item.id, 'end'));
      assert.equal(executor(ended).runtime.state, 'ended');
      assert.equal(executor(ended).runtime.urgent, false);
      delete current.streamPolicy.inputLimit;
      delete current.streamPolicy.costLimitCents;
      delete paused.batches[1].batchIssues;
      const resumed = changeExecutorState(paused, item.id, 'resume');
      assert.equal(executor(resumed).runtime.urgent, false);
      assert.deepEqual(rowNumbers(advance(resumed).batches[0]), [1, 2, 3, 4, 5, 6, 7, 8]);
    }
  }
});

test('no urgent reminder on manual pause, planned target or ordinary completion', () => {
  const workspace = fixture();
  const manual = advance(changeExecutorState(start(workspace), executor(workspace).id, 'pause'));
  assert.equal(executor(manual).runtime.urgent, false);
  const completed = advance(start(workspace));
  assert.equal(executor(completed).runtime.urgent, false);
  executor(workspace).totalTarget = 1;
  const achieved = advance(start(workspace));
  assert.equal(executor(achieved).branchRun.stop, '目标达成');
  assert.equal(executor(achieved).runtime.urgent, false);
});

test('when all destinations reach their goals, upstream stops and standalone simulation cannot add rows', () => {
  const { tickWorkspace } = load('../src/components/sites/hawk/data/workspace-runtime.ts');
  const source = example();
  executor(source).branchTargets = { 'phase3-b': 1, 'phase3-c': 1 };
  const result = advance(start(source), 10);
  assert.equal(executor(result).runtime.state, 'completed');
  assert.equal(result.batches[0].status, '已结束');
  assert.ok(result.batches[0].success < 80);
  const later = tickWorkspace(result, Date.now(), 1200);
  assert.deepEqual(later.batches.map(batch => batch.success), result.batches.map(batch => batch.success));
});

test('a removed output cannot be selected or silently used for routing or input mapping', () => {
  const workspace = fixture();
  const item = executor(workspace);
  workspace.batches[0].outputFields = ['route_code', 'tos_path'];
  const effective = withBatchOutputs(item, workspace.batches);
  assert.deepEqual(mappingOptions(effective.flows[0], { type: 'string' }).map(f => f.name), ['tos_path']);
  assert.equal(effective.flows[0].outputs.includes('file_name'), false);
  assert.ok(item.flows[0].outputs.includes('file_name'));
  assert.equal(canExecutorAction(workspace, item, 'start'), true);
  item.fieldMappings['phase3-b'].tos_path = 'file_name';
  assert.equal(canExecutorAction(workspace, item, 'start'), false);
  assert.throws(() => applyBranchAction(workspace, item.id, 'start'), /映射/);
  item.fieldMappings['phase3-b'].tos_path = 'tos_path';
  setSuffixes(workspace, ['csv', 'pdf']);
  assert.equal(canExecutorAction(workspace, item, 'start'), false);
  assert.throws(() => applyBranchAction(workspace, item.id, 'start'), /中继/);
  workspace.batches[0].outputFields.push('file_name');
  assert.equal(canExecutorAction(workspace, item, 'start'), true);
});

test('creation rejects a required downstream input with no compatible source, but allows deferred selection', () => {
  const { flows, links } = executor(fixture());
  assert.equal(incompatibleInput(flows, links), undefined);
  const upstream = { ...flows[0], outputDefinitions: undefined };
  assert.match(incompatibleInput([upstream, ...flows.slice(1)], links), /tos_path/);
  assert.equal(incompatibleInput([upstream, ...flows.slice(1).map(f => ({ ...f, inputs: [{name:'extra',type:'String'}] }))], links), undefined);
});

test('nested branches stay together in both views without re-indexing runtime data', () => {
  const flows = ['A','B','C','D','E','F','G'].map(id => ({id}));
  const links = ['AB','AC','BD','BE','CF','CG'].map(pair => ({from:pair[0], to:pair[1]}));
  const order = () => workflowDisplayOrder(workflowTopology({flows, links})).map(i => flows[i].id).join('');
  assert.equal(order(), 'ABDECFG');
  [links[0], links[1]] = [links[1], links[0]];
  assert.equal(order(), 'ACFGBDE');
  assert.equal(flows.map(f => f.id).join(''), 'ABCDEFG');
});

test('round-robin and quotas preserve arrival order, stop new intake and retain excess without Else', () => {
  const balanced = example('phase3-round-robin');
  assert.deepEqual(rowNumbers(balanced.batches[1]), [1, 3]);
  assert.deepEqual(rowNumbers(balanced.batches[2]), [2, 4]);
  const limited = example('phase3-quota');
  assert.deepEqual(rowNumbers(limited.batches[1]), [1, 3]);
  assert.deepEqual(rowNumbers(limited.batches[2]), [2]);
  assert.equal(executor(limited).runtime.state, 'completed');
  const root = executor(limited).branchRun.stages[0];
  assert.deepEqual(root.pendingRoutes.map(row => [row.row, row.reason]), [[4, 'quota-exhausted']]);
  assert.equal(root.unmatched, 0);
  const long = setExecutorInput(example(), 'phase3-branch', 'CID://demo/relay', 30);
  executor(long).links.forEach(({ relay }, index) => Object.assign(relay, { mode: 'quota', field: '', value: String(2 - index) }));
  const stopped = advance(start(long));
  assert.equal(executor(stopped).branchRun.admitted, 4);
  assert.equal(executor(stopped).runtime.state, 'completed');
});

test('field operators work for their types and an empty field goes to Else even on not-contains', () => {
  const { matchesRoute, exceedsRelayLayers } = load('../openhandle/app/lib/route-rules.ts');
  assert.ok(matchesRoute({ mode: 'greater', value: '2' }, 10));
  assert.ok(matchesRoute({ mode: 'less', value: '2' }, 1));
  assert.ok(matchesRoute({ mode: 'contains', value: 'P' }, 'PDF'));
  assert.ok(matchesRoute({ mode: 'not-contains', value: 'x' }, 'PDF'));
  assert.ok(!matchesRoute({ mode: 'not-contains', value: 'x' }, ''));
  const edges = ['r1:s1','s1:r2','r2:s2','s2:r3','r3:s3','s3:r4','r4:end'].map(item => {
    const [source, target] = item.split(':');
    return { source, target };
  });
  assert.ok(!exceedsRelayLayers(edges, new Set(['r1', 'r2', 'r3'])));
  assert.ok(exceedsRelayLayers(edges, new Set(['r1', 'r2', 'r3', 'r4'])));
});
