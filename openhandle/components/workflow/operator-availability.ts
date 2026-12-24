import { demoStorage } from '../../../src/lib/demo-storage';
import { useMemo, useSyncExternalStore } from 'react';
import { DEMO_ACCOUNT_KEY } from '../../../src/lib/prototype-account';
import { blockedOnlineNodes, DEMO_FLOW, OPERATOR_MAP_KEY, readCurrentOperatorMap, readOperatorMap, resolveLocalWorkflowReference, staticPublicationGraph, listedLocalFlows, WORKSPACE_KEY } from '../../../src/lib/operator-publication';
import type { FlowDefinition } from '@/app/lib/workflow';
import { flowSource } from './capability-catalog';
import { canUseCapability, type Capability } from './capability-search';

const snapshot = () => demoStorage.getItem(OPERATOR_MAP_KEY) ?? '{}';
const subscribe = (listener: () => void) => {
  const onStorage = (event: StorageEvent) => { if (event.key === DEMO_ACCOUNT_KEY || event.key === OPERATOR_MAP_KEY || event.key === WORKSPACE_KEY || event.key === null) listener(); };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
};
export function useOperatorMap() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '{}');
  const account = useSyncExternalStore(subscribe, () => demoStorage.getItem(DEMO_ACCOUNT_KEY), () => null);
  return useMemo(() => ({ ...readOperatorMap(raw), account }), [raw, account]);
}
export function resolveWorkflowReference(id: string, version?: string) {
  const reference = flowSource.find(flow => flow.id === id && (!version || flow.version === version));
  return reference ? staticPublicationGraph(reference.nodes) : resolveLocalWorkflowReference(id, version);
}
export function capabilityIsOnline(candidate: Capability, map = readCurrentOperatorMap()) {
  // The old embedded preview is a frozen reference, never a separately listed version.
  // Its published copy becomes selectable through listedLocalFlows after explicit listing.
  if (!canUseCapability(candidate) || candidate.id === DEMO_FLOW) return false;
  if (candidate.flow) {
    if (map.flowAvailability?.[candidate.id.replace(/^local-flow\./, '')] === false) return false;
    if (candidate.id.startsWith('local-flow.') && !listedLocalFlows().some(flow => candidate.id === 'local-flow.' + flow.id && candidate.flow?.version === 'V' + (flow.version ?? 1))) return false;
    const graph = resolveWorkflowReference(candidate.id, candidate.flow.version);
    return Boolean(graph && !blockedOnlineNodes(graph, map, resolveWorkflowReference).length);
  }
  return !blockedOnlineNodes({ nodes: [{ id: candidate.id, data: { operatorId: candidate.operatorId ?? candidate.id } }] }, map, resolveWorkflowReference).length;
}


type FrozenFlowGraph = {
  nodes: { id: string; parentId?: string; position: { x: number; y: number }; data: { operatorId: string; config?: Record<string, string | number | boolean>; flowId?: string } }[];
  edges?: { source: string; target: string }[];
};

export function localFlowDefinition(id: string, version: string): FlowDefinition | undefined {
  if (!id.startsWith('local-flow.')) return;
  const graph = resolveLocalWorkflowReference(id, version) as FrozenFlowGraph | undefined;
  if (!graph) return;
  const flow = listedLocalFlows().find(item => id === 'local-flow.' + item.id);
  const nodes = graph.nodes.filter(node => !node.parentId && node.data?.operatorId !== 'control.start' && node.data?.operatorId !== 'control.result');
  const ids = new Set(nodes.map(node => node.id));
  return { id, version, name: flow?.catalogue?.name ?? flow?.name ?? id, description: flow?.catalogue?.description ?? flow?.description ?? '', domains: flow?.catalogue?.domain ? [flow.catalogue.domain] : [],
    nodes: nodes.map(node => ({ key: node.id, operatorId: node.data.operatorId, position: node.position, config: node.data.config })),
    edges: graph.edges?.filter(edge => ids.has(edge.source) && ids.has(edge.target)) ?? [],
  };
}

export function useListedLocalCandidates(): Capability[] {
  const raw = useSyncExternalStore(subscribe, () => demoStorage.getItem(WORKSPACE_KEY), () => null);
  return useMemo(() => listedLocalFlows(raw).flatMap(flow => {
    const definition = localFlowDefinition('local-flow.' + flow.id, 'V' + (flow.version ?? 1));
    return definition ? [{ id: definition.id, name: definition.name, description: definition.description,
      domains: definition.domains, flow: definition, kind: 'flow' as const, source: 'custom' as const }] : [];
  }), [raw]);
}
