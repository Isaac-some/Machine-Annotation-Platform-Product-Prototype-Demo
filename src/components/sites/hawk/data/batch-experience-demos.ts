import type { LocalWorkspace } from './local-workspace';
import { BATCHES, type BatchRow } from './mock-batches';

const projectPath = '/hawk/project/detail/?id=234';
const batchPath = '/hawk/project/batch/?id=234';
export const BATCH_EXPERIENCE_DATE = '12.4 更新 · 需求演示';
export const DOWNLOAD_BATCH_IDS = [5981, 5982];
export const BATCH_EXPERIENCE_IDS = { throughput: 5791, scan: 5792, recovery: 5793 } as const;

export const BATCH_EXPERIENCE_ENTRIES = [
  { key: 'single-download', title: '单批次快捷下载', description: '展开首批的交付、失败和过滤文件菜单。', path: projectPath + '&example=downloads&panel=single-download' },
  { key: 'batch-download', title: '批量下载', description: '预选两个批次，按行、列或单文件混选，下载一个 ZIP。', path: projectPath + '&example=downloads&panel=batch-download' },
  { key: 'throughput', title: '查看节点吞吐与积压', description: '四节点样例，第 2 个节点有 128 条待处理。', path: batchPath + '&batchId=5791&example=throughput&panel=throughput' },
  { key: 'node-configuration', title: '长链路节点定位与调速', description: '20 个串联节点，从概览跳到第 18 个，联动定位配置行。', path: batchPath + '&batchId=5791&example=throughput&panel=throughput&nodes=20' },
  { key: 'retry-scan', title: '重试扫描与取消', description: '已暂停批次有待重试记录，点击「重试」查看并取消扫描。', path: batchPath + '&batchId=5792&example=retry-scan' },
  { key: 'export-recovery', title: '导出失败后恢复批次操作', description: '点击「结束」，首次导出模拟失败，批次恢复「已完成」。', path: batchPath + '&batchId=5793&example=export-recovery' },
  { key: 'workflow-inputs', title: '创建批次时查看工作流输入字段', description: '打开创建弹窗，已选中有字段声明的示例工作流。', path: projectPath + '&example=workflow-inputs&panel=create' },
] as const;

export const DEMO_WORKFLOW_GRAPHS = {
  '演示 · 图像复核': { nodes: [{ type: 'start', data: { config: { 工作流输入字段: [{ key: 'rowkey' }, { key: 'image_url' }, { key: 'review_rule' }] } } }] },
  '演示 · 文本标注': { nodes: [{ type: 'start', data: { config: { 工作流输入字段: [{ key: 'rowkey' }, { key: 'text' }] } } }] },
};
export const DEMO_DEFAULT_WORKFLOW = '演示 · 图像复核';

export function batchExperienceScenario(example: string | null, id: number) {
  if (example === 'throughput' && id === BATCH_EXPERIENCE_IDS.throughput) return 'throughput';
  if (example === 'retry-scan' && id === BATCH_EXPERIENCE_IDS.scan) return 'scan';
  if (example === 'export-recovery' && id === BATCH_EXPERIENCE_IDS.recovery) return 'recovery';
}

export function seedBatchExperience(workspace: LocalWorkspace, scenario: keyof typeof BATCH_EXPERIENCE_IDS): LocalWorkspace {
  const baseline = BATCHES.find(row => row.id === 5801 && row.projectId === 234);
  if (!baseline) return workspace;
  const id = BATCH_EXPERIENCE_IDS[scenario];
  if (scenario === 'scan' && workspace.batches.some(row => row.id === id && row.retryTask && row.retryTask.phase !== 'done')) return workspace;
  const timestamp = Date.parse('2026-12-04T10:05:00+08:00');
  const base = {
    id, projectId: 234, workflow: baseline.workflow, material: '图片', notice: '飞书消息', inputResource: 'CID://905790',
    createdAt: '2026-12-04 10:00:00', updatedAt: '2026-12-04 10:05:00', cost: '¥ 0.00',
    nodes: baseline.nodes.map(node => ({ seq: node.seq, name: node.name, status: '已完成' as const, cost: '¥ 0.00' })),
  };
  const fixtures: Record<keyof typeof BATCH_EXPERIENCE_IDS, BatchRow> = {
    throughput: { ...base, name: '演示 · 节点吞吐与调速', status: '运行中', total: 34000, success: 31000, failed: 12, filtered: 80, progress: 91 },
    scan: { ...base, name: '演示 · 重试扫描', status: '已暂停', total: 48000, success: 36000, failed: 480, filtered: 240, progress: 77, demoScanStep: 5 },
    recovery: { ...base, name: '演示 · 导出失败恢复', status: '已完成', total: 4, success: 4, failed: 0, filtered: 0, progress: 100,
      demoFinishFailure: true,
      results: Array.from({ length: 4 }, (_, index) => ({
        id: `demo-${id}-${index + 1}`, batchId: id, inputOrder: index + 1, completedAt: timestamp, values: { result: '合成示例' },
      })),
    },
  };
  return { ...workspace, batches: [fixtures[scenario], ...workspace.batches.filter(row => row.id !== id)],
    exportJobs: (workspace.exportJobs ?? []).filter(job => job.batchId !== id) };
}
