import { demoStorage } from '../../../src/lib/demo-storage';
import { useEffect, useRef, useState } from 'react';
import { extractSegment, nextGraphVersion, workflowFieldContract, type LocalGraph } from './local-publish-model';
import { blockedOnlineNodes, readCurrentOperatorMap, WORKSPACE_KEY } from '../../../src/lib/operator-publication';
import { currentPrototypePublisher, type WorkflowPublication } from '../../../src/lib/prototype-account';
import { resolveWorkflowReference } from './operator-availability';
import type { PublicationPart, RelayPublication } from './relay-publication';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

type Flow = { id: string; name: string; description: string | null; status: 'published' | 'draft'; catalogueOnline?: boolean; internalGroup?: boolean; catalogue?: { name: string; description: string; type: string; domain: string }; outputs: string[]; inputs?: ReturnType<typeof workflowFieldContract>['inputs']; outputDefinitions?: ReturnType<typeof workflowFieldContract>['outputDefinitions']; version?: number; publishedId?: string; graphKey?: string; publication?: WorkflowPublication };
type Group = { project: string; projectId?: number; drafts: Flow[] };
type Workspace = { groups: Group[]; projects: { id: number; name: string }[]; executors: Record<string, unknown>[] };
type Publication = { name: string; parts: { name: string; description: string }[] };
export function LocalPublish({ draftId, title, segments, branchPlan, purpose, onClose, onPublished, onLocateBoundary }: { draftId: string; title: string; purpose?: 'trial'; segments?: PublicationPart[]; branchPlan?: RelayPublication; onClose: () => void; onPublished: (id?: string) => void; onLocateBoundary?: () => void }) {
  const [name, setName] = useState(segments ? `${title}执行器` : title);
  const [parts, setParts] = useState((segments ?? [{ nodeIds: [], labels: [] }]).map((segment, index) => ({ ...segment, name: segments ? (segment.labels[0] || `工作流 ${index + 1}`) : title, description: '' })));
  const [error, setError] = useState('');
  const submitted = useRef(false);
  const embedded = Boolean(segments && window.parent !== window);
  const [requestId] = useState(() => `publish-${draftId}-${Date.now()}`);
  const [initialParts] = useState(parts);
  const publish = (publication?: Publication) => {
    if (submitted.current) return;
    const publishName = publication?.name ?? name;
    const publishParts = publication ? parts.map((part, index) => ({ ...part, ...publication.parts[index] })) : parts;
    if ((segments && !publishName.trim()) || publishParts.some(part => !part.name.trim())) { setError('请补全执行器名称和工作流名称'); return; }
    try {
      const workspace = JSON.parse(demoStorage.getItem(WORKSPACE_KEY) ?? 'null') as Workspace | null;
      if (!workspace?.groups) throw new Error('请从工作流列表打开编辑器后再发布');
      const stamp = Date.now();
      const versionPrefix = `annotation-demo.published.${draftId}.v`;
      const rootVersion = nextGraphVersion(Array.from({ length: demoStorage.length }, (_, index) => demoStorage.key(index)).flatMap(key => key?.startsWith(versionPrefix) ? [Number(key.slice(versionPrefix.length))] : []));
      const flows: Flow[] = publishParts.map((part, index) => ({ id: segments ? `${draftId}-part-${stamp}-${index}` : draftId, name: segments ? part.name.trim() : (publishName.trim() || title || draftId), description: part.description.trim() || null, status: 'published', catalogueOnline: false, internalGroup: Boolean(segments), outputs: [] }));
      const group = workspace.groups.find(item => item.drafts.some(flow => flow.id === draftId));
      if (!group) throw new Error('没有可发布到的项目');
      if (group.drafts.find(flow => flow.id === draftId)?.status === 'published') throw new Error('此工作流已发布，请从列表复制为新工作流');
      const identity = { publisher: currentPrototypePublisher(), at: new Date(stamp).toISOString() };
      const projects = workspace.projects.filter(project => group.projectId === undefined ? project.name === group.project : project.id === group.projectId);
      if (segments && projects.length !== 1) throw new Error('草稿所属项目无法确定，请先在工作流列表选择有效项目');
      const projectId = projects.length === 1 ? projects[0].id : undefined;
      if (projectId !== undefined) group.projectId = projectId;
      flows.forEach(flow => {
        const previous = group.drafts.find(item => item.id === flow.id);
        flow.version = segments ? rootVersion : (previous?.version ?? (previous?.status === 'published' ? 1 : 0)) + 1;
        flow.publishedId = `${flow.id.startsWith('flow.') ? flow.id.replace(/@\d+$/, '') : 'flow.' + flow.id}@${flow.version}`;
        flow.graphKey = `annotation-demo.published.${flow.id}.v${flow.version}`;
        flow.publication = identity;
      });
      group.drafts = [...flows, ...group.drafts.filter(flow => !flows.some(next => next.id === flow.id))];
      const graph = JSON.parse(demoStorage.getItem('annotation-demo.graph.' + draftId) ?? 'null') as LocalGraph | null;
      if (!graph) throw new Error('请先保存草稿再发布');
      const blocked = blockedOnlineNodes(graph, readCurrentOperatorMap(), resolveWorkflowReference);
      if (blocked.length) throw new Error(blocked[0].message);
      const nextGraphs = branchPlan?.map(part => part.subgraph) ?? publishParts.map(part => segments ? extractSegment(graph, part.nodeIds) : graph);
      flows.forEach((flow, index) => {
        const contract = branchPlan?.[index].contract ?? workflowFieldContract(nextGraphs[index]);
        flow.inputs = contract.inputs;
        flow.outputDefinitions = contract.outputDefinitions;
        flow.outputs = contract.outputDefinitions.map(field => field.name);
      });
      const rootSnapshotKey = `${versionPrefix}${rootVersion}`;
      const previous = [...flows.flatMap(flow => ['annotation-demo.graph.' + flow.id, flow.graphKey!].map(key => ({ key, value: demoStorage.getItem(key) }))), ...(segments ? [{ key: rootSnapshotKey, value: demoStorage.getItem(rootSnapshotKey) }] : [])];
      const executorId = segments ? `executor-${stamp}` : undefined;
      const links = branchPlan?.flatMap((part, index) => part.parentIndex === undefined ? [] : [{
        from: flows[part.parentIndex].id, to: flows[index].id, relay: part.relay,
      }]);
      const fieldMappings = branchPlan && Object.fromEntries(branchPlan.map((part, index) => [flows[index].id, part.fieldMappings]));
      if (executorId) workspace.executors.unshift({ id: executorId, links, fieldMappings, projectId, purpose, sourceDraftId: draftId, name: publishName.trim(), description: publishParts.map(part => part.description).filter(Boolean).join('；'), source: 'canvas', flowIds: flows.map(flow => flow.id), flows, updatedAt: new Date().toISOString() });
      try {
        flows.forEach((flow, index) => {
          demoStorage.setItem('annotation-demo.graph.' + flow.id, JSON.stringify(nextGraphs[index]));
          demoStorage.setItem(flow.graphKey!, JSON.stringify(nextGraphs[index]));
        });
        if (segments) demoStorage.setItem(rootSnapshotKey, JSON.stringify({ ...graph, groupFlowIds: flows.map(flow => flow.publishedId), links, fieldMappings }));
        demoStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
      } catch (failure) {
        previous.forEach(item => { if (item.value === null) demoStorage.removeItem(item.key); else demoStorage.setItem(item.key, item.value); });
        throw failure;
      }
      submitted.current = true;
      onPublished(executorId);
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : '本机保存失败';
      setError(message);
      if (embedded) window.parent.postMessage({ type: 'hawk:split-publish-error', requestId, message }, window.location.origin);
    }
  };
  const handlers = useRef({ publish, onClose });
  useEffect(() => { handlers.current = { publish, onClose }; });
  useEffect(() => {
    if (!embedded) return;
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent || event.data?.requestId !== requestId) return;
      if (event.data.type === 'hawk:cancel-split-publish') handlers.current.onClose();
      const publication = event.data.publication as Publication | undefined;
      if (event.data.type === 'hawk:confirm-split-publish' && publication && typeof publication.name === 'string' && Array.isArray(publication.parts) && publication.parts.length === initialParts.length && publication.parts.every(part => typeof part.name === 'string' && typeof part.description === 'string')) handlers.current.publish(publication);
    };
    window.addEventListener('message', receive);
    window.parent.postMessage({ type: 'hawk:request-split-publish', requestId, title, purpose, parts: initialParts.map(part => ({ name: part.name, description: part.description, labels: part.labels, parentIndex: part.parentIndex, relay: part.relay })) }, window.location.origin);
    return () => window.removeEventListener('message', receive);
  }, [embedded, initialParts, requestId, title, purpose]);
  if (embedded) return null;
  return <div className="p2-local-publish">
    {segments && <div className="p2-callout warning"><strong>单工作流发布已阻断</strong><p>{branchPlan ? "分支将分别运行，条件与去向由画布确定。" : "拆分算子会产生多条后续输入，执行顺序由画布确定。"}共 {parts.length} 条工作流。</p><Button variant="outline" size="sm" onClick={onLocateBoundary}>定位阻断节点</Button></div>}
    {segments && <label>执行器名称<Input aria-label="执行器名称" value={name} onChange={event => setName(event.target.value)} /></label>}
    {segments && parts.map((part, index) => <section key={index}><h3>{index + 1}. 工作流</h3><p>{part.labels.join(' → ')}</p><label>工作流名称<Input aria-label={`第${index + 1}段名称`} value={part.name} onChange={event => setParts(parts.map((item, row) => row === index ? { ...item, name: event.target.value } : item))} /></label><label>简介（选填）<Textarea aria-label={`第${index + 1}段简介`} rows={2} value={part.description} onChange={event => setParts(parts.map((item, row) => row === index ? { ...item, description: event.target.value } : item))} /></label></section>)}
    {error && <p className="p2-error" role="alert">{error}</p>}
    <footer><Button variant="outline" onClick={onClose}>返回编排</Button><Button onClick={() => publish()}>{segments ? '发布工作流并创建执行器' : '确认发布'}</Button></footer>
  </div>;
}
