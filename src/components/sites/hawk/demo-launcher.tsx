'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Button, Drawer, Alert } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';
import { publicAsset, useRouter } from '@/lib/demo-navigation';
import { OPERATOR_DEMO_ENTRIES } from './data/operator-policy-demos';
import { DEMO_ENTRIES } from './demo-catalog';
import { BATCH_EXPERIENCE_DATE, BATCH_EXPERIENCE_ENTRIES } from './data/batch-experience-demos';
import { DEMO_SCENARIOS, prepareDemoScenarioAsync, beginDemoScenario } from './data/executor-demo-scenarios';
import { withPhase2Examples } from './data/phase2-examples';
import { readWorkspace, useWorkspace, writeWorkspace, WORKSPACE_RESUME_EVENT } from './data/local-workspace';
import { ExecutorSourceControls } from './pipeline/executor-source-controls';
import { canViewProject } from './data/message-center';
import { useDemoAccount } from './message-center';

export function DemoLauncher() {
  const [open, setOpen] = useState(false), [error, setError] = useState('');
  const query = useSearchParams(), router = useRouter(), pending = useRef('');
  const scene = query.get('demo'), workspace = useWorkspace();
  const account = useDemoAccount();
  const executor = workspace.executors.find(e => e.id === (query.get('executorId') ?? query.get('id')) &&
    (e.projectId === undefined || canViewProject(account, workspace.projects.find(project => project.id === e.projectId))));
  const atWorkbench = usePathname().replace(/\/$/, '').endsWith('/hawk/pipeline/executor');
  useEffect(() => {
    if (!scene || pending.current === scene) return;
    const scenario = DEMO_SCENARIOS.find(s => s.id === scene);
    if (!scenario) return;
    pending.current = scene;
    let cancelled = false;
    void (async () => {
      try {
        const prepared = await prepareDemoScenarioAsync(withPhase2Examples(readWorkspace()), 'phase2-reservoir', scenario.id);
        if (cancelled) return;
        if (!await writeWorkspace(prepared)) throw new Error('演示数据保存失败，请重试');
        if (cancelled) return;
        const url = new URL(window.location.href);
        if (url.searchParams.get('demo') !== scene) return;
        url.searchParams.delete('demo');
        window.history.replaceState(null, '', url.href);
        setError('');
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : '演示准备失败'); }
      finally { if (pending.current === scene) pending.current = ''; }
    })();
    return () => { cancelled = true; pending.current = ''; };
  }, [scene]);
  return <>
    {error && <Alert type="error" message={error} closable onClose={() => setError('')} />}
    {!atWorkbench && executor?.stream?.demoPlayback?.awaitingStart && <Alert type="info" showIcon message="演示已准备，等待手动开始" style={{ position: 'fixed', bottom: 88, left: 20, zIndex: 1100 }} action={<Button type="primary" onClick={async () => {
      try { if (!await writeWorkspace(beginDemoScenario(readWorkspace(), executor.id))) throw new Error('演示保存失败，请重试'); window.dispatchEvent(new Event(WORKSPACE_RESUME_EVENT)); }
      catch (e) { setError(e instanceof Error ? e.message : '演示启动失败'); }
    }}>开始演示</Button>} />}
    {!open && <Button type="primary" shape="round" size="large" aria-label="打开演示抽屉" title="12.8 需求演示" icon={<PlayCircleOutlined />} style={{ position: 'fixed', left: 20, bottom: 20, height: 44, zIndex: 1100, boxShadow: '0 4px 16px #1677ff44' }} onClick={() => setOpen(true)}>12.8 需求演示</Button>}
    <Drawer title="演示与验收" placement="left" width={420} open={open} onClose={() => setOpen(false)}>
      <h3 style={{ marginTop: 0 }}>12.8 更新 · 需求演示</h3>
      <div style={{ display: 'grid', gap: 12 }}>{OPERATOR_DEMO_ENTRIES.map(entry => <div key={entry.path}>
        <Button block href={publicAsset(entry.path)}>{entry.title}</Button>
        <p style={{ color: '#64748b', margin: '5px 0 0', fontSize: 12 }}>{entry.description}</p>
      </div>)}</div>
      <h3 style={{ marginTop: 26 }}>{BATCH_EXPERIENCE_DATE}</h3>
      <div style={{ display: 'grid', gap: 12 }}>{BATCH_EXPERIENCE_ENTRIES.map(entry => <div key={entry.key}>
        <Button block href={publicAsset(entry.path)}>{entry.title}</Button>
        <p style={{ color: '#64748b', margin: '5px 0 0', fontSize: 12 }}>{entry.description}</p>
      </div>)}</div>
      <h3 style={{ marginTop: 26 }}>以往演示</h3>
      <p>执行器场景准备数据后，从「开始演示」启动。</p>
      <div style={{ display: 'grid', gap: 12 }}>{DEMO_ENTRIES.map(e => <div key={e.key}><Button block onClick={() => { setOpen(false); router.push(e.path); }}>{e.title}</Button><p style={{ color: '#64748b', margin: '5px 0 0', fontSize: 12 }}>{e.description}</p></div>)}</div>
      {executor?.stream && <><hr /><ExecutorSourceControls executor={executor} /></>}
    </Drawer>
  </>;
}
