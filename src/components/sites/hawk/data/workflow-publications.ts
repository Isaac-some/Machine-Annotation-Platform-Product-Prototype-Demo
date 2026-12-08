import { publishedFlows as bundledFlows } from '../../../../../openhandle/app/lib/workflow';
import { blockedOnlineNodes, DEMO_FLOW, PREVIEW_OPERATOR, readCurrentOperatorMap, readWorkflowGraph, resolveLocalWorkflowReference, staticPublicationGraph } from '@/lib/operator-publication';
import type { PipelineDraft } from './mock-pipelines';

export function publishedGraphKey(flow: PipelineDraft) {
  return flow.graphKey ?? `annotation-demo.published.${flow.id}.v${flow.version ?? 1}`;
}

export function resolvePublishedReference(id: string, version?: string) {
  if (id.startsWith('local-flow.')) return resolveLocalWorkflowReference(id, version);
  if (id === DEMO_FLOW && (!version || version === 'V1')) return staticPublicationGraph([{ key: 'normalize', operatorId: PREVIEW_OPERATOR }]);
  if (id === 'flow.video-labeling-demo' && (!version || version === 'V1')) {
    return staticPublicationGraph(['demo.vod.upload.tos', 'demo.ai-platform.gemini'].map(code => ({ key: code, operatorId: code })));
  }
  const bundled = bundledFlows.find(item => item.id === id && (!version || version === item.version));
  if (bundled) return staticPublicationGraph(bundled.nodes);
  if (id === 'custom_video_preview_demo' && (!version || version === 'V1' || version === 'V2')) {
    return staticPublicationGraph(bundledFlows.find(item => item.id === 'flow.video-preview')!.nodes);
  }
}

export function workflowListingIssue(flow: PipelineDraft) {
  const graph = readWorkflowGraph(publishedGraphKey(flow));
  if (!graph) return '此工作流缺少可核对的发布快照，暂不能正式上架';
  return blockedOnlineNodes(graph, readCurrentOperatorMap(), resolvePublishedReference)[0]?.message;
}
