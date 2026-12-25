import { demoStorage } from '../../../../lib/demo-storage';
import { DEMO_DRAFT, DEMO_FLOW, DEMO_WORKFLOW, OPERATOR_MAP_EVENT, OPERATOR_MAP_KEY, PREVIEW_OPERATOR, readOperatorMap } from '@/lib/operator-publication';
import { readWorkspace, writeWorkspace } from './local-workspace';
import type { PipelineDraft } from './mock-pipelines';

export const OPERATOR_DEMO_PROJECT = 234;
export const OPERATOR_COPY_SOURCE = 'demo-1208-copy-source';
export const OPERATOR_ACCESS_PATH = '/hawk/stage-map/?operatorDemo=access';
export const OPERATOR_DEMO_ENTRIES = [
  { title: '算子地图：先查资料，再上线', description: '预选缺少上线资料的算子，看看何时可以在编排中使用。', path: '/hawk/stage-map/?operatorDemo=map' },
  { title: '下线算子：新编排受限，旧流程可用', description: '打开有直接引用和 Flow 引用的草稿，点「发布」查看原因。', path: `/hawk/pipeline/editor/?draft=${DEMO_DRAFT}&operatorDemo=offline` },
  { title: '复制工作流与发布留痕', description: '找到「图片尺寸统一」，复制、发布并核对两条发布记录。', path: '/hawk/pipeline/?operatorDemo=copy' },
] as const;
export const EXISTING_BATCH_PATH = '/hawk/project/detail/?id=234&operatorDemo=existing-batch';
export const OPERATOR_SEARCH_DRAFT = 'demo-1208-search';
export const OPERATOR_EDITOR_PATH = `/hawk/pipeline/editor/?draft=${OPERATOR_SEARCH_DRAFT}&operatorDemo=search`;

function graph(operatorId: string, flow = false) {
  const code = operatorId === PREVIEW_OPERATOR ? 'text' : 'tos_path';
  const node = (id: string, x: number, data: object) => ({
    id, type: 'phase2', position: { x, y: 160 },
    data: { config: {}, mappings: {}, validationCount: 0, ...data },
  });
  const start = node('start', 60, { operatorId: 'control.start', kind: 'control', label: '开始',
    config: { 工作流输入字段: JSON.stringify([{ key: code, type: code === 'text' ? 'String' : 'File', required: true, semanticType: code === 'text' ? 'text' : 'media_locator.tos', cardinality: 'one' }]) } });
  const main = node('process', 260, { operatorId, kind: 'handler', label: operatorId === PREVIEW_OPERATOR ? '文本字段规范化' : '图片尺寸统一',
    mappings: { [code]: { sourceType: 'upstream', sourceNodeId: 'start', sourceField: code } } });
  const reference = node('reference', 470, { operatorId: DEMO_FLOW, kind: 'flow', label: '文本规范化 Flow', flowId: DEMO_FLOW, flowVersion: 'V1' });
  const end = node('end', flow ? 685 : 470, { operatorId: 'control.result', kind: 'result', label: '结束' });
  const nodes = [start, main, ...(flow ? [reference] : []), end];
  return { nodes, edges: nodes.slice(1).map((target, idx) => ({ id: `${nodes[idx].id}-${target.id}`, source: nodes[idx].id, target: target.id, type: 'phase2' })), revision: 1 };
}

export async function prepareOperatorDemo(scenario: 'copy' | 'offline' | 'search' | 'existing-batch') {
  const sourceID = scenario === 'copy' ? OPERATOR_COPY_SOURCE : DEMO_WORKFLOW;
  const workspace = readWorkspace();
  const project = workspace.projects.find(item => item.id === OPERATOR_DEMO_PROJECT);
  if (!project) throw new Error('演示项目暂不可用');
  const currentGroup = workspace.groups.find(group => group.projectId === project.id || group.project === project.name);
  const has = (id: string) => currentGroup?.drafts.some(flow => flow.id === id);
  const draft: PipelineDraft = { id: scenario === 'search' ? OPERATOR_SEARCH_DRAFT : DEMO_DRAFT, name: scenario === 'search' ? '算子候选验证' : '文本规范化待发布草稿', status: 'draft', description: null, outputs: [] };
  const published: PipelineDraft = {
    id: sourceID, name: scenario === 'copy' ? '图片尺寸统一' : '文本规范化（已发布）',
    description: '合成示例工作流。', status: 'published', catalogueOnline: false,
    outputs: [scenario === 'copy' ? 'image_resize_tos_path' : 'normalized_text'],
    version: 1, publishedId: `flow.${sourceID}@1`, graphKey: `annotation-demo.published.${sourceID}.v1`,
    publication: { publisher: '关羽', at: '2026-12-08T02:00:00Z' },
  };
  const newFlows = [
    ...(!has(sourceID) ? [published] : []),
    ...((scenario === 'offline' || scenario === 'search') && !has(draft.id) ? [draft] : []),
  ];
  if (scenario === 'offline') {
    const state = readOperatorMap(demoStorage.getItem(OPERATOR_MAP_KEY));
    if (state.operatorByCode?.[PREVIEW_OPERATOR]?.online !== false) {
      demoStorage.setItem(OPERATOR_MAP_KEY, JSON.stringify({ ...state, operatorByCode: { ...state.operatorByCode,
        [PREVIEW_OPERATOR]: { ...state.operatorByCode?.[PREVIEW_OPERATOR], online: false } } }));
      window.dispatchEvent(new Event(OPERATOR_MAP_EVENT));
    }
  }
  if (!newFlows.length) return;
  if (!has(sourceID)) demoStorage.setItem(published.graphKey!, JSON.stringify(graph(scenario === 'copy' ? 'demo.image.resize' : PREVIEW_OPERATOR)));
  if (scenario === 'offline' && newFlows.includes(draft)) demoStorage.setItem(`annotation-demo.graph.${DEMO_DRAFT}`, JSON.stringify(graph(PREVIEW_OPERATOR, true)));
  const groups = currentGroup
    ? workspace.groups.map(group => group === currentGroup ? { ...group, drafts: [...newFlows, ...group.drafts] } : group)
    : [{ project: project.name, projectId: project.id, drafts: newFlows }, ...workspace.groups];
  if (!await writeWorkspace({ ...workspace, groups })) throw new Error('演示数据准备失败，请刷新重试');
}
