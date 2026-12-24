import { evaluateAlarm, hasBlockingBatchIssues, newAlarm } from './batch-common';
import { advanceBatchFinish, beginBatchFinish, cloneWorkspace, type ResultRecord } from './delivery';
import type { ExecutorAction } from './executor-runtime';
import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import type { BatchRow } from './mock-batches';
import { mappedValues, selectPrototypeChild, totalProducts, workflowTopology } from './executor-topology';

type Input = { row: number; fields?: ResultRecord['values'] };
type Stage = {
  pending: Input[];
  dispatched: Input[];
  processed: number;
  products: number;
  cost: number;
  received: number;
  paused?: boolean;
  targetReached?: boolean;
  complete?: boolean;
  window?: { count: number; elapsed: number };
  slowWindows?: number;
  speed?: { rate: number; at: number };
};
export type BranchRun = {
  stages: Stage[];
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
  batches.forEach((batch, i) => {
    const stage = run.stages[i];
    if (batch.finish) return;
    batch.cost = yuan(stage.cost);
    batch.progress = stage.complete ? 100 : batch.total > 0 ? Math.round(stage.processed * 100 / batch.total) : 0;
    batch.status = stage.complete ? '已完成' :
      (run.stopping || stage.paused || stage.targetReached) && stage.dispatched.length ? '收尾中' :
      runtime.state === 'ended' ? '已结束' :
      runtime.state === 'paused' || stage.paused || stage.targetReached ? '已暂停' :
      i !== root && !batch.inputResource ? '初始化' : '运行中';
    batch.nodes.forEach(node => {
      node.status = stage.complete ? '已完成' : batch.status === '已暂停' ? '已暂停' : stage.dispatched.length ? '处理中' : '待处理';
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
    executor.branchRun = { admitted: 0, cost: 0, events: [], stages: executor.flows.map(() => ({ pending: [], dispatched: [], received: 0, processed: 0, products: 0, cost: 0 })) };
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
  if (!executor || executor.runtime?.state !== 'running' || executor.branchRun?.stopping || !stage || stage.complete || stage.targetReached) throw new Error('当前工作流不可暂停或恢复');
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
      const { row, fields } = input;
      const price = stageCost[index % stageCost.length];
      run.cost += price;
      stage.cost += price;
      stage.processed++;
      if (executor.phase3Demo !== 'total' && row % (index === root ? 19 : 11) === 0) {
        batch.failed++;
        (batch.failureDetails ??= []).push({ nodeSeq: -1, rowkey: String(row), errorCode: 'DEMO_PROCESSING_FAILURE', message: '模拟工序失败' });
      } else {
        const path = `tos://demo/phase3/${executor.id}/${batch.id}/${row}.mp4`;
        const declared = Object.fromEntries((batch.outputFields ?? []).map(key => [key, key === 'tos_path' ? path : `模拟结果 ${row}`]));
        const values = { ...fields, ...declared, source_rowkey: String(row) };
        const result = { id: `${batch.id}:${row}`, batchId: batch.id, inputOrder: row, completedAt: at, values };
        (batch.results ??= []).push(result);
        batch.success++;
        if (!children[index].length) stage.products++;
        const child = executor.phase3Demo === 'total' && index === root && children[index].length === 2
          ? children[index][(row - 1) % 25 < 4 ? 0 : 1] : selectPrototypeChild(children[index], row);
        if (child !== undefined) {
          run.stages[child].pending.push({ row, fields: mappedValues(executor, child, result.values) });
          run.stages[child].received++;
        }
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
    if (parent === undefined && !upstreamComplete) {
      const count = Math.min(size, rootCount - run.admitted);
      for (let n = 0; n < count; n++) stage.dispatched.push({ row: ++run.admitted });
    } else if (stage.pending.length && (stream || upstreamComplete)) {
      stage.dispatched = stage.pending.splice(0, size);
    } else if (!stage.pending.length && upstreamComplete) {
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
