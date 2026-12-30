"use client";
import { demoStorage } from '../../../../lib/demo-storage';

import { useEffect, useState } from 'react';
import { useSearchParams } from "next/navigation";
import { dismissLinkedPanel, useRouter } from "@/lib/demo-navigation";
import { Alert, Button, Empty, message, Modal, Space, Table, Tabs, Tag, Typography } from 'antd';
import { ArrowLeftOutlined, BranchesOutlined, PauseOutlined, PlayCircleOutlined, SettingOutlined } from '@ant-design/icons';
import { readWorkspace, useWorkspace, writeWorkspace, WORKSPACE_RESUME_EVENT, type LocalExecutor } from '../data/local-workspace';
import { canExecutorAction, changeExecutorState, executorBatches, initializeExecutor, configureExecutor, type ExecutorAction, type PublishedGraph } from '../data/executor-runtime';
import type { PipelineDraft } from '../data/mock-pipelines';
import type { BatchRow } from '../data/mock-batches';
import { withDeliveryExamples } from '../data/delivery-examples';
import { setExecutorDelivery } from '../data/delivery';
import { BatchDetailPanel } from '../project/batch-detail-page';
import { ExecutorProductionCalculator } from './executor-production-calculator';
import { ExecutorConfiguration, isExecutionFinished, type ExecutorConfigurationSection } from './executor-configuration';
import { executorSettings, batchSuccessRate } from '../data/executor-settings';
import './executor-workbench.css';
import { retryStreamStage, toggleStreamStage, streamLimitBlocks } from '../data/executor-streaming';
import { ExecutorStreamPanel, ExecutorCloneButton } from './executor-stream-panel';
import { branchCostLimit, branchLimitBlocks, terminalOutputCid, toggleBranchStage } from '../data/executor-branch-run';
import { isExecutorTemplateSaved, mappingIssue, relayIssue, withBatchOutputs, removeExecutorTemplate, saveExecutorTemplate, terminalTotalIsComparable, totalProducts, workflowDisplayOrder, workflowLinks, workflowTopology } from '../data/executor-topology';
import { phase3PublishedGraphs, withPhase3Example } from '../data/phase3-examples';
import { ExecutorQueue } from './executor-queue';
import { ExecutorRelay } from './executor-relay';
import { money } from './executor-branch-settings';
import { withPhase2Examples } from '../data/phase2-examples';
import { resumeProductionForecast } from '../data/executor-resume-forecast';
import { pmcReturnUrl } from '../data/pmc-bridge';
import { beginDemoScenario } from '../data/executor-demo-scenarios';
import { canViewProject, UNAVAILABLE } from '../data/message-center';
import { DemoAccountSelect, MessageCenter, useDemoAccount } from '../message-center';
import { MAAS_STREAM_EXECUTOR_ID, withMaasStreamCostExample } from '../data/maas-stream-cost-demo';

const STATES = { ready: '待执行', running: '运行中', paused: '已暂停', waiting: '待人工确认', completed: '已完成', ended: '已结束' } as const;
const BATCH_ACTIONS: Record<string, ExecutorAction> = { 开始: 'start', 暂停: 'pause', 启动: 'resume', 结束: 'finish-batch' };

function formatUnitCost(cents: number | undefined) {
  return cents === undefined ? '—' : `¥ ${(cents / 100).toFixed(4)}`;
}

function formatLimits(value: string, executor: LocalExecutor) {
  const limits = JSON.parse(value) as { totalCost?: number; branchUnitLimits?: Record<string, number> };
  return [
    `合计 ${limits.totalCost === undefined ? '未设置' : money(limits.totalCost)}`,
    ...Object.entries(limits.branchUnitLimits ?? {}).map(([id, amount]) => `${executor.flows.find(flow => flow.id === id)?.name ?? id} ${money(amount)}/条`),
  ].join(' · ');
}

function readPublishedGraphs(flows: PipelineDraft[]): Record<string, PublishedGraph | undefined> {
  const examples = phase3PublishedGraphs();
  return Object.fromEntries(flows.map(flow => {
    const key = flow.graphKey ?? `annotation-demo.published.${flow.id}.v${flow.version ?? 1}`;
    try {
      const saved = JSON.parse(demoStorage.getItem(key) ?? 'null') as PublishedGraph | undefined;
      return [key, saved ?? examples[key]];
    }
    catch { throw new Error('发布版本快照损坏，请检查本机数据'); }
  }));
}

export function ExecutorWorkbench({ initialId }: { initialId?: string } = {}) {
  const router = useRouter();
  const query = useSearchParams();
  const id = query.get('id') ?? initialId ?? '';
  const example = query.get('example');
  const maasStream = id === MAAS_STREAM_EXECUTOR_ID;
  const seedMaasStream = maasStream && example === MAAS_STREAM_EXECUTOR_ID;
  const showExample = seedMaasStream || example === 'delivery' || example === 'phase2' || example === 'phase3';
  useEffect(() => {
    if (!showExample) return;
    const current = readWorkspace();
    const next = seedMaasStream ? withMaasStreamCostExample(current)
      : example === 'phase3' ? withPhase3Example(current, id)
        : example === 'phase2' ? withPhase2Examples(current) : withDeliveryExamples(current);
    if (next !== current) writeWorkspace(next);
  }, [showExample, example, id, seedMaasStream]);
  const workspace = useWorkspace();
  const account = useDemoAccount();
  const found = workspace.executors.find(item => item.id === id);
  const executor = found && (found.projectId == null || canViewProject(account, workspace.projects.find(row => row.id === found.projectId))) ? found : undefined;
  const runtime = executor?.runtime;
  const awaitingDemo = Boolean(executor?.stream?.demoPlayback?.awaitingStart);
  const requestedBatch = query.get('batchId');
  const [viewedBatchId, setViewedBatchId] = useState<number | null>(requestedBatch === null ? null : Number(requestedBatch));
  const [settingsSection, setSettingsSection] = useState<ExecutorConfigurationSection | null>(
    query.get('panel') === 'configuration' ? 'input' : query.get('panel') === 'branch-config' ? 'execution' : null,
  );
  const [branchCostOpen, setBranchCostOpen] = useState(query.get('panel') === 'branch-cost');
  const [relaySource, setRelaySource] = useState<string>();
  const linkedPending = query.get('panel') === 'unprocessed';
  const [limitNoticeOpen, setLimitNoticeOpen] = useState(false);
  const [limitCalculatorOpen, setLimitCalculatorOpen] = useState(false);
  const [trialSummary, setTrialSummary] = useState<string>();
  const [inputPreviewOpen, setInputPreviewOpen] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [msg, holder] = message.useMessage();
  const [modal, modalHolder] = Modal.useModal();
  const exists = Boolean(executor), initialized = Boolean(runtime);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active || !exists || initialized) return;
      try {
        const current = readWorkspace();
        const item = current.executors.find(item => item.id === id);
        if (!item) return;
        const next = initializeExecutor(current, id, readPublishedGraphs(item.flows));
        if (next !== current) writeWorkspace(next);
      } catch (error) { setStorageError(error instanceof Error ? error.message : '本地批次初始化失败'); }
    });
    return () => { active = false; };
  }, [id, exists, initialized]);


  const unavailable = <div className="hawk-executor-empty"><Empty description={UNAVAILABLE}><Button onClick={() => router.push('/hawk/project')}>返回项目列表</Button></Empty></div>;
  if (!executor) return unavailable;
  const batches = executorBatches(workspace, executor);
  if (requestedBatch !== null && !batches.some(batch => batch.id === Number(requestedBatch) &&
    batch.executorId === executor.id && batch.projectId === executor.projectId)) return unavailable;
  const current = batches[runtime?.currentIndex ?? 0];
  const viewed = batches.find(batch => batch.id === viewedBatchId) ?? current;
  const viewedIndex = viewed ? batches.findIndex(batch => batch.id === viewed.id) : 0;
  const back = executor.projectId ? `/hawk/project/detail/${executor.projectId}?tab=${executor.purpose === 'trial' ? 'others' : 'executors'}` : '/hawk/pipeline';
  const branchMode = Boolean(executor.links);
  const branchRun = executor.branchRun;
  const branchStage = branchRun?.stages[viewedIndex];
  const topology = workflowTopology(executor);
  const outputCids = topology.terminals.flatMap(index => branchRun?.stages[index]?.products && batches[index]
    ? [terminalOutputCid(executor.id, batches[index].id)] : []);
  const returnToPmc = (pendingCid?: string) => {
    if (!executor.pmcBridge) return;
    const terminals = topology.terminals.map(index => batches[index]).filter(Boolean);
    window.location.assign(pmcReturnUrl(executor.pmcBridge, {
      executorId: executor.id, batchIds: batches.map(batch => batch.id), status: runtime?.state ?? 'ready',
      completed: terminals.reduce((sum, batch) => sum + batch.success, 0),
      failed: terminals.reduce((sum, batch) => sum + batch.failed, 0),
      outputCids, pendingCid,
    }));
  };
  const reusePending = (cid: string) => {
    if (executor.pmcBridge) returnToPmc(cid);
    else if (executor.projectId !== undefined) router.push(`/hawk/project/detail/${executor.projectId}?tab=executors&pendingCid=${encodeURIComponent(cid)}`);
    else router.push('/hawk/pipeline?createExecutor=1');
  };
  const effective = withBatchOutputs(executor, batches);
  const mappingError = branchMode && !runtime?.started ? mappingIssue(effective, true) : undefined;
  const relayError = branchMode && !runtime?.started ? relayIssue(effective) : undefined;
  const selectBatch = (batchId: number) => setViewedBatchId(batchId);
  const openInput = () => setSettingsSection('input');
  const closeSettings = () => {
    setSettingsSection(null);
    setTrialSummary(undefined);
    dismissLinkedPanel('configuration', 'branch-config');
  };
  const products = totalProducts(executor, executor.flows.map((_, index) => branchRun?.stages[index]?.products ?? 0));
  const saveTemplate = async () => {
    const saved = isExecutorTemplateSaved(readWorkspace(), id);
    if (saved) {
      modal.confirm({ title: '取消此模板？', content: '取消后仍保留当前执行器和已创建副本。', okText: '确认取消', cancelText: '取消', onOk: async () => {
        if (!await writeWorkspace(removeExecutorTemplate(readWorkspace(), id))) msg.error('取消模板失败，请重试');
        else msg.success('已取消模板');
      } });
      return;
    }
    try {
      const latest = readWorkspace();
      if (!await writeWorkspace(saveExecutorTemplate(latest, latest.executors.find(item => item.id === id)!))) throw new Error('模板保存失败');
      msg.success('已保存为模板');
    } catch (error) { msg.error(error instanceof Error ? error.message : '模板保存失败'); }
  };
  const changeBranch = async () => {
    try {
      if (!await writeWorkspace(toggleBranchStage(readWorkspace(), id, viewedIndex))) throw new Error('本地保存失败');
    } catch (error) { msg.error(error instanceof Error ? error.message : '工作流操作失败'); }
  };
  const settings = executorSettings(executor.settings);
  const currentRate = current ? batchSuccessRate(current, settings.filterRule) : null;
  const executeAction = async (action: ExecutorAction) => {
    try {
      const current = readWorkspace();
      const next = awaitingDemo && action === 'resume' ? beginDemoScenario(current, id) : changeExecutorState(current, id, action);
      if (!await writeWorkspace(next)) throw new Error('本地保存失败，操作未生效');
      setStorageError('');
      if (action === 'start' || action === 'resume') { window.dispatchEvent(new Event(WORKSPACE_RESUME_EVENT)); setViewedBatchId(null); }
    } catch (error) { msg.error(error instanceof Error ? error.message : '本地状态保存失败，当前进度已保留'); }
  };
  const runAction = (action: ExecutorAction) => {
    if (branchMode && action === 'resume') {
      if (branchLimitBlocks(executor).length) { setLimitNoticeOpen(true); return; }
      modal.confirm({ title: '继续运行全部可运行分支？', content: '会恢复此前手动暂停的工作流。已达到分支目标的工作流继续停跑。', okText: '继续运行', cancelText: '取消', onOk: () => executeAction(action) });
      return;
    }
    if (branchMode && action === 'end') {
      modal.confirm({ title: '结束执行器？', content: '结束后保留已确认成品并按原批次配置交付。', okText: '确认结束', cancelText: '取消', onOk: () => executeAction(action) });
      return;
    }
    if (action === 'end' && executor.runMode === 'stream') {
      modal.confirm({ title: '结束执行器？', content: '结束后永久停止源头取数及所有批次处理，不能恢复。未完成数据不再收尾；已有结果保留，并按各批次现有配置生成交付文件。', okText: '确认结束', cancelText: '取消', onOk: () => executeAction('end') }); return;
    }
    if (action === 'resume' && executor.runMode === 'stream' && !awaitingDemo) {
      const latest = readWorkspace().executors.find(item => item.id === id);
      if (latest && streamLimitBlocks(latest).length) { setLimitNoticeOpen(true); return; }
      const forecast = resumeProductionForecast(executor), p = executor.streamPolicy;
      modal.confirm({ title: '确认继续运行', className: 'hawk-executor-resume-modal', width: 600, okText: '确认继续', cancelText: '取消', content: <div className="hawk-executor-resume-notice">
        <p className="hawk-executor-resume-status">{executor.stream?.clearedLimits?.length ? `已解除：${executor.stream.clearedLimits.join('、')}` : '当前无运行限制阻断'}</p>
        <dl><dt>成本累计上限</dt><dd className={p?.costLimitCents === undefined ? 'is-unset' : undefined}>{p?.costLimitCents === undefined ? '未设置' : `¥${(p.costLimitCents/100).toFixed(2)}`}</dd><dt>取入累计上限</dt><dd className={p?.inputLimit === undefined ? 'is-unset' : undefined}>{p?.inputLimit === undefined ? '未设置' : `${p.inputLimit} 条`}</dd><dt>累计成品目标</dt><dd className={p?.targetOutputCount === undefined ? 'is-unset' : undefined}>{p?.targetOutputCount === undefined ? '未设置' : `${p.targetOutputCount} 份`}</dd></dl>
        {[p?.costLimitCents, p?.inputLimit, p?.targetOutputCount, p?.targetOutputPercent].every(value => value === undefined) && <div className="hawk-executor-resume-unlimited"><strong>当前未设置运行限制</strong><p>确认继续后，执行器将持续读取并处理所配置输入源中的可用资源；<b>只要输入源持续有资源可处理，就会持续运行。</b></p></div>}
        <Alert type="info" showIcon message={forecast.base === undefined ? '暂无法综合估算新增成品' : forecast.low === undefined || forecast.high === undefined || forecast.low === forecast.high ? `预计新增约 ${forecast.base.toLocaleString()} 份` : `预计新增 ${forecast.low.toLocaleString()}–${forecast.high.toLocaleString()} 份`} description={forecast.reason ?? '按同批已完成生产观测估算，取各项限制支持产量的较小值。以供数充足、资源相近为前提；实际产出可能偏离估算；达到任一运行限制后全部暂停。'} />
        <p className="hawk-executor-resume-footnote">估算仅供参考，不是新的取入上限。确认时将再次校验全部限制及当前可运行状态。</p>
      </div>, onOk: () => executeAction('resume') }); return;
    }
    if (action !== 'start') { void executeAction(action); return; }
    const streaming = executor.runMode === 'stream';
    const knownInputCount = /^cid:\/\//i.test(executor.input ?? '') && executor.inputCount !== undefined && executor.inputCount > 0 && executor.stream?.source?.totalKnown !== false ? executor.inputCount : undefined;
    const p = streaming ? executor.streamPolicy : undefined;
    const costLimit = branchMode && !streaming ? executor.batchCostLimit : p?.costLimitCents;
    const limits = [
      costLimit !== undefined ? { label: '成本上限', value: `¥${(costLimit / 100).toFixed(2)}` } : undefined,
      p?.inputLimit ? { label: '最多取入', value: `${p.inputLimit.toLocaleString()} 条` } : undefined,
      branchMode ? executor.totalTarget ? { label: '总成品目标', value: `${executor.totalTarget.toLocaleString()} 份` } : undefined : p?.targetOutputPercent !== undefined ? { label: '目标成品', value: `${p.targetOutputPercent.toFixed(1)}% 输入量` } : p?.targetOutputCount ? { label: '目标成品', value: `${p.targetOutputCount.toLocaleString()} 份` } : undefined,
      ...(branchMode ? topology.terminals.flatMap(index => {
        const flow = executor.flows[index], goal = executor.branchTargets?.[flow.id], unitLimit = executor.branchUnitLimits?.[flow.id];
        return [goal ? { label: `${flow.name}成品目标`, value: `${goal.toLocaleString()} 份` } : undefined,
          unitLimit !== undefined ? { label: `${flow.name}成功单条成本上限`, value: `¥${(unitLimit / 100).toFixed(2)}` } : undefined];
      }) : []),
    ].filter(item => item !== undefined);
    const missing = [['成本上限', p?.costLimitCents], ['取数条数上限', p?.inputLimit]].filter(([, value]) => value === undefined).map(([label]) => label);
    modal.confirm({ title: '确认本轮输入与运行范围', okText: '确认一键运行', cancelText: '检查配置', width: 560,
      content: <div className="hawk-executor-start-notice">
        <p className="hawk-executor-start-input">输入来源 <strong style={{ overflowWrap: 'anywhere' }}>{executor.input || '尚未配置'}</strong></p>
        <p>运行方式：{streaming ? '流式运行' : branchMode ? '整批运行' : `整批运行 · ${{ default: '默认', rigorous: '严谨', target: '目标模式' }[settings.mode]}`}</p>
        {knownInputCount !== undefined ? <p>当前可用输入 <strong>{knownInputCount.toLocaleString()} 条</strong></p> : <p>输入总量尚未核实，暂不展示输入条数和完成百分比。</p>}
        {limits.length > 0 && <dl className="hawk-executor-start-limits">{limits.map(limit => <div key={limit.label}><dt>{limit.label}</dt><dd>{limit.value}</dd></div>)}</dl>}
        {streaming && missing.length > 0 && <ul className="hawk-executor-unset-limits">{missing.map(label => <li key={label}>{label}未设置</li>)}</ul>}
        <p>{branchMode ? streaming ? '确认后按工作流准入关系逐条处理，停跑时取消未完成任务。' : '确认后整批运行，停跑时允许已派发任务收尾。' : streaming ? '未设置的项目不限制运行；暂时无数据时等待，达到限制后全部批次暂停，不再自动收尾。' : '确认后按当前输入及执行配置开始整批处理；取消不会启动运行。'}</p>
      </div>,
      onOk: () => executeAction(action),
    });
  };
  const updateBatch = (patch: Partial<BatchRow>) => {
    if (!viewed) return;
    const currentWorkspace = readWorkspace();
    writeWorkspace({ ...currentWorkspace, batches: currentWorkspace.batches.map(batch => batch.id === viewed.id ? { ...batch, ...patch } : batch) });
  };
  const confirmRetry = (stage: number) => {
    if (awaitingDemo) { msg.info('请先点击开始演示，再选择要重试的环节'); return; }
    const failures = executor.stream?.failures.filter(token => token.stage === stage).length ?? 0;
    if (executor.stream?.stageRecovery) { msg.info('已有失败数据正在重试，请等待本轮结束'); return; }
    if (!failures) { msg.info('该批次没有失败数据'); return; }
    if (runtime?.state === 'running') { msg.info('请先暂停执行器，再重试该批次失败数据'); return; }
    modal.confirm({ title: `重试「${executor.flows[stage]?.name}」的 ${failures} 条失败数据？`, content: '仅重试失败环节，成功后继续下游；原有正常队列和成功结果保留，重试结束后保持暂停。费用继续累计。', okText: '确认重试', cancelText: '取消', onOk: () => { try { writeWorkspace(retryStreamStage(readWorkspace(), id, stage)); } catch (error) { msg.error(error instanceof Error ? error.message : '重试失败'); } } });
  };
  const primaryAction: ExecutorAction = runtime?.state === 'running' ? 'pause' : runtime?.state === 'paused' ? 'resume' : runtime?.state === 'waiting' ? executor.runMode === 'stream' ? 'resume' : 'confirm' : 'start';
  const draining = executor.stream?.phase === 'draining' || branchRun?.stopping;
  const reachedLimits = branchMode ? branchLimitBlocks(executor) : streamLimitBlocks(executor);
  const limitsCleared = branchMode && runtime?.state === 'paused' && !reachedLimits.length &&
    (branchRun?.stop === '成本达限' || branchRun?.stop === '取入达限' || branchRun?.stop === '目标达成');
  const canExplainReachedLimits = (branchMode || executor.runMode === 'stream') && ['paused', 'waiting'].includes(runtime?.state ?? '') && !draining && executor.stream?.phase !== 'completed' && !executor.stream?.endedIntake && reachedLimits.length > 0;
  const inFlight = branchRun ? branchRun.stages.reduce((sum, stage) => sum + stage.dispatched.length, 0) : new Set(executor.stream?.queues.flat().map(token => token.root) ?? []).size;
  const stoppingLabel = branchMode && executor.runMode === 'stream' ? '停止请求已发出' : '收尾中';
  const delivering = branchMode && runtime?.state === 'completed' && batches.some(batch => batch.status === '收尾中');
  const displayState = delivering ? '交付收尾中' : runtime?.state === 'ended' ? '已结束' : awaitingDemo ? '待开始演示' : runtime?.state === 'paused' ? '已暂停' : draining ? stoppingLabel : executor.stream?.phase === 'review' ? '等待人工决定' : executor.stream?.source?.waiting && runtime?.state === 'running' ? '运行中 · 等待新数据' : STATES[runtime?.state ?? 'ready'];
  const primaryLabel = delivering ? '交付收尾中' : runtime?.state === 'ended' ? '执行已结束' : awaitingDemo ? '开始演示' : draining ? stoppingLabel : executor.runMode === 'stream' && runtime?.state === 'waiting' ? '继续运行' : runtime?.state === 'running' ? '暂停运行' : runtime?.state === 'paused' ? '继续运行' : runtime?.state === 'waiting' ? '确认结束并继续' : runtime?.state === 'completed' ? '运行完成' : '一键运行';
  const batchAction = (action: string): ExecutorAction | undefined => BATCH_ACTIONS[action];

  return <div className="hawk-executor-workbench">
    {holder}{modalHolder}
    <header className="hawk-executor-header"><Space><Button type="text" icon={<ArrowLeftOutlined />} onClick={() => router.push(back)}>{executor.projectId ? '返回项目' : '返回工作流列表'}</Button><h1 className="hawk-executor-page-title">{executor.name}</h1>{executor.phase3Demo && <Tag color="gold">模拟数据</Tag>}{executor.purpose === 'trial' && <Tag color="purple">试跑执行器</Tag>}<Tag color={runtime?.state === 'running' ? 'processing' : runtime?.state === 'completed' ? 'success' : 'default'}>{displayState}</Tag></Space><Space wrap><Button type="text" aria-label="打开演示抽屉" icon={<PlayCircleOutlined />} onClick={() => window.dispatchEvent(new Event('hawk:open-demos'))}>演示</Button>{executor.projectId && <Button onClick={saveTemplate}>{isExecutorTemplateSaved(workspace, id) ? '取消此模板' : '保存为模板'}</Button>}<ExecutorCloneButton executor={executor} /><MessageCenter /><DemoAccountSelect /></Space></header>
    {executor.pmcBridge && <Alert type="info" showIcon message="项目中枢关联 · 原型模拟" description={`已创建 ${batches.length} 个关联批次；回传当前状态、终点产量和各自输出 CID。`} action={<Button disabled={!runtime || !batches.length || Boolean(storageError)} onClick={() => returnToPmc()}>回传并返回项目中枢</Button>} />}
    {storageError && <Alert type="error" showIcon message={storageError} />}
    <div className="hawk-executor-layout">
      <aside className="hawk-executor-sidebar" aria-label="执行器控制栏">
        <section className="hawk-executor-information">
          <div className="hawk-executor-section-heading">
            <div className="hawk-executor-summary"><strong>执行器信息</strong>
              <Tag color="blue">{executor.runMode === 'stream' ? '流式运行' : branchMode ? '整批运行' : { default: '默认模式', rigorous: '严谨模式', target: '目标模式' }[settings.mode]}</Tag>
            </div>
            <Button type="text" size="small" icon={<SettingOutlined />} aria-label="输入及执行器配置" onClick={openInput}>配置</Button>
          </div>
          <div className="hawk-executor-resource"><span>输入资源</span>{executor.input ? <Typography.Link href="#executor-input" className="hawk-executor-input-link" title={executor.input} onClick={event => { event.preventDefault(); setInputPreviewOpen(true); }}>{executor.input}</Typography.Link> : <Button type="link" size="small" onClick={openInput}>添加本次输入资源</Button>}</div>
          {branchMode && <button className="hawk-executor-cost-summary hawk-branch-summary" type="button" aria-label="查看执行器成本详情" onClick={() => setBranchCostOpen(true)}>
            {terminalTotalIsComparable(executor) && <><span>可交付成品</span><strong>{products.toLocaleString()}{executor.totalTarget ? ' / ' + executor.totalTarget.toLocaleString() : ''} {executor.flows[topology.terminals[0]]?.product?.unit ?? '份'}</strong></>}
            <span>累计费用 <span className="hawk-executor-cost-link">详情 ↗</span></span><strong>{money(branchRun?.cost ?? 0)}</strong>
          </button>}
          {!branchMode && executor.runMode === 'stream' && <ExecutorStreamPanel executor={executor} onConfigure={summary => { setTrialSummary(summary); setSettingsSection('execution'); }} />}
        </section>
        <ExecutorQueue executor={executor} batches={batches} viewed={viewed} onSelect={selectBatch} onRelay={setRelaySource} />
        <footer className="hawk-executor-sidebar-footer">
          {executor.runMode !== 'stream' && runtime?.state === 'waiting' && current?.failed > 0 && <Button block onClick={() => runAction('retry')}>重试失败数据（{current.failed} 条）</Button>}<Button aria-label={primaryLabel} block type="primary" size="large" icon={runtime?.state === 'running' ? <PauseOutlined /> : <PlayCircleOutlined />} disabled={Boolean(storageError) || Boolean(runtime?.state === 'waiting' && current?.finish) || !awaitingDemo && !canExplainReachedLimits && !canExecutorAction(workspace, executor, primaryAction)} onClick={() => runAction(primaryAction)}>{primaryLabel}</Button>{(branchMode || executor.runMode === 'stream') && canExecutorAction(workspace, executor, 'end') && <Button block onClick={() => runAction('end')}>结束执行器</Button>}<p>{branchMode ? draining ? `${executor.runMode === 'stream' ? '停止请求已发出' : '已停止派发，正在收尾'}，已派发任务剩余 ${inFlight} 条。` : limitsCleared ? '限制已解除，可手动继续运行。' : runtime?.reason ?? ((relayError && '请在手动编排中配置分支条件，再发布并创建执行器。') || mappingError || (!executor.input ? '请先配置本次输入资源。' : runtime?.started ? '各批次按分支条件独立处理。' : '启动后将锁定输入、运行方式和分支规则。')) : awaitingDemo ? '演示数据已准备，点击“开始演示”后才会推进。' : draining ? `已停止新增取入；已取入 ${executor.stream?.admitted ?? 0} 条，在途剩余 ${inFlight} 条。收尾期间费用可能增加，完成后停止。` : executor.runMode === 'stream' && executor.stream?.reason ? executor.stream.reason : executor.runMode === 'stream' ? (runtime?.started ? '达到任一运行上限后全部暂停，未完成队列保留；是否继续由你决定。' : '启动时确认本轮输入，成本、取入上限与成品目标均可选。') : runtime?.state === 'waiting' ? '核对当前结果后，确认结束并接续下一步。' : runtime?.state === 'paused' ? '当前进度已保留，继续后接着处理。' : runtime?.state === 'completed' ? '全部批次已完成本地模拟，结果可按批次查看。' : runtime?.started ? '按本次执行模式判断是否自动接续。' : '先配置本次输入，再按既定顺序一键运行。'}</p></footer>
      </aside>
      <main className="hawk-executor-main" aria-label="执行器批次详情">
        {limitsCleared && <Alert className="hawk-executor-waiting" type="info" showIcon
          message="限制已解除，执行器仍处于暂停状态" description="确认配置后，点击左下方的「继续运行」。" />}
        {branchMode && !limitsCleared && runtime?.urgent && runtime.state === 'paused' && <Alert className="hawk-executor-waiting" type="error" showIcon
          message={'加急 · ' + (branchRun?.stop ?? '需要人工处理')} description={branchRun?.stop === '批次异常' ? '请检查当前批次的异常记录。处理完成后手动继续。' : '请在执行器配置中调整已达到的上限，再手动继续。'}
          action={branchRun?.stop !== '批次异常' ? <Button size="small" onClick={() => setSettingsSection('execution')}>去配置</Button> : undefined} />}
        {executor.runMode !== 'stream' && runtime?.state === 'waiting' && <Alert className="hawk-executor-waiting" type={runtime.urgent ? 'error' : 'warning'} showIcon message={runtime.urgent ? '加急 · 需要人工处理（本地提醒）' : '等待人工确认'} description={runtime.reason} />}

        {runtime?.phase === 'retrying' && <Alert type="info" showIcon message={`仅重试当前批次失败数据 · 第 ${runtime.retryCounts?.[current?.id] ?? 1} 次（本地模拟）`} />}
        {viewed ? <><div className="hawk-executor-viewing"><span>查看批次 {viewedIndex + 1} / {batches.length}{runtime?.state === 'running' && runtime.phase === 'exporting' && viewed.id === current?.id ? ' · 本地模拟导出中' : ''}{settings.mode === 'target' && currentRate !== null ? ` · 当前批次成功率 ${currentRate.toFixed(1)}%` : ''}</span><div className="hawk-executor-batch-caption"><strong>{viewed.name}</strong><span>批次 ID {viewed.id} · {viewed.workflow}</span></div></div><BatchDetailPanel key={viewed.id} batch={viewed} projectName={workspace.projects.find(project => project.id === executor.projectId)?.name ?? '未关联项目'} onUpdate={updateBatch} execution={{
          runMode: executor.runMode,
          maasTimeQuery: maasStream && executor.runMode === 'stream',
          activeRunMs: executor.runMode === 'stream' ? (runtime?.started ? executor.stream?.stageActiveMs?.[viewedIndex] : 0) : undefined,
          showRunClock: executor.runMode === 'stream' && !branchMode,
          showBatchCaption: false,
          batchControl: branchStage && <Button autoInsertSpace={false} disabled={runtime?.state !== 'running' || draining || branchStage.targetReached || branchStage.complete} onClick={changeBranch}>
            {branchStage.paused ? '恢复此批次' : '暂停'}
          </Button>,
          outputCid: topology.terminals.includes(viewedIndex) && branchStage?.products
            ? terminalOutputCid(executor.id, viewed.id) : undefined,
          waiting: Boolean(viewed.inputFromBatchId && !viewed.inputResource),
          inputEditable: viewedIndex === topology.root && !runtime?.started,
          runtimeDetails: branchMode ? <div className="hawk-branch-runtime">
            <div><strong>{viewed.name}</strong><p>{branchStage?.speed ? `观测吞吐 ${branchStage.speed.rate} 条/分钟 · 统计截至 ${new Date(branchStage.speed.at).toLocaleTimeString('zh-CN')}` : '暂无本工作流吞吐观测'}</p></div>
            {branchStage?.targetReached && <span>暂停原因 · 已达到成品目标</span>}
          </div> : undefined,
          onEditInput: openInput,
          canAction: action => executor.runMode === 'stream' ? action === '重试' || !executor.stream?.stageRecovery && (runtime?.state === 'running' || Boolean(executor.stream?.endedIntake && draining)) && (action === '暂停' && !executor.stream?.pausedStages?.includes(viewedIndex) || action === '启动' && Boolean(executor.stream?.pausedStages?.includes(viewedIndex))) : Boolean(batchAction(action) && viewed.id === current?.id && canExecutorAction(workspace, executor, batchAction(action)!)),
          onAction: action => { if (executor.runMode === 'stream' && action === '重试') { confirmRetry(viewedIndex); return; } if (executor.runMode === 'stream' && ['暂停', '启动'].includes(action)) { writeWorkspace(toggleStreamStage(readWorkspace(), id, viewedIndex)); return; } const resolved = batchAction(action); if (resolved) runAction(resolved); },
        }} /></> : <Empty description={storageError ? '关联批次未能载入' : '正在准备关联批次'} />}
        <p className="hawk-executor-prototype-note">本地模拟不调用算子或模型；交付文件包含合成示例结果。演示数据仅在当前标签页内有效，刷新或关闭后重置。</p>
      </main>
    </div>
    <Modal title="已达到运行上限" className="hawk-executor-limit-notice" open={limitNoticeOpen} centered width={560} onCancel={() => setLimitNoticeOpen(false)} footer={<Space wrap>
      <Button onClick={() => setLimitNoticeOpen(false)}>关闭</Button>
      {!branchMode && <Button onClick={() => { setLimitNoticeOpen(false); setLimitCalculatorOpen(true); }}>去估算</Button>}
      <Button type="primary" onClick={() => { setLimitNoticeOpen(false); setSettingsSection('execution'); }}>去配置</Button>
    </Space>}>
      <p>执行器已暂停。继续前请到配置提高或取消已触及的上限。</p>
      <ul>{reachedLimits.map(limit => <li key={limit}>{limit}已达到</li>)}</ul>
      <p>多项上限同时达到时，需要全部调整。保存配置后仍保持暂停，请再次点击“继续运行”。</p>
    </Modal>
    {limitCalculatorOpen && <ExecutorProductionCalculator executor={executor} onClose={() => setLimitCalculatorOpen(false)} onConfigure={summary => { setLimitCalculatorOpen(false); setTrialSummary(summary); setSettingsSection('execution'); }} />}
    {branchCostOpen && <ExecutorBranchCost executor={executor} batches={batches}
      onClose={() => setBranchCostOpen(false)}
      onEstimate={() => { setBranchCostOpen(false); setLimitCalculatorOpen(true); }} />}
    {(relaySource || linkedPending && topology.root >= 0 && topology.children[topology.root].length > 1) && <ExecutorRelay
      from={relaySource ?? executor.flows[topology.root].id} executor={executor} flows={effective.flows}
      links={workflowLinks(executor)} batches={batches} initialPending={linkedPending} onReuse={reusePending}
      onClose={() => { setRelaySource(undefined); dismissLinkedPanel('unprocessed'); }} />}
    {/* If the run finishes mid-edit, show the saved limits in place of the unsaved draft. */}
    {settingsSection && <ExecutorConfiguration key={isExecutionFinished(executor) ? 'history' : 'current'} executor={executor} initialSection={settingsSection} summary={trialSummary}
      onCancel={closeSettings} onSave={async (values, branch) => {
        const current = readWorkspace();
        const original = current.executors.find(item => item.id === id)!;
        if (isExecutionFinished(original)) throw new Error('执行已结束，当前配置仅供查看。');
        if (!original.runtime?.started && !values) throw new Error('请重新打开配置后保存');
        const configured = values ? configureExecutor(current, id, {
          ...values, count: original.runtime?.started ? original.inputCount! : values.count,
        }) : current;
        const next = values && !original.runtime?.started ? setExecutorDelivery(configured, id, values.deliveryMode) : { ...configured };
        const latest = next.executors.find(item => item.id === id)!;
        if (branch) {
          const { costLimit, inputLimit, ...config } = branch;
          const before = { totalCost: branchCostLimit(original), branchUnitLimits: original.branchUnitLimits };
          const after = { totalCost: costLimit, branchUnitLimits: config.branchUnitLimits };
          const updated = { ...latest, ...config, fieldMappings: original.fieldMappings };
          if (latest.runMode === 'stream') {
            updated.streamPolicy = { maxRetries: 0, ...latest.streamPolicy, costLimitCents: costLimit, inputLimit, targetOutputCount: undefined, targetOutputPercent: undefined };
          } else updated.batchCostLimit = costLimit;
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            updated.limitChanges = [...(latest.limitChanges ?? []), {
              at: Date.now(), actor: account, previous: JSON.stringify(before), next: JSON.stringify(after),
            }];
          }
          if (updated.runtime?.state === 'paused' && ['成本达限', '取入达限'].includes(updated.branchRun?.stop ?? '')) {
            updated.runtime = { ...updated.runtime, urgent: executorSettings(updated.settings).urgentReminder && branchLimitBlocks(updated).length > 0 };
          }
          next.executors = next.executors.map(item => item.id === id ? updated : item);
        }
        if (!await writeWorkspace(next)) throw new Error('配置保存失败，原配置已保留，请重试');
        closeSettings(); setStorageError(''); msg.success('执行器配置已保存');
      }} />}
    <Modal title="执行器输入资源" open={inputPreviewOpen} onCancel={() => setInputPreviewOpen(false)} footer={<Button onClick={() => setInputPreviewOpen(false)}>关闭</Button>}><Typography.Paragraph copyable style={{ overflowWrap: 'anywhere' }}>{executor.input}</Typography.Paragraph><Typography.Text type="secondary">本次执行器的初始输入；下游批次接收对应上游的成功产出。</Typography.Text></Modal>
  </div>;
}

function ExecutorBranchCost({ executor, batches, onClose, onEstimate }: {
  executor: LocalExecutor;
  batches: BatchRow[];
  onClose: () => void;
  onEstimate: () => void;
}) {
  const [branchCostTab, setBranchCostTab] = useState('overview');
  const topology = workflowTopology(executor);
  const branchRun = executor.branchRun;
  const products = totalProducts(executor, branchRun?.stages.map(stage => stage.products) ?? []);
  const costPathOptions = topology.terminals.map(index => ({
    key: `branch:${executor.flows[index].id}`,
    label: executor.flows[index].name,
    index,
  }));
  const selectedCostPath = costPathOptions.find(option => option.key === branchCostTab);
  const costPath = new Set<number>();
  for (let index = selectedCostPath?.index; index !== undefined && !costPath.has(index); index = topology.parents[index]) {
    costPath.add(index);
  }
  const costRows = workflowDisplayOrder(topology).filter(index => !selectedCostPath || costPath.has(index));
  const pathStages = costRows.map(index => branchRun?.stages[index]);
  const shownCost = selectedCostPath
    ? pathStages.reduce((sum, stage) => sum + (stage?.cost ?? 0), 0)
    : branchRun?.cost ?? 0;
  const shownProducts = selectedCostPath ? branchRun?.stages[selectedCostPath.index]?.products ?? 0 : products;
  const canShowProducts = Boolean(selectedCostPath) || terminalTotalIsComparable(executor);
  const productUnit = executor.flows[selectedCostPath?.index ?? topology.terminals[0]]?.product?.unit ?? '份';
  const stageUnitCosts = costRows.map(index => {
    const stage = branchRun?.stages[index];
    const units = topology.children[index].length ? batches[index]?.success : stage?.products;
    return stage && units ? stage.cost / units : undefined;
  });
  const pathUnitCost = stageUnitCosts.every(cost => cost !== undefined)
    ? stageUnitCosts.reduce((sum, cost) => sum + cost, 0)
    : undefined;
  const shownUnitCost = selectedCostPath ? pathUnitCost : shownProducts ? shownCost / shownProducts : undefined;

  const costDetails = <section className="hawk-stream-panel" aria-label="执行器成本与运行">
    <div className="hawk-stream-bento hawk-branch-cost-overview">
      <div className="hawk-stream-spend">
        <span>实际累计费用</span><strong>{money(shownCost)}</strong>
        {!selectedCostPath && branchCostLimit(executor) !== undefined && <span>累计成本上限 {money(branchCostLimit(executor))}</span>}
        {!selectedCostPath && executor.runMode === 'stream' && <Button className="hawk-stream-estimate-button" onClick={onEstimate}>投入与产量试算</Button>}
      </div>
      <div className="hawk-stream-output">
        <span>可交付成品</span>
        <strong>{canShowProducts ? <>{shownProducts.toLocaleString()}<small> {productUnit}</small></> : '按分支查看'}</strong>
        {canShowProducts && <span>实际单份成本 {formatUnitCost(shownUnitCost)}</span>}
      </div>
    </div>
    <div className="hawk-stream-table-heading"><h3>生产环节</h3></div>
    <Table size="small" pagination={false} scroll={{ x: 930 }}
      dataSource={costRows.map(index => {
        const batch = batches[index];
        const stage = branchRun?.stages[index];
        let depth = 0;
        for (let parent = topology.parents[index]; parent !== undefined && depth < batches.length; parent = topology.parents[parent]) depth++;
        return { key: index, name: batch?.name ?? executor.flows[index].name, status: batch?.status ?? '初始化',
          depth, processed: stage?.processed ?? 0, failed: batch?.failed ?? 0, outputs: batch?.success ?? 0,
          pending: stage?.pendingRoutes?.length ?? 0, cost: stage?.cost ?? 0 };
      })}
      columns={[
        { title: '生产环节', width: 280, render: (_, row) => <div className="hawk-branch-cost-stage" style={{ paddingInlineStart: Math.min(5, row.depth) * 20 }}>
          {row.depth > 0 && <BranchesOutlined aria-hidden="true" />}
          <div><strong>{row.name}</strong>{row.pending > 0 && <small>分流未处理 {row.pending.toLocaleString()} 条</small>}</div>
          <Tag color={row.status === '已暂停' ? 'orange' : row.status === '运行中' ? 'blue' : row.status === '已完成' ? 'green' : undefined}>{row.status}</Tag>
        </div> },
        { title: '已处理输入', dataIndex: 'processed', align: 'right', render: (value: number) => value.toLocaleString() },
        { title: '失败量', dataIndex: 'failed', align: 'right', render: (value: number) => value.toLocaleString() },
        { title: '通过率', key: 'yield', align: 'right', render: (_, row) => row.processed ? `${(row.outputs / row.processed * 100).toFixed(1)}%` : '—' },
        { title: '成功产物', dataIndex: 'outputs', align: 'right', render: (value: number) => value.toLocaleString() },
        { title: '环节费用', dataIndex: 'cost', align: 'right', render: money },
      ]} />
    {pathStages.some(stage => stage?.pendingRoutes?.length) && <Typography.Text type="secondary">上游成功产物包含分流未处理记录。可交付成品只统计下游终点。</Typography.Text>}
    <div className="hawk-branch-settings">
      {!selectedCostPath && executor.referenceUnitCost !== undefined && <Typography.Text type="secondary">Delivery MCP 单条参考 {money(executor.referenceUnitCost)} · 单一样本，区间待形成</Typography.Text>}
      <Typography.Text type="secondary">失败和实际重试花费计入成本。</Typography.Text>
      {!selectedCostPath && Boolean(executor.limitChanges?.length) && <details><summary>控制线修改记录</summary>
        {(executor.limitChanges ?? []).slice().reverse().map((change, index) => <div key={index}>
          <Typography.Text>{new Date(change.at).toLocaleString('zh-CN')} · {change.actor}</Typography.Text>
          <p>修改前 {formatLimits(change.previous, executor)}</p><p>修改后 {formatLimits(change.next, executor)}</p>
        </div>)}
      </details>}
    </div>
  </section>;

  const activeKey = selectedCostPath?.key ?? 'overview';
  return <Modal title="累计费用与运行详情" className="hawk-stream-detail-modal" centered open width={1120}
    onCancel={onClose} footer={<Button onClick={onClose}>关闭</Button>}>
    {costPathOptions.length < 2 ? costDetails : <Tabs className="hawk-branch-cost-tabs" activeKey={activeKey} onChange={setBranchCostTab}
      items={[{ key: 'overview', label: '总览' }, ...costPathOptions].map(({ key, label }) => ({
        key, label, children: key === activeKey ? costDetails : undefined,
      }))} />}
  </Modal>;
}
