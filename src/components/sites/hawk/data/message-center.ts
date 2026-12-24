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

type NoticeLink = { label: string; href: string };
type NoticeTarget =
  | { scope: 'platform'; links?: NoticeLink[] }
  | { scope: 'project'; projectId: number }
  | { scope: 'batch'; projectId: number; batchId: number; panel?: 'issue' | 'throughput' | 'branch-config' };
type Notice = NoticeTarget & { id: string; title: string; recipients: AccountId[]; at: number; detail: string; exportId?: string; status?: string };
export type StoredNotice = Notice & { context: string; batchCreatedAt?: string; executorId?: string };
type VisibleNotice = { notice: StoredNotice; links: NoticeLink[]; unavailable?: string };

const exampleTime = (time: string, day = '03') => Date.parse(`2026-12-${day}T${time}:00+08:00`);
export const noticeDetailPath = (id: string) => '/hawk/notice/?id=' + encodeURIComponent(id);
const platformRecipients = DEMO_ACCOUNTS.map(user => user.account);
const EXAMPLE_NOTICES: Notice[] = [
  {
    id: 'platform-release-demo', scope: 'platform', recipients: platformRecipients, at: exampleTime('16:00', '08'),
    title: '算子地图更新（演示）', detail: '算子部署后可按 ID 查找。补齐名称、简介、类别和领域后，可在地图里上线。',
    links: [{ label: '查看演示', href: '/hawk/stage-map/?operatorDemo=map' }],
  },
  {
    id: 'platform-maintenance-demo', scope: 'platform', recipients: platformRecipients, at: exampleTime('15:00', '04'),
    title: '文件互传服务维护（演示）', detail: '演示维护时段为 12 月 5 日 20:00–20:30（北京时间）。请避开该时段安排文件互传。',
  },
  {
    id: 'project-slow-batches', scope: 'project', projectId: 234, recipients: ['liubei', 'guanyu'], at: exampleTime('10:12'),
    title: '项目有批次运行耗时待核查', detail: '近期有批次运行时间超过同类任务。请到项目详情查看相关批次的运行状态和节点进度。',
  },
  {
    id: 'platform-transfer-incident', scope: 'platform', recipients: platformRecipients, at: exampleTime('10:05'),
    title: '文件互传服务暂不可用', detail: '文件互传入口暂时无法打开。请等服务恢复后再使用该入口提交文件。',
  },
  {
    id: 'demo-auto-finish', scope: 'batch', projectId: 229, batchId: 5733, recipients: ['liubei'], at: exampleTime('18:10', '02'),
    title: '批次已自动结束（演示）', detail: '批次已按自动结束设置完成，可查看批次结果。',
  },
  {
    id: 'demo-import-finish', scope: 'batch', projectId: 232, batchId: 5776, recipients: ['liubei'], at: exampleTime('16:20', '02'),
    title: '资源入库完成（演示）', detail: '资源已入库，可通过关联批次回看结果。',
  },
  {
    id: 'demo-manual-finish', scope: 'batch', projectId: 233, batchId: 5788, recipients: ['liubei'], at: exampleTime('10:45', '02'),
    title: '运行完成，待结束（演示）', detail: '批次处理已完成。请到批次详情核对结果，再执行结束。',
  },
  {
    id: 'demo-finish-reminder', scope: 'batch', projectId: 233, batchId: 5788, recipients: ['liubei'], at: exampleTime('11:00'),
    title: '批次完成超过 24 小时，待结束（演示）', detail: '这个批次仍未结束。请到批次详情核对结果并处理。',
  },
  {
    id: 'demo-paused-reminder', scope: 'batch', projectId: 234, batchId: 5886, recipients: ['liubei'], at: exampleTime('09:35'),
    title: '批次暂停超过 24 小时，待处理（演示）', detail: '请到执行器查看暂停原因和当前可用的操作。',
  },
  {
    id: 'demo-batch-aborted', scope: 'batch', projectId: 234, batchId: 5799, panel: 'issue', recipients: ['liubei'], at: exampleTime('09:05', '02'),
    title: '批次异常终止（演示）', detail: '输入资源缺少必需表头，批次无法继续。请到失败详情检查输入字段。',
  },
];

const exportStatus = (job: ExportJob) => job.status === 'succeeded' ? '已恢复' : job.status === 'generating' ? '重试中' : '待处理';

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
        ...target, panel: 'issue', id: `alarm-${batch.id}-${level}`, recipients: [owner], at,
        title: `批次失败率达到 ${level}% 告警档`,
        detail: `${level === 20 ? '飞书普通告警' : '飞书加急告警'}。查看批次详情，确认失败节点和原因，再决定是否需要暂停或重试。`,
      }];
    });
    const failedExports = (jobsByBatch.get(batch.id) ?? []).flatMap(job => {
      if (job.executorId !== undefined && job.executorId !== batch.executorId) return [];
      const failure = job.attempts.find(attempt => attempt.error && attempt.finishedAt !== undefined);
      const at = failure?.finishedAt ?? (job.status === 'failed' ? job.snapshotAt : undefined);
      if (at === undefined) return [];
      return [{
        ...target, id: `export-failed-${job.requestId}`, exportId: job.id, at,
        recipients: DEMO_ACCOUNTS.filter(user => user.account === owner || job.actor === `${user.name}（${user.account}）`).map(user => user.account),
        title: '批次导出失败',
        detail: failure?.error || job.error || '交付文件未生成，已处理结果保留。请查看导出记录中的原因，再重试导出。',
        status: exportStatus(job),
      } satisfies Notice];
    });
    const executor = workspace.executors.find(item => item.id === batch.executorId);
    const index = executor?.runtime?.batchIds.indexOf(batch.id);
    const branchNotices = (executor?.branchRun?.events ?? []).filter(event => event.stage === index).map(event => ({
      ...target, id: `executor-${batch.id}-${event.id}`, recipients: [owner ?? DEFAULT_ACCOUNT], at: event.at,
      panel: event.panel, title: event.title, detail: event.detail,
    } satisfies Notice));
    return [...alarms, ...failedExports, ...branchNotices];
  });
}

export function withNoticeHistory(workspace: LocalWorkspace, previous?: LocalWorkspace): LocalWorkspace {
  const history = new Map<string, StoredNotice>();
  for (const notice of previous?.noticeHistory ?? []) history.set(notice.id, notice);
  for (const notice of workspace.noticeHistory ?? []) if (!history.has(notice.id)) history.set(notice.id, notice);

  const projects = new Map(workspace.projects.map(project => [project.id, project]));
  const batches = new Map(workspace.batches.map(batch => [batch.id, batch]));
  for (const notice of [...EXAMPLE_NOTICES, ...batchNotices(workspace)]) {
    if (history.has(notice.id)) continue;
    if (notice.scope === 'platform') {
      history.set(notice.id, { ...notice, context: '机器标注平台' });
      continue;
    }
    const project = projects.get(notice.projectId);
    const batch = notice.scope === 'batch' ? batches.get(notice.batchId) : undefined;
    if (!project || (notice.scope === 'batch' && batch?.projectId !== project.id)) continue;
    history.set(notice.id, {
      ...notice, context: batch ? `${project.name} / ${batch.name}` : project.name,
      batchCreatedAt: batch?.createdAt, executorId: batch?.executorId,
    });
  }
  const jobs = new Map((workspace.exportJobs ?? []).map(job => [job.id, job]));
  const noticeHistory = [...history.values()].map(notice => {
    if (notice.scope !== 'batch' || !notice.exportId) return notice;
    const job = jobs.get(notice.exportId);
    if (!job || job.batchId !== notice.batchId || notice.id !== `export-failed-${job.requestId}`) return notice;
    const status = exportStatus(job);
    return notice.status === status ? notice : { ...notice, status };
  });
  return { ...workspace, noticeHistory };

}

export function visibleNotices(workspace: LocalWorkspace, account: AccountId) {
  return (workspace.noticeHistory ?? []).flatMap<VisibleNotice>(notice => {
    if (!notice.recipients.includes(account)) return [];
    if (notice.scope === 'platform') return [{ notice, links: notice.links ?? [] }];
    const project = workspace.projects.find(row => row.id === notice.projectId);
    if (!canViewProject(account, project)) return [];
    const projectPath = `/hawk/project/detail/${notice.projectId}`;
    if (notice.scope === 'project') return [{ notice, links: [{ label: '查看项目', href: projectPath }] }];

    const batch = workspace.batches.find(row => row.projectId === notice.projectId && row.id === notice.batchId &&
      row.createdAt === notice.batchCreatedAt && row.executorId === notice.executorId);
    if (!batch) return [{ notice, links: [], unavailable: '关联批次已删除' }];
    if (batch.executorId && !workspace.executors.some(row => row.id === batch.executorId &&
      row.projectId === notice.projectId && row.runtime?.batchIds.includes(batch.id))) {
      return [{ notice, links: [], unavailable: '关联执行器不可用' }];
    }
    if (notice.exportId && !workspace.exportJobs?.some(job => job.id === notice.exportId && job.batchId === batch.id && notice.id === `export-failed-${job.requestId}`)) {
      return [{ notice, links: [], unavailable: '关联导出记录不可用' }];
    }
    const panel = notice.exportId ? `panel=export-record&exportId=${encodeURIComponent(notice.exportId)}` : notice.panel ? 'panel=' + notice.panel : '';
    const href = batch.executorId
      ? `/hawk/pipeline/executor/?id=${encodeURIComponent(batch.executorId)}&batchId=${batch.id}${panel ? '&' + panel : ''}`
      : `${projectPath}/batch/${batch.id}${panel ? '?' + panel : ''}`;
    return [{ notice, links: [{ label: notice.exportId ? '查看导出记录' : '查看批次', href }] }];
  }).sort((left, right) => right.notice.at - left.notice.at || left.notice.id.localeCompare(right.notice.id));
}

const executorId = 'notification-demo';
const workflow = 'flow.notification-demo@1';
const exampleFlows: LocalExecutor['flows'] = ['数据整理', '格式复核'].map((name, index) => ({
  id: `notification-demo-${index}`, name, description: null, status: 'published', outputs: [], version: 1,
}));
const exampleBatches: BatchRow[] = exampleFlows.map((flow, index) => ({
  id: 5886 + index, executorId, projectId: 234, name: `草船借箭 · ${flow.name}`,
  workflow, status: '已完成', total: 12,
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
    members: Array.from({ length: batch.success }, (_, index) => ({
      id: `demo-delivery-${index + 1}`, batchId: batch.id, inputOrder: index + 1,
      completedAt: exampleTime('10:15'), values: { result: '合成交付示例' },
    })),
    status: 'failed', phase: 'writing', progress: 80, error,
    attempts: [{ startedAt: exampleTime('10:23'), finishedAt: at, error }],
  };
  return { ...workspace, exportJobs: [...(workspace.exportJobs ?? []), job] };
}
