import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import { initializeExecutor, type PublishedGraph } from './executor-runtime';
import { newStreamRun } from './executor-streaming';
import { parseBeijing } from './delivery';
import { MAAS_PROJECT_ID } from './maas-cost-demo';

export const MAAS_STREAM_EXECUTOR_ID = 'maas-stream-cost';
export const MAAS_STREAM_COST_PATH = `/hawk/pipeline/executor/?id=${MAAS_STREAM_EXECUTOR_ID}&example=${MAAS_STREAM_EXECUTOR_ID}`;

const START = parseBeijing('2026-12-29T09:00');
const LATEST_REQUEST = parseBeijing('2026-12-29T11:42:30');
const BILLED_BEFORE = parseBeijing('2026-12-29T11:36');
const REQUESTS_PER_SECOND = 60;
const FEE_MICROS_PER_SECOND = 4_252_000;

export type MaasStreamQuery = { from: number; to: number };

export const DEFAULT_MAAS_STREAM_QUERY: MaasStreamQuery = {
  from: parseBeijing('2026-12-29T11:00'),
  to: parseBeijing('2026-12-29T12:00'),
};

// The fixture represents requests for a single batch at one-second boundaries.
// Pending rows are counted but their fees never enter the total.
export function maasStreamCostResult(query: MaasStreamQuery) {
  if (!Number.isFinite(query.from) || !Number.isFinite(query.to) || query.to <= query.from) {
    throw new Error('结束时间必须晚于开始时间');
  }
  const latestRequest = LATEST_REQUEST;
  const end = Math.min(query.to, latestRequest + 1_000);
  const start = Math.ceil(Math.max(query.from, START) / 1_000);
  const seconds = Math.max(0, Math.ceil(end / 1_000) - start);
  const billedSeconds = Math.max(0, Math.ceil(Math.min(end, BILLED_BEFORE) / 1_000) - start);
  return {
    requests: seconds * REQUESTS_PER_SECOND,
    billed: billedSeconds * REQUESTS_PER_SECOND,
    amountMicros: billedSeconds * FEE_MICROS_PER_SECOND,
    query, latestRequest, coverage: query.from > latestRequest ? 'none' as const
    : query.to > latestRequest + 1_000 ? 'partial' as const : 'covered' as const };
}

export function withMaasStreamCostExample(workspace: LocalWorkspace): LocalWorkspace {
  if (workspace.executors.some(item => item.id === MAAS_STREAM_EXECUTOR_ID)) return workspace;
  const flow: LocalExecutor['flows'][number] = {
    id: 'maas-stream-ebook', name: '电子书正文提取', outputs: ['rowkey', '正文'],
    status: 'published', description: '电子书流式处理演示', version: 1,
  };
  const executor: LocalExecutor = {
    id: MAAS_STREAM_EXECUTOR_ID, projectId: MAAS_PROJECT_ID, name: '电子书解析 · 流式运行',
    description: '按时间范围查询 MAAS 实际费用', source: 'selection', flows: [flow], flowIds: [flow.id],
    resourceType: 'other', input: 'CID://demo-ebook-stream', inputCount: 10_000,
    runMode: 'stream', streamPolicy: { maxRetries: 0 },
  };
  const nodes = ['读取电子书', 'MAAS 正文提取', '整理提取结果'].map((label, i) => ({
    id: String(i), data: { operatorId: `demo.maas-ebook-${i}`, label },
  }));
  const graph: PublishedGraph = { nodes, edges: [{ source: '0', target: '1' }, { source: '1', target: '2' }] };
  const next = initializeExecutor({ ...workspace, executors: [...workspace.executors, executor] },
    executor.id, { 'annotation-demo.published.maas-stream-ebook.v1': graph });
  const entry = next.executors.find(item => item.id === executor.id)!;
  const batch = next.batches.find(item => item.executorId === executor.id)!;
  const inputs = executor.inputCount!;
  const activeMs = LATEST_REQUEST - START;
  const stream = newStreamRun(1);
  stream.admitted = inputs;
  stream.settledInputs = inputs;
  stream.activeRunMs = activeMs;
  stream.stageActiveMs = [activeMs];
  stream.costCents = 8_620;
  stream.stages[0] = { processed: inputs, failed: 0, outputs: inputs, costCents: stream.costCents };
  stream.source = { lastActivityAt: Date.now(), closed: false, waiting: true, initialInputCount: inputs, totalKnown: true };
  entry.stream = stream;
  entry.runtime = { batchIds: [batch.id], currentIndex: 0, state: 'running', phase: 'processing', started: true };
  Object.assign(batch, {
    status: '运行中', workflow: flow.name, material: '电子书', success: inputs, progress: 100,
    cost: '¥ 86.20',
    costResources: [
      { name: 'NAS 下载 / 下载量', usage: '6.20 TB', price: '0.000006 µ¥/byte', cost: '¥ 37.20' },
      { name: 'Redis', usage: '2.45 GB', price: '0.02 µ¥/byte', cost: '¥ 49.00' },
    ],
    nodes: batch.nodes.map(node => ({ ...node, status: '处理中' })),
  } satisfies Partial<typeof batch>);
  return next;
}
