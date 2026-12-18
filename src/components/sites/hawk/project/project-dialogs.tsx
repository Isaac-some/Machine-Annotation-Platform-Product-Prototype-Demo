"use client";
import { demoStorage } from '../../../../lib/demo-storage';

import { useState, useSyncExternalStore } from "react";
import { Alert, Button, Card, Col, Descriptions, Divider, Form, Input, message, Modal, Popover, Radio, Row, Select, Space, Steps, Switch, Table, Tag, Typography, Upload } from "antd";
import { CrownOutlined, InboxOutlined, ReloadOutlined, SafetyCertificateOutlined, StarFilled } from "@ant-design/icons";
import { DEMO_WORKFLOW } from "@/lib/operator-publication";
import { declaredWorkflowInputs } from "../data/workflow-input-fields";
import { DEMO_DEFAULT_WORKFLOW, DEMO_WORKFLOW_GRAPHS } from '../data/batch-experience-demos';
import type { BatchRow } from "../data/mock-batches";
import { MATERIAL_OPTIONS, UPLOAD_MODES } from "../data/mock-batches";
import type { ProjectRow } from "../data/mock-projects";
import { CURRENT_USER, HEROES } from "../data/names";
import { readWorkspace, useWorkspace, writeWorkspace } from "../data/local-workspace";
import { batchWorkflowOptions, sortByWorkflowFavorites, workflowVersionLabel } from "../data/batch-workflow-options";
import { setWorkflowFavorite, useWorkflowFavorites } from "../data/workflow-favorites";
import { useDemoAccount } from "../message-center";
import './project-dialogs.css';
const now = () => new Date().toLocaleString("sv-SE", { hour12: false });
const numberValue = (value: string) => Number(value.replace(/[^0-9.-]/g, "")) || 0;

export function ProjectEditDialog({ project, open, onClose }: { project: ProjectRow; open: boolean; onClose: () => void }) {
  const [form] = Form.useForm(); const [msg, holder] = message.useMessage();
  const roles = [
    { key: "research", title: "项目研发", desc: "拥有对当前项目高级配置调整调整能力及代码控制能力", placeholder: "请选择项目交付研发负责人", multiple: true },
    { key: "owner", title: "负责人", desc: "拥有完整控制权、资产删除及所有权移交权限", placeholder: "请选择负责人", multiple: false },
    { key: "admins", title: "项目管理员", desc: "可管理成员、分配权限、创建/下载工作流批次", placeholder: "搜索并选择项目管理员", multiple: true },
  ];
  return <Modal title="编辑项目" open={open} width={960} okText="保存项目" cancelText="取 消" onCancel={onClose} afterOpenChange={visible => { if (visible) form.setFieldsValue({ name: project.name, notice: project.notice ?? "飞书消息", research: project.researchOwners ?? (project.researchOwner ? [project.researchOwner] : []), owner: project.owner, admins: project.participants }); }} onOk={async () => {
    let values; try { values = await form.validateFields(); } catch { return; }
    try { const workspace = readWorkspace(); writeWorkspace({ ...workspace, projects: workspace.projects.map(row => row.id === project.id ? { ...row, name: values.name.trim(), notice: values.notice, owner: values.owner, researchOwner: values.research?.[0] ?? null, researchOwners: values.research ?? [], participants: values.admins ?? [] } : row) }); onClose(); msg.success("项目已应用于本次演示"); } catch { msg.error("本机存储失败，请保留表单并重试"); }
  }} styles={{ body: { paddingBottom: 12 } }}>{holder}<Form form={form} layout="vertical" preserve={false}><Row gutter={16}><Col span={12}><Form.Item name="name" label="项目名称" rules={[{ required: true, whitespace: true, message: "请输入项目名称" }]}><Input placeholder="请输入" allowClear /></Form.Item></Col><Col span={12}><Form.Item name="notice" label="通知强度" rules={[{ required: true }]}><Select options={[{ value: "飞书消息" }, { value: "飞书加急" }]} /></Form.Item></Col></Row>{roles.map((role, index) => <div key={role.key} style={{ display: "flex", gap: 10, marginBottom: 24 }}><span style={{ fontSize: 16, lineHeight: "28px", color: index === 2 ? "#722ed1" : "#1677ff" }}>{index === 2 ? <SafetyCertificateOutlined /> : <CrownOutlined />}</span><div style={{ flex: 1 }}><div style={{ display: "flex", justifyContent: "space-between", minHeight: 22 }}><Typography.Text strong>{role.title}</Typography.Text><Popover content={role.desc} title={role.title + "权限"} trigger="click"><Button type="link" style={{ height: 22, padding: 0 }}>查看权限</Button></Popover></div><Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>{role.desc}</Typography.Paragraph><Form.Item name={role.key} style={{ marginBottom: 0 }} rules={role.key === "owner" ? [{ required: true }] : []}><Select mode={role.multiple ? "multiple" : undefined} placeholder={role.placeholder} showSearch allowClear={role.multiple} options={HEROES.map(name => ({ value: name, label: name === CURRENT_USER.name ? name + "（" + CURRENT_USER.account + "）" : name }))} /></Form.Item></div></div>)}</Form></Modal>;
}

export function CostDialog({ project, batch, open, onClose }: { project: ProjectRow; batch?: BatchRow; open: boolean; onClose: () => void }) {
  const batches = readWorkspace().batches.filter(row => row.projectId === project.id && (!batch || row.id === batch.id));
  const costs = batches.filter(row => numberValue(row.cost) > 0); const total = batches.reduce((sum, row) => sum + numberValue(row.cost), 0);
  return <Modal title={<><div>{batch ? "批次成本详情" : "项目成本详情"}</div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{batch?.name ?? project.name}</Typography.Text></>} open={open} onCancel={onClose} width={1100} footer={<Button type="primary" onClick={onClose}>知道了</Button>} styles={{ body: { marginInline: -24 } }}><div style={{ display: "flex", borderTop: "1px solid #e5e7eb", minHeight: 460 }}><aside style={{ background: "#f8fbff", padding: 24, width: 280, borderRight: "1px solid #e5e7eb" }}><Typography.Text strong>预估成本</Typography.Text><Typography.Title level={2} style={{ margin: "4px 0 16px" }}>¥ {total.toFixed(2)}</Typography.Title><Tag color="blue">按供应商参考价估算</Tag><Typography.Paragraph type="secondary" style={{ marginTop: 30 }}>金额随已记录用量动态更新，仅用于辅助了解当前项目成本。</Typography.Paragraph></aside><section style={{ flex: 1, padding: "20px 16px" }}><div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}><strong>资源明细</strong><Typography.Text type="secondary">{costs.length} 项资源</Typography.Text></div><Table rowKey="id" pagination={false} dataSource={costs} columns={[{ title: "资源", dataIndex: "name" }, { title: "用量", render: () => "—" }, { title: "单价 (micro_yuan)", render: () => "—" }, { title: "预估成本", dataIndex: "cost" }]} /></section></div><Alert showIcon type="info" message="以上金额根据供应商参考价格及当前用量估算，仅供成本参考，最终金额以实际结算结果为准。" style={{ borderRadius: 0 }} /></Modal>;
}

function CsvInput({ value, onChange }: { value?: string; onChange?: (value: string) => void }) {
  const [msg, holder] = message.useMessage();
  return <>{holder}<Input value={value} onChange={event => onChange?.(event.target.value)} placeholder="要以.csv结尾，本地上传后自动填充" /><Upload.Dragger accept=".csv,text/csv" maxCount={1} style={{ marginTop: 16 }} beforeUpload={file => { if (!file.name.toLowerCase().endsWith(".csv") || file.size > 1024 ** 3) { msg.error("请选择不超过 1 GB 的 CSV 文件"); return Upload.LIST_IGNORE; } onChange?.("local://" + file.name); return false; }} onRemove={() => onChange?.("")}><p className="ant-upload-drag-icon"><InboxOutlined /></p><p className="ant-upload-text">点击或拖拽上传</p><p className="ant-upload-hint">仅限 CSV 文件，最高 1 GB</p></Upload.Dragger></>;
}

export function BatchCreateDialog({ open, projectId, source, onClose, onCreated, demo = false, existingFlowDemo = false }: { demo?: boolean; existingFlowDemo?: boolean; open: boolean; projectId: number; source?: BatchRow; onClose: () => void; onCreated: (batch: BatchRow) => void }) {
  const [form] = Form.useForm(); const [msg, holder] = message.useMessage(); const [dictionary, setDictionary] = useState(false);
  const workspace = useWorkspace();
  const account = useDemoAccount();
  const favorites = useWorkflowFavorites(account);
  const [removeFavorite, setRemoveFavorite] = useState<{ account: typeof account; id: string; label: string }>();
  const demoDefaults = existingFlowDemo && !source;
  const mode = Form.useWatch("uploadMode", form) ?? (demoDefaults ? "导入圈选 ID" : "上传 CSV"); const inheritInput = Form.useWatch("inheritInput", form);
  const batches = workspace.batches.filter(row => row.projectId === projectId);
  const workflowOptions = batchWorkflowOptions(workspace.groups, demo ? Object.keys(DEMO_WORKFLOW_GRAPHS) : []);
  const demoFlow = demoDefaults ? workflowOptions.find(option => option.flow?.id === DEMO_WORKFLOW) : undefined;
  const defaultWorkflow = source?.workflowVersionId ?? source?.workflow ?? demoFlow?.value ?? (demo ? DEMO_DEFAULT_WORKFLOW : undefined);
  const chosenWorkflow: string | undefined = Form.useWatch("workflow", form) ?? defaultWorkflow;
  const selectedFlow = workflowOptions.find(option => option.value === chosenWorkflow)?.flow;
  const sortedWorkflowOptions = sortByWorkflowFavorites(workflowOptions, favorites, option => option.value)
    .map(option => {
      const revision = option.flow && workflowVersionLabel(option.value);
      return { value: option.value, label: revision ? option.label + " " + revision : option.label };
    });
  const inputFields = (() => {
    if (demo && chosenWorkflow && Object.hasOwn(DEMO_WORKFLOW_GRAPHS, chosenWorkflow)) {
      return declaredWorkflowInputs(DEMO_WORKFLOW_GRAPHS[chosenWorkflow as keyof typeof DEMO_WORKFLOW_GRAPHS]);
    }
    if (!selectedFlow) return undefined;
    try {
      const key = selectedFlow.graphKey ?? `annotation-demo.published.${selectedFlow.id}.v${selectedFlow.version ?? 1}`;
      return declaredWorkflowInputs(JSON.parse(demoStorage.getItem(key) ?? 'null'));
    } catch { return undefined; }
  })();
  return <><Modal title={source ? "克隆批次" : "创建批次"} className="hawk-batch-dialog" open={open} width={720} onCancel={onClose} okText={source ? "克隆批次" : "创建批次"} cancelText="取 消" destroyOnHidden afterOpenChange={visible => {
    if (visible && demoDefaults && demoFlow) form.setFieldsValue({
      name: "文本规范化 · 下线后新批次", workflow: demoFlow.value,
      material: "其他", uploadMode: "导入圈选 ID", cid: "demo-1208-text",
    });
  }} onOk={async () => {
    let values; try { values = await form.validateFields(); } catch { return; }
    const resource = source && values.inheritInput ? source.inputResource : values.uploadMode === "继承批次结果" ? "BATCH://" + values.inheritBatch : values.uploadMode === "导入圈选 ID" ? "CID://" + String(values.cid).replace(/^CID:\/\//i, "") : values.uploadMode === "填写主键生成 CSV" ? "local://rowkeys-" + Date.now() + ".csv" : values.resource;
    const workspace = readWorkspace(); const timestamp = now();
    const workflow = batchWorkflowOptions(workspace.groups, demo ? Object.keys(DEMO_WORKFLOW_GRAPHS) : [])
      .find(option => option.value === values.workflow);
    if (!source && !workflow) {
      form.setFields([{ name: "workflow", errors: ["该版本目前不可用，请重新选择"] }]);
      return;
    }
    const batch: BatchRow = { id: Math.max(5899, ...workspace.batches.map(row => row.id)) + 1, projectId, name: values.name.trim(), workflow: source?.workflow ?? workflow?.label ?? values.workflow, workflowVersionId: source ? source.workflowVersionId : workflowVersionLabel(workflow?.value ?? "") ? workflow?.value : undefined, material: values.material, notice: "飞书加急", inputResource: resource, status: "初始化", total: -1, success: -1, failed: -1, filtered: -1, progress: -1, cost: "-", createdAt: timestamp, updatedAt: timestamp, nodes: (source?.nodes ?? []).map(node => ({ ...node, status: "待处理", cost: "¥ -" })) };
    try { if (values.uploadMode === "填写主键生成 CSV" && !values.inheritInput) { const inputs = JSON.parse(demoStorage.getItem("annotation-demo.local-batch-inputs.v1") ?? "{}"); demoStorage.setItem("annotation-demo.local-batch-inputs.v1", JSON.stringify({ ...inputs, [batch.id]: { rowkeys: values.rowkeys, createdAt: timestamp } })); } if (!await writeWorkspace({ ...workspace, batches: [batch, ...workspace.batches] })) throw new Error("写入失败"); onCreated(batch); onClose(); msg.success((source ? "克隆" : "创建") + "批次已应用于本次演示，尚未执行"); } catch { msg.error("本机存储失败，表单已保留，请重试"); }
  }}>{holder}<Form form={form} name="hawk-batch-editor" layout="vertical" preserve={false} clearOnDestroy initialValues={{ name: source ? source.name + "_副本" : demoDefaults ? "文本规范化 · 下线后新批次" : "", workflow: defaultWorkflow, material: source?.material ?? (demoDefaults ? "其他" : undefined), uploadMode: demoDefaults ? "导入圈选 ID" : "上传 CSV", cid: demoDefaults ? "demo-1208-text" : undefined, inheritInput: false }}>{source && <Form.Item label="来源批次" required><Select disabled value={source.name} options={[{ value: source.name }]} /></Form.Item>}<Form.Item name="name" label={source ? "新批次名称" : "批次名称"} rules={[{ required: true, whitespace: true, message: "请输入批次名称" }]}><Input placeholder="请输入" allowClear /></Form.Item>{!source && <Form.Item name="workflow" className="hawk-batch-workflow" label={<span className="hawk-batch-workflow-label"><span>工作流</span><Button type="link" style={{ height: 22, padding: 0 }} onClick={() => setDictionary(true)}>工作流字典 ›</Button></span>} rules={[{ required: true, message: "请选择工作流" }]}><Select showSearch virtual={false} placeholder="请选择工作流" options={sortedWorkflowOptions}
    filterOption={(input, option) => !!option && (option.label + " " + option.value).toLowerCase().includes(input.toLowerCase().trim())}
    optionRender={option => {
      const id = String(option.value);
      return <div className="hawk-batch-workflow-option">
        <span>{option.label}</span>
        {favorites.includes(id) && <Button size="small" type="text" className="hawk-batch-workflow-favorite"
          icon={<StarFilled />} aria-label={"取消收藏 " + option.label}
          onMouseDown={event => event.preventDefault()}
          onKeyDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); setRemoveFavorite({ account, id, label: String(option.label) }); }} />}
      </div>;
    }} /></Form.Item>}{!source && chosenWorkflow && <div className="hawk-batch-input-fields" aria-live="polite">
    <strong>工作流输入字段</strong>
    {inputFields?.length ? <Space wrap size={4}>{inputFields.map(field => <Tag key={field}>{field}</Tag>)}</Space> :
      <span>{inputFields ? '此工作流未声明输入字段' : '暂无可读取的输入字段声明'}</span>}
  </div>}<Form.Item name="material" label="素材类型" rules={[{ required: true, message: "请选择素材类型" }]}><Radio.Group options={MATERIAL_OPTIONS.map(value => ({ value, label: value }))} /></Form.Item>{source && <Form.Item name="inheritInput" label="使用来源批次输入" valuePropName="checked"><Switch /></Form.Item>}{!inheritInput && <><Form.Item name="uploadMode" label="选择文件上传方式" rules={[{ required: true }]}><Radio.Group optionType="button" options={(source ? ["上传 CSV", "填写主键生成 CSV", "导入圈选 ID", "继承批次结果"] : UPLOAD_MODES).map(value => ({ value, label: value }))} /></Form.Item>{mode === "上传 CSV" && <Form.Item name="resource" label="CSV 的 TOS 路径" rules={[{ required: true, message: "请上传 CSV 或填写路径" }, { pattern: /\.csv$/i, message: "路径须以.csv结尾" }]}><CsvInput /></Form.Item>}{mode === "导入圈选 ID" && <Form.Item name="cid" label="圈选 ID" rules={[{ required: true, whitespace: true, message: "请输入圈选 ID" }]}><Input placeholder="请输入圈选 ID" /></Form.Item>}{mode === "继承批次结果" && <Form.Item name="inheritBatch" label="继承批次" rules={[{ required: true, message: "请选择已完成或已导出的批次" }]}><Select showSearch placeholder="请选择批次" options={batches.map(row => ({ value: row.id, label: row.id + " · " + row.name + "（" + row.status + "）", disabled: !["已完成", "已导出"].includes(row.status) }))} /></Form.Item>}{mode === "填写主键生成 CSV" && <Form.Item name="rowkeys" label="主键（每行一个）" rules={[{ required: true, whitespace: true, message: "请填写主键" }]}><Input.TextArea rows={5} placeholder="请输入主键，每行一个" /></Form.Item>}</>}</Form></Modal>
  <Modal title="工作流字典" open={dictionary} onCancel={() => setDictionary(false)} footer={<Button onClick={() => setDictionary(false)}>关闭</Button>}>
    <Table rowKey="value" pagination={{ pageSize: 5 }} dataSource={sortedWorkflowOptions} columns={[{ title: "工作流", dataIndex: "label" }]} />
  </Modal>
  <Modal title="取消收藏工作流？" open={!!removeFavorite} okText="取消收藏" cancelText="保留收藏"
    onCancel={() => setRemoveFavorite(undefined)} onOk={() => {
      if (!removeFavorite) return;
      try { setWorkflowFavorite(removeFavorite.account, removeFavorite.id, false); setRemoveFavorite(undefined); }
      catch { msg.error("收藏状态保存失败，请重试"); }
    }}>
    {removeFavorite?.label} 将恢复到工作流列表的原有顺序。
  </Modal></>;
}

interface ResourceRecord { id: string; projectId: number; material: string; method: string; source: string; resource: string; ai: boolean; owner: string; createdAt: string; status: string; }
const RESOURCE_KEY = "annotation-demo.local-resource-entries.v2";
const RESOURCE_EVENT = "hawk-local-resource-change";
function subscribeResource(listener: () => void) { window.addEventListener(RESOURCE_EVENT, listener); window.addEventListener("storage", listener); return () => { window.removeEventListener(RESOURCE_EVENT, listener); window.removeEventListener("storage", listener); }; }
function resourceSnapshot() { return demoStorage.getItem(RESOURCE_KEY) ?? "[]"; }
function parseRecords(value: string): ResourceRecord[] { try { const rows = JSON.parse(value); return Array.isArray(rows) ? rows : []; } catch { return []; } }
function saveRecords(records: ResourceRecord[]) { demoStorage.setItem(RESOURCE_KEY, JSON.stringify(records)); window.dispatchEvent(new Event(RESOURCE_EVENT)); }

export function ResourceDialogs({ projectId, open, historyOpen, onClose, onHistoryClose }: { projectId: number; open: boolean; historyOpen: boolean; onClose: () => void; onHistoryClose: () => void }) {
  const raw = useSyncExternalStore(subscribeResource, resourceSnapshot, () => "[]"); const records = parseRecords(raw); const projectRecords = records.filter(row => row.projectId === projectId);
  const [form] = Form.useForm(); const [step, setStep] = useState(0); const [editing, setEditing] = useState<ResourceRecord | null>(null); const [detail, setDetail] = useState<ResourceRecord | null>(null); const [picker, setPicker] = useState(false); const [msg, holder] = message.useMessage();
  const source = Form.useWatch("source", form) ?? "批次输出"; const method = Form.useWatch("method", form) ?? "标准处理";
  const batches = readWorkspace().batches.filter(row => row.projectId === projectId);
  const description = (record: ResourceRecord) => <Descriptions column={1} bordered size="small" items={[{ key: "material", label: "素材类型", children: record.material }, { key: "method", label: "处理方式", children: record.method }, { key: "source", label: "有效资源清单", children: record.source + " · " + record.resource }, { key: "ai", label: "AI 标注", children: record.ai ? "开启" : "关闭" }, { key: "status", label: "当前状态", children: record.status }]} />;
  const snapshotRecord = (): ResourceRecord => { const values = form.getFieldsValue(true); return { id: editing?.id ?? "RI-" + Date.now(), projectId, material: values.material, method: values.method, source: values.source, resource: values.source === "批次输出" ? "BATCH://" + values.batchId : values.source === "CID" ? "CID://" + String(values.cid ?? "").replace(/^CID:\/\//i, "") : values.csv, ai: !!values.ai, owner: editing?.owner ?? CURRENT_USER.name, createdAt: editing?.createdAt ?? now(), status: values.method === "透传入库" ? "校准中（本地）" : "待启动（本地）" }; };
  const updateRecord = (record: ResourceRecord, status: string) => { try { saveRecords(records.map(row => row.id === record.id ? { ...row, status } : row)); msg.success("本地演示状态已保存，未发起真实任务"); } catch { msg.error("本机存储失败，请重试"); } };
  return <>{holder}<Modal title={<><div>发起资源信息录入</div><Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>交付研发 · 为项目配置资源信息</Typography.Text></>} open={open || !!editing} zIndex={1100} className="hawk-resource-dialog" width={1100} onCancel={() => { setEditing(null); onClose(); }} afterOpenChange={visible => { if (visible) { setStep(0); form.resetFields(); form.setFieldsValue(editing ? { material: editing.material, method: editing.method, source: editing.source, csv: editing.source === "CSV" ? editing.resource : undefined, cid: editing.source === "CID" ? editing.resource.replace(/^CID:\/\//i, "") : undefined, batchId: editing.source === "批次输出" ? Number(editing.resource.replace("BATCH://", "")) : undefined, ai: editing.ai } : { material: "图片", method: "标准处理", source: "批次输出", ai: false }); } }} footer={<Space>{step === 1 && <Button onClick={() => setStep(0)}>上一步</Button>}<Button type="primary" onClick={async () => { if (step === 0) { try { await form.validateFields(); setStep(1); } catch {} return; } try { const record = snapshotRecord(); saveRecords([record, ...records.filter(row => row.id !== record.id)]); setEditing(null); onClose(); msg.success("录入记录已应用于本次演示，未发送后端任务"); } catch { msg.error("本机存储失败，配置已保留，请重试"); } }}>{step === 0 ? "下一步：确认提交" : "确认提交"}</Button></Space>}><Steps current={step} style={{ maxWidth: 640, margin: "16px auto 32px" }} items={[{ title: "选择与配置" }, { title: "确认提交" }]} />{step === 0 ? <Form form={form} name="hawk-resource-entry" layout="vertical" preserve><Form.Item name="material" label={<strong>素材类型（material_type）</strong>} rules={[{ required: true }]}><Radio.Group optionType="button" options={["图片", "视频", "音频", "3D"].map(value => ({ value, label: value }))} /></Form.Item><Form.Item name="method" label={<strong>处理方式</strong>}><Radio.Group style={{ width: "100%" }}><Row gutter={12}>{["标准处理", "透传入库"].map(value => <Col key={value} span={12}><Radio.Button value={value} style={{ width: "100%", height: "auto", padding: "12px 14px", lineHeight: "24px", border: "1px solid " + (method === value ? "#1677ff" : "#d9dfe8"), borderRadius: 6, background: method === value ? "#f0f7ff" : "#fff", color: "#30343b" }}><strong>{value === "标准处理" ? "标准处理 · 可启动" : "透传入库 · 研发校准"}</strong><div style={{ fontSize: 12, color: "#7b8493" }}>{value === "标准处理" ? "提交后即可启动入库，无需研发校准" : "提交后需研发校准，校准完成后由研发启动入库"}</div></Radio.Button></Col>)}</Row></Radio.Group></Form.Item><Divider style={{ margin: "18px 0" }} /><Form.Item name="source" label={<strong>有效资源清单</strong>} style={{ marginBottom: 12 }}><Radio.Group optionType="button" buttonStyle="solid" options={["批次输出", "CSV", "CID"].map(value => ({ value, label: value }))} /></Form.Item><Card size="small" style={{ background: "#fafafa" }}>{source === "批次输出" ? <><div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}><strong style={{ color: "#566071", fontSize: 12 }}>批次（单选）</strong><Typography.Text type="secondary" style={{ fontSize: 12 }}>共 {batches.length} 个批次</Typography.Text></div><Form.Item name="batchId" rules={[{ required: true, message: "请选择已导出的批次" }]} style={{ marginBottom: 0 }}><Select showSearch optionFilterProp="label" placeholder="搜索批次 ID 或名称" style={{ width: "100%" }} options={batches.map(row => ({ value: row.id, label: row.id + " · " + row.name + "（" + row.status + "）", disabled: row.status !== "已导出" }))} /></Form.Item><Typography.Text type="secondary" style={{ fontSize: 12 }}>仅支持已导出批次可选，其他状态会显示但无法选择。</Typography.Text></> : source === "CSV" ? <Form.Item name="csv" style={{ marginBottom: 0 }} rules={[{ required: true, message: "请上传 CSV 或填写路径" }, { pattern: /\.csv$/i, message: "路径须以.csv结尾" }]}><CsvInput /></Form.Item> : <><Typography.Text style={{ fontSize: 12 }} strong>圈选ID导入</Typography.Text><Form.Item name="cid" style={{ margin: "6px 0 0" }} rules={[{ required: true, whitespace: true, message: "请输入圈选 ID" }]}><Input placeholder="请输入圈选ID" suffix={<Button type="link" size="small" onClick={() => setPicker(true)}>选择圈选ID</Button>} /></Form.Item></>}</Card><Divider style={{ margin: "18px 0" }} /><Alert message="系统必备信息会自动处理，本次录入无需配置，也不会使用外部清单中的同名值。" type="info" style={{ background: "#fafafa", borderColor: "#d9d9d9", fontSize: 12 }} /><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 16 }}><Space><strong>AI 标注</strong><Typography.Text type="secondary" style={{ fontSize: 12 }}>标题、关键词、描述，中英文共 6 项</Typography.Text></Space><Form.Item name="ai" valuePropName="checked" style={{ marginBottom: 0 }}><Switch /></Form.Item></div></Form> : <><Alert type="info" showIcon message="请确认本次资源信息；提交仅保存在当前浏览器。" style={{ marginBottom: 20 }} />{description(snapshotRecord())}</>}</Modal>
    <Modal title="资源信息录入记录" open={historyOpen} onCancel={onHistoryClose} width={1100} footer={<Button onClick={onHistoryClose}>关 闭</Button>}><Typography.Paragraph type="secondary">当前项目的每次信息录入单独成行；标准处理直接入库，透传入库批准后生成任务。</Typography.Paragraph><Alert type="info" message={<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span>你可以查看提交进度；仍在校准中的申请可以修改。</span><Space><span>共 {projectRecords.length} 条</span><Button size="small" icon={<ReloadOutlined />} onClick={() => window.dispatchEvent(new Event(RESOURCE_EVENT))}>刷新</Button></Space></div>} style={{ marginBottom: 12 }} /><Table rowKey="id" pagination={{ pageSize: 5 }} dataSource={projectRecords} columns={[{ title: "录入编号 / 提交时间", key: "id", render: (_, record) => <>{record.id}<br /><Typography.Text type="secondary">{record.createdAt}</Typography.Text></> }, { title: "资源范围", key: "resource", render: (_, record) => <>{record.material} · {record.source}<br />{record.resource}</> }, { title: "发起人", dataIndex: "owner" }, { title: "状态", dataIndex: "status" }, { title: "当前环节", render: (_, record) => record.status.includes("校准中") ? "研发校准" : record.status.includes("待启动") ? "等待启动" : "本地状态演示" }, { title: "操作", render: (_, record) => <Space size={0}><Button type="link" onClick={() => setDetail(record)}>查看</Button>{record.status.includes("校准中") && <Button type="link" onClick={() => setEditing(record)}>修改</Button>}{record.status.includes("校准中") ? <Button type="link" onClick={() => updateRecord(record, "待启动（本地）")}>完成校准</Button> : record.status.includes("待启动") ? <Button type="link" onClick={() => updateRecord(record, "运行中（本地演示）")}>启动</Button> : null}</Space> }]} /></Modal>
    <Modal title="录入详情" zIndex={1200} open={!!detail} onCancel={() => setDetail(null)} footer={<Button onClick={() => setDetail(null)}>关闭</Button>}>{detail && description(detail)}</Modal>
    <Modal title="选择圈选ID" zIndex={1200} open={picker} onCancel={() => setPicker(false)} footer={<Button onClick={() => setPicker(false)}>关闭</Button>}><Typography.Paragraph type="secondary">选择本地示例圈选，或关闭后填写圈选 ID。</Typography.Paragraph><Table rowKey="value" pagination={false} dataSource={Array.from(new Set(batches.map(row => row.inputResource).filter(value => value.startsWith("CID://")))).map(value => ({ value }))} columns={[{ title: "圈选 ID", dataIndex: "value" }, { title: "操作", render: (_, row) => <Button type="link" onClick={() => { form.setFieldValue("cid", row.value.replace("CID://", "")); setPicker(false); }}>选择</Button> }]} /></Modal>
    <style jsx global>{".hawk-batch-dialog .ant-radio-group:has(.ant-radio-button-wrapper){display:flex;gap:12px;flex-wrap:wrap}.hawk-batch-dialog .ant-radio-button-wrapper{border:1px solid #d9d9d9;border-radius:6px}.hawk-batch-dialog .ant-radio-button-wrapper:before{display:none}.hawk-batch-dialog .ant-radio-button-wrapper-checked{border-color:#1677ff;background:#e6f4ff}.hawk-batch-dialog .ant-upload-drag-icon{margin-bottom:0!important}.hawk-resource-dialog .ant-form-item:first-child{margin-bottom:14px}.hawk-resource-dialog .ant-form-item:first-child .ant-form-item-row{display:flex;flex-flow:row;align-items:center}.hawk-resource-dialog .ant-form-item:first-child .ant-form-item-label{padding:0 16px 0 0}.hawk-resource-dialog .ant-form-item:first-child .ant-form-item-control{flex:1}.hawk-resource-dialog .ant-form-item:first-child .ant-radio-button-wrapper{border-radius:20px;margin-right:8px;border:1px solid #d9d9d9}.hawk-resource-dialog .ant-form-item:first-child .ant-radio-button-wrapper:before{display:none}.hawk-resource-dialog .ant-form-item:first-child .ant-radio-button-wrapper-checked{border-color:#1677ff;background:#e6f4ff}"}</style>
  </>;
}
