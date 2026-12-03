import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import type { BatchRow } from './mock-batches';
import type { ProjectRow } from './mock-projects';
import { CURRENT_USER } from './names';

export const DEMO_ACCOUNTS = [
  { name: CURRENT_USER.name, account: 'liubei', label: '刘备 · 负责人视角' },
  { name: '关羽', account: 'guanyu', label: '关羽 · 同项目成员' },
  { name: '张飞', account: 'zhangfei', label: '张飞 · 其他项目成员' },
] as const;
export type AccountId = typeof DEMO_ACCOUNTS[number]['account'];
export const DEFAULT_ACCOUNT = DEMO_ACCOUNTS[0].account;
export const UNAVAILABLE = '内容已失效或你没有查看权限';

export function canViewProject(account: AccountId, project: ProjectRow | undefined): boolean {
  if (!project) return false;
  // Preserve the original broad-access demo account. The other views mirror project membership.
  const name = DEMO_ACCOUNTS.find(user => user.account === account)?.name;
  return account === DEFAULT_ACCOUNT || project.owner === name || project.researchOwner === name ||
    project.researchOwners?.some(owner => owner === name) === true || project.participants.some(person => person === name);
}

type NoticeTarget =
  | { scope: 'platform' }
  | { scope: 'project'; projectId: number }
  | { scope: 'batch'; projectId: number; batchId: number };
type Notice = NoticeTarget & { id: string; title: string; recipients: AccountId[]; time: string; detail: string };
type VisibleNotice = { notice: Notice; context: string; href?: string };

const NOTICES: Notice[] = [
  { id: 'input-check', scope: 'batch', projectId: 234, batchId: 5799, recipients: ['liubei', 'zhangfei'], time: '10:24', title: '批次无法开始，输入缺少 rowkey 列', detail: '补齐输入文件的 rowkey 列并重新校验。' },
  { id: 'executor-failed', scope: 'batch', projectId: 234, batchId: 5887, recipients: ['liubei'], time: '10:18', title: '执行器批次有 3 条数据处理失败', detail: '查看失败记录，确认格式后再处理失败数据。' },
  { id: 'project-review', scope: 'project', projectId: 234, recipients: ['liubei', 'guanyu'], time: '10:12', title: '项目有批次待复核', detail: '请在项目详情核对批次状态，优先处理输入校验失败的批次。' },
  { id: 'records-preparing', scope: 'batch', projectId: 234, batchId: 5801, recipients: ['liubei'], time: '10:08', title: '批次出现失败，详细记录整理中', detail: '批次仍在运行，稍后查看逐条失败记录。' },
  { id: 'platform-processing', scope: 'platform', recipients: ['liubei', 'guanyu', 'zhangfei'], time: '10:05', title: '部分批次的导出等待时间延长', detail: '已提交的导出仍在排队。请在批次详情查看处理状态，避免重复提交。' },
];

export function visibleNotices(workspace: LocalWorkspace, account: AccountId) {
  return NOTICES.flatMap<VisibleNotice>(notice => {
    if (!notice.recipients.includes(account)) return [];
    if (notice.scope === 'platform') return [{ notice, context: '机器标注平台', href: undefined }];
    const project = workspace.projects.find(row => row.id === notice.projectId);
    if (!project || !canViewProject(account, project)) return [];
    const projectPath = `/hawk/project/detail/${project.id}`;
    if (notice.scope === 'project') return [{ notice, context: project.name, href: projectPath }];
    const batch = workspace.batches.find(row => row.projectId === project.id && row.id === notice.batchId);
    if (!batch) return [];
    if (batch.executorId && !workspace.executors.some(row => row.id === batch.executorId &&
      row.projectId === project.id && row.runtime?.batchIds.includes(batch.id))) return [];
    const href = batch.executorId
      ? `/hawk/pipeline/executor/?id=${encodeURIComponent(batch.executorId)}&batchId=${batch.id}&panel=issue`
      : `${projectPath}/batch/${batch.id}?panel=issue`;
    return [{ notice, context: `${project.name} / ${batch.name}`, href }];
  }).sort((left, right) => right.notice.time.localeCompare(left.notice.time));
}

const executorId = 'notification-demo';
const workflow = 'flow.notification-demo@1';
const exampleFlows: LocalExecutor['flows'] = ['数据整理', '格式复核'].map((name, index) => ({
  id: `notification-demo-${index}`, name, description: null, status: 'published', outputs: [], version: 1,
}));
const exampleBatches: BatchRow[] = exampleFlows.map((flow, index) => ({
  id: 5886 + index, executorId, projectId: 234, name: `草船借箭 · ${flow.name}`,
  workflow, status: index === 0 ? '已完成' : '部分失败', total: 12,
  success: index === 0 ? 12 : 9, failed: index === 0 ? 0 : 3, filtered: 0,
  progress: 100, cost: '¥ 0.00', createdAt: '2026-12-03 10:03:00', updatedAt: '2026-12-03 10:18:00',
  material: '其他', notice: '飞书消息', inputResource: 'CID://notification-demo',
  nodes: [{ seq: 1, name: flow.name, status: '已完成', cost: '¥ 0.00' }],
  failureDetails: index === 0 ? [] : [1, 2, 3].map(row => ({
    nodeSeq: 1, rowkey: `demo-format-${row}`, errorCode: 'INVALID_FORMAT', message: '输入格式与格式复核节点的要求不符。',
  })),
}));

export function withMessageExamples(workspace: LocalWorkspace): LocalWorkspace {
  if (!workspace.projects.some(project => project.id === 234) ||
      workspace.executors.some(executor => executor.id === executorId) ||
      workspace.batches.some(batch => exampleBatches.some(example => example.id === batch.id))) return workspace;
  const executor: LocalExecutor = {
    id: executorId, name: '草船借箭 · 异常通知示例', description: '合成数据', projectId: 234,
    source: 'selection', flowIds: exampleFlows.map(flow => flow.id), flows: exampleFlows,
    runtime: { batchIds: exampleBatches.map(batch => batch.id), currentIndex: 0, state: 'paused', phase: 'processing', started: true },
  };
  const projects = workspace.projects.map(project => project.id === 234 && project.owner === CURRENT_USER.name &&
    project.participants.length === 0 ? { ...project, participants: ['关羽'] } : project);
  return { ...workspace, projects, executors: [...workspace.executors, executor], batches: [...workspace.batches, ...exampleBatches] };
}
