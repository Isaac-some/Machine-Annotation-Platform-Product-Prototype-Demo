import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import type { BatchRow } from './mock-batches';
import type { ProjectRow } from './mock-projects';
import { CURRENT_USER } from './names';
import type { ExportJob } from './delivery';
import { evaluateAlarm, newAlarm } from './batch-common';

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
type Notice = NoticeTarget & { id: string; title: string; recipients: AccountId[]; at: number; detail: string; exportId?: string; status?: string };
type VisibleNotice = { notice: Notice; context: string; href?: string };

const exampleTime = (time: string) => Date.parse(`2026-12-03T${time}:00+08:00`);
const EXAMPLE_NOTICES: Notice[] = [
  { id: 'project-slow-batches', scope: 'project', projectId: 234, recipients: ['liubei', 'guanyu'], at: exampleTime('10:12'), title: '项目有批次运行耗时待核查', detail: '近期有批次运行时间超过同类任务。请到项目详情查看相关批次的运行状态和节点进度。' },
  { id: 'platform-transfer-incident', scope: 'platform', recipients: ['liubei', 'guanyu', 'zhangfei'], at: exampleTime('10:05'), title: '文件互传服务暂不可用', detail: '文件互传入口暂时无法打开。请等服务恢复后再使用该入口提交文件。' },
];

function batchNotices(workspace: LocalWorkspace): Notice[] {
  const projects = new Map(workspace.projects.map(project => [project.id, project]));
  const jobsByBatch = Map.groupBy(workspace.exportJobs ?? [], job => job.batchId);
  return workspace.batches.flatMap(batch => {
    const project = projects.get(batch.projectId);
    if (!project) return [];
    const owner = DEMO_ACCOUNTS.find(user => user.name === project.owner)?.account;
    const target = { scope: 'batch', projectId: project.id, batchId: batch.id } as const;
    const alarms = (batch.alarmDemo?.sent ?? []).flatMap(({ level, at }): Notice[] => {
      if (!owner || at < Date.UTC(2000, 0, 1) || ![20, 50, 80].includes(level)) return [];
      return [{
        ...target, id: `alarm-${batch.id}-${level}`, recipients: [owner], at,
        title: `批次失败率达到 ${level}% 告警档`,
        detail: `${level === 20 ? '飞书普通告警' : '飞书加急告警'}。查看批次详情，确认失败节点和原因，再决定是否需要暂停或重试。`,
      }];
    });
    const exports = (jobsByBatch.get(batch.id) ?? []).flatMap(job => {
      // Keep the original failure event and timestamp after retries change the job's current state.
      const failure = job.attempts.find(attempt => attempt.error && attempt.finishedAt !== undefined);
      const at = failure?.finishedAt ?? (job.status === 'failed' ? job.snapshotAt : undefined);
      if (at === undefined) return [];
      return [{
        ...target, id: `export-failed-${job.requestId}`, exportId: job.id, at,
        recipients: DEMO_ACCOUNTS.filter(user => user.account === owner || job.actor === `${user.name}（${user.account}）`).map(user => user.account),
        title: '批次导出失败',
        detail: job.status === 'succeeded' ? '重试已成功。可在导出记录下载交付文件。'
          : job.status === 'generating' ? '正在重试导出，可在导出记录查看进度。'
            : '交付文件未生成，已处理结果保留。请查看导出记录中的原因，再重试导出。',
        status: job.status === 'succeeded' ? '已恢复' : job.status === 'generating' ? '重试中' : '待处理',
      } satisfies Notice];
    });
    return [...alarms, ...exports];
  });
}

export function visibleNotices(workspace: LocalWorkspace, account: AccountId) {
  return [...EXAMPLE_NOTICES, ...batchNotices(workspace)].flatMap<VisibleNotice>(notice => {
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
    const panel = notice.exportId ? `panel=export-record&exportId=${encodeURIComponent(notice.exportId)}` : 'panel=issue';
    const href = batch.executorId
      ? `/hawk/pipeline/executor/?id=${encodeURIComponent(batch.executorId)}&batchId=${batch.id}&${panel}`
      : `${projectPath}/batch/${batch.id}?${panel}`;
    return [{ notice, context: `${project.name} / ${batch.name}`, href }];
  }).sort((left, right) => right.notice.at - left.notice.at);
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

const alarmExampleStart = exampleTime('10:17');
const alarmExampleTimeline = [20, 50, 80].reduce((alarm, level, index) =>
  evaluateAlarm(alarm, level, true, alarmExampleStart + index * 20_000), newAlarm());
const alarmExample = evaluateAlarm(alarmExampleTimeline, 80, true, alarmExampleStart + 60_000);
const previousExampleTimes = [exampleTime('10:08'), exampleTime('10:14'), exampleTime('10:18')];

export function withAsyncNoticeExamples(workspace: LocalWorkspace): LocalWorkspace {
  const alarmBatch = workspace.batches.find(row => row.id === 5801 && row.projectId === 234);
  const alarm = alarmBatch?.alarmDemo;
  const wasThreeAlertExample = alarm?.highestSent === 80 && alarm.pending === 0 && alarm.windowUntil === undefined &&
    alarm.sent.length === 3 && alarm.sent.every(({ level, at }, index) => level === [20, 50, 80][index] && at === previousExampleTimes[index]);
  if (alarmBatch && (!alarm || wasThreeAlertExample)) {
    const batches = workspace.batches.map(row => row === alarmBatch ? { ...row, alarmDemo: alarmExample } : row);
    workspace = { ...workspace, batches };
  }
  const batch = workspace.batches.find(row => row.id === 5887 && row.executorId === executorId);
  if (!batch || workspace.exportJobs?.some(job => job.requestId === 'notification-demo-export')) return workspace;
  const at = exampleTime('10:24');
  const error = '生成交付文件时有输出字段读不到。请核对输出字段和节点产出，再重试导出。';
  const job: ExportJob = {
    id: 'export-notification-demo', requestId: 'notification-demo-export', batchId: batch.id, batchName: batch.name,
    executorId, step: 2, intermediate: false, trigger: 'finish', range: { kind: 'all' },
    sorted: true, snapshotAt: exampleTime('10:23'), actor: '刘备（liubei）',
    members: [{ id: 'demo-delivery-1', batchId: batch.id, inputOrder: 1, completedAt: exampleTime('10:15'), values: { result: '合成交付示例' } }],
    status: 'failed', phase: 'writing', progress: 80, error,
    attempts: [{ startedAt: exampleTime('10:23'), finishedAt: at, error }],
  };
  return { ...workspace, exportJobs: [...(workspace.exportJobs ?? []), job] };
}
