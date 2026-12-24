"use client";
import { demoStorage } from '../../../../lib/demo-storage';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from "next/navigation";
import { publicAsset, useRouter } from "@/lib/demo-navigation";
import { readWorkspace, writeWorkspace, useWorkspace, WORKSPACE_KEY } from '@/components/sites/hawk/data/local-workspace';
import { ExecutorComposer, type SplitComposer, type SplitPublication } from '@/components/sites/hawk/pipeline/executor-composer';
import { draftProjectId } from '@/components/sites/hawk/data/workspace-projects';
import { syncTrialInstances } from '@/components/sites/hawk/data/trial-instances';

import { DEMO_DRAFT, operatorComposeRestriction, operatorIsOnline, readCurrentOperatorMap } from '@/lib/operator-publication';
import { getOperator } from '../../../../../openhandle/app/lib/workflow';
import { WorkflowCreateDialog } from '@/components/sites/hawk/pipeline/workflow-create-dialog';
import { EXISTING_BATCH_PATH, OPERATOR_ACCESS_PATH, OPERATOR_DEMO_ENTRIES, OPERATOR_DEMO_PROJECT, OPERATOR_SEARCH_DRAFT, prepareOperatorDemo } from '@/components/sites/hawk/data/operator-policy-demos';
import { canViewProject } from '@/components/sites/hawk/data/message-center';
import { useDemoAccount } from '@/components/sites/hawk/message-center';

function EditorInner() {
  const router = useRouter();
  const params = useSearchParams();
  const draft = params.get('draft') ?? 'p-101';
  const relayDemo = draft === 'phase3-relay' ? '分支配置演示' : draft === 'phase3-files' ? '文件类型分流' : undefined;
  const seedCode = params.get('from') === 'operator-map' ? params.get('operator') : null;
  const fromMap = Boolean(seedCode && /^new-[\da-f-]{36}$/.test(draft));
  const seed = fromMap && seedCode ? getOperator(seedCode) : undefined;
  const mapId = params.get('mapId');
  const mapPath = mapId ? '/hawk/stage-map/?id=' + encodeURIComponent(mapId) : '/hawk/stage-map/';
  const accessDemo = params.get('from') === 'operator-access';
  const pipelinePath = accessDemo ? OPERATOR_ACCESS_PATH : fromMap ? mapPath : params.get('from') === 'operator-copy' ? '/hawk/pipeline/?operatorDemo=copy' : '/hawk/pipeline/';
  const iframe = useRef<HTMLIFrameElement>(null);
  const [split, setSplit] = useState<Omit<SplitComposer, 'onPublish'> | null>(null);
  const [assignProject, setAssignProject] = useState(false);
  const workspace = useWorkspace();
  const account = useDemoAccount();
  const requested = params.get('operatorDemo');
  const demo = (draft === DEMO_DRAFT && requested === 'offline') ||
    (draft === OPERATOR_SEARCH_DRAFT && requested === 'search') ? requested : undefined;
  const allowed = canViewProject(account, workspace.projects.find(project => project.id === OPERATOR_DEMO_PROJECT));
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [prepared, setPrepared] = useState<string>();
  const [prepError, setPrepError] = useState('');
  useEffect(() => {
    if (!demo || !allowed) return;
    let active = true;
    void prepareOperatorDemo(demo).then(() => { if (active) setPrepared(demo); })
      .catch(error => { if (active) setPrepError(error.message); });
    return () => { active = false; };
  }, [allowed, demo]);
  // Keep the iframe mounted until the project assignment has been persisted.
  const flow = assignProject ? undefined : workspace.groups.flatMap(group => group.drafts).find(item => item.id === draft);
  const projectId = assignProject ? undefined : draftProjectId(workspace, draft);
  const project = workspace.projects.find(project => project.id === projectId);
  const query = new URLSearchParams({ prototype: 'phase2', profile: 'trial', draft, title: flow?.name ?? relayDemo ?? (seed ? seed.name + '工作流' : '新建工作流'), project: project?.name ?? '', projectId: projectId === undefined ? '' : String(projectId) });
  if (fromMap && !flow && seed) query.set('seedOperator', seed.id);
  if (demo === 'search') query.set('operatorSearch', '1');
  if (params.get('trial')) query.set('trial', params.get('trial')!);
  const source = (process.env.NEXT_PUBLIC_BASE_PATH || '') + '/sites/hawk/openhandle/index.html?' + query;
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== iframe.current?.contentWindow) return;
      if (event.data?.type === 'hawk:request-split-publish' && typeof event.data.requestId === 'string' && typeof event.data.title === 'string' && Array.isArray(event.data.parts) && event.data.parts.length > 0 && event.data.parts.length <= 100 && event.data.parts.every((part: { name?: unknown; description?: unknown; labels?: unknown }) => typeof part?.name === 'string' && typeof part.description === 'string' && Array.isArray(part.labels) && part.labels.every(label => typeof label === 'string'))) {
        const current = readWorkspace();
        const projectId = draftProjectId(current, draft);
        setSplit({ requestId: event.data.requestId, title: event.data.title, parts: event.data.parts, purpose: event.data.purpose === 'trial' ? 'trial' : undefined, projectName: current.projects.find(project => project.id === projectId)?.name });
      }
      if (event.data?.type === 'hawk:trial-history') {
        const current = readWorkspace();
        const owner = draftProjectId(current, draft);
        const title = current.groups.flatMap(group => group.drafts).find(flow => flow.id === draft)?.name;
        if (owner !== undefined && title) {
          const next = syncTrialInstances(current, draft, owner, title, event.data.runs);
          if (next !== current) writeWorkspace(next);
        }
      }
      if (event.data?.type === 'hawk:split-publish-error') setSplit(current => current && current.requestId === event.data.requestId ? { ...current, error: String(event.data.message) } : current);
      if (event.data?.type === 'hawk:back') {
        router.push(pipelinePath);
      }
      if (event.data?.type === 'hawk:assign-project' && fromMap && !readWorkspace().groups.some(group => group.drafts.some(item => item.id === draft))) {
        setAssignProject(true);
      }
      if (event.data?.type === 'hawk:published') {
        router.push(typeof event.data.executorId === 'string' ? '/hawk/pipeline/executor?id=' + encodeURIComponent(event.data.executorId) : pipelinePath);
      }
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      const current = readWorkspace();
      if (current.trialRuns?.some(run => run.draftId === draft && run.phase === 'running')) writeWorkspace({ ...current, trialRuns: current.trialRuns.map(run => run.draftId === draft && run.phase === 'running' ? { ...run, phase: 'failed' } : run) });
    };
  }, [draft, fromMap, pipelinePath, router]);
  useEffect(() => {
    let active = true;
    const current = readWorkspace();
    const demoProject = current.projects.find(item => item.id === 234);
    if (relayDemo && !canViewProject(account, demoProject)) return;
    const register = relayDemo && demoProject && !current.groups.some(group => group.drafts.some(item => item.id === draft));
    const initialized = register ? writeWorkspace({
      ...current, groups: [...current.groups, {
        projectId: demoProject.id, project: demoProject.name, drafts: [
          { id:draft, name:relayDemo, description:'分支中继演示', status:'draft', outputs:[] },
        ],
      }],
    }) : demoStorage.getItem(WORKSPACE_KEY) === null ? writeWorkspace(current) : Promise.resolve(true);
    void initialized.then(saved => {
      if (!active) return;
      if (saved) setWorkspaceReady(true);
      else setPrepError('工作流存储初始化失败，请刷新重试');
    });
    return () => { active = false; };
  }, [account, draft, relayDemo]);
  const reply = (publication?: SplitPublication) => {
    if (!split) return;
    iframe.current?.contentWindow?.postMessage({ type: publication ? 'hawk:confirm-split-publish' : 'hawk:cancel-split-publish', requestId: split.requestId, publication }, window.location.origin);
    if (!publication) setSplit(null);
  };
  if (demo && (!allowed || prepared !== demo)) return <p style={{ padding: 24 }}>{!allowed ? '该演示项目不可用' : prepError || '正在准备演示数据…'}</p>;
  if (relayDemo && !canViewProject(account, workspace.projects.find(item => item.id === 234))) return <p style={{ padding: 24 }}>该演示项目不可用</p>;
  if (!workspaceReady) return <p style={{ padding: 24 }}>{prepError || '正在载入工作流…'}</p>;
  if (seedCode && !flow && (!fromMap || seed?.kind !== 'handler' || operatorComposeRestriction(seedCode) || !operatorIsOnline(seedCode, readCurrentOperatorMap()))) {
    return <div style={{ padding: 24 }}>
      <p>{operatorComposeRestriction(seedCode) ?? '该算子当前不可用于新工作流。'}</p>
      <a href={publicAsset(mapPath)}>返回算子地图</a>
    </div>;
  }
  if (flow?.status === 'published') return <div style={{ padding: 24 }}>
    <h2>{flow.name} · 已发布</h2>
    <p>发布版本 {flow.version ?? 1}。新需求请从工作流列表复制为新工作流。</p>
    <a href={publicAsset('/hawk/pipeline/')}>返回工作流列表</a>
  </div>;
  return <div style={{ position: 'fixed', inset: 0, background: '#fff', zIndex: 100 }}>{source && <iframe ref={iframe} src={source} title="工作流手动编排" style={{ border: 'none', width: '100%', height: '100%' }} />}{demo && <nav aria-label="上线策略演示导航" style={{ position: 'fixed', right: 26, bottom: 5, zIndex: 101, display: 'flex', gap: 14, padding: '6px 12px', background: '#eff6ff', borderRadius: 6 }}>
    {accessDemo ? <button onClick={() => router.push(OPERATOR_ACCESS_PATH)}>返回算子地图</button> : <a href={publicAsset(OPERATOR_DEMO_ENTRIES[0].path)}>算子地图</a>}<a href={publicAsset(EXISTING_BATCH_PATH)}>用原工作流新建批次</a>
  </nav>}<ExecutorComposer open={Boolean(split)} flows={[]} onCreated={() => {}} onCancel={() => reply()} split={split ? { ...split, onPublish: publication => reply(publication) } : undefined} />
    {fromMap && <WorkflowCreateDialog open={assignProject} existingDraft={{ id: draft, title: query.get('title')! }}
      onClose={() => setAssignProject(false)} onCreated={() => setAssignProject(false)} />}
  </div>;
}

export default function EditorPage() { return <Suspense><EditorInner /></Suspense>; }
