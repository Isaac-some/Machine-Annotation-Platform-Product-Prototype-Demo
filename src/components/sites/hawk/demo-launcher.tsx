'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Button, Drawer, Alert, Modal, Space, Typography } from 'antd';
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
import { MAAS_PROJECT_PATH } from './data/maas-cost-demo';
import { MAAS_STREAM_COST_PATH } from './data/maas-stream-cost-demo';

export function DemoLauncher() {
  const [open, setOpen] = useState(false), [error, setError] = useState('');
  const [groupOpen, setGroupOpen] = useState(false), [groupStep, setGroupStep] = useState(0);
  const query = useSearchParams(), router = useRouter(), pending = useRef('');
  const scene = query.get('demo'), workspace = useWorkspace();
  const account = useDemoAccount();
  const executor = workspace.executors.find(e => e.id === (query.get('executorId') ?? query.get('id')) &&
    (e.projectId === undefined || canViewProject(account, workspace.projects.find(project => project.id === e.projectId))));
  const pathname = usePathname().replace(/\/$/, '');
  const atWorkbench = pathname.endsWith('/hawk/pipeline/executor') || pathname.includes('/hawk/workflow/detail/');
  const isEditor = pathname.endsWith('/hawk/pipeline/editor');
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('hawk:open-demos', show);
    return () => window.removeEventListener('hawk:open-demos', show);
  }, []);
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
    {!open && !atWorkbench && <Button type="primary" shape={isEditor ? "circle" : "round"} size="large" aria-label="打开演示抽屉" title="演示与验收" icon={<PlayCircleOutlined />} style={{ position: 'fixed', left: isEditor ? 10 : 20, bottom: isEditor ? 35 : 20, height: 44, zIndex: 990, boxShadow: '0 4px 16px #1677ff44' }} onClick={() => setOpen(true)}>{!isEditor && "12.8 需求演示"}</Button>}
    <Drawer title="演示与验收" placement="left" width={420} open={open} onClose={() => setOpen(false)}>
      <Button block style={{ marginBottom: 8 }} href={publicAsset(MAAS_PROJECT_PATH)}>MAAS 成本接入</Button>
      <Button block style={{ marginBottom: 20 }} href={publicAsset(MAAS_STREAM_COST_PATH)}>MAAS 流式费用查询</Button>
      <h3 style={{ marginTop:0 }}>执行器三期</h3>
      <div style={{ display:'grid', gap:10 }}>
        {[
          ['输入资源与流式运行', '/hawk/pipeline/executor/?example=phase3&id=phase3-input&panel=configuration'],
          ['分支目标与批次进度', '/hawk/pipeline/executor/?example=phase3&id=phase3-branch'],
          ['手动编排 · 文件后缀分流', '/hawk/pipeline/editor/?draft=phase3-files'],
          ['手动编排 · 数字分流', '/hawk/pipeline/editor/?draft=phase3-relay'],
          ['按数量分配 · 未处理', '/hawk/pipeline/executor/?example=phase3&id=phase3-quota&panel=unprocessed'],
          ['均分 · 批次进度', '/hawk/pipeline/executor/?example=phase3&id=phase3-round-robin'],
        ].map(([name, url]) => <Button block key={url} onClick={() => { setOpen(false); router.push(url); }}>{name}</Button>)}
      </div>
      <h3 style={{ marginTop: 26 }}>Diagnoser · 三种独立场景</h3>
      <div style={{ display: 'grid', gap: 10 }}>
        <Button block onClick={() => { setOpen(false); router.push('/hawk/project/batch/?id=234&batchId=5887&panel=failure'); }}>A · 明确执行报错 · 网页单次诊断</Button>
        <Button block onClick={() => { setOpen(false); router.push('/hawk/project/batch/?id=234&batchId=5887&panel=alarm'); }}>B · 失败率触达阈值 · 飞书告警卡片</Button>
        <Button block onClick={() => { setOpen(false); setGroupStep(0); setGroupOpen(true); }}>C · 人工发现异常 · 飞书话题提问</Button>
      </div>
      <h3 style={{ marginTop: 26 }}>12.8 更新 · 需求演示</h3>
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
    <Modal title="AIGC 工具反馈群 · 话题演示" open={groupOpen} onCancel={() => setGroupOpen(false)} width={560} footer={null}>
      <Typography.Text type="secondary">人工发现最后几条迟迟未完成，系统未产生明确报错或告警。以下为合成群聊示例。</Typography.Text>
      <div style={{display:'grid',gap:12,margin:'16px 0'}}>
        {groupStep >= 1 && <div style={{background:'#eff6ff',padding:12,borderRadius:8}}><strong>项目经理　@Diagnoser</strong><p>最后几条怎么一直没动？</p><div style={{background:'#fff',border:'1px solid #d9e4f5',padding:10,borderRadius:6}}><strong>批次进度截图（示意）</strong><p style={{margin:'6px 0'}}>14:20　完成 437 条　剩余 3 条</p><p style={{margin:0}}>14:30　完成 437 条　剩余 3 条</p></div></div>}
        {groupStep >= 1 && <div style={{background:'#f4f5f6',padding:12,borderRadius:8}}><strong>Diagnoser</strong><p style={{marginBottom:0}}>截图只能确认这两个时点没有新增完成。请发一下批次号或详情链接，我才能核对这 3 条的执行记录。</p></div>}
        {groupStep >= 2 && <><div style={{background:'#eff6ff',padding:12,borderRadius:8}}><strong>项目经理　@Diagnoser</strong><p style={{marginBottom:0}}>批次 5765，第 2 次执行。</p></div><div style={{background:'#f4f5f6',padding:12,borderRadius:8}}><strong>Diagnoser</strong><p style={{marginBottom:0}}>模拟查询显示，两条在转码，一条在等待资源。两条文件分别为 103 GB、106 GB，大小本身不能证明处理慢；请核对实际处理耗时和本任务获得的 GPU。公共池有排队也不能证明这条任务在排队。</p></div></>}
        {groupStep >= 3 && <><div style={{background:'#eff6ff',padding:12,borderRadius:8}}><strong>项目经理　@Diagnoser</strong><p style={{marginBottom:0}}>现在还需要研发吗？</p></div><div style={{background:'#f4f5f6',padding:12,borderRadius:8}}><strong>Diagnoser</strong><p style={{marginBottom:0}}>若任务仍持续处理并有进度，可继续观察。若已超出正常耗时、等待记录异常，平台研发核对调度与实际 GPU 分配；若资源已正常但算子异常，交付研发核对算子执行。以对应节点恢复产出作为验证。</p></div></>}
      </div>
      <Space wrap>
        {groupStep < 1 && <Button type="primary" onClick={() => setGroupStep(1)}>发送示意截图并 @Diagnoser</Button>}
        {groupStep === 1 && <Button type="primary" onClick={() => setGroupStep(2)}>补充批次号并 @Diagnoser</Button>}
        {groupStep === 2 && <Button type="primary" onClick={() => setGroupStep(3)}>继续 @ 询问是否需要研发</Button>}
        <Button onClick={() => { setGroupStep(0); setGroupOpen(false); }}>关闭演示</Button>
      </Space>
    </Modal>
  </>;
}
