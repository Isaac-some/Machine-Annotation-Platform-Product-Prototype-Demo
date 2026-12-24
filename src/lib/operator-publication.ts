import { demoStorage } from './demo-storage';
import { DEMO_ACCOUNT_KEY } from './prototype-account';
export const WORKSPACE_KEY = 'annotation-demo.local-workspace.v2';
export const OPERATOR_MAP_KEY = 'hawk.stage-map.v1';
export const OPERATOR_MAP_EVENT = 'hawk-stage-map-change';
export const PREVIEW_OPERATOR = 'demo.field.normalize';
export const DEMO_FLOW = 'flow.operator-publication-preview';
export const DEMO_WORKFLOW = 'demo-1208-published';
export const DEMO_DRAFT = 'demo-1208-draft';
const storageTransferIds = new Set(['storage.copy_between', 'demo.object_storage.transfer']);
export const OFFLINE_CATALOGUE_OPERATOR = 'sample.sidecar_preview';

// In the local access example, only the creator owns the call grant.
// Looking a capability up or listing it never changes this grant.
export function operatorCallRestriction(code: string, account = demoStorage.getItem(DEMO_ACCOUNT_KEY) ?? 'liubei') {
  return code === PREVIEW_OPERATOR && account !== 'liubei' ? '当前账号没有文本字段规范化的调用权限' : undefined;
}

export function operatorComposeRestriction(code: string) {
  const denied = operatorCallRestriction(code);
  if (denied) return denied;
  return storageTransferIds.has(code) ? '高风险算子，不能添加到工作流' : undefined;
}

type OperatorOverride = { online?: boolean; name?: string; description?: string; category?: string; tags?: string[] };
type MapData<T extends OperatorOverride = OperatorOverride> = { operatorByCode?: Record<string, T>; flowAvailability?: Record<string, boolean> };
export function readOperatorMap<T extends OperatorOverride = OperatorOverride>(raw: string | null): MapData<T> {
  try { return JSON.parse(raw ?? '{}') ?? {}; } catch { return {}; }
}
export function operatorIsOnline(code: string, map: MapData) {
  return map.operatorByCode?.[code]?.online ?? (code !== PREVIEW_OPERATOR && code !== OFFLINE_CATALOGUE_OPERATOR);
}
export function readCurrentOperatorMap() {
  return readOperatorMap(demoStorage.getItem(OPERATOR_MAP_KEY));
}

type GraphNode = { id: string; data?: { operatorId?: string; op?: string; label?: string; flowId?: string; flowVersion?: string } };
export type PublicationGraph = { nodes: GraphNode[] };
export type ResolveFlow = (id: string, version?: string) => PublicationGraph | undefined;
export function blockedOnlineNodes(graph: PublicationGraph, map: MapData, resolveFlow: ResolveFlow) {
  function codes(nodes: GraphNode[], seen: Set<string>): string[] {
    return nodes.flatMap(({ data }) => {
      if (!data) return [];
      if (!data.flowId) {
        const code = data.operatorId || data.op;
        if (!code) return [];
        const restriction = operatorComposeRestriction(code);
        return restriction ? [`${code}（${restriction}）`] : !operatorIsOnline(code, map) ? [code] : [];
      }
      const identity = JSON.stringify([data.flowId, data.flowVersion]);
      if (seen.has(identity)) return [data.flowId];
      const flow = resolveFlow(data.flowId, data.flowVersion);
      return flow ? codes(flow.nodes, new Set([...seen, identity])) : [data.flowId];
    });
  }
  return graph.nodes.flatMap(node => {
    const blocked = [...new Set(codes([node], new Set()))];
    return blocked.length ? [{ nodeId: node.id, message: `以下算子或工作流不可用于新编排：${blocked.join('、')}` }] : [];
  });
}

export function staticPublicationGraph(nodes: ReadonlyArray<{ key: string; operatorId: string }>): PublicationGraph {
  return { nodes: nodes.map(node => ({ id: node.key, data: { operatorId: node.operatorId } })) };
}

export function readWorkflowGraph<T extends PublicationGraph>(key: string): T | undefined {
  try {
    const graph = JSON.parse(demoStorage.getItem(key) ?? 'null');
    return Array.isArray(graph?.nodes) ? graph : undefined;
  } catch { return undefined; }
}


type ListedFlow = {
  id: string; name: string; description: string | null; status: string; version?: number;
  catalogueOnline?: boolean; internalGroup?: boolean; graphKey?: string;
  catalogue?: { name: string; description: string; domain: string };
};

export function listedLocalFlows(raw = demoStorage.getItem(WORKSPACE_KEY)) {
  try {
    const workspace = JSON.parse(raw ?? 'null') as { groups?: { drafts: ListedFlow[] }[] } | null;
    return (workspace?.groups ?? []).flatMap(group => group.drafts ?? []).filter(flow =>
      flow.status === 'published' && flow.catalogueOnline === true && !flow.internalGroup && flow.graphKey,
    );
  } catch { return []; }
}

export function resolveLocalWorkflowReference(id: string, version?: string) {
  // Resolve the frozen version independently of its current catalogue visibility.
  if (!id.startsWith('local-flow.') || !/^V[1-9]\d*$/.test(version ?? '')) return;
  return readWorkflowGraph(`annotation-demo.published.${id.slice('local-flow.'.length)}.v${version!.slice(1)}`);
}
