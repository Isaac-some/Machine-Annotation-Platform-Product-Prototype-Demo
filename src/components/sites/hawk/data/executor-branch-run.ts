import { evaluateAlarm, hasBlockingBatchIssues, newAlarm } from './batch-common';
import { advanceBatchFinish, beginBatchFinish, cloneWorkspace, type ResultRecord } from './delivery';
import type { ExecutorAction } from './executor-runtime';
import { executorSettings } from './executor-settings';
import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import type { BatchRow } from './mock-batches';
import { mappedValues, mappingIssue, relayIssue, totalProducts, workflowTopology, withBatchOutputs } from './executor-topology';
import { matchesRoute, type RelayRule } from '../../../../../openhandle/app/lib/route-rules';
import { numberField } from '../../../../../openhandle/app/lib/relay-ports';

type Input = { row: number; fields?: ResultRecord['values'] };
export type PendingRoute = { row: number; fields: ResultRecord['values']; blockedChild?: number };
type Stage = {
  pending: Input[];
  dispatched: Input[];
  processed: number;
  products: number;
  cost: number;
  received: number;
  unmatched?: number;
  unmatchedSamples?: { row: number; field: string; value: string | number | null }[];
  pendingRoutes?: PendingRoute[];
  paused?: boolean;
  targetReached?: boolean;
  complete?: boolean;
  window?: { count: number; elapsed: number };
  slowWindows?: number;
  speed?: { rate: number; at: number };
};
export type BranchRun = {
  stages: Stage[];
  routing?: 'rules';
  admitted: number;
  cost: number;
  stop?: '目标达成' | '成本达限' | '取入达限' | '人工暂停' | '批次异常' | '人工结束';
  stopping?: boolean;
  events: { id: string; stage: number; title: string; detail: string; at: number; panel: 'throughput' | 'branch-config' }[];
};

const stageCost = [5, 10, 7];
const yuan = (cents: number) => `¥${(cents / 100).toFixed(2)}`;
const batchesFor = (workspace: LocalWorkspace, executor: LocalExecutor) =>
  executor.runtime!.batchIds.map(id => workspace.batches.find(batch => batch.id === id)!);

export function branchCostLimit(executor: LocalExecutor) {
  return executor.runMode === 'stream' ? executor.streamPolicy?.costLimitCents : executor.batchCostLimit;
}

function unitCostRatio(executor: LocalExecutor, stage: Stage, index: number) {
  const limit = executor.branchUnitLimits?.[executor.flows[index].id];
  if (!limit || stage.products < (executor.minimumCostSamples ?? 20)) return 0;
  return stage.cost / stage.products / limit;
}

export function branchLimitBlocks(executor: LocalExecutor) {
  const run = executor.branchRun;
  if (!run) return [];
  const limit = branchCostLimit(executor);
  const inputLimit = executor.runMode === 'stream' ? executor.streamPolicy?.inputLimit : undefined;
  const target = executor.totalTarget ?? (executor.runMode === 'stream' ? executor.streamPolicy?.targetOutputCount : undefined);
  return [
    limit && run.cost >= limit ? '执行器总成本上限' : undefined,
    ...workflowTopology(executor).terminals.flatMap(i => unitCostRatio(executor, run.stages[i], i) >= 1 ? [`${executor.flows[i].name}成功单条成本上限`] : []),
    inputLimit && run.admitted >= inputLimit ? '取入上限' : undefined,
    target && totalProducts(executor, run.stages.map(stage => stage.products)) >= target ? '总成品目标' : undefined,
  ].filter((reason): reason is string => Boolean(reason));
}

function notice(run: BranchRun, event: BranchRun['events'][number]) {
  if (!run.events.some(item => item.id === event.id)) run.events.push(event);
}

function sync(executor: LocalExecutor, batches: BatchRow[], at: number) {
  const run = executor.branchRun!;
  const runtime = executor.runtime!;
  const { root } = workflowTopology(executor);
  const requiresAction = run.stop === '成本达限' || run.stop === '取入达限' || run.stop === '批次异常';
  runtime.urgent = runtime.state === 'paused' && requiresAction && executorSettings(executor.settings).urgentReminder;
  batches.forEach((batch, i) => {
    const stage = run.stages[i];
    if (batch.finish) return;
    batch.cost = yuan(stage.cost);
    batch.progress = stage.complete ? 100 : batch.total > 0 ? Math.round(stage.processed * 100 / batch.total) : 0;
    batch.status = stage.complete ? '已完成' :
      (run.stopping || stage.paused || stage.targetReached) && stage.dispatched.length ? '收尾中' :
      runtime.state === 'ended' || (runtime.state === 'completed' && !stage.targetReached) ? '已结束' :
      runtime.state === 'paused' || stage.paused || stage.targetReached ? '已暂停' :
      i !== root && !batch.inputResource ? '初始化' : '运行中';
    batch.nodes.forEach(node => {
      node.status = stage.complete ? '已完成' : batch.status === '已暂停' || batch.status === '已结束' ? '已暂停' : stage.dispatched.length ? '处理中' : '待处理';
      node.cost = '¥ -';
    });
    if (i === root || stage.processed) batch.updatedAt = new Date(at).toISOString();
  });
}

export function applyBranchAction(workspace: LocalWorkspace, id: string, action: ExecutorAction) {
  const next = cloneWorkspace(workspace);
  const executor = next.executors.find(item => item.id === id)!;
  const runtime = executor.runtime!;
  const batches = batchesFor(next, executor);
  if (action === 'start') {
    const effective = withBatchOutputs(executor, batches);
    const issue = relayIssue(effective) ?? mappingIssue(effective, true);
    if (issue) throw new Error(issue);
    executor.branchRun = { routing: 'rules', admitted: 0, cost: 0, events: [], stages: executor.flows.map(() => ({ pending: [], dispatched: [], received: 0, processed: 0, products: 0, cost: 0, unmatched: 0 })) };
    runtime.started = true;
    runtime.state = 'running';
  } else if (action === 'resume') {
    const run = executor.branchRun!;
    run.stop = undefined;
    run.stages.forEach(stage => { stage.paused = false; stage.window = undefined; stage.slowWindows = 0; });
    runtime.state = 'running';
    runtime.reason = undefined;
  } else if (action === 'pause' || action === 'end') {
    const run = executor.branchRun!;
    run.stop = action === 'end' ? '人工结束' : '人工暂停';
    run.stopping = true;
    if (action === 'end') runtime.state = 'running';
    runtime.reason = action === 'end' ? '结束请求已发出' : '暂停请求已发出';
  }
  sync(executor, batches, Date.now());
  return next;
}

export function toggleBranchStage(workspace: LocalWorkspace, id: string, index: number) {
  const next = cloneWorkspace(workspace);
  const executor = next.executors.find(item => item.id === id);
  const stage = executor?.branchRun?.stages[index];
  if (!executor || executor.runtime?.state !== 'running' || executor.branchRun?.stopping || !stage || stage.complete || stage.targetReached) throw new Error('当前批次不可暂停或恢复');
  stage.paused = !stage.paused;
  stage.window = undefined;
  stage.slowWindows = 0;
  if (stage.paused && executor.runMode === 'stream') stage.pending.unshift(...stage.dispatched.splice(0));
  sync(executor, batchesFor(next, executor), Date.now());
  return next;
}

function stepSize(executor: LocalExecutor) {
  if (executor.phase3Demo === 'total') return 25;
  if (executor.phase3Demo) return 4;
  return 8;
}

// Synthetic upstream output is independent of the chosen conditions. Reversing
// the conditions must route the very same records to different destinations.
function simulatedOutput(executor: LocalExecutor, index: number, batch: BatchRow, { row, fields }: Input): ResultRecord['values'] {
  const code = executor.phase3Demo === 'total' ? Number((row - 1) % 25 >= 4)
    : executor.phase3Demo === 'unmatched' && row % 4 === 0 ? 2 : (row - 1) % 2;
  const extension = ['csv', 'pdf', 'txt', 'epub'][(row - 1) % 4];
  const output = (key: string) => {
    if (fields && Object.hasOwn(fields, key)) return fields[key];
    if (key === 'tos_path') return `tos://demo/phase3/${executor.id}/${batch.id}/${row}.mp4`;
    if (key === 'route_code') return code;
    if (key === 'review_flag') return String(code);
    if (key === 'file_name') return `sample-${row}.${extension}`;
    const definition = executor.flows[index].outputDefinitions?.find(field => field.name === key);
    if (definition && numberField(definition.type)) return code;
    return `模拟结果 ${row}`;
  };
  const declared = Object.fromEntries((batch.outputFields ?? []).map(key => [key, output(key)]));
  return { ...fields, ...declared, source_rowkey: executor.inputRowKeys?.[row - 1] ?? String(row) };
}

type Exit = { index: number; rule?: RelayRule };
function branchExits(executor: LocalExecutor, children: number[][]) {
  const rules = new Map(executor.links?.map(link => [link.to, link.relay]));
  return children.map(indices => indices.map(index => ({ index, rule: rules.get(executor.flows[index].id) })));
}

function routeInput(executor: LocalExecutor, exits: Exit[], row: number, values: ResultRecord['values']) {
  const run = executor.branchRun!;
  let child: number | undefined;
  if (exits.length === 1 && !exits[0].rule) child = exits[0].index;
  else if (!run.routing && exits.every(exit => !exit.rule)) {
    // An already-started pre-rules demo must finish using its original allocation.
    const slot = executor.phase3Demo === 'total' && exits.length === 2
      ? Number((row - 1) % 25 >= 4) : (row - 1) % exits.length;
    child = exits[slot].index;
  } else {
    child = exits.find(({ rule }) => rule && matchesRoute(rule, values[rule.field]))?.index;
  }
  if (child === undefined) return { routed: false } as const;
  const destination = run.stages[child];
  if (destination.paused || destination.targetReached || destination.complete) return { routed: false, blockedChild: child } as const;
  destination.pending.push({ row, fields: mappedValues(executor, child, values) });
  destination.received++;
  return { routed: true } as const;
}

function dispatchResult(executor: LocalExecutor, index: number, exits: Exit[], row: number, values: ResultRecord['values']) {
  const stage = executor.branchRun!.stages[index];
  if (!exits.length) {
    stage.products++;
    return;
  }
  const outcome = routeInput(executor, exits, row, values);
  if (outcome.routed) return;
  (stage.pendingRoutes ??= []).push({ row, fields: values, blockedChild: outcome.blockedChild });
  if (outcome.blockedChild === undefined) {
    stage.unmatched = (stage.unmatched ?? 0) + 1;
    const samples = stage.unmatchedSamples ??= [];
    const field = exits[0].rule?.field ?? '';
    if (samples.length < 3) samples.push({ row, field, value: values[field] ?? null });
  }
}

export function retryPendingRoute(workspace: LocalWorkspace, id: string, from: string, row: number, cleanedValue?: string) {
  const next = cloneWorkspace(workspace);
  const executor = next.executors.find(item => item.id === id);
  if (!executor || executor.runtime?.state !== 'running' || !executor.branchRun || executor.branchRun.stopping) {
    throw new Error('请在执行器运行时重新分流');
  }
  const index = executor.flows.findIndex(flow => flow.id === from);
  const pending = executor.branchRun.stages[index]?.pendingRoutes;
  const recordIndex = pending?.findIndex(record => record.row === row) ?? -1;
  if (!pending || recordIndex < 0) throw new Error('该记录已不在未处理列表中');
  const record = pending[recordIndex];
  const exits = branchExits(executor, workflowTopology(executor).children)[index];
  const rule = exits.find(exit => exit.rule)?.rule;
  const values = { ...record.fields };
  if (rule && cleanedValue !== undefined) values[rule.field] = cleanedValue;
  const outcome = routeInput(executor, exits, row, values);
  if (outcome.routed) pending.splice(recordIndex, 1);
  else {
    record.fields = values;
    record.blockedChild = outcome.blockedChild;
  }
  return { workspace: next, routed: outcome.routed };
}

function observeSpeed(executor: LocalExecutor, index: number, handled: number, elapsed: number, at: number) {
  if (elapsed <= 0) return;
  const run = executor.branchRun!, stage = run.stages[index];
  const window = stage.window ??= { count: 0, elapsed: 0 };
  window.count += handled;
  window.elapsed += elapsed;
  // Short windows are for the local demonstration only.
  if (window.elapsed < (executor.phase3Demo ? 1600 : 60_000)) return;
  const rate = Math.round(window.count * 60_000 / window.elapsed);
  stage.speed = { rate, at };
  stage.window = undefined;
  const history = executor.speedHistory?.[executor.flows[index].id] ?? [];
  if (history.length < 3) return;
  const floor = Math.min(...history);
  stage.slowWindows = rate < floor ? (stage.slowWindows ?? 0) + 1 : 0;
  if (stage.slowWindows >= 2) notice(run, { id: `speed-${index}`, stage: index, at, panel: 'throughput',
    title: '工作流处理速度低于历史范围（模拟）', detail: `近期每分钟处理 ${rate} 条，可比历史最低 ${floor} 条。打开运行详情查看观测时间。` });
}

function updateStop(executor: LocalExecutor, at: number) {
  const run = executor.branchRun!;
  const { root, terminals } = workflowTopology(executor);
  const limit = branchCostLimit(executor);
  const target = executor.totalTarget ?? (executor.runMode === 'stream' ? executor.streamPolicy?.targetOutputCount : undefined);
  const lines = [{ index: root, name: '执行器累计成本', ratio: limit ? run.cost / limit : 0 },
    ...terminals.map(index => ({ index, name: executor.flows[index].name + '成功单条成本', ratio: unitCostRatio(executor, run.stages[index], index) }))];
  for (const { index, name, ratio } of lines) {
    const threshold = ratio >= 1 ? 100 : ratio >= .8 ? 80 : 0;
    if (threshold) notice(run, { id: `cost-${index}-${name}-${threshold}`, stage: index, at, panel: 'branch-config',
      title: `${name}达到${threshold}%${threshold === 100 ? '暂停线' : '预警线'}（模拟）`, detail: threshold === 100 ? '所有工作流停止接收新任务，请在执行器配置中核对控制线。' : '运行继续，请核对实际费用和当前控制线。' });
  }
  for (const index of terminals) {
    const target = executor.branchTargets?.[executor.flows[index].id];
    run.stages[index].targetReached = target !== undefined && run.stages[index].products >= target;
  }
  if (run.stop) return;
  if (lines.some(line => line.ratio >= 1)) run.stop = '成本达限';
  else if (target !== undefined && totalProducts(executor, run.stages.map(stage => stage.products)) >= target) run.stop = '目标达成';
  else if (executor.runMode === 'stream' && executor.streamPolicy?.inputLimit && run.admitted >= executor.streamPolicy.inputLimit) run.stop = '取入达限';
  if (run.stop) {
    run.stopping = true;
    executor.runtime!.reason = `${run.stop}，已停止新派发`;
  }
}

export function tickBranchRun(workspace: LocalWorkspace, id: string, elapsed: number, at: number) {
  const next = cloneWorkspace(workspace);
  const executor = next.executors.find(item => item.id === id)!;
  const run = executor.branchRun!, runtime = executor.runtime!;
  const batches = batchesFor(next, executor);
  const { root, children, parents, terminals } = workflowTopology(executor);
  // The topology keeps outgoing links in publication order, independently of the card order.
  const exits = branchExits(executor, children);
  const stream = executor.runMode === 'stream';
  const size = stepSize(executor);
  const rootCount = executor.inputCount ?? 0;
  updateStop(executor, at);
  if (!run.stop && batches.some(hasBlockingBatchIssues)) {
    run.stop = '批次异常';
    run.stopping = true;
    runtime.reason = '检测到阻断问题，已停止新派发';
  }

  // Keep all branches eligible for scheduling, regardless of how their cards are ordered.
  for (const [index, stage] of run.stages.entries()) {
    const batch = batches[index];
    if (stage.complete) continue;
    const cancelled = stream && (run.stopping || stage.paused || stage.targetReached);
    if (cancelled) stage.pending.unshift(...stage.dispatched.splice(0));
    const handled = stage.dispatched.splice(0, Math.max(1, Math.ceil(size / 2)));
    let processed = 0;
    for (const input of handled) {
      processed++;
      const { row } = input;
      const price = stageCost[index % stageCost.length];
      run.cost += price;
      stage.cost += price;
      stage.processed++;
      if (executor.phase3Demo !== 'total' && row % (index === root ? 19 : 11) === 0) {
        batch.failed++;
        (batch.failureDetails ??= []).push({ nodeSeq: -1, rowkey: String(row), errorCode: 'DEMO_PROCESSING_FAILURE', message: '模拟工序失败' });
      } else {
        const values = simulatedOutput(executor, index, batch, input);
        const result = { id: `${batch.id}:${row}`, batchId: batch.id, inputOrder: row, completedAt: at, values };
        (batch.results ??= []).push(result);
        batch.success++;
        dispatchResult(executor, index, exits[index], row, values);
      }
      updateStop(executor, at);
      if (stream && (run.stopping || stage.targetReached)) {
        stage.pending.unshift(...handled.slice(processed), ...stage.dispatched.splice(0));
        break;
      }
    }
    if (handled.length || batch.alarmDemo?.windowUntil) batch.alarmDemo = evaluateAlarm(batch.alarmDemo ?? newAlarm(), stage.processed ? batch.failed * 100 / stage.processed : 0, stage.processed >= 10, at);
    if (processed && !stage.paused && !run.stopping && !stage.targetReached && (stage.pending.length || stage.dispatched.length)) observeSpeed(executor, index, processed, elapsed, at);
  }

  if (run.stopping) {
    if (!run.stages.some(stage => stage.dispatched.length)) {
      run.stopping = false;
      runtime.state = run.stop === '人工结束' ? 'ended' : 'paused';
      runtime.reason = `${run.stop}，${stream ? '已停止处理，未完成数据保留' : '已派发任务已收尾'}`;
      if (runtime.state === 'ended') for (const batch of batches) {
        beginBatchFinish(next, batch.id, at);
        advanceBatchFinish(next, batch, at);
      }
    }
    sync(executor, batches, at);
    return next;
  }

  // Whole batches accept a downstream phase after the upstream batch completes.
  const allTargetsReached = terminals.every(index => run.stages[index].targetReached);
  for (const [index, stage] of run.stages.entries()) {
    if (allTargetsReached || stage.paused || stage.targetReached || stage.complete || stage.dispatched.length) continue;
    const parent = parents[index];
    const upstreamComplete = parent === undefined ? run.admitted >= rootCount : run.stages[parent].complete;
    if (stage.pending.length && (stream || upstreamComplete)) {
      stage.dispatched = stage.pending.splice(0, size);
    } else if (parent === undefined && !upstreamComplete) {
      // A stream can pause between scheduling and processing. Resume queued rows
      // before admitting new ones, and never cross the intake cap in one step.
      const cap = stream ? executor.streamPolicy?.inputLimit ?? rootCount : rootCount;
      const count = Math.min(size, Math.min(rootCount, cap) - run.admitted);
      for (let n = 0; n < count; n++) stage.dispatched.push({ row: ++run.admitted });
    } else if (!stage.pending.length && upstreamComplete &&
      (parent === undefined || !run.stages[parent].pendingRoutes?.some(route => route.blockedChild === undefined || route.blockedChild === index))) {
      stage.complete = true;
      if (parent !== undefined) batches[index].total = stage.received;
    }
    if (stage.dispatched.length) {
      if (parent !== undefined) batches[index].inputResource = `CID://demo/phase3/${id}/${batches[parent].id}`;
    }
    if (parent !== undefined && upstreamComplete) batches[index].total = stage.received;
  }
  if (allTargetsReached && !run.stages.some(stage => stage.dispatched.length)) {
    runtime.state = 'completed';
    runtime.reason = '各分支均已达到成品目标';
  } else if (run.stages.every(stage => (stage.complete || stage.targetReached) && !stage.dispatched.length)) {
    runtime.state = 'completed';
    runtime.reason = '本轮处理结束，已确认的可交付成品已保留';
  } else if (run.admitted >= rootCount &&
    run.stages.some(stage => stage.pendingRoutes?.length) &&
    run.stages.every(stage => stage.paused || stage.targetReached || (!stage.pending.length && !stage.dispatched.length))) {
    runtime.reason = '仍有分流未处理记录，可在上游批次底部下载 CSV';
  } else {
    runtime.reason = undefined;
  }
  sync(executor, batches, at);
  if (runtime.state === 'completed' && !stream) {
    for (const batch of batches) {
      beginBatchFinish(next, batch.id, at);
      batch.finish!.inFlight = 0;
      advanceBatchFinish(next, batch, at);
    }
  }
  return next;
}
