import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import type { PipelineDraft } from './mock-pipelines';

export type FieldDefinition = { name: string; type: string; required?: boolean };
export type WorkflowLink = { from: string; to: string };
export type ExecutorTemplate = Pick<LocalExecutor, 'id' | 'name' | 'projectId' | 'flows' | 'links' | 'fieldMappings'> & {
  description?: string;
  source?: 'recommended' | 'saved';
};
export const MAX_BRANCHES = 5;

export function workflowLinks(executor: Pick<LocalExecutor, 'flows' | 'links'>): WorkflowLink[] {
  return executor.links ?? executor.flows.slice(1).map((flow, index) => ({ from: executor.flows[index].id, to: flow.id }));
}

export function topologyIssue(flows: PipelineDraft[], links: WorkflowLink[]): string | undefined {
  const ids = new Set(flows.map(flow => flow.id));
  if (!ids.size || ids.size !== flows.length || flows.some(flow => flow.status !== 'published')) return '请选择不同的已发布工作流';
  const parents = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const { from, to } of links) {
    if (!ids.has(from) || !ids.has(to)) return '连线引用了未选中的工作流';
    if (parents.has(to)) return '一个工作流只能连接一个直接上游。多路汇总由缓冲带承接';
    parents.set(to, from);
    counts.set(from, (counts.get(from) ?? 0) + 1);
    if (counts.get(from)! > MAX_BRANCHES) return '每个分叉点最多 5 条分支';
  }
  for (const id of ids) {
    const seen = new Set<string>([id]);
    let cursor = parents.get(id);
    while (cursor !== undefined) {
      if (seen.has(cursor)) return '连线不能形成循环';
      seen.add(cursor);
      cursor = parents.get(cursor);
    }
  }
  if (parents.size !== ids.size - 1) return '请将所有工作流连到同一条执行链路';
}

export function workflowTopology(executor: Pick<LocalExecutor, 'flows' | 'links'>) {
  const indices = new Map(executor.flows.map((flow, index) => [flow.id, index]));
  const parents: (number | undefined)[] = executor.flows.map(() => undefined);
  const children: number[][] = executor.flows.map(() => []);
  for (const { from, to } of workflowLinks(executor)) {
    const parent = indices.get(from), child = indices.get(to);
    if (parent === undefined || child === undefined) continue;
    parents[child] = parent;
    children[parent].push(child);
  }
  return { parents, children, root: parents.indexOf(undefined), terminals: children.flatMap((items, i) => items.length ? [] : [i]) };
}

export function workflowDescription(executor: Pick<LocalExecutor, 'flows' | 'links'>) {
  const { root, children } = workflowTopology(executor);
  if (root < 0) return '';
  const describe = (index: number): string => {
    const next = children[index].map(describe);
    return executor.flows[index].name + (next.length > 1 ? ` →（${next.join(' ∥ ')}）` : next.length ? ` → ${next[0]}` : '');
  };
  return describe(root);
}

export function terminalTotalIsComparable(executor: LocalExecutor): boolean {
  const { terminals } = workflowTopology(executor);
  if (terminals.length < 2) return true;
  const comparable = (index: number) => {
    const flow = executor.flows[index];
    return flow.product ? JSON.stringify([flow.product.kind, flow.product.unit]) : undefined;
  };
  const first = comparable(terminals[0]);
  return Boolean(first && terminals.every(index => comparable(index) === first));
}

export function totalProducts(executor: LocalExecutor, counts: number[]) {
  if (!terminalTotalIsComparable(executor)) return 0;
  return workflowTopology(executor).terminals.reduce((sum, i) => sum + (counts[i] ?? 0), 0);
}

export function mappingOptions(source: PipelineDraft, target: FieldDefinition) {
  return (source.outputDefinitions ?? source.outputs.map(name => ({ name, type: 'unknown' })))
    .filter(output => output.type.toLowerCase() === target.type.toLowerCase() && !['unknown', 'any'].includes(output.type.toLowerCase()));
}

export function mappingIssue(executor: LocalExecutor, allowMissing = false) {
  for (const { from, to } of workflowLinks(executor)) {
    const source = executor.flows.find(flow => flow.id === from)!;
    const target = executor.flows.find(flow => flow.id === to)!;
    const mapped = executor.fieldMappings?.[to] ?? {};
    const invalid = Object.keys(mapped).find(name => !target.inputs?.some(field => field.name === name && mappingOptions(source, field).some(output => output.name === mapped[name])));
    if (invalid) return `「${target.name}」的「${invalid}」映射不兼容`;
    const missing = target.inputs?.find(field => field.required && !mapped[field.name]);
    if (missing && !allowMissing) return `请给「${target.name}」的必填输入「${missing.name}」选择来源`;
  }
}

export function mappedValues(executor: LocalExecutor, index: number, values: Record<string, string | number>) {
  return Object.fromEntries(Object.entries(executor.fieldMappings?.[executor.flows[index].id] ?? {}).flatMap(([target, source]) =>
    Object.hasOwn(values, source) ? [[target, values[source]]] : []));

}

export function selectPrototypeChild(children: number[], sourceRow: number) {
  // Fixture-only routing. A production executor consumes the actual admission result.
  return children.length ? children[(sourceRow - 1) % children.length] : undefined;
}

export function saveExecutorTemplate(workspace: LocalWorkspace, executor: LocalExecutor) {
  if (executor.projectId === undefined) throw new Error('请先在项目中创建执行器');
  const links = workflowLinks(executor);
  const issue = topologyIssue(executor.flows, links) ?? mappingIssue(executor, true);
  if (issue) throw new Error(issue);
  const template: ExecutorTemplate = structuredClone({ id: executor.id, name: executor.name, description: executor.description, projectId: executor.projectId, flows: executor.flows, links, fieldMappings: executor.fieldMappings, source: 'saved' as const });
  return { ...workspace, executorTemplates: [...(workspace.executorTemplates ?? []).filter(item => item.id !== template.id), template] };
}

export function removeExecutorTemplate(workspace: LocalWorkspace, executorId: string) {
  return { ...workspace, executorTemplates: (workspace.executorTemplates ?? []).filter(template => template.id !== executorId) };
}

export function isExecutorTemplateSaved(workspace: LocalWorkspace, executorId: string) {
  return (workspace.executorTemplates ?? []).some(template => template.id === executorId);
}

export function recommendedExecutorTemplates(flows: PipelineDraft[]): ExecutorTemplate[] {
  const published = flows.filter(flow => flow.status === 'published');
  if (!published.length) return [];
  const selected = published.slice(0, Math.min(2, published.length));
  return [{
    id: 'recommended-basic-chain',
    name: '基础串行处理',
    description: '按顺序运行已发布工作流，适合先完成一条稳定的处理链路。',
    flows: selected,
    links: workflowLinks({ flows: selected }),
    fieldMappings: undefined,
    source: 'recommended',
  }];
}

export function outputTargetIssue(executor: LocalExecutor) {
  const targets = workflowTopology(executor).terminals.map(i => executor.branchTargets?.[executor.flows[i].id]);
  if (executor.totalTarget && !terminalTotalIsComparable(executor)) return '合计目标要求各终点声明相同的成品类型和计数单位';
  if (executor.totalTarget && targets.every(Boolean) && targets.reduce<number>((sum, target) => sum + (target ?? 0), 0) < executor.totalTarget) return '分支目标之和低于总目标，按分支停跑可能无法达到总量';
}
