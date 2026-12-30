"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/demo-navigation";
import { Breadcrumb, Button, Card, Descriptions, Input, message, Modal, Select, Space, Table, Tag, Tooltip, Typography } from "antd";
import { DatabaseOutlined, DownloadOutlined, EyeOutlined, InfoCircleOutlined, PlusOutlined, ReloadOutlined, StarFilled, StarOutlined, ThunderboltOutlined } from "@ant-design/icons";
import type { ColumnsType } from "antd/es/table";
import { CREATED_AT_OPTIONS } from "../data/mock-projects";
import { BATCH_STATUS_COLOR, WORKFLOW_OPTIONS, type BatchRow } from "../data/mock-batches";
import { ExecutorComposer } from "../pipeline/executor-composer";
import { publishedFlows, readWorkspace, saveExecutor, useWorkspace, writeWorkspace, matchesCreatedAt } from "../data/local-workspace";
import { relayPendingCid } from '../data/executor-branch-run';
import { recommendedExecutorTemplates } from '../data/executor-topology';
import { BatchCreateDialog, CostDialog, ProjectEditDialog, ResourceDialogs } from "./project-dialogs";
import { ProjectOtherBatches } from './project-other-batches';
import { ProjectExecutors } from './project-executors';
import { readPmcBridge, pmcReturnUrl } from "../data/pmc-bridge";
import { finishStandaloneBatch } from '../data/workspace-runtime';
import { canFinishBatch, canRetryBatch, hasBlockingBatchIssues, prepareBatchRetry } from '../data/batch-common';
import { canViewProject, UNAVAILABLE } from '../data/message-center';
import { useDemoAccount } from '../message-center';
import { showDiagnosisHistory } from '../diagnoser';
import { batchArtifacts, isDownloadable } from '../data/batch-artifacts';
import { DOWNLOAD_BATCH_IDS } from '../data/batch-experience-demos';
import { withBatchDownloadExamples } from '../data/batch-download-examples';
import { prepareOperatorDemo, OPERATOR_DEMO_PROJECT } from '../data/operator-policy-demos';
import { BatchArtifactMenu, BatchDownloadDrawer } from './batch-downloads';
import { MAAS_EXAMPLE, MAAS_PRICE_LABEL, MAAS_PROJECT_BATCH_IDS, MAAS_PROJECT_ID, maasBatchPath, maasDemoBatch, maasMoney, maasRun, useMaasLedger } from '../data/maas-cost-demo';
import { ProjectMaasExport } from './project-maas-export';

export function ProjectDetailPage() {
  const query = useSearchParams();
  const projectId = Number(query.get('id') ?? '234');
  const example = query.get('example');
  const panel = projectId === 234 && (
    example === 'downloads' && ['single-download', 'batch-download'].includes(query.get('panel') ?? '') ||
    example === 'workflow-inputs' && query.get('panel') === 'create'
  ) ? query.get('panel') : null;
  const activePanel = projectId === OPERATOR_DEMO_PROJECT && query.get('operatorDemo') === 'existing-batch'
    ? 'existing-batch' : panel;
  return <ProjectDetailContent key={`${projectId}:${activePanel}`} projectId={projectId} panel={activePanel} />;
}

function ProjectDetailContent({ projectId, panel }: { projectId: number; panel: string | null }) {
  const query = useSearchParams(), router = useRouter(), workspace = useWorkspace();
  const account = useDemoAccount();
  const project = workspace.projects.find(row => row.id === projectId);
  const permitted = canViewProject(account, project);
  const showMaasDemo = projectId === MAAS_PROJECT_ID && query.get('example') === MAAS_EXAMPLE;
  const { ledger: maasLedger, costs: maasCost } = useMaasLedger(showMaasDemo && permitted);
  const tenantSetupDemo = ['tenant-setup', 'unbound'].includes(query.get('maasState') ?? '');
  const showDownloadExample = query.get('example') === 'downloads';
  useEffect(() => {
    if (!showDownloadExample || projectId !== 234 || !permitted) return;
    const current = readWorkspace();
    const next = withBatchDownloadExamples(current);
    if (next !== current) writeWorkspace(next);
  }, [projectId, permitted, showDownloadExample]);
  const bridge = readPmcBridge(query);
  const bridgeRequest = bridge?.requestId;
  const requestedCid = query.get('pendingCid');
  const pendingSource = requestedCid ? workspace.batches.find(batch => batch.projectId === projectId && relayPendingCid(batch.id) === requestedCid) : undefined;
  const sourceExecutor = pendingSource && workspace.executors.find(executor => executor.id === pendingSource.executorId);
  const pendingStage = sourceExecutor?.branchRun?.stages[sourceExecutor.runtime?.batchIds.indexOf(pendingSource!.id) ?? -1];
  const pendingRecords = pendingStage?.pendingRoutes ?? [];
  const pendingCount = pendingRecords.length;
  const pendingCid = pendingCount ? requestedCid : null;
  const activeTab = ['executors', 'others'].includes(query.get('tab') ?? '') ? query.get('tab')! : 'batches';
  const [editOpen, setEditOpen] = useState(false); const [executorOpen, setExecutorOpen] = useState(false);
  useEffect(() => { if (bridgeRequest || pendingCid) queueMicrotask(() => setExecutorOpen(true)); }, [bridgeRequest, pendingCid]);
  const [keyword, setKeyword] = useState(panel === 'single-download' ? String(DOWNLOAD_BATCH_IDS[0]) : ""); const [createdAt, setCreatedAt] = useState("所有时间"); const [workflow, setWorkflow] = useState<string>();
  const [statusFilter, setStatusFilter] = useState<BatchRow["status"]>();
  const [selectingBatches, setSelectingBatches] = useState(panel === 'batch-download');
  const [downloadOpen, setDownloadOpen] = useState(panel === 'batch-download');
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>(panel === 'batch-download' ? DOWNLOAD_BATCH_IDS : []); const [batchOpen, setBatchOpen] = useState(panel === 'create'); const [cloneSource, setCloneSource] = useState<BatchRow>();
  const [resourceOpen, setResourceOpen] = useState(false); const [historyOpen, setHistoryOpen] = useState(false); const [costOpen, setCostOpen] = useState(false); const [costBatch, setCostBatch] = useState<BatchRow>();
  const [operation, setOperation] = useState<{ ids: number[]; op: string } | null>(null); const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(10);
  const [msg, holder] = message.useMessage();
  useEffect(() => {
    if (panel !== 'existing-batch' || !permitted) return;
    let active = true;
    void prepareOperatorDemo('existing-batch').then(() => {
      if (active) setBatchOpen(true);
    }).catch(error => { if (active) msg.error(error.message); });
    return () => { active = false; };
  }, [panel, permitted, msg]);
  const projectBatches = showMaasDemo && tenantSetupDemo ? [] : workspace.batches.filter(row => row.projectId === projectId);
  const projectRows = projectBatches.filter(row => !row.executorId)
    .map(row => showMaasDemo && MAAS_PROJECT_BATCH_IDS.includes(row.id) ? maasDemoBatch(maasRun(maasLedger, row.id), row) : row);
  const rows = projectRows.filter(row =>
    (!keyword.trim() || String(row.id).includes(keyword.trim()) || row.name.includes(keyword.trim())) &&
    (!workflow || row.workflow === workflow) && (!statusFilter || row.status === statusFilter) &&
    matchesCreatedAt(row.createdAt, createdAt));
  const downloadRows = projectRows.filter(row => selectedRowKeys.includes(row.id))
    .map(row => ({ id: row.id, name: row.name, files: batchArtifacts(row, workspace.exportJobs ?? []) }));
  const canDownloadSelected = downloadRows.some(row => row.files.some(isDownloadable));
  const numeric = (value: number) => value.toLocaleString();
  const columns: ColumnsType<BatchRow> = [
    { title: "批次ID", dataIndex: "id", width: 80 },
    { title: "批次名称", dataIndex: "name", width: 180, ellipsis: true },
    { title: "工作流", dataIndex: "workflow", width: 200, ellipsis: true },
    { title: "状态", dataIndex: "status", width: 90, render: (value: BatchRow["status"]) => <Tag color={BATCH_STATUS_COLOR[value]}>{value}</Tag> },
    { title: "总数量", dataIndex: "total", width: 100, render: numeric }, { title: "成功", dataIndex: "success", width: 100, render: numeric }, { title: "失败", dataIndex: "failed", width: 100, render: numeric }, { title: "已过滤", dataIndex: "filtered", width: 100, render: numeric },
    { title: "处理进度", dataIndex: "progress", width: 110, render: (value: number) => String(value) + "%" },
    { title: "预估成本", dataIndex: "cost", width: 110, render: (value: string, row) => <Space size={2}><Button type="text" size="small" aria-label={`查看批次 ${row.id} 成本详情`} icon={<EyeOutlined />} onClick={() => {
      if (showMaasDemo && MAAS_PROJECT_BATCH_IDS.includes(row.id)) { router.push(`${maasBatchPath(row.id)}&panel=cost`); return; }
      setCostBatch(row);
      setCostOpen(true);
    }} />{value}</Space> },
    { title: "创建时间", dataIndex: "createdAt", width: 180, sorter: (a, b) => a.createdAt.localeCompare(b.createdAt), showSorterTooltip: false },
    { title: "操作", fixed: "right", width: 320, render: (_, row) => <Space size={0}>{["开始", "暂停", "启动", "结束", "重试"].map(op => <Button type="link" size="small" key={op} style={{ paddingInline: 3, fontSize: 12 }} disabled={!allowed(row, op)} onClick={() => setOperation({ ids: [row.id], op })}>{op}</Button>)}<Button type="link" size="small" style={{ paddingInline: 3, fontSize: 12 }} onClick={() => router.push(row.executorId ? "/hawk/pipeline/executor?id=" + encodeURIComponent(row.executorId) : `/hawk/project/detail/${projectId}/batch/${row.id}${showMaasDemo && MAAS_PROJECT_BATCH_IDS.includes(row.id) ? `?example=${MAAS_EXAMPLE}` : ''}`)}>详情</Button><Button type="link" size="small" style={{ paddingInline: 3, fontSize: 12 }} onClick={() => { setCloneSource(row); setBatchOpen(true); }}>克隆</Button><BatchArtifactMenu batchName={row.name} files={batchArtifacts(row, workspace.exportJobs ?? [])} initialOpen={panel === 'single-download' && row.id === DOWNLOAD_BATCH_IDS[0]} /></Space> },
  ];
  if (!project || !canViewProject(account, project)) return <div style={{ padding: 20 }}><Card>{UNAVAILABLE}</Card></div>;
  const totalCost = projectBatches.reduce((sum, row) => sum + (Number(row.cost.replace(/[^0-9.-]/g, "")) || 0), 0);
  return <div className="hawk-project-detail" style={{ padding: 20 }}>{holder}
    <Breadcrumb style={{ marginBottom: 8 }} items={[{ title: <a onClick={() => router.push("/hawk/project")}>项目管理</a> }, { title: "项目详情" }]} />
    {bridge && <Card size="small" style={{ marginBottom: 16 }}><Space wrap><Typography.Text>来自项目中枢 · 创建执行器后可回传关联批次与状态。只添加一条工作流即可创建单批次执行器。</Typography.Text><Button onClick={() => window.location.assign(pmcReturnUrl(bridge, { status: 'cancelled' }))}>取消并返回编排</Button></Space></Card>}
    <Typography.Title level={4} style={{ margin: "0 0 24px", fontSize: 20, lineHeight: "32px" }}>项目详情</Typography.Title>
    <Card variant="borderless" title="基本信息" extra={<Space><Button type="link" onClick={() => showDiagnosisHistory(projectId)}>诊断记录</Button><Button type="link" onClick={() => setEditOpen(true)}>编辑</Button><Button type="text" icon={project.favorite ? <StarFilled style={{ color: "#faad14" }} /> : <StarOutlined />} onClick={() => { try { writeWorkspace({ ...workspace, projects: workspace.projects.map(row => row.id === projectId ? { ...row, favorite: !row.favorite } : row) }); } catch { msg.error("关注状态保存失败，请重试"); } }} /></Space>}>
      <Descriptions column={3} size="small"><Descriptions.Item label="项目名称">{project.name}</Descriptions.Item><Descriptions.Item label="项目负责人"><Tag color="blue">{project.owner}</Tag></Descriptions.Item><Descriptions.Item label="项目研发负责人">{(project.researchOwners ?? (project.researchOwner ? [project.researchOwner] : [])).map(name => <Tag color="green" key={name}>{name}</Tag>)}{!project.researchOwner && !project.researchOwners?.length && "-"}</Descriptions.Item><Descriptions.Item label="项目参与者">{project.participants.length ? project.participants.map(name => <Tag color="purple" key={name}>{name}</Tag>) : "-"}</Descriptions.Item><Descriptions.Item label="创建时间">{project.createdAt}</Descriptions.Item><Descriptions.Item label="项目预估金额"><Space size={4}><Tooltip title="按供应商参考价及当前已记录用量估算"><InfoCircleOutlined style={{ color: "#1677ff" }} /></Tooltip><strong>¥ {totalCost.toFixed(2)}</strong><EyeOutlined /><Button type="link" size="small" onClick={() => { setCostBatch(undefined); setCostOpen(true); }}>查看详情</Button></Space></Descriptions.Item>
        {showMaasDemo && <Descriptions.Item label="MAAS 租户" span={3}>
          <MaasProjectTenant key={String(tenantSetupDemo)} tenantName={project.name}
            initiallyBound={!tenantSetupDemo && Boolean(maasLedger.tenantId)}
            costs={tenantSetupDemo ? undefined : maasCost} />
        </Descriptions.Item>}
      </Descriptions>
    </Card>
    <Card variant="borderless" style={{ marginTop: 14, background: "#f5f9ff", border: "1px solid #d8e7fb" }} styles={{ body: { padding: "14px 18px" } }}><div style={{ display: "flex", alignItems: "center", gap: 16 }}><div style={{ border: "1px solid #b8c9de", borderRadius: 8, width: 44, height: 44, display: "grid", placeItems: "center" }}><DatabaseOutlined style={{ fontSize: 24, color: "#1677ff" }} /></div><div style={{ flex: 1 }}><Typography.Title level={5} style={{ margin: 0 }}>资源信息录入</Typography.Title><Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>交付研发可以为项目录入资源信息，配置物料类型、批次关联和字段映射</Typography.Paragraph></div><Space><Button onClick={() => setHistoryOpen(true)}>查看记录</Button><Button type="primary" icon={<PlusOutlined />} onClick={() => setResourceOpen(true)}>资源信息录入</Button></Space></div></Card>
    <Card variant="borderless" style={{ marginTop: 16 }} tabList={[{ key: 'batches', tab: '批次列表' }, { key: 'executors', tab: '执行器' }, { key: 'others', tab: '其他批次' }]} activeTabKey={activeTab} onTabChange={key => { setDownloadOpen(false); setSelectingBatches(false); setSelectedRowKeys([]); router.replace(`/hawk/project/detail/${projectId}?tab=${key}${showMaasDemo ? `&example=${MAAS_EXAMPLE}` : ""}`, { scroll: false }); }} tabBarExtraContent={<Space wrap>{showMaasDemo && <ProjectMaasExport projectId={projectId} batches={projectRows} />}<Button type="primary" icon={<ThunderboltOutlined />} onClick={() => setExecutorOpen(true)}>新建执行器</Button><Button type="primary" icon={<PlusOutlined />} onClick={() => { setCloneSource(undefined); setBatchOpen(true); }}>新增批次</Button></Space>}>
      {activeTab === 'others' ? <ProjectOtherBatches projectId={projectId} /> : activeTab === 'executors' ? <ProjectExecutors projectId={projectId} /> : <>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}><Space size={8}><span>关键词：</span><Input allowClear placeholder="批次ID/名称" style={{ width: 170 }} value={keyword} onChange={event => { setKeyword(event.target.value); setSelectedRowKeys([]); setPage(1); }} /></Space><Space size={8}><span>创建时间：</span><Select value={createdAt} onChange={value => { setCreatedAt(value); setSelectedRowKeys([]); setPage(1); }} style={{ width: 130 }} options={CREATED_AT_OPTIONS.map(value => ({ value }))} /></Space><Space size={8}><span>工作流：</span><Select allowClear placeholder="请选择工作流" style={{ width: 165 }} value={workflow} onChange={value => { setWorkflow(value); setSelectedRowKeys([]); setPage(1); }} options={Array.from(new Set([...WORKFLOW_OPTIONS, ...workspace.batches.filter(row => row.projectId === projectId).map(row => row.workflow), ...projectRows.map(row => row.workflow)])).map(value => ({ value }))} /></Space><Select aria-label="批次状态" allowClear placeholder="全部批次状态" style={{ width: 124 }} value={statusFilter} onChange={value => { setStatusFilter(value); setSelectedRowKeys([]); setPage(1); }} options={Object.keys(BATCH_STATUS_COLOR).map(value => ({ value }))} /><Space size={8}>{selectingBatches
        ? <><Button disabled={!selectedRowKeys.length} onClick={() => setOperation({ ids: selectedRowKeys.map(Number), op: "暂停" })}>批量操作</Button><Button aria-label="退出多选" onClick={() => { setSelectingBatches(false); setSelectedRowKeys([]); }}>取消</Button></>
        : <Button onClick={() => setSelectingBatches(true)}>批量操作</Button>}{downloadRows.length > 0 && <Tooltip title={canDownloadSelected ? undefined : "所选批次暂无可下载文件"}><span><Button type="primary" icon={<DownloadOutlined />} disabled={!canDownloadSelected} onClick={() => setDownloadOpen(true)}>批量下载</Button></span></Tooltip>}</Space><span style={{ flex: 1 }} /><Button onClick={() => { setKeyword(""); setCreatedAt("所有时间"); setWorkflow(undefined); setStatusFilter(undefined); setSelectedRowKeys([]); setPage(1); }}>重 置</Button><Button type="primary" onClick={() => setPage(1)}>查 询</Button><Button icon={<ReloadOutlined />} onClick={() => { setSelectedRowKeys([]); setPage(1); }}>刷新</Button></div>
      <Table<BatchRow> rowKey="id" columns={columns} dataSource={rows} size="middle" rowSelection={selectingBatches ? { selectedRowKeys, onChange: setSelectedRowKeys, preserveSelectedRowKeys: true } : undefined} pagination={{ total: rows.length, current: Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize))), pageSize, showTotal: (total, range) => "第 " + range[0] + "-" + range[1] + " 条/总共 " + total + " 条", showSizeChanger: true, pageSizeOptions: [10, 20, 50], onChange: (nextPage, nextSize) => { setPage(nextSize === pageSize ? nextPage : 1); setPageSize(nextSize); } }} scroll={{ x: 1900 }} />
      </>}
    </Card>
    {downloadOpen && downloadRows.length > 0 && <BatchDownloadDrawer rows={downloadRows} onClose={() => setDownloadOpen(false)} />}
    <ProjectEditDialog project={project} open={editOpen} onClose={() => setEditOpen(false)} />
    <ExecutorComposer templates={workspace.executorTemplates?.filter(template => template.projectId === projectId)} recommendedTemplates={executorOpen ? recommendedExecutorTemplates(publishedFlows()) : []} open={executorOpen} flows={executorOpen ? publishedFlows() : []} onCancel={() => setExecutorOpen(false)} onCreated={executor => { saveExecutor({ ...executor, projectId, pmcBridge: bridge, ...(pendingCid ? { input: pendingCid, inputCount: pendingCount, inputRowKeys: pendingRecords.map(record => String(record.fields.source_rowkey ?? record.row)), cidSourceKind: "selection" } : {}) }); router.push("/hawk/pipeline/executor?id=" + encodeURIComponent(executor.id)); }} />
    <BatchCreateDialog key={cloneSource?.id ?? "create"} demo={panel === 'create'} existingFlowDemo={panel === 'existing-batch'} open={batchOpen} projectId={projectId} source={cloneSource} onClose={() => setBatchOpen(false)} onCreated={() => { setPage(1); router.replace(`/hawk/project/detail/${projectId}?tab=batches`, { scroll: false }); }} />
    <CostDialog project={project} batch={costBatch} open={costOpen} onClose={() => setCostOpen(false)} />
    <ResourceDialogs projectId={projectId} open={resourceOpen} historyOpen={historyOpen} onClose={() => setResourceOpen(false)} onHistoryClose={() => setHistoryOpen(false)} />
    <BatchOperationDialog operation={operation} onClose={() => setOperation(null)} onSaved={() => { setSelectedRowKeys([]); setOperation(null); }} />
    <style jsx global>{".hawk-project-detail .ant-card-head{padding-inline:24px;border-bottom:0;min-height:56px}.hawk-project-detail .ant-card-body{padding:12px 24px 20px}.hawk-project-detail .ant-table-cell{padding-inline:8px!important}.hawk-project-detail .ant-table-cell-fix-right{white-space:nowrap}"}</style>
  </div>;
}

function MaasProjectTenant({ tenantName, initiallyBound, costs }: {
  tenantName: string;
  initiallyBound: boolean;
  costs?: ReturnType<typeof useMaasLedger>['costs'];
}) {
  const [setupComplete, setSetupComplete] = useState(false);
  useEffect(() => {
    if (initiallyBound) return;
    // Simulate the platform provisioning the new project's own tenant.
    const timer = window.setTimeout(() => setSetupComplete(true), 1500);
    return () => window.clearTimeout(timer);
  }, [initiallyBound]);
  const bound = initiallyBound || setupComplete;
  const amount = bound ? maasMoney(costs?.amountMicros ?? 0) : '—';
  return <Space wrap size={[10, 4]} aria-live="polite">
    <span>{bound ? tenantName : '—'}</span>
    <span>使用金额 <strong>{amount}</strong></span>
    {bound ? <>
      <Tag color="blue" style={{ marginInlineEnd: 0 }}>{MAAS_PRICE_LABEL}</Tag>
      {costs && costs.completed < costs.total && <Tag color="gold" style={{ marginInlineEnd: 0 }}>部分请求待出账</Tag>}
    </> : <Typography.Text type="secondary">正在自动创建并绑定项目租户…</Typography.Text>}
  </Space>;
}

function allowed(row: BatchRow, op: string) {
  if (row.executorId || row.finish || row.retryTask && row.retryTask.phase !== "done") return false;
  if (op === "开始") return row.status === "初始化" && !hasBlockingBatchIssues(row);
  if (op === "暂停") return row.status === "运行中";
  if (op === "启动") return row.status === "已暂停" && !hasBlockingBatchIssues(row);
  if (op === "结束") return canFinishBatch(row);
  return op === "重试" && canRetryBatch(row);
}

function BatchOperationDialog({ operation, onClose, onSaved }: { operation: { ids: number[]; op: string } | null; onClose: () => void; onSaved: () => void }) {
  const workspace = useWorkspace(); const [op, setOp] = useState<string | null>(null); const [msg, holder] = message.useMessage();
  const selectedOp = op ?? operation?.op ?? "暂停";
  return <Modal title={operation && operation.ids.length > 1 ? "批量操作" : "确认操作"} open={!!operation} onCancel={() => { setOp(null); onClose(); }} okText="保存本地状态" cancelText="取消" onOk={() => {
    if (!operation) return;
    if (workspace.batches.some(row => operation.ids.includes(row.id) && row.executorId)) { msg.error("执行器批次请前往工作台统一操作"); return; }
    if (["开始", "启动"].includes(selectedOp) && workspace.batches.some(row => operation.ids.includes(row.id) && hasBlockingBatchIssues(row))) { msg.error("所选批次存在未解决的批次级问题，无法开始或启动"); return; }
    if (workspace.batches.some(row => operation.ids.includes(row.id) && !allowed(row, selectedOp))) {
      msg.error("所选批次当前无法执行该操作，请检查状态和失败数据"); return;
    }
    try {
      const timestamp = new Date().toLocaleString("sv-SE", { hour12: false });
      const next = selectedOp === "结束"
        ? operation.ids.reduce((current, id) => finishStandaloneBatch(current, id), workspace)
        : { ...workspace, batches: workspace.batches.map((row): BatchRow => {
          if (!operation.ids.includes(row.id)) return row;
          if (selectedOp === "重试") return { ...prepareBatchRetry(row, row.nodes[0].seq), updatedAt: timestamp };
          return { ...row, status: selectedOp === "暂停" ? "已暂停" : "运行中", updatedAt: timestamp };
        }) };
      writeWorkspace(next);
      setOp(null); onSaved(); msg.success("本地状态已保存，未执行真实任务");
    } catch { msg.error("状态保存失败，请重试"); }
  }}>{holder}<Typography.Paragraph>已选择 {operation?.ids.length ?? 0} 个批次。本操作仅演示状态变化，不连接后端或生成处理结果。</Typography.Paragraph><Select value={selectedOp} onChange={setOp} options={["开始", "暂停", "启动", "结束", "重试"].map(value => ({ value }))} style={{ width: "100%" }} /></Modal>;
}
