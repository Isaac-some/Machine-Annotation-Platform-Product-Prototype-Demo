"use client";
import { demoStorage } from '../../../../lib/demo-storage';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { publicAsset, useRouter } from "@/lib/demo-navigation";
import { Button, Empty, Form, Input, Modal, Popconfirm, Select, Switch, Table, Tabs, Tooltip, Typography, message } from "antd";
import { EditOutlined, ExportOutlined, LeftOutlined, PlusOutlined, PoweroffOutlined, RightOutlined, SaveOutlined, SearchOutlined, StarFilled, StarOutlined } from "@ant-design/icons";
import { AudioLines, Boxes, Database, FileText, Grid2X2, Image as ImageIcon, Layers, Map, Package, ScanLine, ShieldCheck, Sparkles, Table2, Video, Workflow } from "lucide-react";
import { OPERATOR_DETAIL, OPERATORS, OPERATOR_FILTERS, type OperatorCategory, type OperatorRow } from "../data/mock-operators";
import { readWorkspace, useWorkspace, WORKSPACE_EVENT, writeWorkspace } from "../data/local-workspace";
import { publishedFlowId, type PipelineDraft } from "../data/mock-pipelines";
import { batchWorkflowOptions, sortByWorkflowFavorites, workflowVersionLabel } from "../data/batch-workflow-options";
import { setWorkflowFavorite, useWorkflowFavorites } from "../data/workflow-favorites";
import { canViewProject } from "../data/message-center";
import { groupProjectId } from "../data/workspace-projects";
import { useDemoAccount } from "../message-center";
import { declaredWorkflowInputs } from "../data/workflow-input-fields";
import { operators as editorOperators, domainLabels, isRateField, type ConfigField } from '../../../../../openhandle/app/lib/workflow';
import { OPERATOR_MAP_KEY, OPERATOR_MAP_EVENT, DEMO_WORKFLOW, PREVIEW_OPERATOR, operatorCallRestriction, operatorComposeRestriction, readOperatorMap, type PublicationGraph } from '@/lib/operator-publication';
import { OPERATOR_EDITOR_PATH, prepareOperatorDemo } from '../data/operator-policy-demos';
import { publishedGraphKey, workflowListingIssue } from '../data/workflow-publications';
import styles from "./stage-map.module.css";
import { SampleInvocation } from "./sample-invocation";

type Metadata = { usage?: string; prerequisite?: string; risks?: string; };
type LocalOperator = Omit<OperatorRow, 'category'> & Metadata & { category?: OperatorCategory; };
const editorDefinitions = editorOperators.filter(op => op.kind === 'handler');
const registeredOperators: LocalOperator[] = editorDefinitions.flatMap((op, index) => {
  if (OPERATORS.some(operator => operator.code === op.id)) return [];
  const preview = op.id === PREVIEW_OPERATOR;
  const category = OPERATOR_FILTERS.slice(1).find(value => value.toLowerCase().startsWith(op.behavior + ' /')) as OperatorCategory | undefined;
  return [{ id: 1000 + index, code: op.id, name: preview ? '' : op.name, description: preview ? '' : op.description,
    tags: preview ? [] : op.domains.map(domain => domainLabels[domain] ?? domain),
    category: preview ? undefined : category, calls30d: 0, online: !preview }];
});
type MapStore = { operators: Record<string, Partial<LocalOperator>>; flowUsage: Record<string, string>; flowAvailability: Record<string, boolean>; operatorByCode: Record<string, Partial<LocalOperator>>; };
type GraphNode = { id: string; type?: string; data?: { label?: string; op?: string; operatorId?: string; kind?: string; config?: Record<string, unknown>; inputs?: unknown[]; outputs?: { key?: string; name?: string; }[]; }; };
type Graph = { nodes?: (GraphNode & PublicationGraph["nodes"][number])[]; };
const MAP_KEY = OPERATOR_MAP_KEY;
const MAP_EVENT = OPERATOR_MAP_EVENT;
const INITIAL_MAP = JSON.stringify({ operators: {}, flowUsage: {}, flowAvailability: {}, operatorByCode: {} });
const subscribe = (listener: () => void) => {
  window.addEventListener(MAP_EVENT, listener); window.addEventListener("storage", listener); window.addEventListener(WORKSPACE_EVENT, listener);
  return () => { window.removeEventListener(MAP_EVENT, listener); window.removeEventListener("storage", listener); window.removeEventListener(WORKSPACE_EVENT, listener); };
};
function useMapStore() {
  const raw = useSyncExternalStore(subscribe, () => demoStorage.getItem(MAP_KEY) ?? INITIAL_MAP, () => INITIAL_MAP);
  return useMemo(() => { try { return { ...JSON.parse(INITIAL_MAP), ...JSON.parse(raw) } as MapStore; } catch { return JSON.parse(INITIAL_MAP) as MapStore; } }, [raw]);
}
function createGraphStore(keys: string[]) {
  const read = () => typeof window === 'undefined' ? '[]' : JSON.stringify(keys.map(key => demoStorage.getItem(key)));
  let current = read();
  return { snapshot: () => current, subscribe: (listener: () => void) => {
    const refresh = () => { const next = read(); if (next !== current) { current = next; listener(); } };
    const cleanup = subscribe(refresh); refresh(); return cleanup;
  } };
}
function saveMap(store: MapStore) { demoStorage.setItem(MAP_KEY, JSON.stringify(store)); window.dispatchEvent(new Event(MAP_EVENT)); }
function useGraph(key?: string) {
  const raw = useSyncExternalStore(subscribe, () => key ? demoStorage.getItem(key) ?? "null" : "null", () => "null");
  return useMemo(() => { try { return JSON.parse(raw) as Graph | null; } catch { return null; } }, [raw]);
}
const domains = ["AI 打标与模型", "视频处理", "图片处理", "文档处理", "3D 处理", "表格与字段处理", "校验与过滤", "其他", "预览与交付", "音频处理", "存储与取数"];
const domainIcons = [Sparkles, Video, ImageIcon, FileText, Package, Table2, ShieldCheck, Grid2X2, ScanLine, AudioLines, Database];
const categoryDescriptions: Record<string, string> = {
  "IO / 读写交付": "读取、写入或交付数据与资源。", "Enrich / 补充字段": "为已有数据补充属性、标签或结果字段。", "Transform / 数据转换": "转换、规范化或重组已有数据。", "Filter / 校验过滤": "校验、筛选并保留符合要求的数据。", "Fanout / 拆分分发": "将一个输入拆分或分发为多个处理结果。",
};
type MapFlow = PipelineDraft & { legacy?: true; projectId?: number };
type CatalogueStatus = "online" | "offline" | "unlisted";

function Status({ label, online = false }: { label: string; online?: boolean }) {
  return <span className={online ? styles.online : styles.offline}>{label}</span>;
}

function FlowStatus({ flow, state }: { flow: MapFlow; state?: CatalogueStatus }) {
  if (flow.status === "draft") return <Status label="待发布" />;
  return <span className={styles.flowStatus}>
    <Status label="已发布" />
    {state && <Status label={state === "online" ? "已上线" : state === "offline" ? "已下线" : "未上线"} online={state === "online"} />}
  </span>;
}

// Snapshot evidence: these two tc-hawk ffmpeg stages use the CPU-accounted command runner.
const COMPUTE_RESOURCES: Record<string, string> = {
  "demo.ffmpeg.diy": "CPU",
  "demo.ffmpeg.diy.list": "CPU",
};

function mapGraphKey(flow: MapFlow) {
  if (flow.legacy) return "";
  return flow.status === "published" ? publishedGraphKey(flow) : "annotation-demo.graph." + flow.id;
}

function FieldTable({ fields }: { fields: (string | { key: string; type: string; cardinality?: string })[] }) {
  if (!fields.length) return <p className={styles.muted}>暂无字段记录</p>;
  const rows = fields.map(field => typeof field === "string"
    ? { name: field, type: "—" }
    : { name: field.key, type: field.type + (field.cardinality === "many" ? "[]" : "") });
  return <Table size="small" pagination={false} rowKey="name" dataSource={rows} columns={[
    { title: "字段", dataIndex: "name", render: (value: string) => <code>{value}</code> },
    { title: "类型", dataIndex: "type", width: "34%" },
  ]} />;
}

function rateValue(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? String(number) : undefined;
}

function defaultConfigValue(field: ConfigField) {
  return field.defaultValue?.trim() || field.constraints?.match(/(?:^|;)default:([^;]+)/)?.[1]?.trim();
}

function OperatorRates({ fields, defaults }: { fields: ConfigField[]; defaults?: OperatorRow["rateDefaults"] }) {
  const groups = [
    { label: "QPS", fields: fields.filter(field => /qps/i.test(field.key)), fallback: defaults?.qps ?? "—" },
    { label: "并发", fields: fields.filter(field => !/qps/i.test(field.key)), fallback: defaults?.concurrency ?? "—" },
  ];
  return <dl className={styles.rateGrid}>{groups.map(group => <div key={group.label}>
    <dt>{group.label}</dt>
    {group.fields.length ? group.fields.map(field => <dd key={field.key}>
      {group.fields.length > 1 && <span>{field.key} </span>}
      {rateValue(defaultConfigValue(field)) ?? group.fallback}
    </dd>) : <dd>{group.fallback}</dd>}
  </div>)}</dl>;
}

function WorkflowRates({ steps }: { steps: GraphNode[] }) {
  const rows = steps.flatMap(node => {
    const values = Object.entries(node.data?.config ?? {}).filter(([key, value]) => isRateField(key) && rateValue(value) !== undefined);
    const qps = values.filter(([key]) => /qps/i.test(key));
    const concurrency = values.filter(([key]) => !/qps/i.test(key));
    const format = (entries: typeof values) => entries.map(([key, value]) => entries.length === 1 ? rateValue(value) : key + " " + rateValue(value)).join("、");
    return values.length ? [{ id: node.id, name: node.data?.label || node.id, qps: format(qps) || "未记录", concurrency: format(concurrency) || "未记录" }] : [];
  });
  if (!rows.length) return <p className={styles.muted}>此版本未记录步骤级 QPS 或并发。</p>;
  return <Table size="small" pagination={false} rowKey="id" dataSource={rows} columns={[
    { title: "步骤", dataIndex: "name" }, { title: "QPS", dataIndex: "qps", width: "24%" },
    { title: "并发", dataIndex: "concurrency", width: "28%" },
  ]} />;
}

function isProcess(node: GraphNode) { return node.type !== "start" && node.type !== "end" && node.data?.kind !== "start" && node.data?.kind !== "end" && !["control.start", "control.result"].includes(node.data?.operatorId ?? node.data?.op ?? "") && !["开始", "结束"].includes(node.data?.label ?? ""); }

export function StageMapPage() {
  const router = useRouter(); const pathname = usePathname(); const searchParams = useSearchParams();
  const flowMode = pathname.replace(/\/$/, "").endsWith("/flows");
  const workspace = useWorkspace(); const mapStore = useMapStore();
  const account = useDemoAccount();
  const favorites = useWorkflowFavorites(account);
  const accessDemo = searchParams.get("operatorDemo") === "access";
  const [keyword, setKeyword] = useState(() => accessDemo ? (flowMode ? DEMO_WORKFLOW : PREVIEW_OPERATOR) : searchParams.get("operatorDemo") === "map" ? PREVIEW_OPERATOR : ""); const [domain, setDomain] = useState("全部算子");
  const [days, setDays] = useState<30 | 7>(30); const [status, setStatus] = useState("all"); const [offlineOnly, setOfflineOnly] = useState(false);
  const [selectedId, setSelectedId] = useState(() => searchParams.get("id") ?? String(OPERATORS[0].id));
  const detailRef = useRef<HTMLElement>(null);
  const [detailTab, setDetailTab] = useState("basic");
  const [editOpen, setEditOpen] = useState(false); const [flowIndex, setFlowIndex] = useState(0);
  const [form] = Form.useForm(); const [msg, contextHolder] = message.useMessage();
  const [listingFlow, setListingFlow] = useState<MapFlow>();
  const [listingForm] = Form.useForm<NonNullable<PipelineDraft["catalogue"]>>();
  const [listingSaving, setListingSaving] = useState(false);
  useEffect(() => {
    if (!accessDemo) return;
    const live = { ...JSON.parse(INITIAL_MAP), ...readOperatorMap(demoStorage.getItem(MAP_KEY)) } as MapStore;
    // The sample is verified and authorized for its creator, but not listed yet.
    if (!live.operatorByCode[PREVIEW_OPERATOR]) {
      saveMap({ ...live, operatorByCode: { ...live.operatorByCode, [PREVIEW_OPERATOR]: {
        name: "文本字段规范化", description: "去除输入文本首尾的空格，输出规范化文本。",
        category: "Transform / 数据转换", tags: ["表格与字段处理"],
      } } });
    }
    void prepareOperatorDemo("search").catch(error => msg.error(error.message));
  }, [accessDemo, msg]);
  const operators = useMemo(() => [...OPERATORS, ...registeredOperators].map(op => ({
    ...op, ...mapStore.operators[String(op.id)], ...mapStore.operatorByCode[op.code],
    online: mapStore.operatorByCode[op.code]?.online ?? mapStore.operators[String(op.id)]?.online ?? op.online,
  })), [mapStore]);
  const flows = useMemo<MapFlow[]>(() => {
    const local = workspace.groups.flatMap(group => group.drafts.filter(flow => !flow.internalGroup)
      .map(flow => ({ ...flow, projectId: groupProjectId(workspace, group) })));
    const legacy = batchWorkflowOptions(workspace.groups).flatMap(({ value, label, flow }) =>
      flow ? [] : [{ id: value, publishedId: value, name: label, description: null, status: "published" as const, outputs: [], legacy: true as const }],
    );
    return [...local, ...legacy];
  }, [workspace]);
  const graphStore = useMemo(() => createGraphStore(flows.map(mapGraphKey)), [flows]);
  const graphSnapshot = useSyncExternalStore(graphStore.subscribe, graphStore.snapshot, () => '[]');
  const savedGraphs = useMemo(() => {
    try {
      return (JSON.parse(graphSnapshot) as (string | null)[]).map(raw => {
        try { return JSON.parse(raw ?? "null") as Graph | null; } catch { return null; }
      });
    } catch { return []; }
  }, [graphSnapshot]);
  const flowState = (flow: MapFlow): CatalogueStatus | undefined => {
    if (flow.status !== "published" || flow.legacy) return undefined;
    if (flow.catalogueOnline !== true) return "unlisted";
    return mapStore.flowAvailability[flow.id] === false ? "offline" : "online";
  };
  const referenceIndex = useMemo(() => {
    const index = new globalThis.Map<string, typeof flows>();
    flows.forEach((flow, row) => {
      if (flow.status !== 'published' || flow.catalogueOnline !== true || mapStore.flowAvailability[flow.id] === false) return;
      const codes = new Set(savedGraphs[row]?.nodes?.map(node => node.data?.operatorId ?? node.data?.op).filter((code): code is string => Boolean(code)));
      codes.forEach(code => index.set(code, [...(index.get(code) ?? []), flow]));
    });
    return index;
  }, [flows, savedGraphs, mapStore.flowAvailability]);
  const references = (op: LocalOperator) => referenceIndex.get(op.code) ?? [];
  const operatorState = (op: LocalOperator): CatalogueStatus => op.online ? "online" :
    op.code === PREVIEW_OPERATOR && mapStore.operatorByCode[op.code]?.online === undefined ? "unlisted" : "offline";
  const filteredOperators = operators.filter(op => {
    const text = [op.name, op.code, op.category, ...op.tags].join(" ").toLowerCase();
    const domainMatch = domain === "全部算子" || op.tags.includes(domain) || (domain === "AI 打标与模型" && op.tags.includes("模型调用")) || (domain === "表格与字段处理" && op.tags.includes("字段处理"));
    return text.includes(keyword.trim().toLowerCase()) && domainMatch && (status === "all" || operatorState(op) === status) && (!offlineOnly || (op.online && references(op).length === 0));
  });
  const visibleFlows = flows.filter(flow => flow.status === "published" ||
    canViewProject(account, workspace.projects.find(project => project.id === flow.projectId)));
  const filteredFlows = sortByWorkflowFavorites(visibleFlows.filter(flow => {
    const index = flows.indexOf(flow);
    const terms = [flow.name, flow.id, publishedFlowId(flow), flow.description ?? "",
      workspace.projects.find(project => project.id === flow.projectId)?.name ?? "",
      ...(savedGraphs[index]?.nodes?.filter(isProcess).map(node => node.data?.label ?? node.data?.operatorId) ?? [])];
    const state = flowState(flow);
    return terms.join(" ").toLowerCase().includes(keyword.trim().toLowerCase())
      && (status === "all" || state === status || (status === "draft" && flow.status === "draft"))
      && (!offlineOnly || state === "online");
  }), favorites, flow => flow.status === "published" ? publishedFlowId(flow) : "");
  const selectedOp = filteredOperators.find(op => String(op.id) === selectedId || op.code === selectedId) ?? filteredOperators[0];
  const selectedFlow = filteredFlows.find(flow => flow.id === selectedId ||
    (flow.status === "published" && publishedFlowId(flow) === selectedId)) ?? filteredFlows[0];
  const activeFlow = flowMode ? selectedFlow : undefined;
  const graph = useGraph(activeFlow ? mapGraphKey(activeFlow) : undefined);
  const steps = graph?.nodes?.filter(isProcess) ?? [];
  const entryFields = declaredWorkflowInputs(graph) ?? [];
  const title = flowMode ? selectedFlow?.name : selectedOp?.name || selectedOp?.code;
  const selectedDefinition = editorDefinitions.find(op => op.id === selectedOp?.code);
  const neverListed = selectedOp && operatorState(selectedOp) === "unlisted";
  const [listing, setListing] = useState(false);
  const code = flowMode && selectedFlow?.status === "published" ? publishedFlowId(selectedFlow) : flowMode ? selectedFlow?.id : selectedOp?.code;
  const catalogueState = selectedFlow && flowState(selectedFlow);
  const online = flowMode ? catalogueState === "online" : selectedOp?.online ?? false;
  const canManageFlow = !!selectedFlow && !selectedFlow.legacy &&
    canViewProject(account, workspace.projects.find(project => project.id === selectedFlow.projectId));
  const selectedFavorite = activeFlow?.status === "published" && code !== undefined && favorites.includes(code);
  const resource = selectedOp && COMPUTE_RESOURCES[selectedOp.code];
  const operatorRateFields = selectedDefinition?.config.filter(field => isRateField(field.key)) ?? [];
  const operatorAdvancedFields = selectedDefinition?.config.filter(field => !isRateField(field.key)) ?? [];
  const composeRestriction = selectedOp && operatorComposeRestriction(selectedOp.code);
  const sampleSelected = accessDemo && (flowMode ? selectedFlow?.id === DEMO_WORKFLOW : selectedOp?.code === PREVIEW_OPERATOR);
  const sampleDenied = sampleSelected && operatorCallRestriction(PREVIEW_OPERATOR, account);
  const sampleAvailable = flowMode
    ? canManageFlow && activeFlow?.status === 'published' && activeFlow.version === 1 && steps.length === 1 && steps[0].data?.operatorId === PREVIEW_OPERATOR
    : !!selectedDefinition;
  const operatorOnlineMessage = composeRestriction ? "算子已在地图上线" : "算子已上线，可添加到工作流";
  const description = flowMode ? selectedFlow?.description ?? "暂无简介" : selectedOp?.description;
  const linkedFlows = selectedOp ? references(selectedOp) : [];
  const linkedFlow = linkedFlows[flowIndex % Math.max(1, linkedFlows.length)];
  const operatorStatus = (op: LocalOperator) => op.online ? "已上线" : operatorState(op) === "unlisted" ? "未上线" : "已下线";
  const metric = (op: Pick<OperatorRow, "calls30d">) => days === 30 ? op.calls30d.toLocaleString("en-US") : Math.floor(op.calls30d * 7 / 30).toLocaleString("en-US");
  const [descriptionTip, setDescriptionTip] = useState<string | null>(null);
  const descriptionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(descriptionTimer.current), []);

  function hideDescription() {
    clearTimeout(descriptionTimer.current);
    setDescriptionTip(null);
  }

  function listDescription(id: string, description: string | null | undefined) {
    return <Tooltip title={description} placement="bottomLeft" trigger={[]}
      open={descriptionTip === id} classNames={{ root: styles.descriptionTooltip }}>
      <span className={styles.itemDescription} onMouseEnter={event => {
        hideDescription();
        const text = event.currentTarget;
        if (description && text.scrollWidth > text.clientWidth) {
          descriptionTimer.current = setTimeout(() => {
            if (text.isConnected && text.scrollWidth > text.clientWidth) setDescriptionTip(id);
          }, 500);
        }
      }} onMouseLeave={hideDescription}>{description || "暂无简介"}</span>
    </Tooltip>;
  }

  const selectItem = (id: string) => {
    hideDescription();
    setSelectedId(id);
    setDetailTab("basic");
    setFlowIndex(0);
    router.replace("/hawk/stage-map" + (flowMode ? "/flows" : "") + "?id=" + encodeURIComponent(id) + (accessDemo ? "&operatorDemo=access" : ""), { scroll: false });
    const detail = detailRef.current;
    if (!detail) return;
    detail.scrollTop = 0;
    if (window.getComputedStyle(detail).getPropertyValue("--stacked-detail") === "1") {
      requestAnimationFrame(() => {
        detail.focus({ preventScroll: true });
        detail.scrollIntoView({ block: "start" });
      });
    }
  };
  const switchMode = (mode: "op" | "flow") => { setDetailTab("basic"); setKeyword(""); setDomain("全部算子"); setStatus("all"); setOfflineOnly(false); router.push("/hawk/stage-map" + (mode === "flow" ? "/flows" : "") + (accessDemo ? "?operatorDemo=access" : "")); };
  const openEdit = () => {
    form.resetFields();
    if (flowMode && selectedFlow) form.setFieldsValue({ name: selectedFlow.name, description: selectedFlow.description ?? "", usage: mapStore.flowUsage[selectedFlow.id] ?? "" });
    else if (selectedOp) form.setFieldsValue({ ...selectedOp, tags: selectedOp.tags });
    setEditOpen(true);
  };
  const toggleFavorite = () => {
    if (activeFlow?.status !== "published" || !code) return;
    try { setWorkflowFavorite(account, code, !selectedFavorite); setSelectedId(code); }
    catch { msg.error("收藏状态保存失败，请重试"); }
  };
  const saveEdit = async () => {
    try {
      const values = await form.validateFields();
      if (flowMode && selectedFlow) {
        const current = readWorkspace();
        if (!await writeWorkspace({ ...current, groups: current.groups.map(group => ({ ...group, drafts: group.drafts.map(flow => flow.id === selectedFlow.id ? { ...flow, name: values.name, description: values.description } : flow) })) })) throw new Error("保存失败");
        saveMap({ ...mapStore, flowUsage: { ...mapStore.flowUsage, [selectedFlow.id]: values.usage ?? "" } });
      } else if (selectedOp) {
        const live = { ...mapStore, ...readOperatorMap<Partial<LocalOperator>>(demoStorage.getItem(MAP_KEY)) };
        saveMap({ ...live, operatorByCode: { ...live.operatorByCode, [selectedOp.code]: { ...live.operatorByCode?.[selectedOp.code], ...values, ...(listing ? { online: true } : {}) } } });
      }
      setListing(false);
      setEditOpen(false); msg.success(listing ? operatorOnlineMessage : "已保存到本地原型");
    } catch (error) { if (error instanceof Error) msg.error("保存失败，请检查本地存储后重试"); }
  };
  function currentManagedFlow(id: string) {
    const current = readWorkspace();
    const group = current.groups.find(item => item.drafts.some(flow => flow.id === id));
    const project = group && current.projects.find(item => item.id === groupProjectId(current, group));
    const flow = group?.drafts.find(item => item.id === id);
    return flow?.status === "published" && !flow.internalGroup && canViewProject(account, project) ? flow : undefined;
  }

  async function saveFlowListing() {
    if (!listingFlow || listingSaving) return;
    setListingSaving(true);
    try {
      const values = await listingForm.validateFields();
      const flow = currentManagedFlow(listingFlow.id);
      if (!flow) { msg.error("工作流当前不可操作，请刷新后重试"); return; }
      const issue = workflowListingIssue(flow);
      if (issue) { msg.error(issue); return; }
      const current = readWorkspace();
      const catalogue = { name: values.name.trim(), description: values.description.trim(), type: values.type.trim(), domain: values.domain.trim() };
      const groups = current.groups.map(group => ({
        ...group, drafts: group.drafts.map(item => item.id === flow.id ? { ...item, catalogueOnline: true, catalogue } : item),
      }));
      if (!await writeWorkspace({ ...current, groups })) throw new Error("保存失败");
      const live = { ...mapStore, ...readOperatorMap<Partial<LocalOperator>>(demoStorage.getItem(MAP_KEY)) };
      if (live.flowAvailability[flow.id] === false) {
        saveMap({ ...live, flowAvailability: { ...live.flowAvailability, [flow.id]: true } });
      }
      setListingFlow(undefined);
      msg.success("已上线，可在工作流编排中复用");
    } catch (error) {
      if (!error || typeof error !== "object" || !("errorFields" in error)) msg.error("上线资料保存失败，请重试");
    } finally { setListingSaving(false); }
  }

  const changeOnline = () => {
    try {
      const live = { ...mapStore, ...readOperatorMap<Partial<LocalOperator>>(demoStorage.getItem(MAP_KEY)) };
      if (flowMode && selectedFlow) {
        const flow = currentManagedFlow(selectedFlow.id);
        if (!flow) { msg.error("工作流当前不可操作，请刷新后重试"); return; }
        if (flow.catalogueOnline !== true) {
          const issue = workflowListingIssue(flow);
          if (issue) { msg.error(issue); return; }
          listingForm.setFieldsValue(flow.catalogue ?? { name: flow.name, description: flow.description ?? "", type: "", domain: "" });
          setListingFlow(selectedFlow);
          return;
        }
        const isOnline = live.flowAvailability[flow.id] !== false;
        if (!isOnline) {
          const issue = workflowListingIssue(flow);
          if (issue) { msg.error(issue); return; }
        }
        saveMap({ ...live, flowAvailability: { ...live.flowAvailability, [flow.id]: !isOnline } });
        msg.success(isOnline ? "已下线（本地）" : "已上线，可在工作流编排中复用");
      } else if (selectedOp) {
        const updated = { ...selectedOp, ...live.operatorByCode[selectedOp.code] };
        if (!updated.online && (!updated.name.trim() || !updated.description.trim() || !updated.category || !updated.tags.length)) {
          openEdit(); setListing(true); return;
        }
        saveMap({ ...live, operatorByCode: { ...live.operatorByCode, [selectedOp.code]: { ...live.operatorByCode?.[selectedOp.code], online: !updated.online } } });
        msg.success(updated.online ? "已下线（本地）" : operatorOnlineMessage);
      }
    } catch { msg.error("保存失败，请检查本地存储后重试"); }
  };

  return <div className={styles.page}>{contextHolder}<div className={styles.root}>
    <header className={styles.header}><div className={styles.heading}><span className={styles.mapIcon}><Map size={24} /></span><h2>算子地图</h2></div><div className={styles.modeSwitch}><button className={!flowMode ? styles.activeMode : ""} onClick={() => switchMode("op")}><Layers size={14} />算子</button><button className={flowMode ? styles.activeMode : ""} onClick={() => switchMode("flow")}><Workflow size={14} />工作流</button></div></header>
    <div className={styles.layout}>
      <aside className={styles.sidebar} aria-label={flowMode ? "工作流列表" : "算子列表"}><div className={styles.filters}>
        <div className={styles.search}><Input allowClear prefix={<SearchOutlined />} placeholder={flowMode ? "搜索 Flow 名称、ID、步骤..." : "搜索算子名称、ID、领域..."} value={keyword} onChange={event => setKeyword(event.target.value)} /></div>
        {!flowMode && <div className={styles.domains}><button className={domain === "全部算子" ? styles.activeDomain : ""} onClick={() => setDomain("全部算子")}><Boxes size={14} /><span>全部算子</span></button>{domains.map((name, index) => { const Icon = domainIcons[index]; return <Tooltip key={name} title={name}><button aria-label={name} className={domain === name ? styles.activeDomain : ""} onClick={() => setDomain(name)}><Icon size={14} /></button></Tooltip>; })}</div>}
        <div className={styles.filterMeta}>
          <span className={styles.count}>{flowMode ? filteredFlows.length : filteredOperators.length} 项</span>
          {!flowMode && <Tooltip title={days === 7 ? "本地演示：按近 30 天调用量的 7/30 折算，非真实 7 天统计" : "本地演示调用量"}>
            <div className={styles.metricSwitch}><button className={days === 30 ? styles.activeMetric : ""} onClick={() => setDays(30)}>近 30 天</button><button className={days === 7 ? styles.activeMetric : ""} onClick={() => setDays(7)}>近 7 天</button></div>
          </Tooltip>}
          <Select aria-label="上线状态" value={status} onChange={setStatus} options={[
            { value: "all", label: "全部" }, { value: "online", label: "已上线" }, { value: "offline", label: "已下线" },
            { value: "unlisted", label: "未上线" },
            ...(flowMode ? [{ value: "draft", label: "待发布" }] : []),
          ]} className={styles.statusSelect} />
          <span className={styles.offlineFilter}>仅看可下线<Switch aria-label="仅看可下线" size="small" checked={offlineOnly} onChange={setOfflineOnly} /></span>
        </div>
      </div><div className={styles.list}>
        {!flowMode ? filteredOperators.map(op => <button key={op.id} type="button" className={styles.listItem + (op.id === selectedOp?.id ? " " + styles.selectedItem : "")}
            data-operator-code={op.code} aria-pressed={op.id === selectedOp?.id} onClick={() => selectItem(String(op.id))}>
            <span className={styles.itemIcon} aria-hidden="true"><Layers size={16} /></span>
            <span className={styles.itemBody}>
              <span className={styles.itemHeader}>
                <span className={styles.itemTitle}>
                  <strong>{op.name || op.code}</strong><Status label={operatorStatus(op)} online={op.online} />
                </span>
                {op.calls30d > 0 && <span className={styles.callStat} aria-label={`近 ${days} 天调用量 ${metric(op)} 次`}>{metric(op)} 次</span>}
              </span>
              {listDescription("operator-" + op.id, op.description)}
            </span>
          </button>
        ) : filteredFlows.map(flow => {
          const published = flow.status === "published";
          const identity = published ? publishedFlowId(flow) : flow.id;
          const revision = published && !flow.legacy ? workflowVersionLabel(identity) : "";
          const favorite = published && favorites.includes(identity);
          return <button key={identity} type="button" className={styles.listItem + (flow.id === selectedFlow?.id ? " " + styles.selectedItem : "")}
              data-workflow-version={published ? identity : undefined} aria-pressed={flow.id === selectedFlow?.id} onClick={() => selectItem(identity)}>
              <span className={styles.itemIcon + " " + styles.flowItemIcon} aria-hidden="true"><Workflow size={16} /></span>
              <span className={styles.itemBody}>
                <span className={styles.itemHeader}>
                  <span className={styles.itemTitle}>
                    <strong title={flow.name}>{flow.name}</strong>{revision && <span className={styles.revision}>{revision}</span>}
                    {favorite && <StarFilled className={styles.favorite} aria-label="已收藏" />}
                  </span>
                  <FlowStatus flow={flow} state={flowState(flow)} />
                </span>
                {listDescription("flow-" + identity, flow.description)}
              </span>
            </button>;
        })}
        {(flowMode ? filteredFlows : filteredOperators).length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={"没有匹配的" + (flowMode ? "工作流" : "算子")} />}
      </div></aside>
      <main className={styles.detail} ref={detailRef} tabIndex={-1} aria-label="详情">{title ? <>
        <div className={styles.detailOverview}><div className={styles.detailHeader}>
          <span className={styles.detailIcon + " " + (flowMode ? styles.flowDetailIcon : "")}>{flowMode ? <Workflow size={24} /> : <Layers size={24} />}</span>
          <div className={styles.detailTitleWrap}>
            <div className={styles.kicker}>{flowMode ? "工作流" : "算子"}
              {activeFlow ? <FlowStatus flow={activeFlow} state={catalogueState} />
                : <Status label={online ? "已上线" : neverListed ? "未上线" : "已下线"} online={online} />}
            </div>
            <h3>{title}</h3>
            <Typography.Text className={styles.detailCode} copyable={{ text: code }}>{code}</Typography.Text>
            <p className={styles.detailDescription}>{description || "暂无简介"}</p>
          </div>
        </div>
        <div className={styles.actionBar}>
          {sampleSelected && <SampleInvocation key={account + code} title={title} flow={flowMode} available={sampleAvailable} online={online} />}
          {!sampleDenied && (!flowMode || canManageFlow) && <Button icon={<EditOutlined />} onClick={() => { setListing(false); openEdit(); }}>编辑</Button>}
          {!sampleDenied && (!flowMode || (canManageFlow && activeFlow?.status === "published")) && (flowMode && catalogueState === "unlisted"
            ? <Button aria-label="上线" icon={<PoweroffOutlined />} onClick={changeOnline}>上线</Button>
            : <Popconfirm title={"确认" + (online ? "下线" : "上线") + (flowMode ? "工作流" : "算子") + "？"}
              description={flowMode ? online ? "下线后将移出编排复用目录，仍可用于创建批次。" : "上线后可在编排中作为 Flow 复用。"
                : !composeRestriction
                  ? online ? "下线后，新工作流无法添加此算子。已发布工作流及其批次可继续使用。" : "上线后可将此算子添加到工作流。"
                  : online ? "下线后，此算子在地图中显示为已下线。" : "上线后，此算子在地图中显示为已上线。"}
              onConfirm={changeOnline} okText="确认" cancelText="取消">
              <Button aria-label={online ? "下线" : "上线"} icon={<PoweroffOutlined />}>{online ? "下线" : "上线"}</Button>
            </Popconfirm>)}
          {accessDemo && !flowMode && sampleSelected && <Button onClick={() => router.push(OPERATOR_EDITOR_PATH + "&from=operator-access")}>查看编排候选</Button>}
          {!flowMode && selectedOp?.online && !composeRestriction &&
            <Button type="primary" onClick={() => {
              const query = new URLSearchParams({ draft: 'new-' + crypto.randomUUID(), operator: selectedOp.code, from: 'operator-map', mapId: String(selectedOp.id) });
              router.push("/hawk/pipeline/editor?" + query);
            }}>去编排</Button>}
          {activeFlow?.status === "published" &&
            <Button icon={selectedFavorite ? <StarFilled className={styles.favorite} /> : <StarOutlined />}
              aria-label={selectedFavorite ? "取消收藏" : "收藏"} aria-pressed={!!selectedFavorite} onClick={toggleFavorite}>{selectedFavorite ? "取消收藏" : "收藏"}</Button>}
        </div>
        {sampleSelected ? <p className={styles.composeNote}>{sampleDenied || (!sampleAvailable ? "当前版本或依赖不可用" : online ? "已获调用授权，可在手动编排中选用。" : "已获调用授权。上线后可在手动编排中选用。")}</p>
          : !flowMode && composeRestriction && <p className={styles.composeNote}>{composeRestriction}。</p>}
        </div>
        {!flowMode && selectedOp?.code === PREVIEW_OPERATOR && searchParams.get("operatorDemo") === "map" &&
          <p className={styles.demoLink}><a href={publicAsset(OPERATOR_EDITOR_PATH)}>查看编排候选演示</a></p>}
        <Tabs className={styles.detailTabs} animated={false} aria-label="配置分区" activeKey={detailTab} onChange={setDetailTab} items={[
          { key: "basic", label: "基础配置", children: <>
            <section className={styles.section}>
              <h4 className={styles.fieldsHeading}>QPS 与并发</h4>
              {activeFlow ? <WorkflowRates steps={steps} /> : <OperatorRates fields={operatorRateFields} defaults={selectedOp?.rateDefaults} />}
            </section>
            <section className={styles.section}>
              <h4 className={styles.fieldsHeading}>输入字段</h4>
              <FieldTable fields={activeFlow ? entryFields : selectedDefinition?.inputs ?? (selectedOp?.code === "storage.copy_between" ? OPERATOR_DETAIL.inputs.map(field => ({ key: field.field, type: field.type })) : [])} />
            </section>
            <section className={styles.section}>
              <h4 className={styles.fieldsHeading}>输出字段</h4>
              <FieldTable fields={activeFlow ? activeFlow.outputs : selectedDefinition?.outputs ?? (selectedOp?.code === "storage.copy_between" ? OPERATOR_DETAIL.outputFields : [])} />
            </section>
          </> },
          { key: "advanced", label: "高级配置", children: activeFlow ? <>
            <section className={styles.section}><div className={styles.flowInfo}>
              <div><span>服务场景</span><p>{mapStore.flowUsage[activeFlow.id] || "未记录"}</p></div>
              <div><span>最近运行</span><p>未记录</p></div>
              <div><span>步骤数</span><p>{graph ? steps.length + " 个" : "未保存画布"}</p></div>
            </div></section>
            <section className={styles.section}><h4 className={styles.smallHeading}><Workflow size={14} />处理链路</h4>
              {steps.length ? steps.map((node, index) => <div className={styles.processItem} key={node.id}>
                <span className={styles.processIndex}>{index + 1}</span>
                <div><strong>{node.data?.label || node.id}</strong><div className={styles.processCode}>{node.data?.operatorId || node.data?.op || node.id}</div></div>
              </div>) : <p className={styles.muted}>{graph ? "暂无处理步骤" : "尚无本地画布快照"}</p>}
            </section>
          </> : selectedOp && <>
            <section className={styles.section}>
              <h4>算子参数</h4>
              {operatorAdvancedFields.length ? <Table size="small" pagination={false} rowKey="key" dataSource={operatorAdvancedFields} columns={[
                { title: "参数", dataIndex: "key", render: (value: string) => <code>{value}</code> },
                { title: "类型", dataIndex: "type", width: "23%" },
                { title: "默认值", width: "28%", render: (_, field) => defaultConfigValue(field) || "—" },
              ]} /> : selectedOp.code === "storage.copy_between" ? (["src", "dst"] as const).map(side => <div className={styles.configGroup} key={side}>
                <strong>{side}</strong><div>{OPERATOR_DETAIL.config[side].map(field => <code key={field.key}>{field.key}</code>)}</div>
              </div>) : <p className={styles.muted}>暂无参数记录</p>}
            </section>
            {(resource || selectedOp.calls30d > 0) && <section className={styles.section}>
              <h4>资源与调用</h4>
              <div className={styles.flowInfo}>
                {resource && <div><span>算力资源类型</span><p>{resource}</p></div>}
                {selectedOp.calls30d > 0 && <div><span>近 {days} 天调用量</span><p>{metric(selectedOp)} 次</p></div>}
              </div>
            </section>}
            <section className={styles.section}>
              <h4>领域与类别</h4>
              <div className={styles.classificationTags}>{selectedOp.tags.map(tag => <span key={tag} className={styles.domainTag}>{tag}</span>)}
                {selectedOp.category && <span className={styles.categoryTag}>{selectedOp.category}</span>}
              </div>
              <p>{selectedOp.category ? categoryDescriptions[selectedOp.category] : "暂无类型与领域资料"}</p>
            </section>
            <section className={styles.section}><div className={styles.flowPanel}><div className={styles.flowPanelHeader}><div><h4>当前参与的 Flow</h4><p>仅展示已上线的 Flow。</p></div><span>{linkedFlows.length} 条</span><Button aria-label="上一个 Flow" icon={<LeftOutlined />} disabled={linkedFlows.length < 2} onClick={() => setFlowIndex(index => (index - 1 + linkedFlows.length) % linkedFlows.length)} /><Button aria-label="下一个 Flow" icon={<RightOutlined />} disabled={linkedFlows.length < 2} onClick={() => setFlowIndex(index => index + 1)} /></div>{linkedFlow ? <div className={styles.linkedFlow}><button onClick={() => { setDetailTab("basic"); router.push("/hawk/stage-map/flows?id=" + encodeURIComponent(linkedFlow.id)); setSelectedId(linkedFlow.id); }}>{linkedFlow.name}<ExportOutlined /></button><p>{linkedFlow.description || "暂无简介"}</p><span>{linkedFlow.outputs.join(", ")}</span></div> : <div className={styles.flowEmpty}>暂无已收录的参与记录。</div>}</div></section>
            <section className={styles.section}><h4>历史参与的 Flow</h4><p className={styles.muted}>暂无已收录的参与记录。</p></section>
            <section className={styles.section}><h4>适合什么时候使用</h4><p>{selectedOp.usage || "未记录"}</p><h4>使用前先确认</h4><p>{selectedOp.prerequisite || "未记录"}</p></section>
            <section className={styles.section}><h4>使用提醒</h4><p className={styles.muted}>{selectedOp.risks || "暂无使用提醒"}</p></section>
          </> },
        ]} />
      </> : <Empty className={styles.noSelection} description="请选择左侧条目" />}</main>
    </div>
  </div><Modal open={editOpen} width={960} title={<div className={styles.modalTitle}><span><PlusOutlined /></span>{flowMode ? "编辑工作流" : listing ? "补齐上线资料" : "编辑算子"}</div>} className={styles.editModal} onCancel={() => { setEditOpen(false); setListing(false); }} onOk={() => void saveEdit()} okText={listing ? "保存并上线" : "保存"} cancelText="取消" okButtonProps={{ icon: <SaveOutlined /> }} forceRender>
    <Form form={form} layout="vertical" preserve={false}><div className={styles.formGrid}><Form.Item name="name" label="名称" rules={[{ required: flowMode || listing, whitespace: true, message: "请输入名称" }]}><Input placeholder="请输入名称" /></Form.Item><Form.Item label="正式 ID" required><Input disabled value={code} /></Form.Item></div><Form.Item name="description" label="简介" rules={[{ required: !flowMode && listing, whitespace: true, message: "请输入简介" }]}><Input.TextArea placeholder="请输入简介" autoSize={{ minRows: 1, maxRows: 3 }} /></Form.Item>
      {!flowMode ? <><div className={styles.formGrid}><Form.Item name="tags" label="领域" rules={[{ required: listing, message: "请选择领域" }]}><Select mode="tags" options={domains.map(value => ({ value, label: value }))} /></Form.Item><Form.Item name="category" label="行为类别" rules={[{ required: listing, message: "请选择行为类别" }]}><Select options={OPERATOR_FILTERS.slice(1).map(value => ({ value, label: value }))} /></Form.Item></div><Form.Item name="usage" label="适合用于"><Input.TextArea placeholder="请输入适合用于的场景" autoSize={{ minRows: 1, maxRows: 3 }} /></Form.Item><Form.Item name="prerequisite" label="使用前提"><Input.TextArea placeholder="请输入使用前提" autoSize={{ minRows: 1, maxRows: 3 }} /></Form.Item><Form.Item name="risks" label="风险说明 每行一条"><Input.TextArea rows={3} /></Form.Item></> : <Form.Item name="usage" label="服务场景"><Input.TextArea placeholder="请输入服务场景" rows={3} /></Form.Item>}
    </Form>
  </Modal>
  <Modal title="上线工作流" open={!!listingFlow} onCancel={() => setListingFlow(undefined)}
    onOk={() => void saveFlowListing()} okText="确认上线" cancelText="取消"
    forceRender confirmLoading={listingSaving} cancelButtonProps={{ disabled: listingSaving }}
    closable={!listingSaving} maskClosable={!listingSaving} keyboard={!listingSaving}>
    <Form form={listingForm} layout="vertical">
      <Form.Item name="name" label="能力名称" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
      <Form.Item name="description" label="简介" rules={[{ required: true, whitespace: true }]}><Input.TextArea rows={3} /></Form.Item>
      <Form.Item name="type" label="类型" rules={[{ required: true, whitespace: true }]}><Input placeholder="例如：工作流" /></Form.Item>
      <Form.Item name="domain" label="领域" rules={[{ required: true, whitespace: true }]}><Input placeholder="例如：视频处理" /></Form.Item>
    </Form>
  </Modal></div>;
}
