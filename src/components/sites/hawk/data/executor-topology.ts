import type { LocalExecutor, LocalWorkspace } from './local-workspace';
import type { PipelineDraft } from './mock-pipelines';
import { allocationMode, exceedsRelayLayers, isRelayType, relayLayerIssue, type RelayRule } from '../../../../../openhandle/app/lib/route-rules';
import { portLimit, ruleIssue } from '../../../../../openhandle/app/lib/relay-ports';

export type { RelayRule };
export type FieldDefinition = { name: string; type: string; required?: boolean };
export type WorkflowLink = { from: string; to: string; relay?: RelayRule };
export type ExecutorTemplate = Pick<LocalExecutor, 'id' | 'name' | 'projectId' | 'flows' | 'links' | 'fieldMappings'> & {
  description?: string;
  source?: 'recommended' | 'saved';
};
export const MAX_BRANCHES = portLimit;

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
  if (exceedsRelayLayers(links.map(link => ({ source: link.from, target: link.to })),
    new Set([...counts].filter(([, count]) => count > 1).map(([id]) => id)))) return relayLayerIssue;
}

/** A fork can be saved before configuration, but every exit needs a rule before start. */
export function relayIssue(executor: Pick<LocalExecutor, 'flows' | 'links' | 'source'>): string | undefined {
  const flows = new Map(executor.flows.map(flow => [flow.id, flow]));
  const groups = new Map<string, WorkflowLink[]>();
  for (const link of workflowLinks(executor)) {
    if (!flows.has(link.from) || !flows.has(link.to)) return '分支连线引用了不存在的工作流';
    const siblings = groups.get(link.from) ?? [];
    siblings.push(link);
    groups.set(link.from, siblings);
  }
  for (const [from, links] of groups) {
    const rules = links.flatMap(link => link.relay ? [link.relay] : []);
    if (links.length === 1 && !rules.length) continue;
    const source = flows.get(from)!;
    const label = `「${source.name}」`;
    if (rules.length !== links.length) return `请补齐${label}的分支中继条件`;
    const rule = rules[0];
    if (!rule.id?.trim() || !rule.sourceNodeId?.trim() || !rule.sourceLabel?.trim() ||
        (executor.source === 'selection' && !source.internalGroup && rule.sourceNodeId !== from)) {
      return `${label}的分支中继来源已失效，请重新选择上游节点`;
    }
    const field = source.outputDefinitions?.find(item => item.name === rule.field);
    if (!allocationMode(rule.mode) && (!rule.field?.trim() || !source.outputs.includes(rule.field) || (field && !isRelayType(field.type)))) {
      return `${label}的分支中继需读取有效的上游数字或文本字段`;
    }
    if (rules.some(item => item.id !== rule.id || item.sourceNodeId !== rule.sourceNodeId ||
      item.field !== rule.field || item.mode !== rule.mode)) {
      return `${label}的同组分支须使用同一中继、来源字段和判断方式`;
    }
    if (rules.some(item => typeof item.value !== 'string')) return `请填写${label}各分支的判断值`;
    const issue = ruleIssue(rules, field?.type);
    if (issue) return `${label}${issue}`;
  }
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

/** Keep each subtree together on screen. Existing batch IDs and execution indices are unchanged. */
export function workflowDisplayOrder({ root, children }: ReturnType<typeof workflowTopology>) {
  const rows = new Set<number>();
  function visit(index: number) {
    if (!children[index] || rows.has(index)) return;
    rows.add(index);
    children[index].forEach(visit);
  }
  visit(root);
  if (rows.size !== children.length) children.forEach((_, index) => visit(index));
  return [...rows];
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

/** A batch can expose a subset of the published outputs. Never mutate the published snapshot. */
export function withBatchOutputs(executor: LocalExecutor, batches: LocalWorkspace['batches']): LocalExecutor {
  if (!executor.links || !executor.runtime) return executor;
  const fields = new Map(batches.filter(batch => batch.executorId === executor.id).map(batch => [batch.id, batch.outputFields ?? []]));
  const { batchIds } = executor.runtime;
  const flows = executor.flows.map((flow, index) => {
    const enabled = fields.get(batchIds[index]) ?? [];
    return { ...flow, outputs: flow.outputs.filter(name => enabled.includes(name)),
      outputDefinitions: flow.outputDefinitions?.filter(field => enabled.includes(field.name)) };
  });
  return { ...executor, flows };
}

export function incompatibleInput(flows: PipelineDraft[], links: WorkflowLink[]) {
  for (const link of links) {
    const source = flows.find(flow => flow.id === link.from);
    const target = flows.find(flow => flow.id === link.to);
    if (!source || !target) return '连线引用了未选中的工作流';
    const missing = target.inputs?.find(field => field.required && !mappingOptions(source, field).length);
    if (missing) return `「${source.name}」没有可传给「${target.name}」必填输入 ${missing.name} 的 ${missing.type} 字段，请更换上游或发布版本。`;
  }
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
  const flow = executor.flows[index];
  const configured = executor.fieldMappings?.[flow.id] ?? {};
  const entries = new Map((flow.inputs ?? []).map(field => [field.name, field.name]));
  for (const [target, source] of Object.entries(configured)) entries.set(target, source);
  return Object.fromEntries([...entries].flatMap(([target, source]) =>
    Object.hasOwn(values, source) ? [[target, values[source]]] : []));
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
  const definitions = [
    { id: 'recommended-basic-chain', name: '基础串行处理', description: '先统计桃园来客，再归档结义名册。', flowIds: ['p-103', 'p-102'] },
    { id: 'recommended-archive', name: '名册归档', description: '整理并归档结义名册。', flowIds: ['p-102'] },
  ];
  const available = new Map(flows.filter(flow => flow.status === 'published').map(flow => [flow.id, flow]));
  return definitions.flatMap(({ flowIds, ...template }): ExecutorTemplate[] => {
    const published = flowIds.map(id => available.get(id)).filter(flow => flow !== undefined);
    if (published.length !== flowIds.length) return [];
    const links = workflowLinks({ flows: published });
    if (incompatibleInput(published, links)) return [];
    return [{ ...template, flows: published, links, source: 'recommended' }];
  });
}

export function outputTargetIssue(executor: LocalExecutor) {
  const targets = workflowTopology(executor).terminals.map(i => executor.branchTargets?.[executor.flows[i].id]);
  if (executor.totalTarget && !terminalTotalIsComparable(executor)) return '合计目标要求各终点声明相同的成品类型和计数单位';
  if (executor.totalTarget && targets.every(Boolean) && targets.reduce<number>((sum, target) => sum + (target ?? 0), 0) < executor.totalTarget) return '分支目标之和低于总目标，按分支停跑可能无法达到总量';
}
