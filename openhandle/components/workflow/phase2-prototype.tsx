"use client";
import { demoStorage } from '../../../src/lib/demo-storage';

// Throwaway interaction prototype. One focused direction follows the user's
// minimal-change brief. ?prototype=phase2 keeps the existing prototype intact.
// No company source, production API, persistence, or real execution is used.
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import {
  Background, BackgroundVariant, BaseEdge, Controls, EdgeLabelRenderer, Handle,
  MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, getBezierPath,
  useEdgesState, useNodesState, useReactFlow, type Connection, type Edge,
  type EdgeProps, type Node, type NodeProps,
} from "@xyflow/react";
import {
  AlertCircle, ArrowLeft, CheckCircle2, ChevronDown, ChevronRight,
  ChevronUp, Copy, Database, FileCheck2, Focus, GitBranch, Hand,
  History, Info, LoaderCircle, Maximize2, MousePointer2, Play, Plus,
  Redo2, Save, Settings2, ShieldCheck, Trash2, Undo2, User,
  Workflow, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createNode, DEFAULT_STAGE_CONCURRENCY, fieldsCompatible, fieldsExactlyMatch, getOperator, getOperatorRoutes, getConditionRules, isRateField, routeRelayId, routeRelayInput,
  type FieldDirection, type FieldMapping, type FieldRow, type OperatorField,
  type WorkflowNodeData, type WorkflowConfigValue,
} from "@/app/lib/workflow";
import { FloatingDock } from "@/components/ui/floating-dock";
import { SourcePicker } from "./source-picker";
import { fixedInputValue, supportsFixedInput } from "./fixed-input";
import { configuredFields, declaredFieldRows, draftInputRows, fieldListConfigKey, fieldRowError, fieldsFromRows, nodeFieldRows } from "./field-rows";
import { BasicLibrary } from './basic-library';
import { blockedOnlineNodes, DEMO_FLOW, PREVIEW_OPERATOR, operatorComposeRestriction, operatorIsOnline, readCurrentOperatorMap, type PublicationGraph } from '../../../src/lib/operator-publication';
import { capabilityIsOnline, localFlowDefinition, resolveWorkflowReference, useListedLocalCandidates, useOperatorMap } from './operator-availability';
import { LocalPublish } from './local-publish';
import { publicationSegments, trialSegment, isSplitOperator } from './local-publish-model';
import { LocalVersions } from './local-versions';
import { buildOutputSchema, columnTypes, importOutputSchema, outputShapeErrors, outputColumnPath, type OutputShapeField } from "./output-schema";
import { DiagnosisPanel } from "./diagnosis-panel";
import type { DiagnosisContext } from "./prototype-diagnosis";
import { applyConfigurationPlan, reverseConfigurationPlan, type ConfigurationPlan, type DiagnosisNodeSnapshot, type RepairOutcome } from "./diagnosis-repair";
import { NODE_REFERENCE_MIME, canCopyCanvasNode, copyDiagnosisReference, createNodeReference, createFieldReference, referenceToken, readNodeReferencePaste, resolveNodeReference, expandFieldReferences, referencePattern, mergeNodeReferences, nodeReferenceKey, prototypeReferenceScope, type NodeReference, type NodeReferenceIcon } from "./node-reference";
import { nextNodePosition } from "./node-placement";
import { inferGraphInputs } from "./workflow-inputs";
import { workflowOutputFields } from './workflow-outputs';
import { trialSampleInputIssues, simulateTrial, retainTrial, trialResultNodes, type TrialSample, type NodeTrialRecord } from "./trial-run";
import { activeTrials, deleteTrial, trialCapacity, updateTrialMetadata, TRIAL_LIMIT, type TrialRetention } from "./trial-history";
import { loadTrialHistory, saveTrialHistory } from "./trial-history-store";
import { TrialScopeSelection } from './trial-scope-selection';
import { TrialHandoffInspector } from './trial-handoff-inspector';
import { TrialManualInput } from './trial-record-input';
import { trialBoundaries, boundaryIssues, handoffConfig, effectiveHandoff, handoffSampleFields, emptyHandoff, compileTrialHandoff, type TrialHandoffConfig, type FrozenTrialHandoff } from './trial-handoff';
import { trialResource } from './trial-resource';
import { TrialCidInput, TrialResourceActions } from './trial-resource-controls';
import { TrialDock, TrialRunDetails, TrialRunHistory, TrialSamplePreparation, TrialSamplePreview } from "./trial-run-panel";
import { ReferenceTextEditor } from "./reference-text-editor";
import { NodeReferenceGlyph } from "./node-reference-icon";
import { CapabilityDiscovery } from "./capability-discovery";
import { candidates, flowSource, understandingIds } from "./capability-catalog";
import { canUseCapability, selectCapabilityVersion, type Capability as Candidate, type SearchMode } from "./capability-search";
import { buildFlowDraft, type DraftOrigin } from "./flow-draft";
import { CAPABILITY_DRAG_MIME, resolveCapabilityDrop } from "./capability-drag";
import { allocationMode, exceedsRelayLayers, relayLayerIssue } from "@/app/lib/route-rules";
import { newRelayPorts, portLabel, portLimit, relayPorts, relaySupportsField, ruleIssue } from "@/app/lib/relay-ports";
import { relayPublication, type RelayPublication } from "./relay-publication";
import { RouteRelayInspector } from "./route-relay-inspector";
import "./phase2-prototype.css";

type PhaseData = WorkflowNodeData & {
  purpose?: "understanding" | "generation";
  source?: "engineering" | "custom";
  expanded?: boolean;
  readOnly?: boolean;
  issue?: string;
  sourcePreview?: boolean; ignored?: boolean; handoffNeighbor?: boolean;
  addHint?: string;
  addLabel?: string;
  relayTargets?: Record<string, string>;
  handoffInputs?: { edgeId: string; sourceLabel: string; status: string; open: () => void }[];
  onAdd?: (id: string) => void;
  onExpand?: (id: string) => void;
};
type PhaseNode = Node<PhaseData, "phase2" | "phase2group">;
type PhaseEdge = Edge<{ onInsert?: (id: string) => void; mappingFields?: { key: string; label: string }[]; onMap?: (field: string) => void; trialHandoff?: TrialHandoffConfig; route?: string }, "phase2">;
type Issue = { nodeId: string; edgeId?: string; field?: string; primaryKey?: boolean; message: string };
type Run = TrialRetention & {
  id: string; sequence?: number; scope?: string; groupIndex?: number; failures: Issue[]; sample: TrialSample; records: Record<string, NodeTrialRecord>;
  phase: "running" | "passed" | "failed";
  revision: number; count: number; startedAt: string;
  nodes: PhaseNode[]; edges: PhaseEdge[]; inputs: string[]; unexecutedIds?: string[]; failureNode?: string; failureReason?: string;
  canvasSnapshot?: Snapshot; handoff?: FrozenTrialHandoff; groupNodeIds?: string[];
};
type Dock = "none" | "validation" | "setup" | "run" | "history";
type AddContext = { source?: string; edge?: string; branch?: boolean };
type Snapshot = { nodes: PhaseNode[]; edges: PhaseEdge[] };
let prototypeNodeSequence = 10;
function allocateNodeId() { return `p2-${++prototypeNodeSequence}`; }

const modelNames: Record<string, string> = {
  "demo.ai-platform.gemini": "Gemini", "demo.ai-platform.deepseek": "DeepSeek",
  "demo.ai-platform.qwen_tmp1": "Qwen", "demo.ai-platform.seedream.img2img": "Seedream",
};
const runtimeDefaults = { 超时时间: 600 };
const isFieldList = (key: string) => /^(输入字段|输出字段|工作流输入字段)$/.test(key);
const defaultOutputShape: OutputShapeField[] = [
  { key: "title", type: "String", required: true, description: "视频标题" },
  { key: "keywords", type: "String", required: true, description: "内容关键词，多个关键词用逗号分隔" },
  { key: "summary", type: "String", required: true, description: "主要内容摘要" },
];
function clone<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }
function makeNode(operatorId: string, id: string, x: number, y: number, extra: Partial<PhaseData> = {}): PhaseNode {
  const op = getOperator(operatorId);
  const base: Pick<PhaseNode, "id" | "position" | "data"> = op ? createNode(op, id, { x, y }) : { id, position: { x, y }, data: { operatorId, label: operatorId === "phase2.ratio" ? "比例分流" : "合流", kind: "control" as const, config: operatorId === "phase2.ratio" ? { 分支数: 2, "分支1比例": 70, "分支2比例": 30 } : {}, mappings: {}, validationCount: 0 } };
  return { ...base, type: "phase2", data: { ...base.data, ...extra } };
}
function makeEdge(source: string, target: string, extra: Partial<PhaseEdge> = {}): PhaseEdge {
  return { id: `${source}-${target}-${Math.random().toString(36).slice(2, 6)}`, source, target, type: "phase2", markerEnd: { type: MarkerType.ArrowClosed, color: "#a4abb5", width: 16, height: 16 }, ...extra };
}
function initialGraph(): Snapshot {
  const start = makeNode("control.start", "start", 60, 180, { label: "开始" });
  const transfer = makeNode("demo.vod.upload.tos", "transfer", 235, 180, { label: "视频转存" });
  start.data.config["工作流输入字段"] = "[]";
  const ai = makeNode("demo.ai-platform.gemini", "ai", 410, 180, { label: "AI 理解与标注", purpose: "understanding" });
  ai.data.mappings = { tos_path: { sourceType: "upstream", sourceNodeId: "transfer", sourceField: "tos_path" } };
  ai.data.config["提示词"] = "描述视频的主要内容，供内容运营人员快速了解视频主题。";
  ai.data.config["AI输出结构"] = JSON.stringify(defaultOutputShape);
  const end = makeNode("control.result", "end", 585, 180, { label: "结束" });
  return { nodes: [start, transfer, ai, end], edges: [makeEdge("start", "transfer"), makeEdge("transfer", "ai"), makeEdge("ai", "end")] };
}
function getFlow(data: PhaseData) { return flowSource.find((f) => f.id === data.flowId && (!data.flowVersion || f.version === data.flowVersion)) ?? (data.flowId && data.flowVersion ? localFlowDefinition(data.flowId, data.flowVersion) : undefined); }
function inputFields(data: PhaseData): OperatorField[] {
  const flow = getFlow(data);
  return configuredFields(data, "inputs", flow?.nodes[0]?.operatorId);
}
function outputShape(data: PhaseData): OutputShapeField[] {
  if (!data.purpose || data.purpose !== "understanding") return [];
  try {
    const parsed = JSON.parse(String(data.config["AI输出结构"] ?? ""));
    if (Array.isArray(parsed)) return parsed.filter((field) => typeof field?.key === "string").map((field) => ({ key: field.key, type: String(field.type ?? "String"), required: Boolean(field.required), description: String(field.description ?? ""), ...(Array.isArray(field.choices) ? { choices: field.choices.map(String) } : {}) }));
  } catch { /* Keep the sample structure visible if an old draft has no structure yet. */ }
  return clone(defaultOutputShape);
}
function relayExample(files = false): Snapshot {
  const start = makeNode("control.start", "start", 40, 220, { label: "开始" });
  if (files) {
    const list = makeNode("demo.tos.list", "list", 224, 220, { label: "遍历文件" });
    const fileName = { key: "file_name", type: "String", semanticType: "file.name", cardinality: "one" };
    start.data.config["工作流输入字段"] = JSON.stringify(inputFields(list.data));
    list.data.fieldRows = { outputs: declaredFieldRows([...declaredOutputs(list.data), fileName]) };
    list.data.mappings.dir = { sourceType: "upstream", sourceNodeId: start.id, sourceField: "dir" };
    const ports = ["csv", "pdf", "txt"].map((value, index) => ({ id: String(index), value, mode: "suffix" as const }));
    const relay = makeNode(routeRelayId, "relay", 415, 200, {
      mappings: { [routeRelayInput]: { sourceType: "upstream", sourceNodeId: list.id, sourceField: fileName.key } },
      relayPorts: ports,
    });
    const steps = ["CSV 表格去重", "PDF 文档解析", "TXT 文本提取"].map((label, index) => {
      const node = makeNode(index ? "demo.ai-platform.gemini" : "demo.csv.unique", "step-" + index, 645, 52 + 166 * index, {
        label, mappings: { tos_path: { sourceType: "upstream", sourceNodeId: list.id, sourceField: "tos_path" } },
      });
      if (index) node.data.config["提示词"] = index === 1 ? "按页提取 PDF 的正文。" : "按段落提取 TXT 的正文。";
      return node;
    });
    const ends = steps.map((node, index) => makeNode("control.result", "result-" + index, 845, node.position.y, { label: "结束" }));
    return { nodes: [start, list, relay, ...steps, ...ends], edges: [makeEdge(start.id, list.id), makeEdge(list.id, relay.id),
      ...steps.flatMap((node, index) => [makeEdge(relay.id, node.id, { sourceHandle: ports[index].id }), makeEdge(node.id, ends[index].id)])] };
  }
  start.data.config["工作流输入字段"] = JSON.stringify([
    { key: "route_code", type: "Int", cardinality: "one", semanticType: "route.value" },
    { key: "review_flag", type: "String", cardinality: "one", semanticType: "route.value" },
  ]);
  const relay = makeNode(routeRelayId, "relay", 260, 220, {
    mappings: { [routeRelayInput]: { sourceType: "upstream", sourceNodeId: "start", sourceField: "route_code" } },
  });
  const normal = makeNode("control.result", "normal", 510, 145, { label: "正常处理" });
  const review = makeNode("control.result", "review", 510, 295, { label: "人工复核" });
  return {
    nodes: [start, relay, normal, review],
    edges: [
      makeEdge(start.id, relay.id),
      makeEdge(relay.id, normal.id, { sourceHandle: "0" }),
      makeEdge(relay.id, review.id, { sourceHandle: "1" }),
    ],
  };
}

function declaredOutputs(data: PhaseData) {
  const flow = getFlow(data);
  return configuredFields(data, "outputs", flow?.nodes.at(-1)?.operatorId);
}
function outputFields(data: PhaseData): OperatorField[] {
  if (data.operatorId === "control.start") {
    try { return JSON.parse(String(data.config["工作流输入字段"] ?? "[]")) as OperatorField[]; }
    catch { return []; }
  }
  const declared = declaredOutputs(data);
  if (data.purpose !== "understanding" || !declared.length) return declared;
  const base = declared[0];
  return [...declared, ...outputShape(data).filter((field) => field.key.trim()).map((field) => ({ key: outputColumnPath(field.key, base?.key), type: field.type, semanticType: `field.json.${field.key}`, cardinality: field.type === "List" ? "many" : "one" }))];
}
function availableOutputFields(id: string, nodes: PhaseNode[], edges: PhaseEdge[], seen = new Set<string>()): OperatorField[] {
  if (seen.has(id)) return [];
  const node = nodes.find((item) => item.id === id);
  if (!node) return [];
  const nextSeen = new Set(seen).add(id);
  if (node.data.operatorId !== "phase2.merge") return outputFields(node.data);
  const incoming = edges.find((edge) => edge.target === id);
  return incoming ? availableOutputFields(incoming.source, nodes, edges, nextSeen) : [];
}
function upstreamOf(id: string, nodes: PhaseNode[], edges: PhaseEdge[]) {
  const seen = new Set<string>();
  const walk = (target: string) => edges.filter((e) => e.target === target).forEach((e) => { if (!seen.has(e.source)) { seen.add(e.source); walk(e.source); } });
  walk(id); return nodes.filter((n) => seen.has(n.id) && !n.data.readOnly);
}
function relaySources(id: string, nodes: PhaseNode[], edges: PhaseEdge[]) {
  const connected = edges.find(edge => edge.target === id)?.source;
  return upstreamOf(id, nodes, edges).sort((a, b) => Number(b.id === connected) - Number(a.id === connected)).flatMap(node =>
    availableOutputFields(node.id, nodes, edges).filter(relaySupportsField).map(field => ({
      nodeId: node.id, nodeName: node.data.label, field: field.key, type: field.type,
    })),
  );
}
function relayTargetsFor(id: string, nodes: PhaseNode[], edges: PhaseEdge[]) {
  return Object.fromEntries(edges.filter(edge => edge.source === id && edge.sourceHandle)
    .map(edge => [edge.sourceHandle!, nodes.find(node => node.id === edge.target)?.data.label ?? "待连接"]));
}
function basicOutputFields(nodes: PhaseNode[], edges: PhaseEdge[], endId?: string) {
  try { return workflowOutputFields(nodes.map(node => ({ id: node.id, ...node.data, outputs: declaredOutputs(node.data) })), edges, endId); }
  catch { return []; } // Invalid graphs remain visible; validation reports connectivity/cycles.
}
function referenceFields(data: PhaseData) {
  return { inputs: inputFields(data).map((field) => field.key), outputs: outputFields(data).map((field) => field.key) };
}
function referenceContext(nodes: PhaseNode[], revision: number) {
  return { ...prototypeReferenceScope, revision, nodes: nodes.map((node) => ({ id: node.id, label: node.data.label, icon: nodeGlyphIcon(node.data), fields: referenceFields(node.data) })) };
}
function tooManyRelayLayers(nodes: PhaseNode[], edges: PhaseEdge[]) {
  return exceedsRelayLayers(edges, new Set(nodes.filter(node => node.data.operatorId === routeRelayId).map(node => node.id)));
}

function getIssues(nodes: PhaseNode[], edges: PhaseEdge[], lean = false): Issue[] {
  const issues: Issue[] = [];
  if (tooManyRelayLayers(nodes, edges)) issues.push({ nodeId: nodes.find(node => node.data.operatorId === routeRelayId)!.id, message: relayLayerIssue });
  const active = nodes.filter((n) => !n.data.readOnly);
  if (lean) {
    try { publicationSegments({ nodes: active, edges }); }
    catch { issues.push({ nodeId: active[0]?.id ?? '', message: '工作流存在循环，请先修复连线' }); }
  }
  if (lean && !active.some(node => node.data.operatorId !== 'control.start' && node.data.kind !== 'result')) issues.push({ nodeId: active[0]?.id ?? '', message: '至少添加一个处理算子后再试跑或发布' });
  if (active.filter((n) => n.data.operatorId === "control.start").length !== 1) issues.push({ nodeId: active[0]?.id ?? "", message: "需要且只能有一个开始节点" });
  const reachable = new Set<string>();
  const visit = (id: string) => { if (reachable.has(id)) return; reachable.add(id); edges.filter((e) => e.source === id).forEach((e) => visit(e.target)); };
  active.filter((n) => n.data.operatorId === "control.start").forEach((n) => visit(n.id));
  const reachesEnd = (id: string, seen = new Set<string>()): boolean => {
    const n = active.find((x) => x.id === id); if (n?.data.kind === "result") return true;
    if (seen.has(id)) return false; seen.add(id);
    return edges.filter((e) => e.source === id).some((e) => reachesEnd(e.target, new Set(seen)));
  };
  active.forEach((n) => {
    if (n.data.operatorId !== "control.start" && !reachable.has(n.id)) issues.push({ nodeId: n.id, message: "尚未连接到开始节点" });
    if (n.data.kind !== "result" && !reachesEnd(n.id)) issues.push({ nodeId: n.id, message: "线路尚未连接到结束节点" });
    const upstream = upstreamOf(n.id, nodes, edges);
    inputFields(n.data).filter((f) => !f.system && (f.required || n.data.mappings[f.key]?.sourceType === "fixed")).forEach((f) => {
      const m = n.data.mappings[f.key];
      if (!m) {
        issues.push({ nodeId: n.id, field: f.key, message: `请校验补齐工作流输入，或为 ${f.key} 选择上游输出` });
        return;
      }
      if (m.sourceType === "parameter") { issues.push({ nodeId: n.id, field: f.key, message: `请校验，将 ${f.key} 补齐到工作流输入` }); return; }
      if (m.sourceType === "fixed") {
        if (fixedInputValue(f, m.value) === undefined) issues.push({ nodeId: n.id, field: f.key, message: `请为 ${f.key} 填写有效的固定值` });
        return;
      }
      if (m.sourceType === "upstream") {
        const source = upstream.find((s) => s.id === m.sourceNodeId);
        const field = source && availableOutputFields(source.id, nodes, edges).find((x) => x.key === m.sourceField);
        const resolvedField = field;
        if (!resolvedField) issues.push({ nodeId: n.id, field: f.key, message: `${f.key} 的来源已失效，请重新绑定` });
        else if (!fieldsCompatible(resolvedField, f)) issues.push({ nodeId: n.id, field: f.key, message: `${f.key} 与来源的类型或结构不匹配，请显式转换` });
      }
    });
    for (const [key, value] of Object.entries(n.data.config)) {
      if (typeof value !== "string" || key === "AI输出结构") continue;
      for (const token of value.match(referencePattern) ?? []) {
        const ctx = referenceContext(nodes, 1);
        const bindingReference = readNodeReferencePaste("", token, ctx);
        const reachable = bindingReference && (bindingReference.field?.direction === "csv" || upstream.some((source) => source.id === bindingReference.nodeId) || (bindingReference.nodeId === n.id && bindingReference.field?.direction === "inputs"));
        if (!bindingReference || !resolveNodeReference(bindingReference, ctx).valid || !reachable || !bindingReference.field) issues.push({ nodeId: n.id, field: key, message: `${key} 中 ${token} 的字段不存在或执行时不可取，请重新绑定` });
      }
    }
    const requiredKeys = new Set(inputFields(n.data).filter((field) => field.required && !field.system).map((field) => field.key));
    Object.entries(n.data.mappings).filter(([key, binding]) => !requiredKeys.has(key) && binding.sourceType === "upstream").forEach(([key, binding]) => {
      const source = upstream.find((item) => item.id === binding.sourceNodeId);
      const target = inputFields(n.data).find((item) => item.key === key);
      const field = source && availableOutputFields(source.id, nodes, edges).find((item) => item.key === binding.sourceField);
      const resolvedField = field;
      if (!resolvedField) issues.push({ nodeId: n.id, field: key, message: `${key} 的来源已失效，请重新绑定` });
      else if (target && !fieldsCompatible(resolvedField, target)) issues.push({ nodeId: n.id, field: key, message: `${key} 与来源的类型或结构不匹配，请显式转换` });
    });
    for (const [key, value] of Object.entries(n.data.config)) {
      if (isRateField(key) && value !== "" && (!Number.isFinite(Number(value)) || Number(value) <= 0 || typeof value === "boolean" || Array.isArray(value))) {
        issues.push({ nodeId: n.id, field: key, message: `请为 ${key} 填写大于 0 的数值` });
      }
    }
    getOperator(n.data.operatorId)?.config.filter((f) => f.required && !(lean && n.data.kind === 'result')).forEach((f) => {
      if (n.data.config[f.key] === "" || n.data.config[f.key] === undefined) issues.push({ nodeId: n.id, field: f.key, message: `请填写 ${f.key}` });
    });
    if (!lean && n.data.purpose === "understanding") {
      const shape = outputShape(n.data);
      outputShapeErrors(shape).forEach((message) => issues.push({ nodeId: n.id, field: "AI输出结构", message }));
    }
    if (!lean && n.data.operatorId === "control.result") {
      const selectedOutputs = n.data.config["交付字段"];
      if (Array.isArray(selectedOutputs) && !selectedOutputs.length) issues.push({ nodeId: n.id, field: "交付字段", message: "请选择至少一个最终交付字段" });
      if (Array.isArray(selectedOutputs)) selectedOutputs.forEach((entry) => {
        const [sourceId, ...fieldParts] = String(entry).split("|");
        const source = upstream.find((item) => item.id === sourceId);
        if (!source || !availableOutputFields(source.id, nodes, edges).some((field) => field.key === fieldParts.join("|"))) issues.push({ nodeId: n.id, field: "交付字段", message: `交付字段来源已失效：${fieldParts.join("|")}` });
      });
    }
    if (n.data.operatorId === "phase2.ratio") {
      const count = Number(n.data.config["分支数"] ?? 2);
      if (Array.from({ length: count }, (_, i) => Number(n.data.config[`分支${i + 1}比例`] ?? 0)).reduce((a, b) => a + b, 0) !== 100) issues.push({ nodeId: n.id, field: "比例", message: "分支比例合计需为 100%" });
      for (let i = 0; i < count; i++) if (!edges.some((e) => e.source === n.id && e.sourceHandle === `branch-${i}`)) issues.push({ nodeId: n.id, message: `分支 ${i + 1} 尚未连接` });
    }
    if (["control.condition", "control.filter"].includes(n.data.operatorId)) {
      getOperatorRoutes(n.data.operatorId, n.data.config).forEach((r) => { if (!edges.some((e) => e.source === n.id && e.sourceHandle === r.id)) issues.push({ nodeId: n.id, message: `${r.label} 出口尚未连接` }); });
    }
    if (n.data.operatorId === routeRelayId) {
      const binding = n.data.mappings[routeRelayInput];
      const source = upstream.find(node => node.id === binding?.sourceNodeId);
      if (!allocationMode(relayPorts(n.data)[0].mode) && (binding?.sourceType !== "upstream" || !source ||
          !availableOutputFields(source.id, nodes, edges).some(field => field.key === binding.sourceField && relaySupportsField(field)))) {
        issues.push({ nodeId: n.id, field: routeRelayInput, message: "请选择有效的上游数字或文本字段" });
      }
      const outgoing = edges.filter(edge => edge.source === n.id);
      const ports = relayPorts(n.data);
      const problem = ruleIssue(ports, source && availableOutputFields(source.id, nodes, edges).find(field => field.key === binding.sourceField)?.type);
      if (problem) issues.push({ nodeId: n.id, message: problem });
      if (edges.filter(edge => edge.target === n.id).length !== 1) issues.push({ nodeId: n.id, message: "分支中继需要连接一个直接上游" });
      for (const port of ports) {
        if (outgoing.filter(edge => edge.sourceHandle === port.id).length !== 1) {
          issues.push({ nodeId: n.id, message: `出口 ${portLabel(port)} 需要连接一个下游节点` });
        }
      }
      if (outgoing.some(edge => !ports.some(port => port.id === edge.sourceHandle))) {
        issues.push({ nodeId: n.id, message: "请从有效的分支出口重新接线" });
      }
    }
    if (n.data.operatorId === "phase2.merge") {
      const incoming = edges.filter((edge) => edge.target === n.id);
      const left = incoming[0] ? availableOutputFields(incoming[0].source, nodes, edges) : [];
      const right = incoming[1] ? availableOutputFields(incoming[1].source, nodes, edges) : [];
      const sameSchema = left.length === right.length && left.every((field) => right.some((candidate) => fieldsExactlyMatch(field, candidate)));
      if (incoming.length !== 2) issues.push({ nodeId: n.id, message: "合流需要连接两条支线" });
      else if (!sameSchema) issues.push({ nodeId: n.id, message: "两条支线的输入字段不完全一致，请先统一字段结构" });
    }
    if (n.data.flowId) issues.push({ nodeId: n.id, message: "整组已添加；内部完整配置与运行校验需正式执行器确认" });
  });
  return issues;
}

function prepareGraphInputs(nodes: PhaseNode[], edges: PhaseEdge[]) {
  const start = nodes.find(node => node.data.operatorId === 'control.start');
  if (!start || getIssues(nodes, edges, true).some(issue => !issue.field)) return { nodes, conflicts: [] as string[], fields: [] as OperatorField[] };
  const inferred = inferGraphInputs(nodes.filter(node => !node.data.readOnly).map(node => ({ id: node.id, inputs: inputFields(node.data), outputs: availableOutputFields(node.id, nodes, edges), mappings: node.data.mappings })), edges, start.id, outputFields(start.data));
  const referenced = outputFields(start.data).filter(field => nodes.some(node => Object.values(node.data.config).some(value => typeof value === 'string' && value.includes(`{${start.id}.outputs.${field.key}}`))));
  const fields = [...inferred.fields, ...referenced.filter(field => !inferred.fields.some(item => item.key === field.key))];
  const next = nodes.map(node => ({ ...node, data: { ...node.data,
    config: node.id === start.id ? { ...node.data.config, 工作流输入字段: JSON.stringify(fields) } : node.data.config,
    mappings: { ...node.data.mappings, ...Object.fromEntries(inferred.mappings.filter(binding => binding.nodeId === node.id).map(binding => [binding.key, { sourceType: 'upstream' as const, sourceNodeId: binding.sourceNodeId, sourceField: binding.sourceField,
      ...(node.data.mappings[binding.key]?.sourceType === 'parameter' ? { explicitWorkflowInput: true as const } : {}),
    }])) },
  } }));
  return { nodes: next, fields, conflicts: inferred.conflicts };
}
function diagnosisNodes(nodes: PhaseNode[], edges: PhaseEdge[]): DiagnosisNodeSnapshot[] {
  return nodes.map((node) => ({
    id: node.id, label: node.data.label, operatorId: node.data.operatorId, icon: nodeGlyphIcon(node.data), fields: referenceFields(node.data), readOnly: node.data.readOnly,
    config: clone(node.data.config), mappings: clone(node.data.mappings), inputs: clone(inputFields(node.data)),
    sources: upstreamOf(node.id, nodes, edges).flatMap((source) => availableOutputFields(source.id, nodes, edges).map((field) => ({ nodeId: source.id, nodeLabel: source.data.label, field: clone(field), direct: edges.some((edge) => edge.source === source.id && edge.target === node.id) }))),
  }));
}
function nodeGlyphIcon(data: PhaseData): NodeReferenceIcon {
  if (data.flowId) return "workflow";
  if (data.purpose === "generation") return "image";
  if (data.purpose) return "bot";
  if (data.operatorId === "control.start") return "play";
  if (data.kind === "result") return "output";
  if (data.operatorId.includes("ratio")) return "split";
  if (data.kind === "control") return "branch";
  if (getOperator(data.operatorId)?.domains.includes("video")) return "video";
  return "layers";
}
function NodeGlyph({ data }: { data: PhaseData }) { return <NodeReferenceGlyph icon={nodeGlyphIcon(data)} size={30} />; }

function CompactNode({ id, data, selected }: NodeProps<PhaseNode>) {
  const relay = data.operatorId === routeRelayId;
  const terminal = data.operatorId === "control.start" || data.kind === "result";
  const branches = relay ? relayPorts(data).map(port => ({ id: port.id, label: portLabel(port) })) : data.operatorId === "phase2.ratio" ? Array.from({ length: Number(data.config["分支数"] ?? 2) }, (_, i) => ({ id: `branch-${i}`, label: `${data.config[`分支${i + 1}比例`] ?? 0}%` })) : getOperatorRoutes(data.operatorId, data.config);
  return <div className={`p2-node ${selected ? "is-selected" : ""} ${terminal ? "is-terminal" : ""} ${relay ? "is-route-relay" : ""} ${data.flowId ? "is-flow" : ""} ${data.issue ? "is-error" : ""} ${data.sourcePreview ? "is-source-preview" : ""} ${data.handoffNeighbor ? "is-handoff-neighbor" : ""}`}>
    {!!data.handoffInputs?.length && <div className="p2-node-handoffs">{data.handoffInputs.map(({ edgeId, sourceLabel, status, open }) => {
      const description = `输入接续 · ${sourceLabel} → ${data.label} · ${status}`;
      return <button key={edgeId} type="button" className={`p2-node-handoff nodrag nopan ${status === "已配置" ? "is-configured" : ""}`} aria-label={description} title={description} onClick={(event) => { event.stopPropagation(); open(); }}>
        <GitBranch size={13} aria-hidden="true" />
        <span>输入接续{data.handoffInputs!.length > 1 ? ` · ${sourceLabel}` : ""}</span>
        <span aria-hidden="true" className="p2-node-handoff-dot" />
      </button>;
    })}</div>}
    <div className="p2-node-body" style={branches.length > 2 ? { height: Math.max(76, branches.length * 24 + 16) } : undefined} aria-label={`${data.label}${data.issue ? `，${data.issue}` : ""}`}>
      {data.operatorId !== "control.start" && <Handle type="target" position={Position.Left} className="p2-handle" />}
      <NodeGlyph data={data} />
      {(data.issue || data.runState === "failed") && <span className="p2-node-status error" title={data.issue ?? "本次试跑失败"}><AlertCircle size={14} /></span>}
      {!data.issue && data.runState === "succeeded" && <span className="p2-node-status success"><CheckCircle2 size={14} /></span>}
      {data.runState === "running" && <span className="p2-node-status"><LoaderCircle size={14} className="p2-spin" /></span>}
      {data.kind !== "result" && branches.length === 0 && <Handle type="source" position={Position.Right} className="p2-handle" />}
      {branches.map((branch, index) => <div key={branch.id} className="p2-branch-port"
        style={{ top: `${(index + 1) / (branches.length + 1) * 100}%` }}>
        <span>{branch.label}</span>
        <Handle type="source" id={branch.id} position={Position.Right} className="p2-handle"
          aria-label={relay ? `出口 ${branch.label}` : undefined} tabIndex={relay ? 0 : undefined}
          aria-describedby={relay ? `${id}-route-${branch.id}` : undefined} style={{ top: "50%" }} />
        {relay && <small className="p2-relay-port-tooltip" id={`${id}-route-${branch.id}`}>
          <strong>{data.relayTargets?.[branch.id] ?? "待连接"}</strong>
          {data.mappings[routeRelayInput]?.sourceField ?? "读取字段"} {relayPorts(data)[index].mode === "suffix" ? "后缀为" : "等于"} {branch.label}
        </small>}
      </div>)}
    </div>
    {data.sourcePreview && <span className="p2-source-guide">正在选择此节点的输出</span>}
    <div className="p2-node-label">{data.label}{data.ignored && <span className="p2-ignored-badge">忽略</span>}</div>
    <div className="p2-node-sub">{data.flowId ? `Flow · ${getFlow(data)?.nodes.length} 步骤 · ${data.flowVersion}` : data.purpose ? modelNames[data.operatorId] : terminal ? data.operatorId === "control.start" ? "工作流输入" : "工作流输出" : relay ? data.mappings[routeRelayInput]?.sourceField || "待读取上游字段" : data.operatorId}</div>
    {data.addHint && <span className="p2-add-preview"><GitBranch size={14} />{data.addHint}</span>}
    {data.kind !== "result" && (branches.length === 0 || relay) && !data.readOnly && <button className={"p2-node-plus nodrag nopan" + (data.addLabel ? " p2-new-branch" : "")} title={data.addLabel ?? "添加后续节点"} aria-label={data.addLabel ?? `在${data.label}后添加节点`} onClick={(e) => { e.stopPropagation(); data.onAdd?.(id); }}>
      {data.addLabel ? <><GitBranch size={14} /><Plus size={12} />分支</> : <Plus size={14} />}
    </button>}
    {data.flowId && <button className="p2-flow-expand nodrag nopan" onClick={(e) => { e.stopPropagation(); data.onExpand?.(id); }}><ChevronDown size={12} />展开步骤</button>}
  </div>;
}
function GroupNode({ id, data }: NodeProps<PhaseNode>) {
  return <div className="p2-flow-frame"><header><span><Workflow size={15} /><strong>{data.label}</strong><span className="p2-tag">Flow · {getFlow(data)?.nodes.length} 步骤</span><small>{data.flowVersion}</small></span><button className="nodrag nopan" onClick={(e) => { e.stopPropagation(); data.onExpand?.(id); }}><ChevronUp size={13} />收起</button></header><Handle type="target" position={Position.Left} className="p2-handle" style={{ top: 115 }} /><Handle type="source" position={Position.Right} className="p2-handle" style={{ top: 115 }} /></div>;
}
function InsertEdge(props: EdgeProps<PhaseEdge>) {
  const [path, x, y] = getBezierPath(props);
  const mappingFields = props.data?.mappingFields ?? [];
  const route = props.data?.route;
  return <><BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} style={{ stroke: props.selected ? "#168bff" : route !== undefined ? "#7d89c9" : "#a5adb7", strokeWidth: props.selected ? 2 : 1.7 }} /><EdgeLabelRenderer>
    {mappingFields.length ? <button className="p2-edge-mapping nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${x}px,${y - 27}px)` }} title={mappingFields.map((field) => field.label).join("\n")} aria-label={`字段映射 · ${mappingFields.length} 项，点击查看第一项`} onClick={(event) => { event.stopPropagation(); props.data?.onMap?.(mappingFields[0].key); }}><GitBranch size={12} />字段映射 · {mappingFields.length}</button> : null}
    {props.data?.onInsert && <button className={`p2-edge-plus nodrag nopan ${props.selected ? "selected" : ""}`} tabIndex={props.selected ? 0 : -1} aria-hidden={!props.selected} style={{ transform: `translate(-50%, -50%) translate(${x}px,${y}px)` }} title="在线路中插入节点" aria-label="在线路中插入节点" onClick={(event) => { event.stopPropagation(); props.data?.onInsert?.(props.id); }}><Plus size={12} /></button>}
  </EdgeLabelRenderer></>;
}
const nodeTypes = { phase2: CompactNode, phase2group: GroupNode };
const edgeTypes = { phase2: InsertEdge };

function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={value} aria-label={label} className={`p2-switch ${value ? "on" : ""}`} onClick={() => onChange(!value)}><span /></button>;
}
function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prior = document.activeElement as HTMLElement;
    const el = ref.current;
    const controls = () => Array.from(el?.querySelectorAll<HTMLElement>("button:not(:disabled),input,select,textarea,[tabindex='0']") ?? []);
    controls()[0]?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "Tab") {
        const elements = controls(); const first = elements[0]; const last = elements.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    el?.addEventListener("keydown", key);
    return () => { el?.removeEventListener("keydown", key); prior?.focus(); };
  }, [onClose]);
  return <div className="p2-modal-backdrop"><div ref={ref} className="p2-modal" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button aria-label="关闭对话框" onClick={onClose}><X size={18} /></button></header>{children}</div></div>;
}

function deliverable(node: PhaseNode) { return outputFields(node.data).filter((field) => node.data.purpose !== "understanding" || field.key.includes(".")); }
function deliverySelection(end: PhaseNode, nodes: PhaseNode[], edges: PhaseEdge[]) {
  return Array.isArray(end.data.config["交付字段"]) ? end.data.config["交付字段"].map(String) : edges.filter((edge) => edge.target === end.id).flatMap((edge) => { const node = nodes.find((item) => item.id === edge.source); return node ? deliverable(node).map((field) => `${node.id}|${field.key}`) : []; });
}
function ValidationReview({ nodes, edges, issues, onFocus, onRun, onToggle, lean = false }: { nodes: PhaseNode[]; edges: PhaseEdge[]; issues: Issue[]; lean?: boolean; onFocus: (id: string, field?: string) => void; onRun: () => void; onToggle: (end: PhaseNode, value: string, checked: boolean) => void }) {
  if (lean) {
    const start = nodes.find(node => node.data.operatorId === 'control.start');
    const inputs = start ? outputFields(start.data) : [];
    const outputs = basicOutputFields(nodes, edges);
    return <div className="p2-validation-summary">
      <div className={`p2-validation-status ${issues.length ? 'warning' : ''}`}><ShieldCheck size={19} /><strong>{issues.length ? `${issues.length} 项配置需要修复` : '配置检查通过'}</strong><span>检查配置，不执行数据</span><Button variant="outline" onClick={onRun} disabled={Boolean(issues.length)}>选择试跑输入</Button></div>
      <div>{issues.map((issue, index) => <div className="p2-diagnosis-entry-row" key={index}><button className="p2-issue-row" onClick={() => onFocus(issue.nodeId, issue.field)}><AlertCircle size={15} /><strong>{nodes.find(node => node.id === issue.nodeId)?.data.label}</strong><span>{issue.message}</span></button></div>)}</div>
      <div className="p2-validation-fields"><section><h3>开始节点输入字段</h3><div className="p2-check-fields">{inputs.map(field => <button key={field.key} onClick={() => start && onFocus(start.id)} title={field.type}>{field.key}</button>)}{!inputs.length && <span>无外部输入字段</span>}</div></section><section><h3>结束节点输出字段</h3><div className="p2-check-fields">{outputs.map(field => <span className="p2-tag" key={field.key}>{field.key}</span>)}</div></section></div>
    </div>;
  }
  return <div className="p2-validation-summary">
    <div className={`p2-validation-status ${issues.length ? "warning" : ""}`}><ShieldCheck size={19} /><strong>{issues.length ? `${issues.length} 项配置需要修复` : "配置检查通过"}</strong><span>字段定义已检查，实际值需试跑后查看</span><div className="p2-validation-actions"><Button variant="outline" onClick={onRun} disabled={Boolean(issues.length)}>选择试跑输入</Button></div></div>
    {issues.map((issue, index) => <div className="p2-diagnosis-entry-row" key={`${issue.nodeId}-${index}`}><button className="p2-issue-row" onClick={() => onFocus(issue.nodeId, issue.field)}><AlertCircle size={15} /><strong>{nodes.find((node) => node.id === issue.nodeId)?.data.label}</strong><span>{issue.message}</span><ChevronRight size={15} /></button></div>)}
    <div className="p2-validation-fields"><section><h3>开始节点输入字段</h3><div className="p2-check-fields">{nodes.filter((node) => node.data.operatorId === "control.start").flatMap((node) => outputFields(node.data).map((field) => <button key={`${node.id}-${field.key}`} onClick={() => onFocus(node.id)}>{field.key}</button>))}</div></section>
    <section><h3>算子输出字段 <small>点击可查看节点配置</small></h3>{nodes.filter((node) => !node.data.readOnly && node.data.operatorId !== "control.start" && node.data.kind !== "result").map((node) => <div className="p2-node-output-row" key={node.id}><button className="p2-output-node" onClick={() => onFocus(node.id)}>{node.data.label}<ChevronRight size={12} /></button><div className="p2-check-fields">{deliverable(node).map((field) => <button key={field.key} title={`${node.data.label} · ${field.key} · ${field.type}`} onClick={() => onFocus(node.id, node.data.purpose === "understanding" ? "AI输出结构" : undefined)}>{field.key.includes(".") ? field.key.split(".").slice(1).join(".") : field.key}</button>)}</div></div>)}</section></div>
    {nodes.filter((node) => node.data.kind === "result").map((end) => {
      const options = upstreamOf(end.id, nodes, edges).flatMap((node) => deliverable(node).map((field) => ({ node, field, value: `${node.id}|${field.key}` })));
      const selected = deliverySelection(end, nodes, edges);
      return <section className="p2-delivery-review" key={end.id}><div className="p2-delivery-review-heading"><h3>{end.data.label} · 最终交付字段 <small>已选 {selected.length} 列</small></h3><button onClick={() => onFocus(end.id, "交付字段")}>前往结束节点<ChevronRight size={13} /></button></div><p>勾选要交付的列。这里与结束节点同步；取消只移出最终结果。</p><div className="p2-delivery-chips">{options.map(({ node, field, value }) => <label key={value} className={selected.includes(value) ? "selected" : ""}><input type="checkbox" checked={selected.includes(value)} onChange={(event) => onToggle(end, value, event.target.checked)} /><span><small>{node.data.label}</small><code>{field.key.includes(".") ? field.key.split(".").slice(1).join(".") : field.key}</code></span></label>)}{selected.filter((value) => !options.some((option) => option.value === value)).map((value) => <label key={value} className="invalid"><input type="checkbox" checked onChange={() => onToggle(end, value, false)} /><span>来源已失效：{value.split("|").slice(1).join("|")}</span></label>)}</div>{!selected.length && <p className="p2-error">至少选择一个交付字段后再校验。</p>}</section>;
    })}
  </div>;
}

function PrototypeInner({ lean = false }: { lean?: boolean }) {
  const [entry] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    return { id: query.get('draft') ?? 'p-101', title: query.get('title') ?? '视频内容标注', seed: query.get('seedOperator') };
  });
  const [initial] = useState(() => {
    if (lean) {
      try {
        const graph = JSON.parse(demoStorage.getItem(`annotation-demo.graph.${entry.id}`) ?? 'null') as Snapshot | null;
        if (graph?.nodes?.length && Array.isArray(graph.edges)) {
          prototypeNodeSequence = Math.max(prototypeNodeSequence, ...graph.nodes.map(node => Number(node.id.match(/^p2-(\d+)$/)?.[1]) || 0));
          return graph;
        }
      } catch { /* Fresh local drafts use the reference graph. */ }
    }
    if (lean && ["phase3-relay", "phase3-files"].includes(entry.id)) return relayExample(entry.id === "phase3-files");
    if (lean && entry.id !== 'p-101') {
      const start = makeNode('control.start', 'start', 60, 180, { label: '开始' });
      start.data.config['工作流输入字段'] = '[]';
      const seed = entry.seed && getOperator(entry.seed);
      if (seed && seed.kind === 'handler' && !operatorComposeRestriction(seed.id) && operatorIsOnline(seed.id, readCurrentOperatorMap())) {
        const node = makeNode(seed.id, 'seed', 300, 180);
        const end = makeNode('control.result', 'end', 540, 180, { label: '结束' });
        return { nodes: [start, node, end], edges: [] };
      }
      const end = makeNode('control.result', 'end', 410, 180, { label: '结束' });
      return { nodes: [start, end], edges: [makeEdge('start', 'end')] };
    }
    return initialGraph();
  });
  const [nodes, setNodes, onNodesChange] = useNodesState<PhaseNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<PhaseEdge>(initial.edges);
  const initialSelection = initial.nodes.find(node => node.id === (["phase3-relay", "phase3-files"].includes(entry.id) ? "relay" : "ai"));
  const [selectedId, setSelectedId] = useState<string | null>(initialSelection?.id ?? null);
  const [draft, setDraft] = useState<PhaseData | null>(() => initialSelection ? clone(initialSelection.data) : null);
  const [draftChanged, setDraftChanged] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<{ id: string | null; edgeId?: string } | null>(null);
  const [library, setLibrary] = useState(() => new URLSearchParams(window.location.search).has('operatorSearch'));
  const [libraryQuery, setLibraryQuery] = useState(() => new URLSearchParams(window.location.search).has('operatorSearch') ? PREVIEW_OPERATOR : '');
  const [libraryMode, setLibraryMode] = useState<SearchMode>("operator");
  const profileCandidates = useMemo(() => lean ? candidates.filter(candidate => new Set([PREVIEW_OPERATOR, DEMO_FLOW, 'purpose.understanding', 'demo.ai-platform.deepseek', 'demo.ai-platform.qwen_tmp1', 'purpose.generation', 'demo.tos.list', 'demo.csv.expand', 'demo.vod.upload.tos', 'demo.vod.video.get', 'demo.tos.sign', 'demo.image.resize', 'demo.expr.check', 'demo.exif.get', 'demo.tos.compress.360p', 'demo.vod.frame.extract', 'control.rowkey', 'control.result', routeRelayId, 'flow.video-labeling-demo', 'flow.video-preview']).has(candidate.id) || (candidate.operatorId && getOperator(candidate.operatorId)?.kind === "handler")) : candidates, [lean]);
  const localCandidates = useListedLocalCandidates();
  const operatorMap = useOperatorMap();
  const activeCandidates = useMemo(() => [...profileCandidates, ...(lean ? localCandidates : [])].flatMap(candidate => {
    if (!candidate.flow) return capabilityIsOnline(candidate, operatorMap) ? [candidate] : [];
    const versions = (candidate.versions ?? [candidate.flow]).filter(flow => capabilityIsOnline({ ...candidate, flow }, operatorMap));
    return versions.length ? [{ ...candidate, flow: versions[0], versions }] : [];
  }), [lean, localCandidates, operatorMap, profileCandidates]);
  const checkAvailability = (graph: PublicationGraph) => blockedOnlineNodes(graph, readCurrentOperatorMap(), resolveWorkflowReference);
  const activeFlows = useMemo(() => flowSource.filter((flow) => activeCandidates.some((candidate) => candidate.id === flow.id && canUseCapability(candidate))), [activeCandidates]);
  const [workspace, setWorkspace] = useState<{ id: string; title: string; origin?: DraftOrigin; returnId?: string }>({ id: lean ? entry.id : 'original', title: lean ? entry.title : '视频内容标注' });
  const [recentDraftId, setRecentDraftId] = useState<string | null>(null);
  const forkSequence = useRef(0);
  const [addContext, setAddContext] = useState<AddContext | null>(null);
  const [pendingBranch, setPendingBranch] = useState<(Snapshot & { relay: PhaseNode }) | null>(null);
  const [branchPlan, setBranchPlan] = useState<RelayPublication>();
  const [previewSource, setPreviewSource] = useState<string | null>(null);
  const [schemaImport, setSchemaImport] = useState(false);
  const [schemaText, setSchemaText] = useState("");
  const [schemaError, setSchemaError] = useState("");
  const [importPreview, setImportPreview] = useState<ReturnType<typeof importOutputSchema> | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"basic" | "advanced">("basic");
  const [mappingOpen, setMappingOpen] = useState(false);
  const [inspectedEdge, setInspectedEdge] = useState<string | null>(null);
  const [handoffDraft, setHandoffDraft] = useState<TrialHandoffConfig | null>(null);
  const [aggregateRows, setAggregateRows] = useState<string[]>([]);
  const [dock, setDock] = useState<Dock>("none");
  const [expandedDock, setExpandedDock] = useState(false);
  const [dockHeight, setDockHeight] = useState(420);
  const [dockMaximized, setDockMaximized] = useState(false);
  const [sampleInput, setSampleInput] = useState("");
  const [trialSample, setTrialSample] = useState<TrialSample | null>(null);
  const [samplePreview, setSamplePreview] = useState<TrialSample | null>(null);
  const sampleUrls = useRef<string[]>([]);
  useEffect(() => () => sampleUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const [run, setRun] = useState<Run | null>(null);
  const groupTrialRunning = run?.phase === 'running' && Boolean(run.groupNodeIds);
  const [runHistory, setRunHistory] = useState<Run[]>([]);
  const [viewedRunId, setViewedRunId] = useState<string | null>(null);
  const [retentionNow, setRetentionNow] = useState(Date.now);
  const [historyReady, setHistoryReady] = useState<string | null>(null);
  const [storageError, setStorageError] = useState("");
  const roundSequences = useRef<Record<string, number>>({});
  const loadedHistories = useRef(new Set<string>());
  const trialEntries = useMemo(() => activeTrials(run ? [run, ...runHistory.filter((item) => item.id !== run.id)] : runHistory, retentionNow), [run, runHistory, retentionNow]);
  const viewedRun = trialEntries.find((item) => item.id === viewedRunId) ?? trialEntries[0] ?? null;
  const [runNodeId, setRunNodeId] = useState("ai");
  const repairReceipts = useRef(new Map<string, RepairOutcome>());
  const [failureDemo, setFailureDemo] = useState(false);
  const [diagnosis, setDiagnosis] = useState<DiagnosisContext | null>(null);
  const [diagnoses, setDiagnoses] = useState<Record<string, DiagnosisContext>>({});
  const [diagnoserEnabled, setDiagnoserEnabled] = useState(!lean);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  const [diagnosisReferences, setDiagnosisReferences] = useState<Record<string, NodeReference[]>>({});
  const [archivedDiagnoses, setArchivedDiagnoses] = useState<Record<string, { contexts: Record<string, DiagnosisContext>; references: Record<string, NodeReference[]>; revision: number; nodeIds: string[] }>>({});
  const [lastRepair, setLastRepair] = useState<{ plan: ConfigurationPlan; revision: number } | null>(null);
  const [threeColumns, setThreeColumns] = useState(false);
  const [revision, setRevision] = useState(() => (initial as Snapshot & { revision?: number }).revision ?? 1);
  const [saved, setSaved] = useState(!entry.seed);
  const [canvasMode, setCanvasMode] = useState<"pan" | "select">("pan");
  const [notice, setNotice] = useState("");
  const [publishOpen, setPublishOpen] = useState(false);
  const [trialDecisionOpen, setTrialDecisionOpen] = useState(false);
  const [trialScope, setTrialScope] = useState<{ index: number; revision: number } | null>(null);
  const [publishPurpose, setPublishPurpose] = useState<'trial' | undefined>();
  const [trialLimitOpen, setTrialLimitOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });
  const history = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const timers = useRef<number[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const { fitView, setCenter, getZoom, getViewport, setViewport, screenToFlowPosition } = useReactFlow<PhaseNode, PhaseEdge>();
  useEffect(() => {
    if (!lean || !stage.current) return;
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fitView({ padding: 0.2, maxZoom: 1, duration: 120 }), 120);
    });
    observer.observe(stage.current);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [lean, fitView]);

  useEffect(() => {
    const refresh = () => setRetentionNow(Date.now());
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (loadedHistories.current.has(workspace.id)) { setHistoryReady(workspace.id); return; }
    loadTrialHistory<Run>(workspace.id, (url) => sampleUrls.current.push(url)).then(({ runs, sequence }) => {
      if (cancelled) return;
      setRunHistory(runs);
      const requested = new URLSearchParams(window.location.search).get('trial');
      const target = requested && runs.find(run => run.id === requested);
      if (target) { setViewedRunId(target.id); setDock('run'); setExpandedDock(true); setRunNodeId(trialResultNodes(target.nodes.map(node => ({ ...node.data, id: node.id })), Object.keys(target.records))[0]?.id ?? ''); }
      roundSequences.current[workspace.id] = sequence;
      loadedHistories.current.add(workspace.id); setHistoryReady(workspace.id);
    }).catch(() => {
      if (cancelled) return;
      setStorageError("试跑记录未能载入，请重新发起演示。");
      loadedHistories.current.add(workspace.id); setHistoryReady(workspace.id);
    });
    return () => { cancelled = true; };
  }, [workspace.id]);
  useEffect(() => {
    if (historyReady !== workspace.id) return;
    saveTrialHistory(workspace.id, run ? [run, ...runHistory.filter((item) => item.id !== run.id)] : runHistory, roundSequences.current[workspace.id] ?? 0).then(() => setStorageError("")).catch(() => setStorageError("历史记录未能保存到浏览器，本次仅在当前页面保留。请重试。"));
  }, [run, runHistory, workspace.id, historyReady]);

  const lastTrialSummary = useRef('');
  useEffect(() => {
    if (historyReady !== workspace.id || window.parent === window) return;
    const runs = trialEntries.map(item => ({ id: item.id, sequence: item.sequence, phase: item.phase, createdAt: item.createdAt, revision: item.revision, kept: Boolean(item.kept), scope: item.scope }));
    const summary = JSON.stringify({ draft: workspace.id, runs });
    if (summary === lastTrialSummary.current) return;
    lastTrialSummary.current = summary;
    window.parent.postMessage({ type: 'hawk:trial-history', runs }, window.location.origin);
  }, [historyReady, workspace.id, trialEntries]);

  const rememberWorkspace = () => clone({
    workspace, nodes, edges, selectedId, draft, draftChanged, revision, saved,
    history: history.current, future: future.current, historyCounts, viewport: getViewport(),
    run, runHistory, viewedRunId, runNodeId, dock, expandedDock, dockHeight, dockMaximized, diagnosis, diagnoses, diagnosisReferences, diagnosisOpen,
    diagnoserEnabled, lastRepair, aggregateRows, inspectorTab, previewSource,
    schemaImport, schemaText, schemaError, importPreview, sampleInput, trialSample, failureDemo,
  });
  const workspaces = useRef<Record<string, ReturnType<typeof rememberWorkspace>>>({});
  const archiveCurrentDiagnosis = () => setArchivedDiagnoses((previous) => ({ ...previous, [workspace.id]: { contexts: diagnoses, references: diagnosisReferences, revision, nodeIds: nodes.map((node) => node.id) } }));
  const restoreWorkspace = (id: string) => {
    if (run?.phase === "running") { setNotice("请等待当前试跑结束，再切换草稿"); return; }
    const previous = workspaces.current[id];
    if (!previous) { setNotice("此草稿已不在当前页面中"); return; }
    workspaces.current[workspace.id] = rememberWorkspace();
    archiveCurrentDiagnosis();
    setWorkspace(previous.workspace); setNodes(previous.nodes); setEdges(previous.edges);
    setSelectedId(previous.selectedId); setDraft(previous.draft); setDraftChanged(previous.draftChanged);
    setRevision(previous.revision); setSaved(previous.saved);
    history.current = previous.history; future.current = previous.future; setHistoryCounts(previous.historyCounts); setHistoryTick((value) => value + 1);
    setRun(previous.run); setRunHistory(previous.runHistory); setViewedRunId(previous.viewedRunId); setRunNodeId(previous.runNodeId); setDock(previous.dock); setExpandedDock(previous.expandedDock); setDockHeight(previous.dockHeight); setDockMaximized(previous.dockMaximized);
    setDiagnosis(previous.diagnosis); setDiagnoses(previous.diagnoses); setDiagnosisReferences(previous.diagnosisReferences);
    setDiagnosisOpen(previous.diagnosisOpen); setDiagnoserEnabled(previous.diagnoserEnabled); setLastRepair(previous.lastRepair);
    setAggregateRows(previous.aggregateRows); setInspectorTab(previous.inspectorTab); setPreviewSource(previous.previewSource);
    setSchemaImport(previous.schemaImport); setSchemaText(previous.schemaText); setSchemaError(previous.schemaError); setImportPreview(previous.importPreview);
    setSampleInput(previous.sampleInput); setTrialSample(previous.trialSample); setSamplePreview(null); setFailureDemo(previous.failureDemo);
    setLibrary(false); setThreeColumns(false); setMappingOpen(false); setPendingSelection(null); setPublishOpen(false);
    requestAnimationFrame(() => setViewport(previous.viewport));
    setNotice("已恢复草稿及未保存配置；修改版仍保留在当前页面");
  };
  const forkFlow = (candidate: Candidate) => {
    if (run?.phase === "running") { setNotice("请等待当前试跑结束，再创建修改版"); return; }
    const currentCandidate = activeCandidates.find((item) => item.id === candidate.id);
    const resolved = currentCandidate && selectCapabilityVersion(currentCandidate, candidate.flow?.version);
    if (!resolved?.flow || !capabilityIsOnline(resolved)) { setNotice("来源版本已不可用，请重新检索"); return; }
    try {
      const id = `flow-draft-${++forkSequence.current}-${crypto.randomUUID()}`;
      const created = buildFlowDraft(resolved.flow, id);
      const nextNodes: PhaseNode[] = created.nodes.map((node) => ({ ...node, data: { ...node.data, ...(understandingIds.includes(node.data.operatorId) ? { purpose: "understanding" as const, label: "AI 理解与标注" } : {}) } }));
      workspaces.current[workspace.id] = rememberWorkspace();
      archiveCurrentDiagnosis();
      setWorkspace({ id, title: `${resolved.name} · 修改版`, origin: created.origin, returnId: workspace.id }); setRecentDraftId(id);
      setNodes(nextNodes); setEdges(created.edges); setSelectedId(null); setDraft(null); setDraftChanged(false);
      setRevision(1); setSaved(false); history.current = []; future.current = []; setHistoryCounts({ undo: 0, redo: 0 });
      setRun(null); setRunHistory([]); setViewedRunId(null); setTrialSample(null); setSampleInput(""); setSamplePreview(null); setRunNodeId(""); setDock("none"); setExpandedDock(false); setDockHeight(420); setDockMaximized(false);
      setDiagnosis(null); setDiagnoses({}); setDiagnosisReferences({}); setDiagnosisOpen(false); setLastRepair(null);
      setAggregateRows([]); setInspectorTab("basic"); setPreviewSource(null); setSchemaImport(false);
      setLibrary(false); setThreeColumns(false); setMappingOpen(false); setPendingSelection(null); setAddContext(null);
      setNotice(`已从 ${resolved.flow.version} 创建独立草稿，建议改动未自动应用；原草稿完整保留`);
      requestAnimationFrame(() => fitView({ nodes: nextNodes.map((node) => ({ id: node.id })), padding: 0.25, maxZoom: 1 }));
    } catch (error) { setNotice(error instanceof Error ? error.message : "无法创建草稿，请检查来源"); }
  };

  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);
  useEffect(() => { if (!notice) return; const id = window.setTimeout(() => setNotice(""), 4000); return () => window.clearTimeout(id); }, [notice]);
  const issues: Issue[] = [...blockedOnlineNodes({ nodes }, operatorMap, resolveWorkflowReference), ...getIssues(nodes, edges, lean)];
  const selected = nodes.find((n) => n.id === selectedId);
  const selectedEdges = edges.filter(edge => edge.selected && !nodes.find(node => node.id === edge.source)?.data.readOnly && !nodes.find(node => node.id === edge.target)?.data.readOnly);
  const canDeleteSelection = Boolean(selectedEdges.length || (selected && !selected.data.readOnly && selected.data.operatorId !== 'control.start'));
  const missing = issues.filter((i) => i.nodeId === selectedId);
  const op = draft && getOperator(draft.operatorId);
  const stale = Boolean(viewedRun && (viewedRun.revision !== revision || draftChanged));
  const changed = () => { setRevision((v) => v + 1); setSaved(false); };
  const capture = () => { history.current.push(clone({ nodes, edges })); future.current = []; setHistoryTick((v) => v + 1); setHistoryCounts({ undo: history.current.length, redo: 0 }); };
  const choose = (id: string | null, currentNodes = nodes) => {
    setEdges(current => current.map(edge => edge.selected ? { ...edge, selected: false } : edge));
    setInspectedEdge(null);
    setHandoffDraft(null);
    setSelectedId(id); setDraft(id ? clone(currentNodes.find((n) => n.id === id)!.data) : null);
    setDraftChanged(false); setInspectorTab("basic"); setPreviewSource(null); setSchemaImport(false); setAggregateRows(String(id ? currentNodes.find((n) => n.id === id)?.data.config["聚合字段"] ?? "" : "").split(",").filter(Boolean));
  };
  const requestChoose = (id: string | null) => {
    if (draftChanged) { setPendingSelection({ id }); return; }
    if (id === selectedId) { if (id === null) choose(null); return; }
    choose(id);
  };
  const assembledDraft = () => {
    if (!draft) return null;
    const config: PhaseData["config"] = { ...draft.config, "聚合字段": aggregateRows.join(",") };
    for (const direction of ["inputs", "outputs"] as const) {
      const rows = draft.fieldRows?.[direction];
      const key = fieldListConfigKey(direction);
      if (rows && op?.config.some(field => field.key === key)) {
        config[key] = rows.filter(row => !row.definition?.system).map(row => row.key);
      }
    }
    if (!draft.fieldRows?.inputs) return { ...draft, config };
    const oldKeys = new Set(selected ? inputFields(selected.data).map(field => field.key) : []);
    const editedKeys = new Set(draft.fieldRows.inputs.map(row => row.key));
    const mappings: Record<string, FieldMapping> = Object.fromEntries(
      Object.entries(draft.mappings).filter(([key]) => !oldKeys.has(key) && !editedKeys.has(key)),
    );
    const inputs = draftInputRows(draft.fieldRows.inputs, draft.mappings).map(({ key, definition, draftBinding }) => {
      if (draftBinding) mappings[key] = draftBinding.sourceType === "parameter" ? { ...draftBinding, value: key } : draftBinding;
      return { key, definition };
    });
    return { ...draft, config, mappings, fieldRows: { ...draft.fieldRows, inputs } };
  };
  const draftFieldError = Object.values(draft?.fieldRows ?? {}).map(fieldRowError).find(Boolean);
  const saveConfig = () => {
    if (handoffDraft && inspectedEdge) {
      const nextEdges = edges.map(edge => edge.id === inspectedEdge ? { ...edge, data: { ...edge.data, trialHandoff: clone(handoffDraft) } } : edge);
      capture(); setEdges(nextEdges); setDraftChanged(false); changed();
      if (trialScope?.revision === revision) setTrialScope({ ...trialScope, revision: revision + 1 });
      setNotice('接续配置已保存到画布');
      return { nodes, edges: nextEdges };
    }
    if (!draft || !selectedId) return;
    if (draftFieldError) { setNotice(draftFieldError); return; }
    const data = assembledDraft()!;
    let nextEdges = edges;
    if (data.operatorId === routeRelayId) {
      const ports = relayPorts(data);
      const source = relaySources(selectedId, nodes, edges).find(item => item.nodeId === data.mappings[routeRelayInput]?.sourceNodeId && item.field === data.mappings[routeRelayInput]?.sourceField);
      const problem = ruleIssue(ports, source?.type);
      if ((!allocationMode(ports[0].mode) && !source) || problem) { setNotice(problem ?? "请选择有效的上游字段"); return; }
      nextEdges = edges.filter(edge => edge.source !== selectedId || ports.some(port => port.id === edge.sourceHandle));
      setEdges(nextEdges);
    }
    const nextNodes = nodes.map(node => node.id === selectedId ? { ...node, data } : node);
    capture(); setNodes(nextNodes); setDraft(data);
    setDraftChanged(false); changed(); setNotice("配置已保存");
    return { nodes: nextNodes, edges: nextEdges };
  };
  const updateDraft = (updater: (d: PhaseData) => PhaseData) => { setDraft((d) => d ? updater(d) : d); setDraftChanged(true); };
  const config = (key: string, value: WorkflowConfigValue) => updateDraft((d) => ({ ...d, config: { ...d.config, [key]: value } }));
  const map = (key: string, value: string) => {
    if (!value) {
      updateDraft((d) => { const mappings = { ...d.mappings }; delete mappings[key]; return { ...d, mappings }; });
      return;
    }
    if (value === "workflow-input") { updateDraft((d) => ({ ...d, mappings: { ...d.mappings, [key]: { sourceType: "parameter", value: key } } })); return; }
    const [sourceId, ...rest] = value.split("|");
    const m: FieldMapping = value === "fixed"
      ? draft?.mappings[key]?.sourceType === "fixed" ? draft.mappings[key] : { sourceType: "fixed", value: "" }
      : { sourceType: "upstream", sourceNodeId: sourceId, sourceField: rest.join("|") };
    updateDraft((d) => ({ ...d, mappings: { ...d.mappings, [key]: m } }));
    if (value === "fixed") requestAnimationFrame(() => document.getElementById(`p2-field-${key}-fixed`)?.focus());
  };
  const openLibrary = useCallback((ctx: AddContext | null = null) => {
    setLibraryMode("operator"); setLibraryQuery(''); setLibrary(true); setExpandedDock(false); setAddContext(ctx); setThreeColumns(false);
  }, []);
  const closeLibrary = useCallback(() => { setLibrary(false); setAddContext(null); }, []);
  useEffect(() => {
    if (!library || !addContext) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === "Escape") closeLibrary(); };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [library, addContext, closeLibrary]);
  const openFrom = (id: string) => {
    if (!lean) { openLibrary({ source: id }); return; }
    if (draftChanged) { setNotice("请先保存当前配置，再添加节点"); return; }
    const source = nodes.find(node => node.id === id);
    if (!source) return;
    const outgoing = edges.filter(edge => edge.source === id);
    const first = nodes.find(node => node.id === outgoing[0]?.target);
    const empty = source.data.operatorId === "control.start" && first?.data.kind === "result" && outgoing.length === 1;
    const isBranch = source.data.operatorId === routeRelayId || !!outgoing.length && !empty;
    openLibrary(empty ? { edge: outgoing[0].id } : { source: id, branch: isBranch });
    // Keep the selected outlet visible even when the library is already open over the canvas.
    setCenter(source.position.x + 32, source.position.y + 46, { zoom: getZoom(), duration: 170 });
  };
  const addEdge = library && addContext?.edge ? edges.find(edge => edge.id === addContext.edge) : undefined;
  const addSource = library && addContext && nodes.find(node => node.id === (addEdge?.source ?? addContext.source));
  const addBranch = Boolean(addSource && addContext?.branch);
  const insertInstead = addSource && edges.find(edge => edge.source === addSource.id);
  const addTitle = addBranch ? "添加分支" : addEdge ? "插入节点" : addSource ? "添加后续节点" : "添加节点";
  const nodeChoices = addSource && !addEdge ? nodes.filter(node =>
    !node.data.readOnly && node.id !== addSource.id && node.data.operatorId !== "control.start" &&
    node.data.operatorId !== routeRelayId && !edges.some(edge => edge.target === node.id) &&
    !upstreamOf(addSource.id, nodes, edges).some(parent => parent.id === node.id)) : [];
  const cancelBranch = useCallback(() => setPendingBranch(null), []);
  const planBranch = (source: PhaseNode, target: PhaseNode) => {
    if (draftChanged) { setNotice("请先保存当前节点配置"); return; }
    if (target.data.operatorId === routeRelayId) { setNotice("这里会自动添加分支中继，请直接选择下游节点"); return; }
    const existing = nodes.some(node => node.id === target.id);
    const direct = edges.filter(edge => edge.source === source.id);
    const first = nodes.find(node => node.id === direct[0]?.target);
    const current = source.data.operatorId === routeRelayId ? source : direct.length === 1 && first?.data.operatorId === routeRelayId ? first : undefined;
    const outgoing = current ? edges.filter(edge => edge.source === current.id) : direct;
    if (outgoing.length >= portLimit) { setNotice("每个分叉点最多 5 条分支"); return; }
    if (outgoing.some(edge => edge.target === target.id)) { setNotice("该节点已连接到分支"); return; }
    if (existing && edges.some(edge => edge.target === target.id)) {
      setNotice("这个节点已有上游，请先断开原连线或选择独立节点"); return;
    }
    const initial = current ?? makeNode(routeRelayId, allocateNodeId(), source.position.x + 205, source.position.y);
    const ports = [...relayPorts(initial.data)];
    while (ports.length <= outgoing.length) {
      ports.push({ id: "branch-" + crypto.randomUUID(), mode: ports[0].mode, value: "" });
    }
    const port = current ? ports.find(item => !outgoing.some(edge => edge.sourceHandle === item.id))! : ports[outgoing.length];
    const nextEdges = current ? [...edges] : [
      ...edges.filter(edge => edge.source !== source.id),
      makeEdge(source.id, initial.id),
      ...outgoing.map((edge, index) => ({ ...edge, source: initial.id, sourceHandle: ports[index].id })),
    ];
    nextEdges.push(makeEdge(initial.id, target.id, { sourceHandle: port.id }));
    const nextNodes = nodes.map(node => {
      if (current || node.parentId || node.position.x <= source.position.x + 50) return node;
      return { ...node, position: { ...node.position, x: node.position.x + 205 } };
    });
    if (!current) nextNodes.push(initial);
    const sources = relaySources(initial.id, nextNodes, nextEdges);
    const firstSource = sources[0];
    const relay: PhaseNode = { ...initial, data: {
      ...initial.data, relayPorts: current ? ports : newRelayPorts(ports, firstSource),
      mappings: !current && firstSource ? { [routeRelayInput]: {
        sourceType: "upstream", sourceNodeId: firstSource.nodeId, sourceField: firstSource.field,
      } } : initial.data.mappings,
    } };
    const destination = nextNodes.find(item => item.id === target.id);
    const position = destination && destination.position.x >= relay.position.x + 155
      ? destination.position : nextNodePosition(relay, nextNodes.filter(item => item.id !== target.id));
    if (!existing) nextNodes.push({ ...target, position });
    else if (destination && !edges.some(edge => edge.source === target.id)) {
      nextNodes[nextNodes.indexOf(destination)] = { ...destination, position };
    }
    // A standalone target would leave the new branch unpublishable. Add just
    // its terminal, never replace an existing chain. Undo removes both changes.
    if (target.data.kind !== "result" && !edges.some(edge => edge.source === target.id)) {
      const endpoint = nextNodePosition({ ...target, position }, nextNodes);
      const end = makeNode("control.result", allocateNodeId(), endpoint.x, endpoint.y, { label: "结束" });
      nextNodes.push(end);
      nextEdges.push(makeEdge(target.id, end.id));
    }
    if (tooManyRelayLayers(nextNodes, nextEdges)) { setNotice(relayLayerIssue); return; }
    closeLibrary();
    setPendingBranch({ nodes: nextNodes, edges: nextEdges, relay });
  };
  const confirmBranch = () => {
    if (!pendingBranch) return;
    const { nodes: staged, edges: nextEdges, relay } = pendingBranch;
    const nextNodes = staged.map(node => node.id === relay.id ? relay : node);
    const prepared = prepareGraphInputs(nextNodes, nextEdges);
    capture();
    setNodes(prepared.nodes); setEdges(nextEdges); changed(); choose(relay.id, prepared.nodes);
    setNotice("已添加分支，点击中继可预览去向。可撤销本次添加。");
    requestAnimationFrame(() => fitView({ padding: 0.16, maxZoom: 1, duration: 180 }));
    setPendingBranch(null);
  };
  const addCandidate = (candidate: Candidate, dropPosition?: { x: number; y: number }) => {
    const currentCandidate = activeCandidates.find((item) => item.id === candidate.id);
    const selectedCandidate = currentCandidate && selectCapabilityVersion(currentCandidate, candidate.flow?.version);
    const c = selectedCandidate;
    if (!c || !canUseCapability(c) || !capabilityIsOnline(c)) { setNotice("该能力已不可用，请重新检索"); return; }
    if (draftChanged) { setNotice("请先保存当前节点配置，再添加节点"); return; }
    const currentEdge = addEdge;
    const sourceNode = addSource || undefined;
    if (addContext && library && (!sourceNode || (addContext.edge && !currentEdge))) { closeLibrary(); setNotice("来源已变化，请重新选择节点"); return; }
    const targetNode = currentEdge && nodes.find((n) => n.id === currentEdge.target);
    const rect = stage.current?.getBoundingClientRect();
    const middle = screenToFlowPosition({ x: (rect?.left ?? 0) + (rect?.width ?? 900) / 2, y: (rect?.top ?? 100) + (rect?.height ?? 500) / 2 });
    const pos = dropPosition ?? (sourceNode ? currentEdge ? { x: sourceNode.position.x + 210, y: sourceNode.position.y } : nextNodePosition(sourceNode, nodes) : c.flow ? { x: middle.x, y: Math.max(middle.y, ...nodes.filter((n) => !n.parentId).map((n) => n.position.y + 165)) } : middle);
    const id = allocateNodeId();
    const node: PhaseNode = c.flow ? { id, type: "phase2", position: pos, data: { operatorId: c.id, label: c.name, kind: "flow", flowId: c.id, flowVersion: c.flow.version, source: c.source, config: {}, mappings: {}, validationCount: 0 } } : makeNode(c.operatorId ?? c.id, id, pos.x, pos.y, { ...(c.purpose ? { purpose: c.purpose, label: c.name } : {}) });
    if (sourceNode && addBranch) { planBranch(sourceNode, node); return; }
    if (currentEdge && node.data.kind === "result") { setNotice("结束节点只能放在线路末尾"); return; }
    // Insertion changes explicit edges; it never silently guesses field mappings.
    const nextNodes = [...nodes.map((n) => !dropPosition && targetNode && n.position.x >= targetNode.position.x && !n.parentId ? { ...n, position: { ...n.position, x: n.position.x + 210 } } : n), node];
    const isRelay = node.data.operatorId === routeRelayId;
    const nextEdges = currentEdge ? [
      ...edges.filter((edge) => edge.id !== currentEdge.id),
      makeEdge(currentEdge.source, id, { sourceHandle: currentEdge.sourceHandle }),
      makeEdge(id, currentEdge.target, { sourceHandle: isRelay ? "0" : undefined, targetHandle: currentEdge.targetHandle }),
    ] : sourceNode ? [...edges, makeEdge(sourceNode.id, id)] : edges;
    if (tooManyRelayLayers(nextNodes, nextEdges)) { setNotice(relayLayerIssue); return; }
    capture();
    setNodes(nextNodes); setEdges(nextEdges); changed(); setNotice(isRelay ? "分支中继已添加，请选择分流方式，并连接各出口。" : "节点已添加；请检查输入来源。可撤销添加与接线。");
    if (!dropPosition || sourceNode) {
      choose(id, nextNodes); closeLibrary();
      window.setTimeout(() => setCenter(pos.x + 80, pos.y + 55, { zoom: Math.min(getZoom(), 1), duration: 220 }), 80);
    }

  };
  const dropCapability = (event: DragEvent<HTMLDivElement>) => {
    const value = event.dataTransfer.getData(CAPABILITY_DRAG_MIME);
    if (!value) return;
    event.preventDefault();
    const candidate = resolveCapabilityDrop(value, activeCandidates);
    if (!candidate) { setNotice("拖入的能力或版本已不可用，请重新检索"); return; }
    addCandidate(candidate, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  };
  const expandFlow = (id: string) => {
    const n = nodes.find((x) => x.id === id); const f = n && getFlow(n.data); if (!n || !f) return;
    if (draftChanged) { setNotice("请先保存当前配置"); return; }
    capture();
    const expanding = !n.data.expanded;
    if (selectedId === id) setDraft((d) => d ? { ...d, expanded: expanding } : d);
    const w = Math.max(440, f.nodes.length * 175 + 50);
    if (expanding) {
      const children = f.nodes.map((s, i) => ({ ...makeNode(s.operatorId, `${id}:step:${i}`, 45 + i * 175, 77, { readOnly: true, label: getOperator(s.operatorId)?.name ?? s.operatorId, config: { ...makeNode(s.operatorId, "temp", 0, 0).data.config, ...s.config } }), parentId: id, extent: "parent" as const, draggable: false }));
      const internalEdges = f.edges.map((e) => makeEdge(`${id}:step:${f.nodes.findIndex((s) => s.key === e.source)}`, `${id}:step:${f.nodes.findIndex((s) => s.key === e.target)}`));
      setNodes([...nodes.map((x) => x.id === id ? { ...x, type: "phase2group" as const, style: { width: w, height: 232 }, data: { ...x.data, expanded: true } } : x.position.x > n.position.x && !x.parentId && Math.abs(x.position.y - n.position.y) < 150 ? { ...x, position: { ...x.position, x: x.position.x + w - 160 } } : x), ...children]);
      setEdges((es) => [...es, ...internalEdges]);
    } else {
      setNodes(nodes.filter((x) => x.parentId !== id).map((x) => x.id === id ? { ...x, type: "phase2" as const, style: undefined, data: { ...x.data, expanded: false } } : !x.parentId && x.position.x > n.position.x && Math.abs(x.position.y - n.position.y) < 150 ? { ...x, position: { ...x.position, x: x.position.x - w + 160 } } : x));
      setEdges((es) => es.filter((e) => !e.source.startsWith(`${id}:step:`) && !e.target.startsWith(`${id}:step:`)));
      if (selected?.parentId === id) choose(id);
    }
    window.setTimeout(() => fitView({ nodes: [{ id }], padding: 0.18, maxZoom: 1, duration: 220 }), 100);
    // Expanding a reusable group is a viewing action, not a draft content change.
  };

  const onConnect = (connection: Connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return;
    if (nodes.find((n) => n.id === connection.target)?.data.operatorId === "control.start" || nodes.find((n) => n.id === connection.source)?.data.kind === "result") return;
    if (upstreamOf(connection.source, nodes, edges).some((n) => n.id === connection.target)) { setNotice("不能连接成循环"); return; }
    if (edges.some((e) => e.source === connection.source && e.target === connection.target && e.sourceHandle === connection.sourceHandle)) return;
    const sourceNode = nodes.find((node) => node.id === connection.source);
    const targetNode = nodes.find((node) => node.id === connection.target);
    if (sourceNode?.data.operatorId === routeRelayId) {
      if (!relayPorts(sourceNode.data).some(port => port.id === connection.sourceHandle)) return;
      if (edges.some(edge => edge.source === sourceNode.id && edge.sourceHandle === connection.sourceHandle)) {
        setNotice(`出口 ${connection.sourceHandle} 已有连线，请先删除原连线。`);
        return;
      }
    }
    if (sourceNode?.data.readOnly || targetNode?.data.readOnly) return;
    if (lean && sourceNode && targetNode && sourceNode.data.operatorId !== routeRelayId &&
        !getOperatorRoutes(sourceNode.data.operatorId).length && edges.some(edge => edge.source === sourceNode.id)) {
      planBranch(sourceNode, targetNode);
      return;
    }
    const edge = makeEdge(connection.source, connection.target, { sourceHandle: connection.sourceHandle, targetHandle: connection.targetHandle });
    if (tooManyRelayLayers(nodes, [...edges, edge])) { setNotice(relayLayerIssue); return; }
    const exactFields = sourceNode && targetNode ? availableOutputFields(sourceNode.id, nodes, edges) : [];
    let autoMapped = false;
    const nextNodes = sourceNode && targetNode ? nodes.map((node) => {
      if (node.id !== targetNode.id) return node;
      const mappings = { ...node.data.mappings };
      inputFields(node.data).forEach((input) => {
        if (mappings[input.key]) return;
        const output = exactFields.find((field) => fieldsExactlyMatch(field, input));
        if (output) {
          mappings[input.key] = { sourceType: "upstream", sourceNodeId: sourceNode.id, sourceField: output.key };
          autoMapped = true;
        }
      });
      return autoMapped ? { ...node, data: { ...node.data, mappings } } : node;
    }) : nodes;
    capture();
    if (autoMapped) setNodes(nextNodes);
    setEdges((es) => [...es, edge]);
    changed();
    setNotice(autoMapped ? "连线已建立，完全一致的字段已自动绑定" : "连线已建立");
  };
  const undo = () => { const s = history.current.pop(); if (!s) return; future.current.push(clone({ nodes, edges })); setNodes(s.nodes); setEdges(s.edges); choose(null); changed(); setHistoryTick((v) => v + 1); setHistoryCounts({ undo: history.current.length, redo: future.current.length }); };
  const redo = () => { const s = future.current.pop(); if (!s) return; history.current.push(clone({ nodes, edges })); setNodes(s.nodes); setEdges(s.edges); choose(null); changed(); setHistoryTick((v) => v + 1); setHistoryCounts({ undo: history.current.length, redo: future.current.length }); };
  const removeSelected = () => {
    if (draftChanged) { setNotice('请先保存当前节点配置，再删除选中项'); return; }
    if (selectedEdges.length) {
      capture();
      const ids = new Set(selectedEdges.map(edge => edge.id));
      setEdges(current => current.filter(edge => !ids.has(edge.id)));
      setInspectedEdge(null); setMappingOpen(false); changed();
      setNotice('连线已删除，可撤销恢复');
      return;
    }
    if (!selected || selected.data.readOnly) return;
    if (selected.data.operatorId === "control.start") { setNotice("开始节点需要保留"); return; }
    capture(); const ids = new Set(nodes.filter((n) => n.id === selectedId || n.parentId === selectedId).map((n) => n.id));
    setNodes((ns) => ns.filter((n) => !ids.has(n.id))); setEdges((es) => es.filter((e) => !ids.has(e.source) && !ids.has(e.target))); choose(null); changed();
  };
  const duplicate = () => {
    if (!selected || selected.data.readOnly || selected.data.operatorId === "control.start") return;
    const unavailable = checkAvailability({ nodes: [selected] });
    if (unavailable.length) { setNotice(unavailable[0].message); return; }
    capture(); const n = clone(selected); n.id = allocateNodeId(); n.position = { x: n.position.x + 35, y: n.position.y + 155 }; n.data.runState = "idle";
    n.type = "phase2"; n.style = undefined; n.data.expanded = false; n.selected = false;
    setNodes([...nodes, n]); choose(n.id, [...nodes, n]); changed();
  };
  const focusNode = (id: string, field?: string) => {
    const n = nodes.find((x) => x.id === id); if (!n) return;
    requestChoose(id);
    const parent = nodes.find((x) => x.id === n.parentId);
    setCenter(n.position.x + (parent?.position.x ?? 0) + 80, n.position.y + (parent?.position.y ?? 0) + 50, { zoom: Math.max(0.7, Math.min(getZoom(), 1)), duration: 200 });
    setInspectorTab(field && !field.startsWith("outputs-") && !isRateField(field) && !isFieldList(field) && field !== "交付字段" && !inputFields(n.data).some((input) => input.key === field) ? "advanced" : "basic");
    if (field) window.setTimeout(() => { const el = document.getElementById(`p2-field-${field}`); el?.scrollIntoView({ block: "center", behavior: "smooth" }); el?.focus(); }, 180);
  };
  const validateDraft = (forTrial = false) => {
    if (draftChanged) { setNotice("请先保存当前配置再校验"); return false; }
    if (segments) {
      setDock(forTrial ? 'setup' : 'validation'); setExpandedDock(true); setLibrary(false);
      setNotice('已检查分组与字段；接续问题请点击连线标记配置，画布未自动修改');
      return true;
    }
    if (getIssues(nodes, edges, lean).some(issue => !issue.field)) { setDock(forTrial ? 'setup' : 'validation'); setExpandedDock(true); setLibrary(false); setNotice('请先修复连通性问题，再倒推工作流输入'); return false; }
    const prepared = prepareGraphInputs(nodes, edges);
    if (JSON.stringify(prepared.nodes) !== JSON.stringify(nodes)) { capture(); setNodes(prepared.nodes); changed(); if (selectedId) choose(selectedId, prepared.nodes); }
    setNotice(prepared.conflicts.length ? `输入 ${prepared.conflicts.join('、')} 的定义冲突，请分别配置来源` : `已校验，开始节点声明 ${prepared.fields.length} 个输入字段`);
    setDock(forTrial ? "setup" : "validation"); setLibrary(false); setExpandedDock(true); setThreeColumns(false); return true;
  };
  const launchSetup = () => {
    const relay = nodes.find(node => node.data.operatorId === routeRelayId);
    if (relay) {
      if (draftChanged) { setNotice("请先保存当前配置"); return; }
      focusNode(relay.id);
      setNotice("输入样本字段值可预览分支去向。发布到执行器后，可模拟完整链路。");
      return;
    }
    if (run?.phase === "running") { setViewedRunId(null); setDock("run"); setExpandedDock(true); return; }
    if (draftChanged) { setNotice("请先保存当前节点配置，再试跑"); return; }
    if (segments) { setTrialDecisionOpen(true); return; }
    setTrialScope(null);
    validateDraft(true);
    setDock("setup"); setLibrary(false); setExpandedDock(true); setThreeColumns(false);
    requestAnimationFrame(() => fitView({ padding: 0.18, maxZoom: 1, duration: 180 }));
  };
  const launchRun = (sample: TrialSample, draftNodes: PhaseNode[], targetRevision: number, original?: Run): { id?: string; error?: string } => {
    if (run?.phase === "running") return { error: "已有一轮单条试跑进行中" };
    if (historyReady !== workspace.id) return { error: "正在读取历史记录，请稍候" };
    if (!trialCapacity(activeTrials(trialEntries))) return { error: "试跑记录已满，请先清理历史记录" };
    let groupIndex = trialScope?.index;
    let compiled = trialPrepared;
    if (original) {
      groupIndex = original.groupIndex;
      compiled = undefined;
      if (original.groupNodeIds) {
        const expected = [...original.groupNodeIds].sort().join(",");
        groupIndex = segments?.findIndex((segment) => segment.nodeIds.filter((id) => draftNodes.some((node) => node.id === id && !isSplitOperator(node))).sort().join(",") === expected);
        if (groupIndex === undefined || groupIndex < 0) return { error: "原试跑分组已变化，请重新选择试跑范围" };
        try { compiled = compileTrialHandoff({ nodes: draftNodes, edges }, groupIndex, sample); }
        catch { return { error: "原试跑分组无法复验，请检查输入接续" }; }
      }
    }
    const executionGraph = compiled?.graph ?? { nodes: draftNodes, edges };
    const unavailable = checkAvailability(executionGraph);
    if (unavailable.length) return { error: unavailable[0].message };
    const blockers = [...(compiled?.issues ?? []), ...getIssues(executionGraph.nodes as PhaseNode[], executionGraph.edges as PhaseEdge[], lean)];
    if (blockers.length) return { error: blockers[0].message };
    const executionSample = compiled?.executionSample ?? sample;
    const entryNode = executionGraph.nodes.find((node) => node.data.operatorId === "control.start");
    const sampleIssue = entryNode && trialSampleInputIssues(outputFields(entryNode.data as PhaseData), executionSample)[0];
    if (sampleIssue) return { error: sampleIssue.message };
    timers.current.forEach(window.clearTimeout); timers.current = [];
    const active = executionGraph.nodes.filter((node) => !node.data.readOnly);
    const failureNode = !original && failureDemo ? active.find((node) => node.data.purpose)?.id : undefined;
    const sourceKeys = (data: PhaseData, direction: FieldDirection) => data.fieldRows?.[direction] &&
      Object.fromEntries(data.fieldRows[direction].map(row => [row.key, row.definition?.key ?? row.key]));
    const result = simulateTrial(active.map((node) => ({
      id: node.id, label: node.data.label, operatorId: node.data.operatorId, kind: node.data.kind,
      inputs: inputFields(node.data), outputs: outputFields(node.data), config: lean ? Object.fromEntries(Object.entries(node.data.config).filter(([key]) => key !== 'AI输出结构')) : node.data.config,
      mappings: node.data.mappings, inputSourceKeys: sourceKeys(node.data, "inputs"), outputSourceKeys: sourceKeys(node.data, "outputs"), outputRoot: node.data.purpose === "understanding" ? declaredOutputs(node.data)[0]?.key : undefined, outputShape: !lean && node.data.purpose === "understanding" ? outputShape(node.data) : undefined,
    })), executionGraph.edges, executionSample, failureNode);
    const snapshot: Run = {
      // This identity is allocated only by the user-triggered startRun handler.
      // eslint-disable-next-line react-hooks/purity
      id: `trial-${crypto.randomUUID()}`, createdAt: Date.now(), sequence: (roundSequences.current[workspace.id] ?? 0) + 1, failures: [], phase: "running", revision: targetRevision, count: 1,
      canvasSnapshot: clone({ nodes: draftNodes, edges }), handoff: compiled?.snapshot,
      groupNodeIds: groupIndex !== undefined && segments ? segments[groupIndex].nodeIds.filter(id => draftNodes.some(node => node.id === id && !isSplitOperator(node))) : undefined,
      inputs: [String(compiled?.snapshot?.primaryKey.value ?? sample.resource?.cid ?? sample.values.vid ?? sample.id)], sample: clone(sample), groupIndex,
      scope: groupIndex === undefined ? undefined : `仅第 ${groupIndex + 1} 组（已排除拆分算子和其他组）`,
      records: Object.fromEntries(result.order.map((id) => [id, { nodeId: id, status: "queued", inputs: {}, config: {} }])),
      startedAt: new Date().toLocaleTimeString("zh-CN", { hour12: false }), nodes: clone(executionGraph.nodes) as PhaseNode[], edges: clone(executionGraph.edges) as PhaseEdge[],
    };
    roundSequences.current[workspace.id] = snapshot.sequence!;
    setRunNodeId(trialResultNodes(active.map((node) => ({ ...node.data, id: node.id })), result.order)[0]?.id ?? "");
    if (run) setRunHistory((history) => retainTrial(history, run));
    setViewedRunId(null); setRun(snapshot); setDock("run"); setExpandedDock(true); if (!original) setDiagnosisOpen(false);
    setNodes((current) => current.map((node) => ({ ...node, data: { ...node.data, runState: active.some(item => item.id === node.id) ? "queued" : "idle" } })));
    result.order.forEach((id, index) => {
      const record = result.records[id];
      timers.current.push(window.setTimeout(() => {
        if (record.status === "unexecuted") return;
        setRun((current) => current?.id === snapshot.id ? { ...current, records: { ...current.records, [id]: { ...record, status: "running", outputs: undefined, error: undefined } } } : current);
        setNodes((current) => current.map((node) => node.id === id ? { ...node, data: { ...node.data, runState: "running" } } : node));
      }, 150 + index * 650));
      timers.current.push(window.setTimeout(() => {
        setRun((current) => current?.id === snapshot.id ? { ...current, records: { ...current.records, [id]: clone(record) } } : current);
        setNodes((current) => current.map((node) => node.id === id ? { ...node, data: { ...node.data, runState: record.status === "unexecuted" ? "idle" : record.status === "failed" ? "failed" : "succeeded" } } : node));
      }, 700 + index * 650));
    });
    timers.current.push(window.setTimeout(() => {
      const failures = result.order.filter((id) => result.records[id].status === "failed").map((nodeId) => ({ nodeId, field: result.records[nodeId].issueField, message: result.records[nodeId].error! }));
      const unexecutedIds = result.order.filter((id) => result.records[id].status === "unexecuted");
      const phase = failures.length || unexecutedIds.length ? "failed" : "passed";
      const completed: Run = { ...snapshot, records: result.records, failures, unexecutedIds, phase, failureNode: failures[0]?.nodeId, failureReason: failures.map((issue) => issue.message).join("；") };
      setRun(completed); setRunHistory((history) => retainTrial(history, completed));
      setNotice(phase === "passed" ? "本轮模拟完成，输入输出已保留在底部" : "本轮未完成，请查看底部节点记录");
    }, result.order.length * 650 + 150));
    return { id: snapshot.id };
  };
  const startRun = () => {
    if (run?.phase === "running") return;
    if (historyReady !== workspace.id) { setNotice("正在读取历史记录，请稍候"); return; }
    const currentEntries = activeTrials(trialEntries);
    if (!trialCapacity(currentEntries)) { setTrialLimitOpen(true); return; }
    if (draftChanged) { setNotice("请先保存当前节点配置，再试跑"); return; }
    if (segments && (!trialScope || trialScope.revision !== revision || !trialGraph)) { setTrialDecisionOpen(true); return; }
    if (!trialSample) { setNotice("请先选择一条试跑资源"); return; }
    if (trialIssues.length) { setDock("setup"); setExpandedDock(true); setNotice("请先处理底部校验提示，再试跑"); return; }
    const outcome = launchRun(trialSample, nodes, revision);
    if (outcome.error) setNotice(outcome.error);
  };
  const stopRun = () => {
    if (!run || run.phase !== 'running') return;
    timers.current.forEach(window.clearTimeout); timers.current = [];
    const stopped: Run = { ...run, phase: 'failed', failureReason: '用户已停止本轮试跑', records: Object.fromEntries(Object.entries(run.records).map(([id, record]) => [id, ['queued', 'running'].includes(record.status) ? { ...record, status: 'unexecuted' as const, error: '试跑已停止，本节点未完成' } : record])) };
    setRun(stopped); setRunHistory(history => retainTrial(history, stopped));
    setNodes(current => current.map(node => ({ ...node, data: { ...node.data, runState: ['queued', 'running'].includes(node.data.runState ?? '') ? 'idle' : node.data.runState } })));
    setNotice('本轮试跑已停止，已完成节点的结果仍可查看');
  };
  const openDiagnosis = (source: DiagnosisContext["source"], target: {
    run?: Run | null; issue?: Issue; sample?: TrialSample; nodeId?: string; field?: { direction: "inputs" | "outputs"; path: string };
  } = {}) => {
    if (diagnosisOpen) { setNotice("当前已有一条诊断记录，请先关闭后再发起新的诊断"); return; }
    if (source !== "trial" || !target.issue?.message.trim()) return;
    const targetRun = target.run;
    if (!targetRun || targetRun.phase === "running" || targetRun.records[target.issue.nodeId]?.status !== "failed") return;
    const targetNodeId = target.issue?.nodeId ?? target.nodeId;
    const recordedIssues = target.issue ? [target.issue] : [];
    const context: DiagnosisContext = {
      projectId: clipboardContext.projectId, workflowId: clipboardContext.workflowId,
      source, workflowTitle: workspace.title,
      id: `diagnosis-${encodeURIComponent(JSON.stringify([source, targetRun?.id ?? revision, target.sample?.id, targetNodeId, target.issue?.field, target.issue?.message]))}`,
      trialId: targetRun?.id, targetNodeId,
      revision: targetRun?.revision ?? revision,
      recordedAt: targetRun?.startedAt ?? new Date().toLocaleTimeString("zh-CN", { hour12: false }),
      phase: targetRun?.phase === "failed" ? "failed" : recordedIssues.length ? "blocked" : "passed",
      inputCount: targetRun ? 1 : 0,
      nodes: diagnosisNodes(targetRun?.nodes ?? nodes, targetRun?.edges ?? edges),
      issues: clone(recordedIssues),
      sample: targetRun ? clone(targetRun.sample) : target.sample ? clone(target.sample) : undefined,
      executions: targetRun ? clone(targetRun.records) : undefined,
      attempt: targetRun?.sequence,
    };
    const captured = diagnoses[context.id] ?? context;
    const reference = target.nodeId && (target.field
      ? createFieldReference(captured, target.nodeId, target.field.direction, target.field.path)
      : createNodeReference(captured, target.nodeId));
    if (reference) setDiagnosisReferences((previous) => ({ ...previous, [context.id]: mergeNodeReferences(previous[context.id] ?? [], [reference]) }));
    setDiagnoses((previous) => previous[context.id] ? previous : { ...previous, [context.id]: captured });
    setDiagnosis(captured);
    setDiagnoserEnabled(true); setDiagnosisOpen(true); setLibrary(false); setThreeColumns(false);
  };
  const clipboardContext = { ...referenceContext(nodes, revision), workflowId: workspace.id };
  const selectedReference = () => selected ? createNodeReference(clipboardContext, selected.id) : null;
  const copyField = async (nodeId: string, direction: "inputs" | "outputs" | "csv", path: string) => {
    const reference = createFieldReference(clipboardContext, nodeId, direction, path);
    if (!reference) return;
    try { await copyDiagnosisReference(reference); setNotice(`已完整复制 ${referenceToken(reference)}，可粘贴到配置${diagnoserEnabled ? "" : ""}`); }
    catch { setNotice("复制失败，请聚焦该字段后按 Ctrl/Cmd+C 重试"); }
  };
  const fieldCopyButton = (nodeId: string, direction: "inputs" | "outputs" | "csv", path: string, iconOnly = false) => <button type="button" className="p2-copy-field" aria-label={`复制${direction === "csv" ? "CSV 表头" : direction === "inputs" ? "输入字段" : "输出字段"} ${path}`} title={`完整复制 ${direction === "csv" ? `{csv.${path}}` : `{${nodeId}.${direction}.${path}}`}`} onClick={() => copyField(nodeId, direction, path)} onCopy={(event) => { const ref = createFieldReference(clipboardContext, nodeId, direction, path); if (ref) { event.preventDefault(); event.stopPropagation(); event.clipboardData.setData(NODE_REFERENCE_MIME, JSON.stringify(ref)); event.clipboardData.setData("text/plain", referenceToken(ref)); setNotice("已复制完整字段引用"); } }}>{!iconOnly && <code>{path}</code>}<Copy size={iconOnly ? 14 : 12} /></button>;
  const fieldPreview = (value: string) => {
    if (!(value.match(referencePattern)?.length)) return null;
    const sampleValue = (reference: NodeReference, seen = new Set<string>()): string | undefined => {
      const key = referenceToken(reference); if (seen.has(key)) return undefined; seen.add(key);
      const node = nodes.map((node) => node.id === selectedId && draft ? { ...node, data: draft } : node).find((node) => node.id === reference.nodeId);
      if (!node || !reference.field) return undefined;
      if (reference.field.direction === "inputs") {
        const mapping = node.data.mappings[reference.field.path];
        if (mapping?.sourceType === "fixed") return mapping.value;
        if (mapping?.sourceType === "upstream") {
          const source = createFieldReference(clipboardContext, mapping.sourceNodeId!, "outputs", mapping.sourceField!);
          return source ? sampleValue(source, seen) : undefined;
        }
        return undefined;
      }
      if (node.data.operatorId === "control.start") return sampleInput;
      if (reference.field.path === "tos_path") return "tos://demo/video.mp4";
      return undefined;
    };
    let preview: string;
    try { preview = expandFieldReferences(value, clipboardContext, (reference) => sampleValue(reference)); }
    catch (error) { preview = (error as Error).message; }
    return <details className="p2-csv-value-preview" open><summary>本条数据取值预览</summary><code>{preview}</code><small>仅一条本地样例；保存的仍是字段引用，正式执行解析需接口验收。</small></details>;
  };
  const copyNodeReference = async () => {
    const reference = selectedReference();
    if (!reference) return;
    try { await copyDiagnosisReference(reference); setNotice(`节点 ID 已复制：${referenceToken(reference)}${diagnoserEnabled ? "" : "，当前阶段为纯文本"}`); }
    catch { setNotice("剪贴板复制失败，请聚焦画布后使用 Ctrl/Cmd+C 重试"); }
  };
  const copyCanvasReference = (event: ClipboardEvent<HTMLDivElement>) => {
    const editingText = Boolean((event.target as Element).closest("input,textarea,select,[contenteditable=true]"));
    const selectionCount = selectedId ? Math.max(1, nodes.filter((node) => node.selected).length) : 0;
    if (!canCopyCanvasNode({ canvasFocused: true, editingText, selectedText: Boolean(window.getSelection()?.toString()), selectionCount })) {
      if (!editingText && selectionCount > 1) setNotice("请先单选一个节点，再复制节点引用");
      return;
    }
    const reference = selectedReference(); if (!reference) return;
    event.preventDefault();
    event.clipboardData.setData(NODE_REFERENCE_MIME, JSON.stringify(reference));
    event.clipboardData.setData("text/plain", referenceToken(reference));
    setNotice(`节点 ID 已复制：${referenceToken(reference)}${diagnoserEnabled ? "" : "，当前阶段为纯文本"}`);
  };
  const repairKey = (plan: ConfigurationPlan) => JSON.stringify([workspace.id, plan.id]);
  const applyRepair = (plan: ConfigurationPlan, sample?: TrialSample): RepairOutcome => {
    const key = repairKey(plan);
    const previous = repairReceipts.current.get(key);
    if (previous) return previous;
    try {
      if (!diagnoses[plan.recordId]) throw new Error("修复方案与诊断记录不一致");
      if (draftChanged) throw new Error("请先保存或放弃正在编辑的节点配置，再应用方案");
      const next = applyConfigurationPlan(nodes, plan, revision);
      const repairedIssues = getIssues(next, edges, lean);
      const rejected = repairedIssues.find((issue) => plan.changes.some((change) => issue.nodeId === change.nodeId && issue.field === change.key));
      if (rejected) throw new Error(`方案校验未通过：${rejected.message}`);
      const nextRevision = revision + 1;
      capture(); setNodes(next); changed(); if (selectedId && next.some((node) => node.id === selectedId)) choose(selectedId, next);
      setLastRepair({ plan, revision: nextRevision });
      const originalId = diagnoses[plan.recordId].trialId;
      const original = trialEntries.find((item) => item.id === originalId);
      const trial = sample ? original ? launchRun(sample, next, nextRevision, original) : { error: "原试跑已不在历史记录中" } : undefined;
      const outcome: RepairOutcome = {
        ok: true, revision: nextRevision, trial,
        message: `已应用 ${plan.changes.length} 项变更 · 草稿版本 ${nextRevision}${repairedIssues.length ? ` · 校验仍有 ${repairedIssues.length} 项待处理` : " · 配置校验通过"}`,
      };
      repairReceipts.current.set(key, outcome);
      return outcome;
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : "配置方案应用失败" }; }
  };
  const retryRepairTrial = (plan: ConfigurationPlan, sample: TrialSample): RepairOutcome => {
    const key = repairKey(plan);
    const previous = repairReceipts.current.get(key);
    if (!previous?.ok || !previous.trial?.error || lastRepair?.plan.id !== plan.id || lastRepair.revision !== revision || draftChanged) {
      return { ok: false, message: "草稿或试跑状态已变化，请重新核对方案" };
    }
    const original = trialEntries.find((item) => item.id === diagnoses[plan.recordId]?.trialId);
    if (!original) return { ok: false, message: "原试跑已不在历史记录中" };
    const outcome = { ...previous, trial: launchRun(sample, nodes, revision, original) };
    repairReceipts.current.set(key, outcome);
    return outcome;
  };
  const undoRepair = (plan: ConfigurationPlan): RepairOutcome => {
    try {
      if (draftChanged) throw new Error("请先保存或放弃正在编辑的配置，再撤销本次应用");
      if (!lastRepair || lastRepair.plan.id !== plan.id || lastRepair.revision !== revision) throw new Error("应用后草稿已有其他变化，请使用画布撤销逐步恢复，避免覆盖修改");
      const next = applyConfigurationPlan(nodes, reverseConfigurationPlan(plan, revision), revision);
      capture(); setNodes(next); changed(); if (selectedId && next.some((node) => node.id === selectedId)) choose(selectedId, next);
      setLastRepair(null);
      return { ok: true, revision: revision + 1, message: "已撤销本次配置应用，恢复应用前的字段绑定与配置。" };
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : "撤销失败" }; }
  };
  const saveLocalDraft = () => {
    if (draftChanged) { setNotice('请先保存当前节点配置'); return false; }
    try {
      if (lean) {
        const prepared = segments ? { nodes } : prepareGraphInputs(nodes, edges);
        const differs = JSON.stringify(prepared.nodes) !== JSON.stringify(nodes);
        demoStorage.setItem(`annotation-demo.graph.${entry.id}`, JSON.stringify({ nodes: prepared.nodes, edges, revision: revision + (differs ? 1 : 0) }));
        if (differs) { capture(); setNodes(prepared.nodes); changed(); if (selectedId) choose(selectedId, prepared.nodes); }
        if (entry.seed) {
          window.parent.postMessage({ type: "hawk:assign-project" }, window.location.origin);
          return false;
        }
      }
      setSaved(true); setNotice('草稿已应用于本次演示'); return true;
    } catch { setNotice('草稿保存失败，请重试'); return false; }
  };
  // Legacy group trials model linear TOS splits only. A routed graph previews
  // predicates on the relay and runs the full branch plan in its executor.
  const groupedTrial = lean && !nodes.some(node => node.data.operatorId === routeRelayId);
  const boundary = groupedTrial ? nodes.find(isSplitOperator) : undefined;
  let segments: { nodeIds: string[]; labels: string[] }[] | undefined;
  try { if (groupedTrial) segments = publicationSegments({ nodes, edges }); } catch { /* Validation reports cycles. */ }
  let boundaries: ReturnType<typeof trialBoundaries> = [];
  try { if (groupedTrial) boundaries = trialBoundaries({ nodes, edges }); } catch { /* The graph validator reports cycles. */ }
  let trialPrepared: ReturnType<typeof compileTrialHandoff> | undefined;
  try { if (segments && trialScope?.revision === revision) trialPrepared = compileTrialHandoff({ nodes, edges }, trialScope.index, trialSample); } catch { /* The scope selector reports invalid groups. */ }
  const trialGraph = trialPrepared?.graph;
  const trialIssues: Issue[] = trialPrepared ? [...trialPrepared.issues, ...getIssues(trialPrepared.graph.nodes as PhaseNode[], trialPrepared.graph.edges as PhaseEdge[], lean)] : issues;
  const trialEntryNode = ((trialPrepared?.graph.nodes ?? nodes) as PhaseNode[]).find((node) => node.data.operatorId === "control.start");
  const sampleInputIssues = trialSample && trialEntryNode
    ? trialSampleInputIssues(outputFields(trialEntryNode.data), trialPrepared?.executionSample ?? trialSample).map((issue) => ({ ...issue, nodeId: trialEntryNode.id }))
    : [];
  const inspectedBoundary = boundaries.find(boundary => boundary.edgeId === inspectedEdge);
  const openEdge = (edgeId: string, sourceEdges = edges) => {
    if (draftChanged) { setPendingSelection({ id: null, edgeId }); return; }
    const boundary = boundaries.find(boundary => boundary.edgeId === edgeId);
    choose(null); setEdges(sourceEdges.map(edge => ({ ...edge, selected: edge.id === edgeId }))); setInspectedEdge(edgeId);
    if (boundary) { setHandoffDraft(clone(handoffConfig({ nodes, edges: sourceEdges }, edgeId) ?? emptyHandoff(boundary, { nodes, edges: sourceEdges }))); setLibrary(false); }
    else if (!lean) setMappingOpen(true);
  };
  const switchSelection = (selection: { id: string | null; edgeId?: string }, next?: { nodes: PhaseNode[]; edges: PhaseEdge[] }) => {
    if (selection.edgeId) {
      const boundary = boundaries.find(boundary => boundary.edgeId === selection.edgeId);
      const nextEdges = next?.edges ?? edges;
      choose(null, next?.nodes); setEdges(nextEdges.map(edge => ({ ...edge, selected: edge.id === selection.edgeId }))); setInspectedEdge(selection.edgeId);
      if (boundary) setHandoffDraft(clone(handoffConfig({ nodes: next?.nodes ?? nodes, edges: nextEdges }, selection.edgeId) ?? emptyHandoff(boundary, { nodes: next?.nodes ?? nodes, edges: nextEdges })));
      else if (!lean) setMappingOpen(true);
    } else choose(selection.id, next?.nodes);
    setPendingSelection(null);
  };
  const clearHandoff = () => {
    if (!inspectedEdge) return;
    capture(); setEdges(edges.map(edge => { if (edge.id !== inspectedEdge) return edge; const data = { ...edge.data }; delete data.trialHandoff; return { ...edge, data }; })); changed();
    if (trialScope?.revision === revision) setTrialScope({ ...trialScope, revision: revision + 1 });
    if (inspectedBoundary && !inspectedBoundary.orphan) setHandoffDraft(emptyHandoff(inspectedBoundary, { nodes, edges })); else choose(null);
    setDraftChanged(false); setNotice('已清除接续配置，可撤销恢复');
  };
  const selectTrialGroup = (index: number) => {
    try {
      const graph = trialSegment({ nodes, edges }, index);
      if (trialScope?.index !== index) { setTrialSample(null); setSampleInput(''); } setTrialScope({ index, revision }); setTrialDecisionOpen(false); setDock('setup'); setLibrary(false); setExpandedDock(true);
      const errors = getIssues(graph.nodes as PhaseNode[], graph.edges as PhaseEdge[], lean);
      setNotice(errors.length ? '本组仍有配置问题，请按下方提示修复' : '本轮只测试所选组；拆分算子和其他组不会执行，当前草稿不变');
    } catch (error) { setNotice(error instanceof Error ? error.message : '分组暂不可试跑'); }
  };
  const openLocalPublish = (purpose?: 'trial') => {
    if (draftChanged) { setNotice('请先保存节点配置'); return; }
    const prepared = prepareGraphInputs(nodes, edges);
    const publishIssues = [...checkAvailability({ nodes }), ...getIssues(prepared.nodes, edges, lean)];
    if (publishIssues.length) { setDock('validation'); setExpandedDock(true); setNotice(publishIssues[0].message); return; }
    try {
      const plan = nodes.some(node => node.data.operatorId === routeRelayId)
        ? relayPublication({ nodes: prepared.nodes, edges }, node => outputFields(node.data)) : undefined;
      if (saveLocalDraft()) { setBranchPlan(plan); setPublishPurpose(purpose); setPublishOpen(true); }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "请检查分支配置");
    }
  };
  const trialNodeIds = trialGraph ? new Set(trialGraph.nodes.map(node => node.id)) : undefined;
  const handoffInputs = new Map<string, NonNullable<PhaseData["handoffInputs"]>>();
  for (const boundary of boundaries) {
    const config = effectiveHandoff({ nodes, edges }, boundary);
    const sample = trialScope?.index === boundary.groupIndex ? trialSample : undefined;
    const status = !config.primaryKey ? "待配置" : boundaryIssues({ nodes, edges }, boundary, sample).length ? "需修正" : "已配置";
    const input = {
      edgeId: boundary.edgeId, status,
      sourceLabel: nodes.find((node) => node.id === boundary.sourceNodeId)?.data.label ?? boundary.sourceNodeId,
      open: () => openEdge(boundary.edgeId),
    };
    handoffInputs.set(boundary.targetNodeId, [...(handoffInputs.get(boundary.targetNodeId) ?? []), input]);
  }
  const keyedNodes = nodes.map((n) => {
    const relayTargets = n.data.operatorId === routeRelayId ? relayTargetsFor(n.id, nodes, edges) : undefined;
    const addHint = addSource && addSource.id === n.id ? addTitle + " · 请选择节点" : undefined;
    const hasNext = edges.some(edge => edge.source === n.id && !(n.data.operatorId === "control.start" && nodes.find(node => node.id === edge.target)?.data.kind === "result"));
    const addLabel = lean && (hasNext || relayTargets) ? "在" + n.data.label + "后添加分支" : undefined;
    return { ...n, className: trialNodeIds && !trialNodeIds.has(n.id) && !['control.start', 'control.result'].includes(n.data.operatorId) ? 'p2-trial-ignored' : '', selected: n.id === selectedId, data: { ...n.data, relayTargets, addLabel, addHint, ignored: Boolean(trialNodeIds && !trialNodeIds.has(n.id) && !['control.start', 'control.result'].includes(n.data.operatorId)), handoffInputs: handoffInputs.get(n.id), handoffNeighbor: Boolean(inspectedBoundary && [inspectedBoundary.sourceNodeId, inspectedBoundary.targetNodeId].includes(n.id)), sourcePreview: n.id === previewSource, issue: issues.find((i) => i.nodeId === n.id)?.message, onAdd: openFrom, onExpand: expandFlow } };
  });
  const keyedEdges = edges.map((e) => {
    const source = nodes.find((node) => node.id === e.source);
    const target = nodes.find((node) => node.id === e.target);
    const route = source?.data.operatorId === routeRelayId ? e.sourceHandle ?? undefined : undefined;
    const mappingFields = target && !lean ? Object.entries(target.data.mappings).filter(([, binding]) => binding.sourceType === "upstream" && binding.sourceNodeId === e.source).map(([key, binding]) => ({ key, label: `${nodes.find((node) => node.id === binding.sourceNodeId)?.data.label ?? "来源已失效"} · 输出字段 ${binding.sourceField} → 输入 ${key}` })) : [];
    return { ...e, className: previewSource && e.source === previewSource && e.target === selectedId ? "p2-source-edge" : "", data: { ...e.data, route, mappingFields, onMap: (field: string) => focusNode(e.target, field), onInsert: target?.data.readOnly ? undefined : (id: string) => openLibrary({ edge: id }) } };
  });

  const renderConfigField = (f: { key: string; type: string; required?: boolean; constraints?: string }) => {
    const value = draft?.config[f.key] ?? "";
    const selections = f.constraints?.match(/selections:([^;]+)/)?.[1]?.split(",") ?? [];
    const boolean = f.type === "Boolean";
    if (lean && !boolean && !selections.length && !['Int', 'Float', 'Number'].includes(f.type)) return <div className="p2-config-block" key={f.key}><label htmlFor={`p2-field-${f.key}`}>{f.key}{f.required && <em>*</em>}</label><Textarea id={`p2-field-${f.key}`} aria-label={f.key} value={String(value)} disabled={draft?.readOnly} rows={f.key === '提示词' ? 4 : 2} onChange={event => config(f.key, event.target.value)} /></div>;
    return <div className="p2-config-block" key={f.key}><label htmlFor={`p2-field-${f.key}`}>{f.key}{f.required && <em>*</em>}</label>{boolean ? <Switch label={f.key} value={Boolean(value)} onChange={(v) => config(f.key, v)} /> : selections.length ? <select id={`p2-field-${f.key}`} value={String(value)} onChange={(e) => config(f.key, e.target.value)}><option value="">请选择</option>{selections.map((s) => <option key={s}>{s}</option>)}</select> : ["Int", "Float", "Number"].includes(f.type) ? <Input id={`p2-field-${f.key}`} type="number" value={String(value)} onChange={(e) => config(f.key, e.target.value === "" ? "" : Number(e.target.value))} /> : <><ReferenceTextEditor id={`p2-field-${f.key}`} label={f.key} value={String(value)} context={clipboardContext} disabled={draft?.readOnly} onChange={(value) => config(f.key, value)} />{fieldPreview(String(value))}</> }</div>;
  };
  const renderInspector = (wide = false) => {
    if (!draft || !selectedId) return null;
    if (draft.operatorId === routeRelayId) {
      return <RouteRelayInspector key={selectedId} nodeId={selectedId} sources={relaySources(selectedId, nodes, edges)}
        targets={relayTargetsFor(selectedId, nodes, edges)} data={draft} dirty={draftChanged}
        onClose={() => requestChoose(null)} onSave={saveConfig} onAdd={() => openFrom(selectedId)}
        onChange={data => updateDraft(() => data)} />;
    }
    const rateFields = op?.config.filter((field) => isRateField(field.key)) ?? [];
    const rateGroup = op?.kind === "handler" && <section className="p2-runtime">
      <h3>QPS / 并发</h3>
      {rateFields.map(renderConfigField)}
      {(["阶段QPS", "阶段并发"] as const).filter((key) => !rateFields.some((field) =>
        key === "阶段QPS" ? /qps/i.test(field.key) : /并发|concurrency/i.test(field.key),
      )).map((key) => <div className="p2-config-block" key={key}>
        <label htmlFor={`p2-field-${key}`}>{key}</label>
        <Input id={`p2-field-${key}`} type="number" min={1} step={1} readOnly={draft.readOnly}
          placeholder="沿用算子预设"
          value={String(draft.config[key] ?? (key === "阶段并发" ? DEFAULT_STAGE_CONCURRENCY : ""))}
          onChange={(event) => config(key, event.target.value === "" ? "" : Number(event.target.value))} />
      </div>)}
    </section>;
    const tabs = <nav className="p2-inspector-tabs" aria-label="节点配置">
      <button type="button" aria-current={inspectorTab === "basic" ? "page" : undefined} onClick={() => setInspectorTab("basic")}>基础配置</button>
      <button type="button" aria-current={inspectorTab === "advanced" ? "page" : undefined} onClick={() => setInspectorTab("advanced")}>高级配置</button>
    </nav>;

    const renderFixedInput = (field: OperatorField, value: string | undefined, onChange: (value: string) => void) => {
      const id = `p2-field-${field.key}-fixed`;
      return <div className="p2-config-block">
        <label htmlFor={id}>固定值 · {field.key}</label>
        {field.type === "Boolean" ? <select id={id} value={value ?? ""} onChange={event => onChange(event.target.value)}>
          <option value="">请选择</option><option value="true">true</option><option value="false">false</option>
        </select> : <Input id={id} value={value ?? ""} onChange={event => onChange(event.target.value)} />}
      </div>;
    };
    const renderLeanFields = (direction: FieldDirection, label: string, derived?: OperatorField[]) => {
      const flow = getFlow(draft);
      const operatorId = (direction === "inputs" ? flow?.nodes[0] : flow?.nodes.at(-1))?.operatorId;
      const declared = derived ? declaredFieldRows(derived) : nodeFieldRows(draft, direction, operatorId);
      const rows = !derived && direction === "inputs" ? draftInputRows(declared, draft.mappings) : declared;
      const rowkey = draft.operatorId === "control.rowkey";
      const editable = !derived && !draft.readOnly && !draft.flowId && !rowkey;
      const start = nodes.find(node => node.data.operatorId === "control.start");
      const sources = direction === "inputs" && !draft.readOnly
        ? upstreamOf(selectedId, nodes, edges).flatMap(node => availableOutputFields(node.id, nodes, edges).map(field => ({ node, field })))
        : [];
      const committed = selected ? referenceFields(selected.data)[direction] : [];
      const setRows = (next: FieldRow[]) => updateDraft(data => ({
        ...data, fieldRows: { ...data.fieldRows, [direction]: next },
      }));
      return <section className="p2-field-list" aria-label={label}>
        <h3>{label} <small>{rows.length} 项</small></h3>
        {rows.map((row, index) => {
          const [field] = fieldsFromRows([row], direction);
          const binding = row.draftBinding;
          const canEdit = editable && !row.definition?.system;
          const canMap = direction === "inputs" && field && !field.system && !draft.readOnly && !draft.flowId;
          const canUseFixed = Boolean(canMap && !rowkey && supportsFixedInput(field));
          const setBinding = (draftBinding: FieldMapping) => setRows(rows.map((item, position) =>
            position === index ? { ...item, draftBinding } : item));
          const sourceValue = binding?.sourceType === "upstream" ? `${binding.sourceNodeId}|${binding.sourceField}`
            : binding?.sourceType === "parameter" ? "workflow-input" : binding?.sourceType === "fixed" ? "fixed" : "";
          const options = canMap ? sources
            .filter(({ field: output }) => !rowkey || ["string", "url", "file"].includes(output.type.toLowerCase()))
            .map(({ node, field: output }) => ({
              value: `${node.id}|${output.key}`, nodeId: node.id, nodeLabel: node.data.label, field: output.key,
              type: output.type, compatible: fieldsCompatible(output, field),
            })) : [];
          const source = options.find(option => option.value === sourceValue);
          const sourceNode = nodes.find(node => node.id === binding?.sourceNodeId);
          if (canMap && !rowkey && start) options.push({
            value: "workflow-input", nodeId: start.id, nodeLabel: "工作流输入（开始节点）",
            field: row.key, type: field.type, compatible: true,
          });
          const fieldIssue = !draftChanged && direction === "inputs" ? missing.find((issue) => issue.field === row.key) : undefined;
          return <div className="p2-field-row" key={index}>
            <div className="p2-name-row">
              <Input id={direction === "inputs" ? `p2-field-${row.key}` : `p2-field-outputs-${row.key}-row`}
                aria-label={`${label}名 ${index + 1}`} value={row.key} readOnly={!canEdit} placeholder="填写字段名"
                onChange={event => setRows(rows.map((item, position) => position === index ? { ...item, key: event.target.value } : item))} />
              {committed.includes(row.key) && <>
                {fieldCopyButton(selectedId, direction, row.key, true)}
              </>}
              {canMap && <SourcePicker id={`p2-map-${index}`} field={row.key} value={sourceValue} options={options}
                allowFixed={canUseFixed} onPreview={setPreviewSource} onChange={value => {
                  if (value === "fixed") {
                    if (binding?.sourceType !== "fixed") setBinding({ sourceType: "fixed", value: "" });
                    requestAnimationFrame(() => document.getElementById(`p2-field-${row.key}-fixed`)?.focus());
                    return;
                  }
                  if (value === "workflow-input") {
                    setBinding({ sourceType: "parameter", value: row.key });
                    return;
                  }
                  const option = options.find(item => item.value === value);
                  if (option) setBinding({ sourceType: "upstream", sourceNodeId: option.nodeId, sourceField: option.field });
                }} />}
              {canEdit && <button type="button" className="p2-field-delete" aria-label={`删除${label} ${row.key || index + 1}`}
                onClick={() => setRows(rows.filter((_, position) => position !== index))}><Trash2 size={14} /></button>}
            </div>
            {fieldIssue && <small className="p2-field-source p2-error">{fieldIssue.message}</small>}
            {binding?.sourceType === "upstream" && <small className={source?.compatible || draft.readOnly ? "p2-field-source" : "p2-field-source p2-error"}>
              {sourceNode?.data.label ?? binding.sourceNodeId} · 输出 {binding.sourceField}{!source?.compatible && !draft.readOnly && " · 请重新映射"}
            </small>}
            {binding?.sourceType === "fixed" && (field && canUseFixed
              ? renderFixedInput(field, binding.value, value => setBinding({ sourceType: "fixed", value }))
              : <small className="p2-field-source">固定值 · {binding.value || "未填写"}</small>)}
            {direction === "inputs" && field && !field.system && (binding?.sourceType === "parameter" || !binding && field.required)
              && <small className="p2-field-source">待校验后追加到开始节点</small>}
          </div>;
        })}
        {editable && <button type="button" className="p2-dashed-add" onClick={() => setRows([...rows, { key: "", ...(direction === "inputs" ? { draftBinding: null } : {}) }])}>
          <Plus size={14} />新增{label}
        </button>}
        {!rows.length && !editable && <p className="p2-field-help">暂无字段</p>}
      </section>;
    };

    if (lean) return <aside className={`p2-inspector ${wide ? 'wide' : ''}`} aria-label="节点配置抽屉" inert={groupTrialRunning}>
      <header><button aria-label="关闭节点配置" onClick={() => requestChoose(null)}><X size={20} /></button><div><strong>{draft.label}</strong><small>{draft.operatorId}</small></div></header>
      {tabs}
      <div className="p2-inspector-scroll" key={inspectorTab}>
        {draftFieldError && <p className="p2-error" role="alert">{draftFieldError}</p>}
        {!!missing.length && <div className="p2-callout warning">{missing.map((issue, index) => <p key={index}>{issue.message}</p>)}</div>}
        {inspectorTab === "basic" && <>
        {draft.operatorId === "control.start" ? <>
          {renderLeanFields("outputs", "输入字段", outputFields(draft))}
          <p className="p2-field-help">校验时沿连线倒推并补齐开始节点输入。</p>
          <Button variant="outline" onClick={() => validateDraft()}>校验工作流输入</Button>
        </> : draft.kind === "result" ? <>
          {renderLeanFields("outputs", "输出字段", basicOutputFields(nodes, edges, selectedId))}
          <p className="p2-field-help">按执行顺序自动汇总相连上游的输出。</p>
        </> : <>
          {renderLeanFields("inputs", "输入字段")}
          {draft.operatorId === "control.rowkey" && <p className="p2-field-help">同一路径生成相同 rowkey；不同文件或切片分别生成。</p>}
          {renderLeanFields("outputs", "输出字段")}
        </>}
        {rateGroup}
        </>}
        {inspectorTab === "advanced" && (draft.readOnly ? <p>引用版本 · 只读</p> : <>
          {draft.kind !== "result" && op?.config.filter(field => !isRateField(field.key) && !isFieldList(field.key) && !/自动展开/.test(field.key)).map(renderConfigField)}
          {op?.description && <p className="p2-purpose-copy">{op.description}</p>}
        </>)}
      </div>
      <footer><span>{draftChanged ? '配置未保存' : '配置已保存'}</span>{!draft.readOnly && <Button onClick={saveConfig} disabled={Boolean(draftFieldError)}>保存配置</Button>}</footer>
    </aside>;
    const displayNodes = nodes.map((node) => node.id === selectedId ? { ...node, data: draft } : node);
    const sourceNodes = upstreamOf(selectedId, displayNodes, edges);
    const deliveryFields = sourceNodes.flatMap((node) => availableOutputFields(node.id, displayNodes, edges).filter((field) => node.data.purpose !== "understanding" || field.key.includes(".")).map((field) => ({ node, field, value: `${node.id}|${field.key}` })));
    const endInputs = edges.filter((edge) => edge.target === selectedId).flatMap((edge) => {
      const sourceNode = displayNodes.find((node) => node.id === edge.source);
      return sourceNode ? availableOutputFields(sourceNode.id, displayNodes, edges).filter((field) => sourceNode.data.purpose !== "understanding" || field.key.includes(".")).map((field) => `${sourceNode.id}|${field.key}`) : [];
    });
    const configuredDelivery = Array.isArray(draft.config["交付字段"]) ? draft.config["交付字段"].map(String) : endInputs;
    const setDelivery = (value: string, checked: boolean) => {
      const next = configuredDelivery.filter((item) => item !== value);
      if (checked) next.push(value);
      config("交付字段", next);
    };
    const aiShape = outputShape(draft);
    const baseOutput = (getOperator(draft.operatorId)?.outputs ?? [])[0];
    const generatedSchema = buildOutputSchema(aiShape);
    const prompt = String(draft.config["提示词"] ?? "");
    const promptFormatConflict = Boolean(draft.purpose === "understanding" && (/(json|schema|输出格式|输出字段)/i.test(prompt) || aiShape.some((field) => field.key.length > 1 && prompt.toLowerCase().includes(field.key.toLowerCase()))));
    const updateShape = (next: OutputShapeField[]) => config("AI输出结构", JSON.stringify(next));
    const referenceCount = (field: OutputShapeField) => nodes.reduce((count, node) => count + (node.id === selectedId ? 0 : Object.values(node.data.mappings).filter((binding) => binding.sourceType === "upstream" && binding.sourceNodeId === selectedId && binding.sourceField === outputColumnPath(field.key, baseOutput?.key)).length + (Array.isArray(node.data.config["交付字段"]) ? node.data.config["交付字段"].filter((value) => value === `${selectedId}|${baseOutput?.key}.${field.key}`).length : 0)), 0);
    const example = Object.fromEntries(aiShape.map((field) => [field.key, field.type === "Boolean" ? true : ["Int", "Float"].includes(field.type) ? 1 : field.choices?.[0] ?? field.description ?? "示例文本"]));
    return <aside className={`p2-inspector ${wide ? "wide" : ""}`} aria-label="节点配置抽屉">
    <header><button aria-label="关闭节点配置" onClick={() => { if (wide) setThreeColumns(false); else requestChoose(null); }}><X size={20} /></button><div><strong>{draft?.label}</strong>{draft?.purpose && <small>{draft.operatorId}</small>}</div><button className="p2-expand-button" aria-label="展开输入配置输出对照" title="展开输入／配置／输出" onClick={() => { setThreeColumns(true); setLibrary(false); setExpandedDock(false); }}><Maximize2 size={16} /></button></header>
    {tabs}
    <div className="p2-inspector-scroll" key={inspectorTab}>
      {draft?.readOnly && <div className="p2-callout">Flow 内部步骤只读 · 配置来自引用版本</div>}
        {missing.length > 0 && !draft?.readOnly && <div className="p2-inspector-issues"><button className="p2-incomplete" onClick={() => focusNode(selectedId!, missing[0].field)}><AlertCircle size={15} /><span>{missing.length} 项待检查 · 点击定位</span><ChevronRight size={14} /></button></div>}
        {draft?.purpose && <div className="p2-fixed-operator"><span>AI 算子</span><strong>{modelNames[draft.operatorId]}</strong></div>}
        {draft?.flowId && <div className="p2-flow-details"><h3>整组工作流 <span className="p2-tag">{draft.source === "custom" ? "用户工作流" : "研发发布"}</span></h3><p>{getFlow(draft)?.description}</p><code>{draft.flowId} · {draft.flowVersion}</code>{getFlow(draft)?.nodes.map((s, i) => <div key={s.key}><span>{i + 1}</span><strong>{getOperator(s.operatorId)?.name ?? s.operatorId}</strong><code>{s.operatorId}</code></div>)}<Button variant="outline" onClick={() => expandFlow(selectedId!)}>{draft.expanded ? "收起" : "展开"}组内步骤</Button></div>}
        {draft.operatorId === "control.start" && <section><h3>工作流输入</h3><p className="p2-field-help">先连接并配置各算子，再点击“校验”：上游没有产出的输入追加到这里；映射到中间节点输出的输入不再重复索取。固定配置沿用工作流原有输入规则。</p>{!outputFields(draft).length && <p className="p2-callout">尚未倒推输入，不预置候选字段。</p>}<button className="p2-dashed-add" onClick={() => validateDraft()}><FileCheck2 size={15} />倒推输入并校验</button></section>}
        {inspectorTab === "basic" && <>
        <section><h3>输入字段</h3><p className="p2-field-help">点击字段可复制完整引用，用于提示词等文本配置。下方映射它的来源：选择可达上游输出；没有上游产出时，校验会将它追加到开始节点。</p><div className="p2-field-tags">{inputFields(draft!).length ? inputFields(draft!).map((f) => <span key={f.key}>{fieldCopyButton(selectedId!, "inputs", f.key)}</span>) : <small>无固定输入字段</small>}</div>
          {inputFields(draft!).length > 0 && <><div className="p2-section-label">输入来源 <small>可搜索全部可达上游</small></div>{inputFields(draft!).map((f) => {
            const m = draft?.mappings[f.key];
            const value = m?.sourceType === "upstream" ? `${m.sourceNodeId}|${m.sourceField}` : m?.sourceType === "parameter" ? "workflow-input" : m?.sourceType === "fixed" ? "fixed" : "";
            const available = sourceNodes.flatMap((n) => availableOutputFields(n.id, displayNodes, edges).map((o) => ({ node: n, field: o, value: `${n.id}|${o.key}` })));
            const valid = available.some((a) => a.value === value);
            const sourceName = sourceNodes.find((node) => node.id === m?.sourceNodeId)?.data.label;
            const canUseFixed = !draft.flowId && draft.operatorId !== "control.rowkey" && supportsFixedInput(f);
            return <div className="p2-binding" key={f.key}><label htmlFor={`p2-field-${f.key}`}>{f.key}{f.required && <em>*</em>}{f.type !== "String" && <small>{f.type}{f.cardinality === "many" ? "[]" : ""}</small>}</label>{m?.sourceType === "upstream" && <div className={`p2-binding-current ${valid ? "" : "invalid"}`}><strong>{sourceName ?? "来源已失效"}</strong><span>输出 <code>{m.sourceField}</code></span><ChevronRight size={14} /><span>输入 <code>{f.key}</code></span></div>}<SourcePicker allowFixed={canUseFixed} id={`p2-field-${f.key}`} value={value} disabled={draft.readOnly} options={[...available.map((a) => ({ value: a.value, nodeId: a.node.id, nodeLabel: a.node.data.label, field: a.field.key, type: a.field.type, compatible: fieldsCompatible(a.field, f) })), { value: "workflow-input", nodeId: nodes.find((node) => node.data.operatorId === "control.start")?.id ?? "start", nodeLabel: "工作流输入（开始节点）", field: f.key, type: f.type, compatible: true }]} onChange={(value) => map(f.key, value)} onPreview={setPreviewSource} />
              {m?.sourceType === "fixed" && (canUseFixed && !draft.readOnly
                ? renderFixedInput(f, m.value, value => updateDraft(data => ({
                  ...data, mappings: { ...data.mappings, [f.key]: { sourceType: "fixed", value } },
                })))
                : <small className="p2-field-source">固定值 · {m.value || "未填写"}</small>)}
              {missing.find((i) => i.field === f.key) && <small className="p2-error">{missing.find((i) => i.field === f.key)?.message}</small>}</div>;
          })}</>}
        </section>
        {draft.operatorId === "control.result" ? <section><h3>流程交付字段</h3><p className="p2-field-help">取消选择只会从流程最终结果中移除字段，不会删除节点产出；之后可重新勾选。</p><div className="p2-delivery-list">{deliveryFields.map(({ node, field, value }) => <label key={value}><input type="checkbox" checked={configuredDelivery.includes(value)} onChange={(event) => setDelivery(value, event.target.checked)} /><span><strong>{node.data.label}<span className="p2-source-divider">输出</span><code>{field.key}</code></strong><small>{field.type}</small></span></label>)}{configuredDelivery.filter((value) => !deliveryFields.some((option) => option.value === value)).map((value) => <label className="invalid" key={value}><input type="checkbox" checked onChange={() => setDelivery(value, false)} /><span><strong>来源已失效 · {value.split("|").slice(1).join("|")}</strong><small>移除失效交付引用</small></span></label>)}{deliveryFields.length === 0 && <small>上游还没有可交付字段。</small>}</div></section> : draft.purpose === "understanding" ? null : <section><h3>输出字段</h3><div className="p2-field-tags output">{outputFields(draft).length ? outputFields(draft).map((field) => <span key={field.key}>{fieldCopyButton(selectedId!, "outputs", field.key)}</span>) : <small>按实际配置产生输出</small>}</div></section>}
        {rateGroup}
        </>}
        {inspectorTab === "advanced" && !draft.flowId && !draft.readOnly && <>
          {op?.config.filter((f) => !isRateField(f.key) && !isFieldList(f.key) && !/自动重命名|跳过/.test(f.key)).map(renderConfigField)}
          {draft.purpose === "understanding" && <section className="p2-output-shape" id="p2-field-AI输出结构"><div className="p2-shape-heading"><h3>AI 输出列</h3><button onClick={() => { setSchemaText(""); setSchemaError(""); setImportPreview(null); setSchemaImport(true); }}>导入已有 Schema</button></div><p className="p2-field-help">一列一个字段，直接用于 CSV 和下游节点。修改这里会自动生成平级 JSON Schema，提示词只需描述标注任务。</p>{promptFormatConflict && <div className="p2-callout warning">提示词中可能已有输出格式，请核对是否与下方输出列一致；原提示词会保留。</div>}{outputShapeErrors(aiShape).map((error) => <p className="p2-error" key={error}>{error}</p>)}<div className="p2-shape-table-head"><span>列名</span><span>内容类型</span><span>必填</span></div>{aiShape.map((field, index) => { const references = referenceCount(field); return <div className="p2-column-row" key={index}><div className="p2-column-controls"><Input aria-label={`AI 输出字段 ${index + 1}`} value={field.key} placeholder="如 title" onChange={(event) => updateShape(aiShape.map((item, row) => row === index ? { ...item, key: event.target.value } : item))} /><select aria-label={`${field.key || "新字段"} 类型`} value={field.type} onChange={(event) => updateShape(aiShape.map((item, row) => row === index ? { ...item, type: event.target.value, choices: undefined } : item))}>{!(field.type in columnTypes) && <option value={field.type}>需调整：{field.type}</option>}{Object.entries(columnTypes).map(([type, label]) => <option value={type} key={type}>{label}</option>)}</select><input aria-label={`${field.key || "新字段"}必填`} type="checkbox" checked={field.required} onChange={(event) => updateShape(aiShape.map((item, row) => row === index ? { ...item, required: event.target.checked } : item))} /><button aria-label={`删除输出字段 ${field.key}`} onClick={() => updateShape(aiShape.filter((_, row) => row !== index))}><X size={14} /></button></div><Input aria-label={`${field.key || "新字段"}说明`} value={field.description} placeholder="这列标注什么？如：视频标题，20 字以内" onChange={(event) => updateShape(aiShape.map((item, row) => row === index ? { ...item, description: event.target.value } : item))} /><div className="p2-column-foot"><span><GitBranch size={12} />输出列 {field.key ? fieldCopyButton(selectedId!, "outputs", outputColumnPath(field.key, baseOutput?.key)) : <code>待命名</code>} · 下游可引用</span><small>{references ? `${references} 处已引用` : "尚无显式引用"}</small></div>{references > 0 && <small className="p2-shape-impact">删除或改名会使已有引用失效，保存后会提示修复。</small>}{field.type === "String" && <details className="p2-column-rules"><summary>限定可选值{field.choices?.length ? ` · ${field.choices.length} 项` : "（选填）"}</summary><Input aria-label={`${field.key || "新字段"}可选值`} placeholder="如：体育，新闻，生活；留空表示不限" value={field.choices?.join("，") ?? ""} onChange={(event) => updateShape(aiShape.map((item, row) => row === index ? { ...item, choices: event.target.value.split(/[,，]/).filter(Boolean) } : item))} /></details>}</div>; })}<button className="p2-dashed-add" onClick={() => { let key = `field_${aiShape.length + 1}`; while (aiShape.some((field) => field.key === key)) key += "_new"; updateShape([...aiShape, { key, type: "String", required: true, description: "" }]); }}><Plus size={16} />添加输出列</button><details className="p2-schema-preview"><summary>查看生成的 JSON Schema 与输出示例</summary><strong>JSON Schema · 自动生成</strong><pre>{JSON.stringify(generatedSchema, null, 2)}</pre><strong>平级输出示例 · 每个字段对应一列</strong><pre>{JSON.stringify(example, null, 2)}</pre></details></section>}
          {draft?.operatorId === "phase2.ratio" && <><div className="p2-config-block"><label>分支数</label><select value={Number(draft.config["分支数"] ?? 2)} onChange={(e) => config("分支数", Number(e.target.value))}>{[2, 3, 4, 5].map((v) => <option key={v}>{v}</option>)}</select></div>{Array.from({ length: Number(draft.config["分支数"] ?? 2) }, (_, i) => renderConfigField({ key: `分支${i + 1}比例`, type: "Int" }))}<p>比例合计需为 100%，按实际到达数据分配</p></>}
          {draft?.operatorId === "control.condition" && <section><h3>有序条件分流</h3><p>从上到下首条命中</p>{getConditionRules(draft.config).map((r, i) => <div key={r.id} className="p2-config-block"><label>{i + 1}. {r.label}</label><Textarea aria-label={r.label} value={r.expression} onChange={(e) => updateDraft((d) => ({ ...d, config: { ...d.config, 分流规则: getConditionRules(d.config).map((x) => x.id === r.id ? { ...x, expression: e.target.value } : x) } }))} /></div>)}<div className="p2-callout">Else · 承接未命中条件的数据</div></section>}
          {op?.kind === "handler" && !op.config.some((field) => /超时/.test(field.key)) && <div className="p2-config-block"><label htmlFor="p2-field-超时时间">超时时间</label><Input id="p2-field-超时时间" type="number" min={1} value={String(draft.config["超时时间"] ?? runtimeDefaults.超时时间)} onChange={(event) => config("超时时间", event.target.value === "" ? "" : Number(event.target.value))} /></div>}
          {draft.operatorId !== "control.start" && draft.kind !== "result" && <section><div className="p2-config-block"><label>跳过算子</label><Switch label="跳过算子" value={Boolean(draft.config["跳过"])} onChange={(value) => config("跳过", value)} /><small>启用后跳过本节点；已有下游来源仍需校验。</small></div><div className="p2-config-block"><label>自动重命名</label><Switch label="自动重命名" value={Boolean(draft.config["自动重命名"])} onChange={(value) => config("自动重命名", value)} /></div></section>}
          {["control.aggregate", "phase2.merge"].includes(draft.operatorId) && <section><div className="p2-section-label blue">聚合字段 <small>{aggregateRows.length} 项</small></div>{aggregateRows.map((v, i) => <div key={i} className="p2-form-row"><Input aria-label={`聚合字段${i + 1}`} placeholder="字段名" value={v} onChange={(e) => { setAggregateRows((rows) => rows.map((x, j) => j === i ? e.target.value : x)); setDraftChanged(true); }} /><button aria-label="删除聚合字段" onClick={() => { setAggregateRows((rows) => rows.filter((_, j) => j !== i)); setDraftChanged(true); }}><X size={14} /></button></div>)}<button className="p2-dashed-add" onClick={() => { setAggregateRows([...aggregateRows, ""]); setDraftChanged(true); }}><Plus size={17} />新增聚合字段</button></section>}
        </>}
        {op?.description && <p className="p2-purpose-copy">{op.description}</p>}
    </div>
    <footer>{selectedId && <button className="p2-reference-selected" onClick={copyNodeReference} title="也可聚焦画布后按 Ctrl/Cmd+C"><Copy size={14} />复制节点引用</button>}<span>{draft?.readOnly ? "引用版本 · 只读" : draftChanged ? "配置未保存" : "配置已保存"}</span>{!draft?.readOnly && <Button onClick={saveConfig}>保存配置</Button>}</footer>
    </aside>;
  };

  const toggleDelivery = (end: PhaseNode, value: string, checked: boolean) => {
    if (draftChanged) { setNotice("请先保存右侧配置，再调整交付字段"); return; }
    const values = deliverySelection(end, nodes, edges).filter((item) => item !== value); if (checked) values.push(value);
    capture(); const nextNodes = nodes.map((node) => node.id === end.id ? { ...node, data: { ...node.data, config: { ...node.data.config, "交付字段": values } } } : node);
    setNodes(nextNodes); if (selectedId === end.id) setDraft(clone(nextNodes.find((node) => node.id === end.id)!.data)); changed();
  };

  // Inactive workspaces keep mounted panels so conversations and unsent input survive a return.
  const diagnosisWorkspaces = { ...archivedDiagnoses, [workspace.id]: { contexts: diagnoses, references: diagnosisReferences, revision, nodeIds: nodes.map((node) => node.id) } };
  const viewTrial = (id: string) => {
    const record = trialEntries.find((item) => item.id === id);
    if (!record) return;
    setViewedRunId(id);
    setRunNodeId(trialResultNodes(record.nodes.map((node) => ({ ...node.data, id: node.id })), Object.keys(record.records))[0]?.id ?? "");
    setDock("run"); setExpandedDock(true); setLibrary(false);
  };
  const editTrial = (id: string, change: { note?: string; kept?: boolean }) => {
    if (!trialEntries.some((item) => item.id === id && item.phase !== "running")) return;
    setRun((current) => current ? updateTrialMetadata([current], id, change)[0] : null);
    setRunHistory((current) => updateTrialMetadata(current, id, change));
    setRetentionNow(Date.now());
  };
  const removeTrial = (id: string) => {
    const item = trialEntries.find((entry) => entry.id === id);
    if (!item || item.kept || item.phase === "running") return;
    setRun((current) => current ? deleteTrial([current], id)[0] ?? null : null);
    setRunHistory((current) => deleteTrial(current, id));
    if (viewedRunId === id) setViewedRunId(null);
    setNotice("已删除本轮记录，可以继续试跑");
  };
  const canvasBottom = dock === "none" ? "0px" : expandedDock ? dockMaximized ? "calc(100% - 100px)" : `min(${dockHeight + 28}px, calc(100% - 150px))` : "76px";
  return <div className={lean ? "p2-app p2-trial-profile" : "p2-app"} data-history-tick={historyTick}>
    <header className="p2-platform-header"><strong>{lean ? <button onClick={() => window.parent.postMessage({ type: "hawk:back" }, window.location.origin)} style={{ display: "flex", gap: 10, alignItems: "center" }}><ArrowLeft size={17} />返回</button> : "AI 数据服务平台"}</strong><div><span>当前项目</span><User size={17} /><span>demo-user</span></div></header>
    <nav className="p2-platform-rail" aria-label="平台导航"><User size={19} /><span className="active"><Workflow size={19} /></span><Database size={19} /><Settings2 size={19} /></nav>
    <header className="p2-workflow-header"><div><div><h1>Pipeline 编排 <span>{workspace.title}</span></h1><p>草稿 · {saved ? "已保存" : "未保存"} <span>当前内容版本 {revision}</span></p></div></div><div className="p2-header-actions"><Button variant="outline" disabled={groupTrialRunning} onClick={() => lean ? setVersionsOpen(true) : setNotice("版本管理暂不可用")}><History size={16} />版本管理</Button><Button variant="outline" disabled={groupTrialRunning} onClick={() => validateDraft()}><FileCheck2 size={16} />校验{issues.length > 0 && <span className="p2-count">{issues.length}</span>}</Button><Button variant="outline" onClick={launchSetup}><Play size={16} />试跑</Button><Button variant="outline" disabled={groupTrialRunning} onClick={saveLocalDraft}><Save size={16} />保存</Button><Button disabled={groupTrialRunning} onClick={() => { if (lean) { openLocalPublish(); return; } if (draftChanged || issues.length) { setNotice("请先保存配置并处理校验提示"); setDock("validation"); setLibrary(false); setExpandedDock(true); return; } setPublishOpen(true); }}><CheckCircle2 size={16} />发布</Button></div></header>
    {(workspace.origin || (recentDraftId && recentDraftId !== workspace.id)) && <div className="p2-draft-origin"><span>{workspace.origin ? <>独立修改版 · 来源 <strong>{workspace.origin.name}</strong> · {workspace.origin.flowId} · {workspace.origin.version}</> : "原草稿已恢复，刚才的修改版仍保留在当前页面。"}</span>{workspace.returnId ? <button onClick={() => restoreWorkspace(workspace.returnId!)}>返回上一草稿（保留修改版）</button> : recentDraftId && <button onClick={() => restoreWorkspace(recentDraftId)}>继续编辑修改版</button>}</div>}
    <main className={`p2-workspace ${workspace.origin || (recentDraftId && recentDraftId !== workspace.id) ? "has-origin" : ""} ${(selectedId || inspectedBoundary) && !threeColumns ? "has-inspector" : ""}`}>
      <div className="p2-central">
        <div className="p2-canvas" inert={groupTrialRunning} style={{ bottom: canvasBottom }} ref={stage} tabIndex={0} aria-label="工作流画布" onCopy={copyCanvasReference} onKeyDown={event => { if ((event.key === 'Delete' || event.key === 'Backspace') && !event.nativeEvent.isComposing && !(event.target as Element).closest('input,textarea,select,[contenteditable=true],[role=textbox]') && canDeleteSelection) { event.preventDefault(); event.stopPropagation(); removeSelected(); } }} onPointerDown={(event) => { if (!(event.target as Element).closest("input,textarea,select,button,[contenteditable=true]")) event.currentTarget.focus({ preventScroll: true }); }}>
          <ReactFlow onDrop={dropCapability} onDragOver={(event) => { if (event.dataTransfer.types.includes(CAPABILITY_DRAG_MIME)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }} nodes={keyedNodes} edges={keyedEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onNodeDragStart={capture} onNodeDragStop={() => { changed(); }} onConnect={onConnect} onNodeClick={(_, n) => requestChoose(n.id)} onPaneClick={() => { if (library && addContext) closeLibrary(); requestChoose(null); }} onEdgeClick={(_, edge) => openEdge(edge.id)} fitView fitViewOptions={{ padding: 0.12, maxZoom: 1 }} minZoom={0.3} maxZoom={1.5} panOnDrag={canvasMode === "pan"} selectionOnDrag={canvasMode === "select"} deleteKeyCode={null} proOptions={{ hideAttribution: true }}>
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#dce0e6" />
            <Controls showInteractive={false} position="bottom-left" />
            <MiniMap position="bottom-right" style={{ width: 120, height: 76 }} pannable zoomable nodeColor="#dbe8f8" />
          </ReactFlow>
          <FloatingDock items={[
            { title: "添加节点", icon: <Plus size={17} />, onClick: () => library ? closeLibrary() : openLibrary(), active: library, className: "p2-toolbar-add" },
            { title: "撤销", icon: <Undo2 size={17} />, onClick: undo, disabled: !historyCounts.undo, separator: true },
            { title: "重做", icon: <Redo2 size={17} />, onClick: redo, disabled: !historyCounts.redo },
            { title: "拖动画布", icon: <Hand size={17} />, onClick: () => setCanvasMode("pan"), active: canvasMode === "pan", separator: true },
            { title: "框选节点", icon: <MousePointer2 size={17} />, onClick: () => setCanvasMode("select"), active: canvasMode === "select" },
            { title: "创建节点副本", icon: <Copy size={17} />, onClick: duplicate, disabled: !selected || selected.data.readOnly || selected.data.operatorId === "control.start", separator: true },
            { title: selectedEdges.length ? "删除选中连线" : "删除选中节点", icon: <Trash2 size={17} />, onClick: removeSelected, disabled: !canDeleteSelection },
            { title: "显示完整流程", icon: <Focus size={17} />, onClick: () => fitView({ padding: 0.3, duration: 200 }) },
            { title: "查看诊断记录", label: "诊断记录", icon: <History size={17} />, separator: true, className: "p2-toolbar-diagnoser", active: diagnosisOpen, disabled: !diagnosis, onClick: () => {
              if (diagnosis) { setDiagnoserEnabled(true); setDiagnosisOpen(true); }
            } },
          ]} />
          {lean ? library && <BasicLibrary key={addContext?.source ?? addContext?.edge ?? "all"} initialQuery={libraryQuery}
            title={addTitle} candidates={activeCandidates.filter(candidate => !(addBranch && candidate.id === routeRelayId || addEdge && candidate.id === "control.result"))}
            onAdd={addCandidate} onClose={closeLibrary}
            context={addSource && <div className="p2-add-context">
              <strong>{addSource.data.label} → {addBranch ? "新分支" : "新节点"}</strong>
              <div>{addBranch ? "选择去向后设置分流条件。取消将保留原线路。" : "从下方选择节点，或拖入画布自动连线。"}</div>
              {insertInstead && addBranch && addSource.data.operatorId !== routeRelayId && <button onClick={() => openLibrary({ edge: insertInstead.id })}>改为在原线路中插入节点</button>}
              {!!nodeChoices.length && <select value="" aria-label="选择画布上的节点" onChange={event => {
                const target = nodeChoices.find(node => node.id === event.target.value);
                if (!target) return;
                if (addBranch) planBranch(addSource, target);
                else { onConnect({ source: addSource.id, target: target.id, sourceHandle: null, targetHandle: null }); closeLibrary(); }
              }}><option value="">选择画布上的节点</option>{nodeChoices.map(node => <option key={node.id} value={node.id}>{node.data.label}</option>)}</select>}
            </div>} /> : <CapabilityDiscovery open={library} mode={libraryMode} candidates={activeCandidates} flows={activeFlows} sourceOperatorId={libraryMode === "operator" ? nodes.find((node) => node.id === (edges.find((edge) => edge.id === addContext?.edge)?.source ?? addContext?.source))?.data.operatorId : undefined} contextLabel={addContext?.edge ? "插入到当前连线" : addContext?.source ? `添加到 ${nodes.find((node) => node.id === addContext.source)?.data.label} 后` : undefined} onClose={() => setLibrary(false)} onMode={setLibraryMode} onAdd={addCandidate} onFork={forkFlow} />}
          {threeColumns && draft && <div className="p2-three-columns"><header><strong>输入 · 配置 · 输出对照</strong><button onClick={() => setThreeColumns(false)}><ArrowLeft size={15} />返回画布</button></header><div><section><h3>输入定义</h3><p>本次试跑数据统一在底部结果区查看。</p>{inputFields(draft).map((f) => <div className="p2-config-block" key={f.key}><label>{f.key}</label><small>{f.type} · {f.semanticType}</small><code>来源：{draft.mappings[f.key]?.sourceField ?? "未绑定"}</code></div>)}</section>{renderInspector(true)}<section><h3>输出定义</h3><p>以下为字段定义；实际产出见底部试跑结果。</p>{outputFields(draft).map((f) => <div className="p2-config-block" key={f.key}><label>{f.key}</label><small>{f.type}</small></div>)}</section></div></div>}
        </div>
        {dock !== "none" && <TrialDock height={dockHeight} setHeight={setDockHeight} maximized={dockMaximized} setMaximized={setDockMaximized} className={`${dock === "validation" ? "validation" : ""} ${library ? "with-library" : ""} ${(selectedId || inspectedBoundary) && !threeColumns ? "with-inspector" : ""}`} expanded={expandedDock} onExpanded={(expanded) => { if (expanded) setLibrary(false); setExpandedDock(expanded); }}
          title={dock === "validation" ? `校验 · ${issues.length ? `${issues.length} 项待检查` : "通过"}` : dock === "setup" ? "试跑 · 样本准备" : dock === "history" ? "历史试跑" : viewedRun?.phase === "running" ? "试跑中" : viewedRun?.phase === "passed" ? "试跑完成" : "试跑未完成"}
          meta={dock === "validation" ? "检查配置，不执行数据" : dock === "setup" ? "每轮一条资源" : dock === "history" ? `${trialEntries.length} 轮记录` : viewedRun ? `第 ${viewedRun.sequence ?? viewedRun.id.split("-").at(-1)} 次 · ${viewedRun.startedAt} · 快照 ${viewedRun.revision}` : ""}
          actions={<>{dock === "run" && viewedRun?.phase === "running" && <Button variant="outline" size="sm" onClick={stopRun}>停止试跑</Button>}{dock === "run" && viewedRun?.phase !== "running" && <><button onClick={() => { const index = viewedRun?.groupNodeIds ? segments?.findIndex(segment => JSON.stringify(segment.nodeIds.filter(id => nodes.some(node => node.id === id && !isSplitOperator(node))).sort()) === JSON.stringify([...viewedRun.groupNodeIds!].sort())) : viewedRun?.groupIndex; if (index !== undefined && index >= 0 && segments?.[index]) { setTrialScope({ index, revision }); setTrialSample(clone(viewedRun!.sample)); setDock('setup'); setExpandedDock(true); } else launchSetup(); }}>{viewedRun?.groupIndex !== undefined ? '整组重新试跑' : '再次试跑'}</button></>}{!expandedDock && <button onClick={() => { setDock("history"); setExpandedDock(true); setLibrary(false); }}>历史试跑 · {trialEntries.length}</button>}</>}>
          {dock !== "validation" && <nav className="p2-trial-tabs" aria-label="试跑视图"><button aria-current={dock === "setup" ? "page" : undefined} onClick={launchSetup}>样本准备</button><button aria-current={dock === "run" ? "page" : undefined} disabled={!viewedRun} onClick={() => { setDock("run"); setExpandedDock(true); }}>试跑结果</button><button aria-current={dock === "history" ? "page" : undefined} onClick={() => setDock("history")}>历史试跑 · {trialEntries.length}</button></nav>}

          <div className={`p2-dock-content${dock === "history" ? " p2-history-content" : ""}`}>{dock === "validation" ? <ValidationReview lean={lean} nodes={nodes} edges={edges} issues={issues} onFocus={focusNode} onRun={launchSetup} onToggle={toggleDelivery} /> : dock === "history" ? <TrialRunHistory runs={trialEntries} selectedId={viewedRun?.id} onSelect={viewTrial} onEdit={editTrial} onDelete={removeTrial} storageError={storageError} /> : dock === "setup" ? <>
            {trialIssues.length > 0 && <div className="p2-trial-blockers" role="status"><strong>配置尚未通过校验，暂不能开始试跑</strong>{trialIssues.map((issue, index) => <div className="p2-diagnosis-entry-row" key={`${issue.nodeId}-${index}`}><button onClick={() => issue.edgeId && (!issue.field || issue.primaryKey) ? openEdge(issue.edgeId) : focusNode(issue.nodeId, issue.field)}><AlertCircle size={14} /><span>{nodes.find((node) => node.id === issue.nodeId)?.data.label} · {issue.message}</span><ChevronRight size={13} /></button></div>)}<Button variant="outline" size="sm" onClick={() => validateDraft(true)}>重新校验</Button></div>}
            {trialScope && segments && <div className="p2-callout" role="status"><strong>仅测试第 {trialScope.index + 1} 组</strong><p>已排除拆分算子和其他组，不验证完整链路。请为本组单独准备输入；当前草稿不变。{trialScope.revision !== revision && '草稿已修改，请重新选择试跑范围。'}</p><button onClick={() => setTrialDecisionOpen(true)}>重新选择测试范围</button></div>}
            <TrialCidInput resources={trialEntries.flatMap(item => { const resource = trialResource(item); return resource ? [resource] : []; })} onChange={sample => { setTrialSample(sample); setSampleInput(sample.id); }} onNotice={setNotice} />
            {trialScope && segments && <TrialManualInput fields={[...new Set(boundaries.filter(boundary => boundary.groupIndex === trialScope.index).flatMap(boundary => handoffSampleFields({ nodes, edges }, boundary)))]} onChange={setTrialSample} onNotice={setNotice} />}
            {trialSample && sampleInputIssues.map((issue) => <div className="p2-diagnosis-entry-row p2-sample-diagnosis" key={issue.field}><span>{issue.message}</span></div>)}
            <TrialSamplePreparation grouped={Boolean(trialScope && segments)} sample={trialSample} revision={revision} blocked={Boolean(trialIssues.length || sampleInputIssues.length) || historyReady !== workspace.id} limitReached={!trialCapacity(trialEntries)} onChange={(sample) => { setTrialSample(sample); setSampleInput(sample ? String(sample.values.vid) : ""); }} onRun={startRun} onView={setSamplePreview} onNotice={setNotice} onLocalUrl={(url) => sampleUrls.current.push(url)} />
          </> : viewedRun ? <><TrialResourceActions resource={viewedRun ? trialResource(viewedRun) : undefined} onNotice={setNotice} />{viewedRun.handoff && <details className="p2-handoff-snapshot"><summary>查看本轮输入接续（只读）</summary><p>主键：{viewedRun.handoff.primaryKey.field} = {String(viewedRun.handoff.primaryKey.value)}</p><p>完整画布：{viewedRun.canvasSnapshot?.nodes.length ?? viewedRun.nodes.length} 个节点 · 本轮仅执行所选组</p><pre>{JSON.stringify(viewedRun.handoff, null, 2)}</pre></details>}<TrialRunDetails nodes={viewedRun.nodes.map((node) => ({ ...node.data, id: node.id }))} records={viewedRun.records} sample={viewedRun.sample} phase={viewedRun.phase} revision={viewedRun.revision} stale={stale} selectedNodeId={runNodeId} onSelect={setRunNodeId} onFocus={focusNode} onView={setSamplePreview} onNotice={setNotice} onDiagnose={(id, error) => openDiagnosis("trial", {
              run: viewedRun, ...(error ? { issue: viewedRun.failures.find((issue) => issue.nodeId === id) ?? { nodeId: id, field: viewedRun.records[id]?.issueField, message: error } } : { nodeId: id }),
            })} /></> : null}</div>
        </TrialDock>}

      </div>
      {selectedId && draft && !threeColumns && renderInspector()}
      {inspectedBoundary && handoffDraft && <TrialHandoffInspector running={groupTrialRunning} graph={{ nodes, edges }} boundary={inspectedBoundary} config={handoffDraft} dirty={draftChanged} onChange={config => { setHandoffDraft(config); setDraftChanged(true); }} onSave={saveConfig} onClear={clearHandoff} onFindRowkey={() => {
        const existing = nodes.find(node => node.data.operatorId === 'control.rowkey' && inspectedBoundary.nodeIds.includes(node.id) && (node.id === inspectedBoundary.targetNodeId || upstreamOf(node.id, nodes, edges).some(source => source.id === inspectedBoundary.targetNodeId)));
        if (existing) focusNode(existing.id, 'tos_path');
        else { choose(null); openLibrary({ edge: inspectedBoundary.edgeId }); setLibraryQuery('rowkey'); }
      }} onClose={() => requestChoose(null)} />}
    </main>
    {samplePreview && <Modal title="查看试跑资源" onClose={() => setSamplePreview(null)}><TrialSamplePreview sample={samplePreview} /></Modal>}
    {lean && versionsOpen && <Modal title="发布版本" onClose={() => setVersionsOpen(false)}><LocalVersions draftId={entry.id} /></Modal>}
    {Object.entries(diagnosisWorkspaces).flatMap(([owner, entry]) => Object.values(entry.contexts).map((context) => <DiagnosisPanel key={`${owner}:${context.id}`} context={context} records={Object.values(entry.contexts)} visible={owner === workspace.id && diagnoserEnabled && diagnosisOpen && diagnosis?.id === context.id} draftRevision={entry.revision} references={entry.references[context.id] ?? []} liveNodeIds={entry.nodeIds}
      onAddReferences={(references) => setDiagnosisReferences((previous) => ({ ...previous, [context.id]: mergeNodeReferences(previous[context.id] ?? [], references) }))}
      onSelectRecord={(id) => { setDiagnosis(diagnoses[id]); setDiagnosisOpen(true); }}
      onRemoveReference={(key) => setDiagnosisReferences((previous) => ({ ...previous, [context.id]: (previous[context.id] ?? []).filter((item) => nodeReferenceKey(item) !== key) }))}
      onMinimize={() => setDiagnosisOpen(false)} onViewErrors={(nodeId) => {
        if (context.source === "trial") {
          if (trialEntries.some((item) => item.id === (context.trialId ?? context.id))) { viewTrial(context.trialId ?? context.id); if (nodeId) setRunNodeId(nodeId); }
          else setNotice("此轮试跑已不在当前草稿中，请查看本次诊断保留的依据");
          return;
        }
        if (context.source === "sample") { setDock("setup"); setExpandedDock(true); return; }
        if (revision !== context.revision) { setNotice("当前记录已成为历史快照，请在本次诊断的问题点与证据中查看当时的报错"); return; }
        setDock("validation"); setExpandedDock(true); setLibrary(false);
      }}
      onFocus={(id, field, direction) => { const node = nodes.find((item) => item.id === id); if (!node) { setNotice("该节点已从当前草稿移除，请对照诊断快照排查"); return; }  if (field && direction === "outputs") { focusNode(id, `outputs-${field}-row`); return; } focusNode(id, node.data.purpose === "understanding" && outputShape(node.data).some((item) => item.key === field || field?.endsWith(`.${item.key}`)) ? "AI输出结构" : field); }}
      onApply={applyRepair} onRetry={retryRepairTrial} onUndo={undoRepair} onNotice={setNotice} trialRuns={trialEntries} onViewTrial={(id, nodeId) => { if (!trialEntries.some((item) => item.id === id)) { setNotice("原试跑记录不可用，可在这里查看保留的依据"); return; } viewTrial(id); if (nodeId) setRunNodeId(nodeId); }} onViewSample={setSamplePreview} />))}
    <footer className="p2-status-footer"><span>当前项目 · {new URLSearchParams(window.location.search).get('project') || '用户工作流草稿'}</span><span>{lean ? "本地交互原型 · 试跑采用演示执行数据 · 不提交生产任务" : "复制节点引用：选中节点后 Ctrl/Cmd+C　缩放：滚轮"}</span></footer>
    {trialDecisionOpen && <Modal title="拆分工作流如何试跑" onClose={() => setTrialDecisionOpen(false)}><TrialScopeSelection groups={(segments ?? []).map(segment => ({ labels: segment.labels, available: segment.nodeIds.some(id => nodes.some(node => node.id === id && !isSplitOperator(node))) }))} onSelect={selectTrialGroup} onClose={() => setTrialDecisionOpen(false)} onExecutor={() => { setTrialDecisionOpen(false); openLocalPublish('trial'); }} /></Modal>}
    {trialLimitOpen && <Modal title="试跑记录已满" onClose={() => setTrialLimitOpen(false)}><p>当前草稿已达到 {TRIAL_LIMIT} 条试跑记录上限。请前往历史试跑，删除不再需要的记录后再开始。</p><p>已保留的记录需先取消保留，才能删除。当前样本和配置会保留。</p><div className="p2-history-dialog-actions"><Button variant="outline" onClick={() => setTrialLimitOpen(false)}>暂不清理</Button><Button onClick={() => { setTrialLimitOpen(false); setDock('history'); setExpandedDock(true); setLibrary(false); }}>前往历史试跑</Button></div></Modal>}
    {notice && <div className="p2-toast" role="status"><Info size={16} />{notice}</div>}
    {pendingSelection && <Modal title="当前配置尚未保存" onClose={() => setPendingSelection(null)}><p>切换前，保留或放弃本次节点或连线配置。</p><footer><Button variant="outline" onClick={() => setPendingSelection(null)}>继续编辑</Button><Button variant="outline" onClick={() => switchSelection(pendingSelection)}>放弃修改</Button><Button disabled={Boolean(draftFieldError)} onClick={() => { const next = saveConfig(); if (next) switchSelection(pendingSelection, next); }}>保存并切换</Button></footer></Modal>}
    {mappingOpen && <Modal title="连线与字段来源" onClose={() => setMappingOpen(false)}><p>连线表达处理顺序。输入绑定在目标节点抽屉中配置，可搜索全部可达上游字段。</p><p>字段类型或结构不兼容时，需显式使用字段映射／转换；接线不会自动猜测对应关系。</p><footer><Button variant="outline" onClick={() => { const edge = edges.find((e) => e.id === inspectedEdge); if (edge && !nodes.find((n) => n.id === edge.target)?.data.readOnly) { setMappingOpen(false); focusNode(edge.target); } }}>配置目标节点</Button><Button variant="outline" disabled={Boolean(nodes.find((n) => n.id === edges.find((e) => e.id === inspectedEdge)?.target)?.data.readOnly)} onClick={() => { capture(); setEdges((es) => es.filter((e) => e.id !== inspectedEdge)); changed(); setMappingOpen(false); setNotice("连线已删除，可撤销；请检查输入绑定"); }}>删除连线</Button><Button onClick={() => setMappingOpen(false)}>返回画布</Button></footer></Modal>}
    {schemaImport && <Modal title="导入已有 JSON Schema" onClose={() => setSchemaImport(false)}><p>粘贴项目经理已有的 Schema，先预览再替换当前输出列。嵌套字段会展开为平级列，文本列表会改为逗号分隔的文本；业务提示词由你核对。</p><Textarea aria-label="已有 JSON Schema" rows={7} placeholder={'{"type":"object","properties":{...}}'} value={schemaText} onChange={(event) => { setSchemaText(event.target.value); setImportPreview(null); setSchemaError(""); }} />{schemaError && <p className="p2-error" role="alert">{schemaError}</p>}{importPreview && <div className="p2-import-preview"><strong>将生成 {importPreview.fields.length} 个平级输出列</strong>{importPreview.changes.map((change) => <p key={change}>{change}</p>)}<div className="p2-check-fields">{importPreview.fields.map((field) => <span key={field.key}>{field.key}</span>)}</div><small>导入会替换现有列；删除或改名的已有下游引用将提示失效。</small></div>}<footer><Button variant="outline" onClick={() => setSchemaImport(false)}>取消</Button><Button variant="outline" onClick={() => { try { setImportPreview(importOutputSchema(schemaText)); setSchemaError(""); } catch (error) { setSchemaError(error instanceof Error ? error.message : "Schema 无法解析"); } }}>预览输出列</Button><Button disabled={!importPreview} onClick={() => { if (importPreview) { config("AI输出结构", JSON.stringify(importPreview.fields)); setSchemaImport(false); setNotice("输出列已导入，请核对提示词并保存配置"); } }}>应用输出列</Button></footer></Modal>}
    {pendingBranch && <Modal title="配置分支中继" onClose={cancelBranch}>
      <RouteRelayInspector nodeId={pendingBranch.relay.id + "-new"} sources={relaySources(pendingBranch.relay.id, pendingBranch.nodes, pendingBranch.edges)}
        targets={relayTargetsFor(pendingBranch.relay.id, pendingBranch.nodes, pendingBranch.edges)}
        creating dirty data={pendingBranch.relay.data} onClose={cancelBranch} onSave={confirmBranch}
        onChange={data => setPendingBranch({ ...pendingBranch, relay: { ...pendingBranch.relay, data } })} />
    </Modal>}
    {publishOpen && lean && ((branchPlan ?? segments) && window.parent !== window ? <LocalPublish draftId={entry.id} title={workspace.title} segments={branchPlan ?? segments} branchPlan={branchPlan} purpose={publishPurpose} onClose={() => setPublishOpen(false)} onPublished={(id) => { setPublishOpen(false); window.parent.postMessage({ type: "hawk:published", executorId: id }, window.location.origin); }} /> : <Modal title={branchPlan || segments ? "发布需拆分为执行器" : "发布工作流"} onClose={() => setPublishOpen(false)}><LocalPublish draftId={entry.id} title={workspace.title} segments={branchPlan ?? segments} branchPlan={branchPlan} purpose={publishPurpose} onLocateBoundary={() => { setPublishOpen(false); if (boundary) focusNode(boundary.id); }} onClose={() => setPublishOpen(false)} onPublished={(id) => { setPublishOpen(false); window.parent.postMessage({ type: "hawk:published", executorId: id }, window.location.origin); }} /></Modal>)}
    {publishOpen && !lean && <Modal title="发布固定版本" onClose={() => setPublishOpen(false)}><p>发布将固定当前草稿内容，后续修改继续保留为草稿。</p><div className="p2-callout">当前草稿 {revision} · 基础检查通过</div><footer><Button variant="outline" onClick={() => setPublishOpen(false)}>返回编排</Button><Button onClick={() => { setPublishOpen(false); setNotice("发布服务尚未连接，当前草稿已保留"); }}>确认发布</Button></footer></Modal>}
  </div>;
}

export function Phase2Prototype({ lean = false }: { lean?: boolean }) { return <ReactFlowProvider><PrototypeInner lean={lean} /></ReactFlowProvider>; }