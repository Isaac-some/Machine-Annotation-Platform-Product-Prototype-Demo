"use client";
import { showDiagnosisHistory, useBatchDiagnosisStatus } from "../diagnoser";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { dismissLinkedPanel, useRouter } from "@/lib/demo-navigation";
import { Alert, Breadcrumb, Button, Divider, Form, Input, InputNumber, message, Modal, Popover, Progress, Select, Space, Switch, Table, Tag, Tooltip, Typography } from "antd";
import { CaretRightOutlined, CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, ExpandOutlined, InfoCircleOutlined, MinusOutlined, PauseCircleOutlined, PlayCircleOutlined, PlusOutlined, RedoOutlined, RightOutlined, StopOutlined } from "@ant-design/icons";
import { NODE_STATUS, STATUS_PILL, type BatchNode, type BatchRow, type BatchStatus, type BatchSystemConfig, type NodeSpeedConfig } from "../data/mock-batches";
import { readWorkspace, useWorkspace, writeWorkspace } from "../data/local-workspace";
import { BatchDeliveryStatus, DeliveryControls, FinishControl, downloadDelivery } from './delivery-controls';
import { batchExperienceScenario, seedBatchExperience } from '../data/batch-experience-demos';
import { withDeliveryExamples } from '../data/delivery-examples';
import { enableSimulation, finishStandaloneBatch } from '../data/workspace-runtime';
import "./batch-detail.css";
import { BatchNodeConfigDrawer, NodeThroughputDrawer } from "./node-throughput";
import { canFinishBatch, canRetryBatch, hasBlockingBatchIssues, prepareBatchRetry } from '../data/batch-common';
import { BatchCommonControls } from './batch-common-controls';
import { canViewProject, UNAVAILABLE } from '../data/message-center';
import { useDemoAccount } from '../message-center';
import { MAAS_EXAMPLE, MAAS_KEY_LIMIT_ISSUE, MAAS_PRICE_LABEL, MAAS_PROJECT_BATCH_IDS, MAAS_PROJECT_ID, MAAS_PROJECT_PATH, canRunMaasAction, maasCostDetailsCsv, maasDemoBatch, maasDemoDeliveryCsv, maasRun, maasMoney, readMaasCostSnapshot, runMaasBatchAction, useMaasLedger } from '../data/maas-cost-demo';
import { saveBatchFile } from '../data/batch-artifacts';
import { serializeCsv } from '../data/delivery';
import { MaasStreamCost } from './maas-stream-cost';
import { incomingMapping } from './node-input-mapping';
import { mappingIssue, withBatchOutputs } from '../data/executor-topology';

const FIELD_OPTIONS = ["dir", "tos_path", "ext", "rowkey"];
const DEFAULT_CONFIG: BatchSystemConfig = {
  primaryKey: "rowkey", batchQps: 100, reusePod: false, emptyOutput: false,
  redis: { addr: "", password: "", db: 0 }, singleInstance: true, memoryBoost: false,
  memoryPercent: 0, streaming: false, circleOutput: true, customCid: "", jsonl: false,
  jsonlFields: [], jsonlFilename: "", json: false, jsonFields: [], jsonFilenameField: "", collectionType: "图片",
};
const NODE_W = 246;
const NODE_H = 84;
const position = (index: number) => ({ x: (index % 3) * 340, y: Math.floor(index / 3) * 164 });

function BatchDiagnosisButton({ projectId, batchId }: { projectId: number; batchId: number }) {
  const { running, failed, unreadCount } = useBatchDiagnosisStatus(projectId, batchId);
  const id = useId();
  const compact = running || failed;
  const label = [running ? '诊断中' : failed ? '诊断出错' : '', unreadCount ? unreadCount + ' 条未读' : '', '诊断记录'].filter(Boolean).join(' · ');
  const eyes = running ? 'M9 24h5 M22 24h5' : failed ? 'M9 26l4-4 M22 22l4 4'
    : unreadCount ? 'M9 22l4 4 M22 26l4-4' : 'M11 22v5 M24 22v5';
  return <Tooltip title={label} placement="left">
    <Button className="hawk-batch-diagnosis-history" type="text" aria-label="诊断记录" aria-description={label}
      data-running={running} data-failed={failed} data-unread={unreadCount > 0}
      onClick={() => showDiagnosisHistory(projectId, batchId)}
      icon={<svg aria-hidden="true" width="44" height="44" viewBox="0 0 44 44" fill="none">
        <defs>
          <radialGradient id={id + '-face'} cx="45%" cy="47%" r="72%">
            <stop stopColor="#3965E7" /><stop offset=".48" stopColor="#5B88F4" />
            <stop offset=".78" stopColor="#9FBAFF" /><stop offset="1" stopColor="#D6BCFF" />
          </radialGradient>
          <radialGradient id={id + '-badge'}>
            <stop stopColor="#EA3645" /><stop offset=".6" stopColor="#EE5965" /><stop offset="1" stopColor="#F7A6AC" />
          </radialGradient>
        </defs>
        <path fill={`url(#${id}-face)`} d="M13 0H26A18 18 0 0 0 44 18V31Q44 44 31 44H13Q0 44 0 31V13Q0 0 13 0Z" />
        <path d={eyes} stroke="white" strokeWidth="4.2" strokeLinecap="round" />
        <g transform="translate(44 0)">
          {running && <circle r="11.5" stroke="#E2E7F2" strokeWidth="6.5" />}
          {(compact || !unreadCount) && <path className={running ? 'hawk-diagnosis-spinner' : undefined}
            d="M-11.5 0A11.5 11.5 0 0 0 0 11.5" stroke={failed ? '#F5AB36' : '#527FED'} strokeWidth="6.5" />}
          {failed && <g fill="#F5AB36">
            <circle cx="1" cy="1" r="3.5" />
            <path d="M8 -6L14 -12" stroke="#F5AB36" strokeWidth="7" strokeLinecap="round" />
          </g>}
          {unreadCount > 0 && <g transform={compact ? 'translate(0 35)' : undefined}>
            <circle r={compact ? 9 : 15} fill={`url(#${id}-badge)`} stroke="white" strokeWidth="1" />
            <text textAnchor="middle" y={compact ? 3.5 : 5.5} fill="white" fontSize={compact ? 10 : 16} fontWeight="700">
              {unreadCount > 99 ? '···' : unreadCount}
            </text>
          </g>}
        </g>
      </svg>} />
  </Tooltip>;
}

function FlowNodeCard({ node, onCost, onRetry, onConfigure, selected, retryEnabled = true }: { node: BatchNode; onCost: () => void; onRetry: () => void; onConfigure: () => void; selected: boolean; retryEnabled?: boolean }) {
  const status = NODE_STATUS[node.status];
  return <div className="hawk-batch-node" data-selected={selected}>
    <button type="button" className="hawk-batch-node-config-link" aria-label={`查看节点配置：${node.name}`} onClick={onConfigure} />
    <div className="hawk-batch-node-main">
      <span className="hawk-batch-node-number">{node.seq}</span>
      <span className="hawk-batch-node-name" title={node.name}>{node.name}</span>
      <div className="hawk-batch-node-status">
        <span style={{ color: status.color, background: status.bg }}>{node.status}</span>
        <Button type="text" size="small" disabled={!retryEnabled} icon={<RedoOutlined />} onClick={onRetry}>重试</Button>
      </div>
    </div>
    <div className="hawk-batch-node-cost"><strong>{node.cost}</strong><Button type="link" size="small" onClick={onCost}>成本详情</Button></div>
  </div>;
}

export function BatchDetailPage() {
  const workspace = useWorkspace();
  const query = useSearchParams();
  const params = { id: query.get("id") ?? "234", batchId: query.get("batchId") ?? "" };
  const router = useRouter();
  const projectId = Number(params.id);
  const account = useDemoAccount();
  const project = workspace.projects.find(item => item.id === projectId);
  const demoExecutor = workspace.executors.find(item => item.id === query.get('executorId'));
  const batchId = demoExecutor?.runtime?.batchIds[Number(query.get('stage') ?? 0)] ?? Number(params.batchId);
  const showExample = query.get('example') === 'delivery';
  const scenario = projectId === 234 ? batchExperienceScenario(query.get('example'), batchId) : undefined;
  const permitted = canViewProject(account, project);
  const batch = workspace.batches.find(item => item.id === batchId && item.projectId === projectId);
  const maasExample = permitted && projectId === MAAS_PROJECT_ID && query.get('example') === MAAS_EXAMPLE &&
    batch && MAAS_PROJECT_BATCH_IDS.includes(batch.id) ? batch : undefined;
  const [prepared, setPrepared] = useState<string>();
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    if (!scenario || !permitted) return;
    let current = true;
    const workspace = readWorkspace();
    const seeded = seedBatchExperience(workspace, scenario);
    const preparation = seeded === workspace ? Promise.resolve(true) : writeWorkspace(seeded);
    void preparation.then(saved => {
      if (current) (saved ? setPrepared : setFailed)(scenario);
    }).catch(() => { if (current) setFailed(scenario); });
    return () => { current = false; };
  }, [scenario, permitted]);
  useEffect(() => {
    if (!showExample) return;
    const current = readWorkspace(), next = withDeliveryExamples(current);
    if (next !== current) writeWorkspace(next);
  }, [showExample]);
  const maasState = query.get('maasState');
  if (maasExample) return <MaasBatchExample key={`${maasExample.id}:${maasState}:${query.get('panel')}`} batch={maasExample}
    state={maasState}
    projectName={project?.name ?? '-'}
    breadcrumb={<Breadcrumb items={[{ title: <a onClick={() => router.push('/hawk/project')}>项目管理</a> }, { title: <a onClick={() => router.push(MAAS_PROJECT_PATH)}>项目详情</a> }, { title: '批次详情' }]} />} />;
  if (permitted && scenario && prepared !== scenario) return <Alert showIcon type={failed === scenario ? 'error' : 'info'}
    message={failed === scenario ? '演示数据准备失败，请刷新重试' : '正在准备演示数据…'} />;
  if (!permitted || !batch) return <div style={{ padding: 24 }}>{canViewProject(account, project) && query.get('demo') ? '正在准备演示数据…' : UNAVAILABLE}</div>;
  const workbench = () => router.push('/hawk/pipeline/executor?id=' + encodeURIComponent(batch.executorId!));
  return <BatchDetailPanel key={`${batch.id}:${query.get('panel')}:${query.get('exportId')}:${query.get('nodes')}`} batch={batch} projectName={project?.name ?? '-'}
    execution={batch.executorId ? { runMode: workspace.executors.find(e => e.id === batch.executorId)?.runMode, waiting: !batch.inputResource, canAction: () => false, onAction: workbench, onEditInput: workbench, inputEditable: false } : undefined}
    onUpdate={patch => { const current = readWorkspace(); writeWorkspace({ ...current, batches: current.batches.map(item => item.id === batch.id ? { ...item, ...patch } : item) }); }}
    breadcrumb={<Breadcrumb items={[{ title: <a onClick={() => router.push('/hawk/project')}>项目管理</a> }, { title: <a onClick={() => router.push('/hawk/project/detail/' + projectId)}>项目详情</a> }, { title: '批次详情' }]} />} />;
}

function MaasBatchExample({ batch: originalBatch, projectName, breadcrumb, state }: {
  batch: BatchRow; projectName: string; breadcrumb: ReactNode; state: string | null;
}) {
  const { ledger } = useMaasLedger(true);
  const run = maasRun(ledger, originalBatch.id);
  const [updates, setUpdates] = useState<Partial<BatchRow>>({});
  const [openedAt] = useState(Date.now);
  const keyLimit = state === 'key-limit';
  const readCosts = useCallback(() => readMaasCostSnapshot(originalBatch.id,
    state === 'complete' || state === 'key-limit' ? state : undefined,
    state === 'pending' ? openedAt : undefined), [originalBatch.id, state, openedAt]);
  const batch = { ...maasDemoBatch(keyLimit ? { phase: 'paused' } : run, originalBatch), ...updates };
  if (keyLimit) {
    batch.batchIssues = [MAAS_KEY_LIMIT_ISSUE];
    batch.nodes = batch.nodes.map(node => node.seq === 2 ? { ...node, status: '失败' } : node);
    batch.cost = '¥ 0.00';
    batch.costResources = [];
  }
  return <BatchDetailPanel batch={batch} projectName={projectName} breadcrumb={breadcrumb}
    onUpdate={patch => setUpdates(previous => ({ ...previous, ...patch }))}
    maasDemo={{
      canAction: action => keyLimit ? action === '启动' : canRunMaasAction(run, action),
      onAction: action => runMaasBatchAction(originalBatch.id, action),
      readCosts,
      keyLimit,
    }} />;
}

export interface BatchExecutionContext {
  runMode?: 'batch' | 'stream';
  maasTimeQuery?: boolean;
  activeRunMs?: number;
  showRunClock?: boolean;
  showBatchCaption?: boolean;
  waiting: boolean;
  canAction: (action: string) => boolean;
  onAction: (action: string) => void;
  onEditInput: () => void;
  inputEditable: boolean;
  runtimeDetails?: ReactNode;
  batchControl?: ReactNode;
  pendingRoutes?: { count: number; onOpen: () => void };
  mappingRequested?: boolean;
  onMappingClosed?: () => void;
}

/** Shared by the project batch route and the executor workbench. */
export function BatchDetailPanel({ batch, projectName, onUpdate, breadcrumb, execution, maasDemo }: {
  batch: BatchRow; projectName: string; onUpdate: (patch: Partial<BatchRow>) => void;
  breadcrumb?: ReactNode; execution?: BatchExecutionContext;
  maasDemo?: {
    canAction: (action: string) => boolean;
    onAction: (action: string) => void;
    readCosts: () => ReturnType<typeof readMaasCostSnapshot>;
    keyLimit: boolean;
  };
}) {
  const query = useSearchParams();
  const batchId = batch.id;
  const deliveryDemo = query.get('example') === 'delivery';
  const linkedExportRecord = query.get('panel') === 'export-record' && Number(query.get('batchId')) === batchId;
  const configurationReadOnly = batch.status !== '初始化' || Boolean(execution && !execution.inputEditable);
  const [msg, contextHolder] = message.useMessage();
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [draftFields, setDraftFields] = useState<Array<string | undefined>>([]);
  const [throughputOpen, setThroughputOpen] = useState(query.get('panel') === 'throughput');
  const [configNodeSeq, setConfigNodeSeq] = useState<number>();
  const workspace = useWorkspace();
  const owner = workspace.executors.find(item => item.id === batch.executorId);
  const mapping = incomingMapping(owner && withBatchOutputs(owner, workspace.batches), batchId);
  const boundary = owner?.source === 'canvas' && !!owner.links && !batch.nodes.length;
  const [mappingOpen, setMappingOpen] = useState(false);
  const showMapping = Boolean(mapping && (mappingOpen || execution?.mappingRequested));
  // Map the output of the preceding workflow exactly once, at this batch's input node.
  const entryNode: BatchNode = batch.nodes[0] ?? { seq: 0, name: batch.name + ' · 输入', cost: '—', status: '待处理' };
  const configNode = showMapping ? entryNode : batch.nodes.find(node => node.seq === configNodeSeq);
  const closeNode = () => { setConfigNodeSeq(undefined); setMappingOpen(false); execution?.onMappingClosed?.(); };
  const saveMapping = async (values: Record<string, string>, speed?: NodeSpeedConfig) => {
    const current = readWorkspace();
    const executor = current.executors.find(item => item.id === batch.executorId);
    const latest = incomingMapping(executor, batchId);
    if (!executor || !latest || latest.locked || latest.target.id !== mapping?.target.id) {
      msg.error('当前批次已锁定或发生变化，请重新打开节点配置。');
      return false;
    }
    const updated = { ...executor, fieldMappings: { ...executor.fieldMappings, [latest.target.id]: values } };
    const issue = mappingIssue({ ...withBatchOutputs(updated, current.batches), links: executor.links?.filter(edge => edge.to === latest.target.id) });
    if (issue) { msg.error(issue); return false; }
    const saved = await writeWorkspace({
      ...current, executors: current.executors.map(item => item.id === executor.id ? updated : item),
      batches: speed ? current.batches.map(item => item.id === batchId ? { ...item,
        nodeSpeedSettings: { ...item.nodeSpeedSettings, [entryNode.seq]: speed } } : item) : current.batches,
    });
    if (saved) msg.success('节点配置已保存'); else msg.error('保存失败，请重试。');
    return saved;
  };
  const [longDemoSettings, setLongDemoSettings] = useState<Record<number, NodeSpeedConfig>>();
  const throughputDemo = query.get('example') === 'throughput';
  const longThroughputDemo = throughputDemo && query.get('nodes') === '20' && batch.nodes.length >= 4;
  const nodeSpeedSettings = longThroughputDemo ? longDemoSettings : batch.nodeSpeedSettings;
  const [configOpen, setConfigOpen] = useState(query.get('panel') === 'config');
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [alarmOpen, setAlarmOpen] = useState(query.get('panel') === 'alarm');
  const [failureDetailsOpen, setFailureDetailsOpen] = useState(() =>
    query.get('panel') === 'failure' || (query.get('panel') === 'issue' &&
      (!query.has('batchId') || Number(query.get('batchId')) === batch.id))
  );
  const [failureRecordsOpen, setFailureRecordsOpen] = useState(false);
  const [configForm] = Form.useForm<BatchSystemConfig>();
  const [costTarget, setCostTarget] = useState<"batch" | number>("batch");
  const initialCostOpen = query.get('panel') === 'cost' && Boolean(maasDemo || execution?.maasTimeQuery);
  const [costOpen, setCostOpen] = useState(initialCostOpen);
  const [exportingMaasCosts, setExportingMaasCosts] = useState(false);
  const [confirmMaasExport, setConfirmMaasExport] = useState(false);
  const [maasCostSnapshot, setMaasCostSnapshot] = useState<ReturnType<typeof readMaasCostSnapshot>>();
  const readMaasCosts = maasDemo?.readCosts;
  useEffect(() => {
    if (!initialCostOpen || !readMaasCosts) return;
    let active = true;
    queueMicrotask(() => { if (active) setMaasCostSnapshot(readMaasCosts()); });
    return () => { active = false; };
  }, [initialCostOpen, readMaasCosts]);
  const openCostDetails = (target: "batch" | number) => {
    if (target === "batch" && readMaasCosts) setMaasCostSnapshot(readMaasCosts());
    setCostTarget(target);
    setCostOpen(true);
  };
  const [inputOpen, setInputOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [viewport, setViewport] = useState({ width: 1000, height: 520 });
  const graphRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const nodeCount = batch?.nodes.length ?? 0;
  const graphWidth = Math.min(3, Math.max(nodeCount, 1)) * 340 - 94;
  const graphHeight = Math.ceil(Math.max(nodeCount, 1) / 3) * 164 - 80;
  const embedded = Boolean(execution);
  const fitGraph = (width: number, height: number) => {
    const top = embedded ? 40 : 70, bottom = embedded ? 16 : 70;
    const next = Math.max(0.25, Math.min(1, (width - (embedded ? 48 : 120)) / graphWidth, (height - top - bottom) / graphHeight));
    return { scale: next, offset: { x: (width - graphWidth * next) / 2, y: top + (height - top - bottom - graphHeight * next) / 2 } };
  };

  useEffect(() => {
    const element = graphRef.current;
    if (!element) return;
    const fit = () => {
      const width = element.clientWidth, height = element.clientHeight;
      const { scale: nextScale, offset: nextOffset } = fitGraph(width, height);
      setViewport({ width, height });
      setScale(nextScale);
      setOffset(nextOffset);
    };
    fit();
    const observer = new ResizeObserver(fit); observer.observe(element);
    return () => observer.disconnect();
  // Only graph dimensions and embedding change the initial fit, not status ticks.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphWidth, graphHeight, batchId, embedded]);

  const updateBatch = (patch: Partial<BatchRow>): boolean => {
    try {
      onUpdate(patch);
      return true;
    } catch {
      msg.error("本地保存失败，请重试。修改内容仍保留在窗口中。");
      return false;
    }
  };
  const n = (value: number) => value < 0 ? "-" : value.toLocaleString();
  const pill = STATUS_PILL[batch.status];
  const saveNodeSpeedSettings = (settings: Record<number, NodeSpeedConfig>) => {
    if (longThroughputDemo) {
      setLongDemoSettings(settings);
      msg.success('已应用演示配置');
      return true;
    }
    if (!updateBatch({ nodeSpeedSettings: settings })) return false;
    msg.success('节点配置已应用于本次演示');
    return true;
  };
  const publishedFlow = owner?.flows[owner.runtime?.batchIds.indexOf(batchId) ?? -1];
  const flowId = publishedFlow?.id;
  const requiredOutputs = new Set(owner?.links?.filter(link => link.from === flowId).flatMap(link =>
    [...(link.relay ? [link.relay.field] : []), ...Object.values(owner.fieldMappings?.[link.to] ?? {})]));
  const availableFields = [...new Set([...FIELD_OPTIONS, ...(publishedFlow?.outputs ?? []), ...(batch.outputFields ?? []), ...requiredOutputs])];
  const zoom = (value: number) => {
    const next = Math.min(2, Math.max(0.25, value));
    setOffset(previous => ({ x: viewport.width / 2 - (viewport.width / 2 - previous.x) * next / scale, y: viewport.height / 2 - (viewport.height / 2 - previous.y) * next / scale }));
    setScale(next);
  };
  const fitView = () => {
    const next = fitGraph(viewport.width, viewport.height);
    setScale(next.scale); setOffset(next.offset);
  };
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); msg.success("已复制"); } catch { msg.error("复制失败，请选择资源文字复制"); }
  };
  const downloadInput = () => {
    const kind = 'input';
    const data = { localPrototype: true, exportedAt: new Date().toISOString(), kind, batchId: batch.id, batchName: batch.name,
      inputResource: batch.inputResource, deliveryResource: batch.deliveryResource ?? null, status: batch.status,
      failed: batch.failed, filtered: batch.filtered, outputFields: batch.outputFields ?? [] };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "batch-" + batch.id + "-" + kind + "-metadata.json"; anchor.click(); URL.revokeObjectURL(url);
    msg.success("已导出本地批次元数据 JSON");
  };
  const deliveryJob = workspace.exportJobs?.find(job =>
    job.batchId === batch.id && job.status === 'succeeded' && job.resource === batch.deliveryResource);
  const downloadDeliveryFile = deliveryJob ? () => downloadDelivery(deliveryJob) :
    maasDemo && batch.deliveryResource && batch.success > 0 ? () =>
      saveBatchFile(`batch-${batch.id}-delivery.csv`, new Blob([maasDemoDeliveryCsv(batch)], { type: 'text/csv;charset=utf-8' })) : undefined;
  const failureDetails = batch.failureDetails ?? [];
  const sampleFailureFile = batch.demoArtifactFiles?.failed;
  const failureFile = sampleFailureFile ??
    (batch.failed > 0 && failureDetails.length
      ? { name: `batch-${batch.id}-error.csv`, get text() { return serializeCsv([
        ['数据主键', '错误说明'], ...failureDetails.map(row => [row.rowkey, row.message]),
      ]); } } : undefined);
  const unprocessed = batch.total < 0 ? undefined : Math.max(0, batch.total - batch.success - batch.failed - batch.filtered);
  const exceptionGroups = [
    { label: '失败', count: batch.failed, file: failureFile },
    { label: '被过滤', count: batch.filtered, file: batch.demoArtifactFiles?.filtered },
    { label: '未处理', count: unprocessed },
  ];
  const pendingRoutes = execution?.pendingRoutes;
  const exportSnapshot = () => {
    const snapshot = {
      localPrototype: true,
      exportedAt: new Date().toISOString(),
      batch: {
        id: batch.id,
        projectId: batch.projectId,
        name: batch.name,
        workflow: batch.workflow,
        status: batch.status,
        counts: { total: batch.total, success: batch.success, failed: batch.failed, filtered: batch.filtered },
        progress: batch.progress,
        cost: batch.cost,
        createdAt: batch.createdAt,
        updatedAt: batch.updatedAt,
        inputResource: batch.inputResource,
        deliveryResource: batch.deliveryResource ?? null,
        nodes: batch.nodes,
        batchIssues: batch.batchIssues ?? [],
        failureDetails: batch.failureDetails ?? [],
      },
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `batch-${batch.id}-snapshot.json`; anchor.click(); URL.revokeObjectURL(url);
    msg.success("批次快照已导出");
  };
  const changeStatus = (status: BatchStatus, action: string) => {
    if (execution) { execution.onAction(action); return; }
    try {
      if (maasDemo) {
        if (maasDemo.keyLimit) {
          msg.warning({ key: 'maas-key-limit', content: 'MAAS 租户 Key 已达上限（500/500），本次未发起模型调用。' });
          return;
        }
        maasDemo.onAction(action);
        return;
      }
      if (action === '结束') { writeWorkspace(finishStandaloneBatch(readWorkspace(), batch.id)); return; }
      if (action === '重试') {
        const current = readWorkspace();
        const latest = current.batches.find(row => row.id === batch.id);
        if (!latest?.nodes.length) { msg.warning('没有可重试的节点'); return; }
        const target = prepareBatchRetry(latest, latest.nodes[0].seq);
        writeWorkspace({ ...current, batches: current.batches.map(row => row.id === target.id ? target : row) });
        return;
      }
      if ((action === '开始' || action === '启动') && hasBlockingBatchIssues(batch)) { msg.error('请先修复批次总体问题并重新校验'); return; }
      const target = { ...batch, nodes: batch.nodes.map(node => ({ ...node, status: action === '暂停' && node.status !== '已完成' ? '已暂停' as const : node.status })), status, updatedAt: new Date().toISOString() };
      if (action === '开始' || action === '启动') {
        enableSimulation(target);
        if (target.total < 1) { msg.warning('请先配置有效的输入数量'); return; }
      }
      updateBatch(target);
    } catch (error) { msg.error(error instanceof Error ? error.message : '操作失败，请重试'); }
  };
  const actions = [
    { title: "开始", icon: <PlayCircleOutlined />, enabled: batch.status === "初始化" && !hasBlockingBatchIssues(batch), status: "运行中" },
    { title: "暂停", icon: <PauseCircleOutlined />, enabled: batch.status === "运行中", status: "已暂停" },
    { title: "启动", icon: <PlayCircleOutlined />, enabled: batch.status === "已暂停" && !hasBlockingBatchIssues(batch), status: "运行中" },
    { title: "结束", icon: <StopOutlined />, enabled: canFinishBatch(batch), status: "已结束" },
    { title: "重试", icon: <RedoOutlined />, enabled: canRetryBatch(batch), status: "运行中" },
  ] as const;
  const costNode = typeof costTarget === "number" ? batch.nodes.find(node => node.seq === costTarget) : undefined;
  const costRows = typeof costTarget === "number" ? batch.nodeCostResources?.[costTarget] ?? [] : batch.costResources ?? [];
  const costAmount = costRows.length || execution?.runtimeDetails ? costNode ? costNode.cost : batch.cost : "¥ 0.00";
  const maasCosts = costTarget === 'batch' ? maasCostSnapshot : undefined;
  const streamingCosts = costTarget === 'batch' && Boolean(execution?.maasTimeQuery);
  const showsMaas = costTarget === 'batch' && Boolean(maasDemo || streamingCosts);
  const pullStatus = maasCosts?.status;
  const remaining = pullStatus ? pullStatus.total - pullStatus.completed : 0;
  const downloadMaasCosts = async () => {
    if (!maasCosts || !pullStatus?.total || exportingMaasCosts) return;
    setConfirmMaasExport(false);
    setExportingMaasCosts(true);
    try {
      const file = await maasCostDetailsCsv([{ batch, costs: maasCosts }]);
      saveBatchFile(`batch-${batchId}-maas-cost-details.csv`, file);
      msg.success(`已开始下载 ${n(pullStatus.total)} 条请求明细`);
    } catch {
      msg.error('明细生成失败，请重试');
    } finally {
      setExportingMaasCosts(false);
    }
  };
  const costTable = <Table
    size={showsMaas ? "small" : "middle"}
    pagination={false}
    rowKey="name"
    dataSource={costRows}
    scroll={showsMaas ? { x: 520 } : undefined}
    columns={[
      { title: "资源", dataIndex: "name" },
      { title: "用量", dataIndex: "usage" },
      { title: "单价 (micro_yuan)", dataIndex: "price" },
      { title: "预估成本", dataIndex: "cost" },
    ]}
  />;
  const info = [["批次 ID", String(batch.id)], ["工作流名称", batch.workflow], ["批次名称", batch.name], ["交付数据量", n(batch.total)], ["成功数量", n(batch.success)], ["失败数量", n(batch.failed)], ["已过滤数量", n(batch.filtered)], ["交付素材", batch.material], ["创建时间", batch.createdAt], ["更新时间", batch.updatedAt], ["项目名称", projectName], ["MasterIP", "-"]];

  return <div className={'hawk-batch-page' + (execution ? ' hawk-batch-embedded' : '')}>
    {contextHolder}
    {breadcrumb}
    <div className={`hawk-batch-header${execution?.showRunClock ? ' has-run-clock' : ''}`}>
      <div className="hawk-batch-header-top">
        <div className="hawk-batch-heading">批次详情<span style={{ color: pill.color, background: pill.bg }}>{batch.status}</span></div>
        <Space size={10} wrap>
          <Select aria-label="通知强度" value={batch.notice} open={noticeOpen} onOpenChange={setNoticeOpen} prefix="通知强度:" style={{ width: 190 }} onChange={notice => { setNoticeOpen(false); if (updateBatch({ notice })) msg.success("通知强度已应用于本次演示"); }} popupRender={menu => <>{menu}<Divider style={{ margin: '4px 0' }} /><Button type="text" block onClick={() => { setNoticeOpen(false); setAlarmOpen(true); }}>梯度告警</Button></>} classNames={{ popup: { root: "hawk-notice-menu" } }} options={["飞书消息", "飞书加急", "短信加急", "电话加急"].map(value => ({ value, label: value }))} />
          {mapping && <Button onClick={() => { setThroughputOpen(false); setMappingOpen(true); }}>字段映射</Button>}
          <Button onClick={() => { setDraftFields([...(batch.outputFields ?? [])]); setFieldsOpen(true); }}>输出字段</Button>
          <Button onClick={() => { configForm.setFieldsValue({ ...DEFAULT_CONFIG, ...batch.systemConfig, redis: { ...DEFAULT_CONFIG.redis, ...batch.systemConfig?.redis } }); setConfigOpen(true); }}>配 置</Button>
        </Space>
      </div>
      {(maasDemo || (execution && execution.showBatchCaption !== false)) && <div className="hawk-batch-executor-caption"><strong>{batch.name}</strong><span>批次 ID {batch.id} · {batch.workflow}</span></div>}
      <div className="hawk-batch-metrics-cost">
        <div className="hawk-batch-metrics">{[[n(batch.total), "总数", "#111827"], [n(batch.success), "成功", "#52c41a"], [n(batch.failed), "失败", "#ff4d4f"], [n(batch.filtered), "已过滤", "#faad14"], ...(execution?.runtimeDetails && batch.total >= 0 ? [[n(Math.max(0,batch.total - batch.success - batch.failed - batch.filtered)), "未处理", "#68717b"]] : [])].map(([value, label, color]) => <div key={label}><strong style={{ color }}>{value}</strong><span>{label}</span></div>)}</div>
        <div className="hawk-batch-runtime-cost">
        {execution?.showRunClock && <div className="hawk-batch-runtime"><span title="只累计实际处理数据的时间；成功＋失败＋过滤等于已知输入总数时停表。等待新数据仍可保持运行中，时长不增长。">实际运行时长 ⓘ</span><strong aria-label="批次实际运行时长">{execution.activeRunMs === undefined ? '—' : [Math.floor(execution.activeRunMs / 3600000), Math.floor(execution.activeRunMs / 60000) % 60, Math.floor(execution.activeRunMs / 1000) % 60].map(value => String(value).padStart(2, '0')).join(':')}</strong></div>}
        <div className="hawk-batch-estimate"><span>{execution?.runtimeDetails ? '批次实际成本' : '批次预估成本'}</span><div><strong>{batch.cost === "-" ? "¥ 0.00" : batch.cost}</strong><Button type="link" onClick={() => openCostDetails("batch")}>查看成本详情 <RightOutlined /></Button></div></div>
        </div>
      </div>
      <div className="hawk-batch-header-bottom">
        <div className="hawk-batch-progress-links">
          <div className="hawk-batch-progress">{[[batch.success, "#52c41a"], [batch.filtered, "#faad14"], [batch.failed, "#ff4d4f"]].map(([value, color]) => <span key={color} style={{ background: color as string, width: batch.total > 0 ? Math.max(0, Number(value)) / batch.total * 100 + "%" : "0%" }} />)}</div>
          <Space size={14} className="hawk-batch-progress-tools">
            {execution?.pendingRoutes && <Button type="link" onClick={execution.pendingRoutes.onOpen}>分流未处理 {execution.pendingRoutes.count} 条</Button>}
            <Button type="link" onClick={() => setFailureDetailsOpen(true)} disabled={batch.failed <= 0 && !batch.batchIssues?.length && !batch.failureDetails?.length}>失败详情</Button>
            <Button type="link" onClick={exportSnapshot}>快照导出</Button>
            {!maasDemo && deliveryDemo && <DeliveryControls batchId={batchId} />}
          </Space>
        </div>
        <Space className="hawk-batch-actions" size={10} wrap>
          {execution?.batchControl ?? actions
            .filter(action => !execution?.runtimeDetails && (execution?.runMode !== 'stream' || ['暂停', '启动', '重试'].includes(action.title)))
            .map(action => action.title === "结束" && !maasDemo
              ? <FinishControl key={action.title} batchId={batch.id} disabled={execution ? !execution.canAction(action.title) : !action.enabled}
                onFinish={() => changeStatus(action.status, action.title)} />
              : <Button key={action.title} icon={action.icon} disabled={maasDemo ? !maasDemo.canAction(action.title) : execution ? !execution.canAction(action.title) : !action.enabled}
                onClick={() => changeStatus(action.status, action.title)}>{action.title}</Button>)}
        </Space>
      </div>
    </div>
    <BatchCommonControls batch={batch} onUpdate={updateBatch} alarmOpen={alarmOpen} onAlarmOpenChange={setAlarmOpen}
      detailsOpen={failureDetailsOpen} onDetailsOpenChange={setFailureDetailsOpen}
      onLocateNode={seq => { setThroughputOpen(false); setConfigNodeSeq(seq); }}
      allowFailureRetry={!maasDemo} />
    <div className="hawk-batch-graph" ref={graphRef} onPointerDown={event => {
      if ((event.target as HTMLElement).closest("button, a, .hawk-batch-minimap")) return;
      drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, offsetX: offset.x, offsetY: offset.y }; event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => { const current = drag.current; if (current?.pointerId === event.pointerId) setOffset({ x: current.offsetX + event.clientX - current.x, y: current.offsetY + event.clientY - current.y }); }} onPointerUp={event => { drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={() => { drag.current = null; }}>
      <Popover title={null} trigger="click" placement="bottomLeft" content={<div className="hawk-batch-info">{info.map(([label, value]) => <div key={label}><span>{label}</span><span>{value}</span></div>)}</div>}><Button className="hawk-batch-info-button">批次信息 <CaretRightOutlined /></Button></Popover>
      {(!execution || execution.runtimeDetails) && <Button className="hawk-batch-throughput-button" disabled={!execution?.runtimeDetails && !batch.nodes.length}
        onClick={() => { setConfigNodeSeq(undefined); setThroughputOpen(true); }}>节点运行详情</Button>}
      {boundary ? <div className="hawk-batch-graph-empty">
        <section className="hawk-batch-boundary">
          <span>{batch.inputFromBatchId ? '分支交付' : '输入分流'}</span>
          <strong>{batch.name}</strong>
          {mapping ? <Button size="small" onClick={() => setMappingOpen(true)}>查看输入节点配置</Button> :
            <span>按中继条件派发到下游批次</span>}
        </section>
      </div> : !batch.nodes.length && <div className="hawk-batch-graph-empty">此发布版本仅保留摘要，暂无节点快照</div>}
      <div className="hawk-batch-scene" style={{ width: graphWidth, height: graphHeight, transform: "translate(" + offset.x + "px," + offset.y + "px) scale(" + scale + ")" }}>
        <svg className="hawk-batch-edges" width={graphWidth} height={graphHeight}>{batch.nodes.slice(0, -1).map((node, index) => {
          const current = position(index), next = position(index + 1); const sameRow = current.y === next.y;
          const startX = sameRow ? current.x + NODE_W : current.x + NODE_W / 2, startY = sameRow ? current.y + NODE_H / 2 : current.y + NODE_H;
          const endX = sameRow ? next.x : next.x + NODE_W / 2, endY = sameRow ? next.y + NODE_H / 2 : next.y;
          const d = sameRow ? "M" + startX + " " + startY + " H" + endX : "M" + startX + " " + startY + " V" + (startY + 40) + " H" + endX + " V" + endY;
          return <g key={node.seq}><path d={d} fill="none" stroke="#475569" strokeWidth="1.4" strokeDasharray="4 4" strokeLinejoin="round" /><circle cx={startX} cy={startY} r={4.5} fill="#334155" /><circle cx={endX} cy={endY} r={4.5} fill="#334155" /></g>;
        })}</svg>
        {batch.nodes.map((node, index) => <div key={node.seq} style={{ position: "absolute", left: position(index).x, top: position(index).y }}><FlowNodeCard node={node} selected={configNodeSeq === node.seq} onConfigure={() => { setThroughputOpen(false); setConfigNodeSeq(node.seq); }} retryEnabled={!maasDemo && !execution && canRetryBatch(batch)} onCost={() => openCostDetails(node.seq)} onRetry={() => { try { const w = readWorkspace(), current = w.batches.find(b => b.id === batch.id)!; const target = prepareBatchRetry(current, node.seq); writeWorkspace({ ...w, batches: w.batches.map(b => b.id === batch.id ? target : b) }); } catch (e) { msg.error(e instanceof Error ? e.message : "重试准备失败"); } }} /></div>)}
      </div>
      <div className="hawk-batch-zoom"><Button aria-label="缩小画布" type="text" size="small" icon={<MinusOutlined />} onClick={() => zoom(scale - 0.1)} /><span>{Math.round(scale * 100)}%</span><Button aria-label="放大画布" type="text" size="small" icon={<PlusOutlined />} onClick={() => zoom(scale + 0.1)} /><Button aria-label="适应画布" type="text" size="small" icon={<ExpandOutlined />} onClick={fitView} /></div>
      {!maasDemo && <BatchDiagnosisButton projectId={batch.projectId} batchId={batch.id} />}
      <button className="hawk-batch-minimap" aria-label="小地图：适应画布" onClick={fitView}><svg viewBox={"-30 -30 " + (graphWidth + 60) + " " + (graphHeight + 60)}>{batch.nodes.map((node, index) => <rect key={node.seq} x={position(index).x} y={position(index).y} width={NODE_W} height={NODE_H} rx={8} fill="#fff" stroke="#cbd5e1" strokeWidth={4} />)}<rect x={-offset.x / scale} y={-offset.y / scale} width={viewport.width / scale} height={viewport.height / scale} fill="none" stroke="#91caff" strokeWidth={3} /></svg></button>
    </div>
    <div className="hawk-batch-resources">
      <div className="hawk-batch-resource-input"><span>输入资源</span><Typography.Text ellipsis={{ tooltip: batch.inputResource }}>{batch.inputResource || (execution?.waiting ? '等待前置批次产出' : execution ? '待配置输入' : '-')}</Typography.Text><Tooltip title="复制输入资源"><Button aria-label="复制输入资源" type="text" size="small" icon={<CopyOutlined />} disabled={!batch.inputResource} onClick={() => copy(batch.inputResource)} /></Tooltip><Tooltip title="导出本地资源元数据 JSON"><Button aria-label="导出输入资源元数据" type="text" size="small" icon={<DownloadOutlined />} onClick={downloadInput} /></Tooltip><Button aria-label="编辑输入资源" type="text" size="small" icon={<EditOutlined />} disabled={configurationReadOnly} onClick={() => { if (execution) { execution.onEditInput(); return; } setInputValue(batch.inputResource); setInputOpen(true); }} /></div>
      <div className="hawk-batch-resource-delivery">
        <span>交付文件</span><Typography.Text className="hawk-batch-delivery-resource" ellipsis={{ tooltip: batch.deliveryResource }}>{batch.deliveryResource || "暂无交付文件"}</Typography.Text>
        {batch.deliveryResource && <>
          <Button aria-label="复制交付资源" type="text" size="small" icon={<CopyOutlined />} onClick={() => copy(batch.deliveryResource!)} />
        </>}
        {downloadDeliveryFile && <Button aria-label="下载交付文件" type="link" size="small" icon={<DownloadOutlined />} onClick={downloadDeliveryFile}>下载</Button>}
      </div>
      <section className="hawk-batch-failure-files">
        <Button className="hawk-batch-resource-failed" aria-expanded={failureRecordsOpen}
          onClick={() => setFailureRecordsOpen(open => !open)}>
          失败&amp;被过滤&amp;未处理记录 <CaretRightOutlined rotate={failureRecordsOpen ? 90 : 0} />
        </Button>
        {failureRecordsOpen && <div className="hawk-batch-failure-files-content" aria-label="异常记录">
          {exceptionGroups.map(({ label, count, file }) => <div key={label}>
            <span>{label}</span><Typography.Text>{count === undefined || count < 0 ? '数量待确认' : `${n(count)} 条`}</Typography.Text>
            {file && <Button aria-label={`下载${label}文件`} type="link" onClick={() =>
              saveBatchFile(file.name, new Blob([file.text], { type: 'text/csv;charset=utf-8' }))}>下载</Button>}
          </div>)}
          {(failureDetails.length > 0 || Boolean(batch.batchIssues?.length)) && <Button type="link" onClick={() => {
            setFailureRecordsOpen(false);
            setFailureDetailsOpen(true);
          }}>查看失败详情</Button>}
          {pendingRoutes && <Button type="link" onClick={() => {
            setFailureRecordsOpen(false);
            pendingRoutes.onOpen();
          }}>查看分流未处理（{pendingRoutes.count} 条）</Button>}
        </div>}
      </section>
    </div>
    {!maasDemo && !deliveryDemo && linkedExportRecord && <DeliveryControls batchId={batchId} showActions={false} />}
    {!maasDemo && <BatchDeliveryStatus batchId={batch.id} />}
    {throughputOpen && <NodeThroughputDrawer
      batch={longThroughputDemo ? { ...batch, nodeSpeedSettings } : batch}
      demo={throughputDemo} longDemo={longThroughputDemo} overview={execution?.runtimeDetails}
      onSave={saveNodeSpeedSettings} onClose={() => { setThroughputOpen(false); dismissLinkedPanel('throughput'); }} />}
    {configNode && <BatchNodeConfigDrawer key={configNode.seq + ':' + showMapping} node={configNode}
      mapping={configNode.seq === entryNode.seq ? mapping : undefined} openAdvanced={showMapping} onMap={saveMapping}
      settings={nodeSpeedSettings?.[configNode.seq]} demo={throughputDemo}
      editable={throughputDemo || Boolean(nodeSpeedSettings)}
      onSave={settings => saveNodeSpeedSettings({ ...nodeSpeedSettings, [configNode.seq]: settings })}
      onClose={closeNode} />}
    <Modal title="输出字段" open={fieldsOpen} width={560} okText="保 存" cancelText="取 消" onCancel={() => setFieldsOpen(false)} onOk={() => { if (draftFields.some(value => !value)) { msg.warning("请选择输出字段或删除空行"); return; } const used = [...requiredOutputs].find(field => !draftFields.includes(field)); if (used) { msg.warning('「' + used + '」用于分支判断或下游映射，请保留该字段。'); return; } if (!updateBatch({ outputFields: draftFields as string[] })) return; setFieldsOpen(false); msg.success("输出字段已应用于本次演示"); }}>
      <Typography.Text type="secondary">共 {draftFields.length} 项{requiredOutputs.size > 0 && ' · 分支判断或映射依赖 ' + [...requiredOutputs].join('、')}</Typography.Text>
      <div className="hawk-batch-fields">{draftFields.map((field, index) => <div key={index}><Select aria-label={"输出字段 " + (index + 1)} showSearch value={field} placeholder="请选择输出字段" options={availableFields.filter(value => value === field || !draftFields.includes(value)).map(value => ({ value, label: value }))} onChange={value => setDraftFields(previous => previous.map((item, i) => i === index ? value : item))} /><Button aria-label={"删除输出字段 " + (index + 1)} danger type="text" icon={<DeleteOutlined />} onClick={() => setDraftFields(previous => previous.filter((_, i) => i !== index))} /></div>)}</div>
      <Button type="dashed" block icon={<PlusOutlined />} disabled={draftFields.length >= availableFields.length} onClick={() => setDraftFields(previous => [...previous, undefined])}>新增输出字段</Button>
    </Modal>
    <Modal title={configurationReadOnly ? '系统配置（只读）' : '系统配置'} className="hawk-batch-config" open={configOpen} width={560} okText="保存配置" cancelText="取 消" footer={configurationReadOnly ? <Button onClick={() => setConfigOpen(false)}>关闭</Button> : undefined} onCancel={() => setConfigOpen(false)} onOk={() => { if (configurationReadOnly) return; return configForm.validateFields().then(systemConfig => { if (!updateBatch({ systemConfig })) return; setConfigOpen(false); msg.success("系统配置已应用于本次演示"); }); }}>
      <Typography.Text type="secondary">{configurationReadOnly ? '批次已启动，当前生效配置仅供查看；修改输入或链路请创建新的执行实例。' : '系统配置请谨慎修改'}</Typography.Text>
      <Form disabled={configurationReadOnly} form={configForm} labelCol={{ flex: "144px" }} wrapperCol={{ flex: 1 }} labelAlign="left" colon={false}>
        <Form.Item name="primaryKey" label="主键" rules={[{ required: true }]}><Select options={availableFields.map(value => ({ value, label: value }))} /></Form.Item>
        <Form.Item name="batchQps" label="批次QPS"><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
        <Form.Item name="reusePod" label="复用POD" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="emptyOutput" label="使用空输出" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item label="redis"><div className="hawk-batch-config-group"><Form.Item name={["redis", "addr"]} label="地址"><Input /></Form.Item><Form.Item name={["redis", "password"]} label="密码"><Input.Password /></Form.Item><Form.Item name={["redis", "db"]} label="数据库"><InputNumber min={0} /></Form.Item><Form.Item name="singleInstance" label="使用单实例" valuePropName="checked"><Switch /></Form.Item></div></Form.Item>
        <Form.Item name="memoryBoost" label="内存加速" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="memoryPercent" label="内存加速百分比"><InputNumber min={0} max={100} style={{ width: "100%" }} /></Form.Item>
        <Form.Item name="streaming" label="流式处理" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="circleOutput" label="输出到圈选集" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="customCid" label="用户自定义cid名称"><Input placeholder="请输入用户自定义cid名称" /></Form.Item>
        <Form.Item label="输出JSONL"><div className="hawk-batch-config-group"><Form.Item name="jsonl" valuePropName="checked" label="启用"><Switch /></Form.Item><Form.Item name="jsonlFields" label="字段"><Select mode="multiple" options={availableFields.map(value => ({ value, label: value }))} /></Form.Item><Form.Item name="jsonlFilename" label="文件名"><Input /></Form.Item></div></Form.Item>
        <Form.Item label="输出JSON"><div className="hawk-batch-config-group"><Form.Item name="json" valuePropName="checked" label="启用"><Switch /></Form.Item><Form.Item name="jsonFields" label="字段"><Select mode="multiple" options={availableFields.map(value => ({ value, label: value }))} /></Form.Item><Form.Item name="jsonFilenameField" label="文件名字段"><Select allowClear options={availableFields.map(value => ({ value, label: value }))} /></Form.Item></div></Form.Item>
        <Form.Item name="collectionType" label="圈选集类型"><Select options={["图片", "视频", "音频", "文本", "其他"].map(value => ({ value, label: value }))} /></Form.Item>
      </Form>
    </Modal>
    <Modal
      className={showsMaas ? "hawk-batch-cost-modal hawk-maas-cost-modal" : "hawk-batch-cost-modal"}
      title={<div>{costTarget === "batch" ? "批次成本详情" : "工作流节点成本详情"}<div className="hawk-batch-cost-title-detail">{costNode?.name ?? batch.name}</div></div>}
      open={costOpen}
      width={showsMaas ? 900 : 1100}
      centered={showsMaas}
      destroyOnHidden={streamingCosts}
      onCancel={() => setCostOpen(false)}
      footer={<Button type="primary" onClick={() => setCostOpen(false)}>知道了</Button>}
    >
      {showsMaas ? <div className="hawk-cost-cards">
        <section className="hawk-cost-card" aria-label="平台资源预估成本">
          <header className="hawk-cost-card-heading">
            <h3>平台资源预估成本</h3>
          </header>
          <div className="hawk-cost-card-metrics">
            <div><span>预估总额</span><strong>{costAmount}</strong></div>
          </div>
          <div className="hawk-cost-card-table">{costTable}</div>
          <p className="hawk-cost-card-note"><InfoCircleOutlined />按供应商参考价和用量估算，最终金额以实际结算为准。</p>
        </section>
        {streamingCosts && <MaasStreamCost tenant={projectName} />}
        {maasCosts && pullStatus && <section className="hawk-cost-card hawk-cost-card-maas" aria-label="MAAS 费用">
          <header className="hawk-cost-card-heading">
            <Space size={[8, 4]} wrap><h3>MAAS 费用</h3><Tag color="blue">{MAAS_PRICE_LABEL}</Tag></Space>
            <Button type="primary" icon={<DownloadOutlined />} loading={exportingMaasCosts} disabled={!pullStatus.total} onClick={() => {
              if (remaining) setConfirmMaasExport(true);
              else void downloadMaasCosts();
            }}>导出全量数据</Button>
          </header>
          <div className="hawk-cost-card-metrics">
            <div><span>{remaining ? '已统计费用' : '费用总额'}</span><strong>{remaining && !pullStatus.completed ? '—' : maasMoney(pullStatus.amountMicros)}</strong></div>
            <div><span>请求总数</span><strong>{n(pullStatus.total)} <small>条</small></strong></div>
          </div>
          {pullStatus.total > 0 && <div className="hawk-cost-card-status">
            <div><strong>数据记录</strong><span>已补齐 {n(pullStatus.completedRows)} 条，还差 {n(pullStatus.remainingRows)} 条</span></div>
            {remaining > 0 && <div>
              <strong>请求费用</strong>
              <span>已匹配 {n(pullStatus.completed)} 条，待出账 {n(remaining)} 条</span>
              <Progress aria-label="请求费用匹配进度" percent={pullStatus.percent} size="small" />
              <span>预计还需约 {pullStatus.remainingSeconds >= 60 ? `${Math.ceil(pullStatus.remainingSeconds / 60)} 分钟` : `${pullStatus.remainingSeconds} 秒`}</span>
            </div>}
            {remaining > 0 && <div className="hawk-maas-pending-note"><InfoCircleOutlined />部分费用尚未出账，重新打开可查看最新进度。</div>}
          </div>}
        </section>}
      </div> : <>
        <div className="hawk-batch-cost-layout">
          <aside className="hawk-batch-cost-summary"><span>{execution?.runtimeDetails ? '模拟实际成本' : '预估成本'}</span><strong>{costAmount}</strong><p>{execution?.runtimeDetails ? costNode ? '该节点暂无独立成本明细。' : '当前批次在本地模拟中已发生的费用。' : '按供应商参考价和已记录用量动态更新。'}</p></aside>
          <div className="hawk-batch-cost-details">
            <div className="hawk-batch-cost-caption"><strong>资源明细</strong><span>{costRows.length} 项资源</span></div>
            {costTable}
          </div>
        </div>
        <div className="hawk-batch-cost-note">{execution?.runtimeDetails ? '资源级真实结算数据待接入。' : 'ⓘ　平台资源费用按供应商参考价格和用量估算，最终金额以实际结算结果为准。'}</div>
      </>}
    </Modal>
    <Modal title="费用尚未出齐，仍要导出？" open={confirmMaasExport} width={470}
      cancelText="暂不导出" okText="继续导出" onCancel={() => setConfirmMaasExport(false)}
      onOk={() => { void downloadMaasCosts(); }}>
      <Typography.Paragraph>还有 <strong>{n(remaining)}</strong> 条请求待出账。本次仍将导出全部 <strong>{n(pullStatus?.total ?? 0)}</strong> 条请求，待出账记录的费用为留空状态。</Typography.Paragraph>
    </Modal>
    <Modal title="编辑输入资源" open={inputOpen} okText="保 存" cancelText="取 消" onCancel={() => setInputOpen(false)} onOk={() => { if (configurationReadOnly) return; if (!updateBatch({ inputResource: inputValue.trim() })) return; setInputOpen(false); msg.success("输入资源已应用于本次演示"); }}><Input value={inputValue} onChange={event => setInputValue(event.target.value)} placeholder="请输入 CID 或资源地址" /><Typography.Text type="secondary">仅更新本地原型中的资源引用。</Typography.Text></Modal>
  </div>;
}
