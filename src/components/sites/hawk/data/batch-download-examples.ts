import type { LocalWorkspace } from './local-workspace';
import { BATCHES, type BatchRow } from './mock-batches';
import type { ExportJob } from './delivery';

export function withBatchDownloadExamples(workspace: LocalWorkspace): LocalWorkspace {
  const baseline = BATCHES.find(row => row.id === 5801 && row.projectId === 234);
  if (!baseline || workspace.batches.some(row => row.id === 5981 || row.id === 5982)) return workspace;

  const base = {
    projectId: 234, workflow: baseline.workflow, status: '已结束', total: 4, success: 2, failed: 1,
    filtered: 1, progress: 100, cost: '¥ 0.00', material: '图片', notice: '不通知', inputResource: '',
    createdAt: '2026-12-04 10:00:00', updatedAt: '2026-12-04 10:05:00',
    nodes: baseline.nodes.map(node => ({ ...node, status: '已完成' as const })),
  } satisfies Omit<BatchRow, 'id' | 'name'>;
  const batches: BatchRow[] = [
    { ...base, id: 5981, name: '演示 · 首批图像复核', deliveryResource: 'CID://905981',
      demoArtifactFiles: {
        failed: { name: '首批图像复核-失败记录.csv', text: '\uFEFFrowkey,error\r\ndemo-5981-3,示例失败\r\n' },
        filtered: { name: '首批图像复核-被过滤记录.csv', text: '\uFEFFrowkey,reason\r\ndemo-5981-4,示例过滤条件\r\n' },
      },
    },
    { ...base, id: 5982, name: '演示 · 第二批图像复核', deliveryResource: 'CID://905982', success: 3, failed: 0,
      demoArtifactFiles: {
        filtered: { name: '第二批图像复核-被过滤记录.csv', text: '\uFEFFrowkey,reason\r\ndemo-5982-4,示例过滤条件\r\n' },
      },
    },
  ];
  let exportId = Math.max(0, ...(workspace.exportJobs ?? []).map(item => Number(item.id.replace('export-', '')) || 0));
  const timestamp = Date.parse('2026-12-04T10:05:00+08:00');
  const jobs: ExportJob[] = batches.map(batch => ({
    id: `export-${++exportId}`, requestId: `demo-batch-download-${batch.id}`, batchId: batch.id,
    batchName: batch.name, step: 1, intermediate: false, trigger: 'manual', range: { kind: 'all' },
    sorted: true, snapshotAt: timestamp, actor: '原型演示', status: 'succeeded', phase: 'done', progress: 100,
    resource: `local-demo://exports/download-${batch.id}.csv`,
    attempts: [{ startedAt: timestamp, finishedAt: timestamp }],
    members: Array.from({ length: batch.success }, (_, index) => ({
      id: `demo-${batch.id}-${index + 1}`, batchId: batch.id, inputOrder: index + 1,
      completedAt: timestamp, values: { result: '合成示例' },
    })),
  }));
  return { ...workspace, batches: [...batches, ...workspace.batches], exportJobs: [...(workspace.exportJobs ?? []), ...jobs] };
}
