import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import { initializeExecutor, type PublishedGraph } from './executor-runtime';
import { applyBranchAction, tickBranchRun } from './executor-branch-run';

const names = { input: '输入资源与运行方式', branch: '分支目标', pause: '单批次暂停', total: '总目标 500 条', batch: '整批成本收尾', speed: '速度告警', 'no-history': '速度观察 · 无可比历史', unmatched: '未处理记录导出', quota: '按数量分配', 'round-robin': '均分' };
type Scenario = keyof typeof names;

const fields = [{ name: 'tos_path', type: 'string' }];
const sourceFields = [...fields, { name: 'route_code', type: 'Int' }, { name: 'file_name', type: 'String' }];
export const phase3Flows: LocalExecutor['flows'] = [
  { id: 'phase3-a', name: 'A · 视频预处理', outputs: sourceFields.map(field => field.name), outputDefinitions: sourceFields },
  { id: 'phase3-b', name: 'B · 片段处理', outputs: ['tos_path'], inputs: [{ ...fields[0], required: true }], outputDefinitions: fields, product: { kind: '视频', unit: '条' } },
  { id: 'phase3-c', name: 'C · 视频质量复核', outputs: ['tos_path'], inputs: [{ ...fields[0], required: true }], outputDefinitions: fields, product: { kind: '视频', unit: '条' } },
].map(flow => ({ ...flow, status: 'published', description: '演示工作流', version: 1 }));

const fixtureFlows: LocalExecutor['flows'] = [
  ...phase3Flows,
  ...[1, 2, 3, 4].map(i => ({
    ...phase3Flows[2], id: `phase3-extra-${i}`, name: `演示工作流 ${i}`,
  })),
];

export function withPhase3Example(workspace: LocalWorkspace, id: string) {
  const scenario = id.replace(/^phase3-/, '') as Scenario;
  if (!Object.hasOwn(names, scenario) || workspace.executors.some(item => item.id === id)) return workspace;
  const batch = scenario === 'batch' || scenario === 'input' || scenario === 'unmatched' || scenario === 'quota' || scenario === 'round-robin';
  const source = phase3Flows[0];
  const executor: LocalExecutor = {
    id, description: '演示数据', name: `执行器三期 · ${names[scenario]}`, projectId: 234, source: 'selection',
    flows: phase3Flows, flowIds: phase3Flows.map(flow => flow.id),
    links: phase3Flows.slice(1).map((flow, index) => ({
      from: source.id, to: flow.id,
      relay: { id: 'phase3-relay', sourceNodeId: source.id, sourceLabel: source.name, field: scenario === 'quota' || scenario === 'round-robin' ? '' : 'route_code', mode: scenario === 'quota' ? 'quota' : scenario === 'round-robin' ? 'round-robin' : 'equals', value: scenario === 'quota' ? String(2 - index) : String(index) },
    })),
    fieldMappings: scenario === 'unmatched' ? undefined : { 'phase3-b': { tos_path: 'tos_path' }, 'phase3-c': { tos_path: 'tos_path' } },
    input: scenario === 'input' ? undefined : 'CID://demo/phase3/videos', inputCount: scenario === 'total' ? 500 : scenario === 'unmatched' ? 12 : scenario === 'quota' || scenario === 'round-robin' ? 4 : 80, resourceType: 'video',
    runMode: batch ? 'batch' : 'stream', streamPolicy: batch ? undefined : { maxRetries: 0 },
    branchTargets: scenario === 'branch' ? { 'phase3-b': 8 } : scenario === 'total' ? { 'phase3-b': 100 } : undefined,
    totalTarget: scenario === 'total' ? 500 : undefined,
    batchCostLimit: scenario === 'batch' ? 443 : undefined, referenceUnitCost: 23,
    speedHistory: scenario === 'speed' ? { 'phase3-b': [460, 510, 480] } : undefined,
    phase3Demo: scenario,
  };
  const groups = workspace.groups.some(group => group.drafts.some(flow => flow.id === 'phase3-a'))
    ? workspace.groups : [...workspace.groups, { project: '执行器三期 · 演示工作流', projectId: 234, drafts: fixtureFlows }];
  const initialized = initializeExecutor({ ...workspace, groups, executors: [...workspace.executors, executor] }, id, phase3PublishedGraphs());
  if (!['unmatched', 'quota', 'round-robin'].includes(scenario)) return initialized;
  let demo = applyBranchAction(initialized, id, 'start');
  const startedAt = Date.now();
  // Prepare the example using the same scheduler as a manually started batch.
  for (let tick = 0; tick < 30; tick++) {
    const instance = demo.executors.find(item => item.id === id)!;
    if (instance.runtime?.state !== 'running' || instance.runtime.reason) break;
    demo = tickBranchRun(demo, id, 1000, startedAt + tick * 1000);
  }
  return demo;
}

export function phase3PublishedGraphs() {
  const labels = [['视频上传', '格式预处理'], ['视频切片', '片段校验'], ['清晰度检测', '结果输出']];
  return Object.fromEntries(phase3Flows.map((flow, index) => [`annotation-demo.published.${flow.id}.v1`, {
    nodes: labels[index].map((label, order) => ({ id: String(order), data: { operatorId: `demo.phase3-${index}-${order}`, label } })),
    edges: [{ source: '0', target: '1' }],
  } satisfies PublishedGraph]));
}
