import { routeRelayId, routeRelayInput, type OperatorField } from "@/app/lib/workflow";
import { relayPorts, ruleIssue } from "@/app/lib/relay-ports";
import { allocationMode, exceedsRelayLayers, relayLayerIssue, type RelayRule } from "@/app/lib/route-rules";
import { configuredFields } from "./field-rows";
import { extractSegment, isSplitOperator, orderedGraphNodes, workflowFieldContract, type LocalGraph } from "./local-publish-model";

export type PublicationPart = {
  nodeIds: string[];
  labels: string[];
  parentIndex?: number;
  relay?: RelayRule;
};

type Slot = PublicationPart & {
  inputs: Map<string, OperatorField>;
  outputs: Map<string, OperatorField>;
  mappings: Map<string, string>;
};
type WorkflowNode = LocalGraph["nodes"][number];
type ReadOutputs = (node: WorkflowNode) => OperatorField[];

function slot(parentIndex?: number, relay?: RelayRule): Slot {
  return { parentIndex, relay, nodeIds: [], labels: [], inputs: new Map(), outputs: new Map(), mappings: new Map() };
}

// A relay is a boundary on the link, not another processing batch. Assign siblings
// by outlet (never by layout/depth), preserving the declared order of the rules.
export function relayPublication(graph: LocalGraph, outputsOf: ReadOutputs) {
  const ordered = orderedGraphNodes(graph).filter(node => !node.data.readOnly);
  if (exceedsRelayLayers(graph.edges, new Set(ordered.filter(node => node.data.operatorId === routeRelayId).map(node => node.id)))) {
    throw new Error(relayLayerIssue);
  }
  const parts = [slot()];
  const owners = new Map<string, number>();
  const destinations = new Map<string, number>();
  const nodes = new Map(ordered.map(node => [node.id, node]));
  const partBoundaries = new Set<number>();
  const start = ordered.find(node => node.data.operatorId === "control.start");
  if (!start) throw new Error("请先添加开始节点");

  for (const node of ordered) {
    const incoming = graph.edges.filter(edge => edge.target === node.id);
    const groups = new Set(incoming.map(edge => destinations.get(edge.id) ?? owners.get(edge.source)));
    if (node.data.kind === "result") {
      for (const group of groups) {
        if (group !== undefined && !parts[group].labels.length) parts[group].labels.push(node.data.label);
      }
      continue;
    }
    if (groups.size > 1) throw new Error("分流后不能直接合并到「" + node.data.label + "」，请为各分支分别配置后续节点");
    const index = groups.values().next().value ?? 0;
    owners.set(node.id, index);
    const part = parts[index];
    const outgoing = graph.edges.filter(edge => edge.source === node.id);
    if (node.data.operatorId === routeRelayId) {
      if (partBoundaries.has(index)) throw new Error("同一工作流只能设置一个分流点，请检查并列的中继节点");
      partBoundaries.add(index);
      const ports = relayPorts(node.data);
      const allocation = allocationMode(ports[0].mode);
      const source = node.data.mappings[routeRelayInput];
      const producer = nodes.get((allocation ? incoming[0]?.source : source?.sourceNodeId) ?? "");
      const field = !allocation && producer ? outputsOf(producer).find(item => item.key === source?.sourceField) : undefined;
      if (!producer || (!allocation && (!field || source?.sourceType !== "upstream"))) throw new Error("分支中继的读取字段已失效，请重新配置");
      const issue = ruleIssue(ports, field?.type);
      if (issue) throw new Error(issue);
      if (incoming.length !== 1 || outgoing.length !== ports.length) throw new Error("请为分支中继连接一个上游，并连接所有分支出口");
      if (!part.labels.length) part.labels.push(index === 0 ? "输入分流" : "继续分流");
      for (const port of ports) {
        const edge = outgoing.find(item => item.sourceHandle === port.id);
        if (!edge) throw new Error("请连接出口 " + port.value);
        destinations.set(edge.id, parts.length);
        parts.push(slot(index, {
          id: node.id, sourceNodeId: producer.id, sourceLabel: producer.data.label,
          field: field?.key ?? "", mode: port.mode, value: port.value.trim(),
        }));
      }
    } else if (node !== start) {
      part.nodeIds.push(node.id);
      part.labels.push(node.data.label);
      if (isSplitOperator(node) && outgoing.some(edge => {
        const target = nodes.get(edge.target);
        return target && target.data.operatorId !== routeRelayId && target.data.kind !== "result";
      })) {
        if (partBoundaries.has(index)) throw new Error("请把多个拆分算子接到不同的分支内");
        partBoundaries.add(index);
        outgoing.forEach(edge => destinations.set(edge.id, parts.length));
        parts.push(slot(index));
      }
    }
  }

  function receive(child: Slot, input: OperatorField, name: string) {
    if (child.mappings.has(input.key) && child.mappings.get(input.key) !== name) {
      throw new Error("不同的上游字段映射到了同一个输入「" + input.key + "」，请先区分字段名称");
    }
    child.inputs.set(input.key, input);
    child.mappings.set(input.key, name);
  }
  // Preserve explicitly chosen producers and propagate required fields through
  // intermediate batches, including fields originally supplied by the entry.
  function expose(index: number, producer: WorkflowNode, field: OperatorField) {
    const part = parts[index];
    part.outputs.set(field.key, field);
    if (index === owners.get(producer.id)) {
      if (producer === start) part.inputs.set(field.key, field);
      return;
    }
    if (part.parentIndex === undefined) throw new Error("字段 " + field.key + " 不在本分支的上游");
    receive(part, field, field.key);
    expose(part.parentIndex, producer, field);
  }
  for (const node of ordered) {
    const index = owners.get(node.id);
    if (index === undefined) continue;
    const part = parts[index];
    for (const [key, source] of Object.entries(node.data.mappings)) {
      if (node.data.operatorId === routeRelayId && allocationMode(relayPorts(node.data)[0].mode)) continue;
      if (source.sourceType !== "upstream") continue;
      const producer = nodes.get(source.sourceNodeId ?? "");
      const field = producer && outputsOf(producer).find(item => item.key === source.sourceField);
      if (!producer || !field) throw new Error("「" + node.data.label + "」的输入来源已失效，请检查字段映射");
      if (node.data.operatorId === routeRelayId) {
        expose(index, producer, field);
      } else if (owners.get(producer.id) !== index && part.parentIndex !== undefined) {
        const input = configuredFields(node.data, "inputs").find(item => item.key === key);
        if (!input) throw new Error("「" + node.data.label + "」的输入「" + key + "」不存在");
        if (input.type !== field.type && !["Any", "Unknown"].includes(input.type)) throw new Error("请先将「" + key + "」转换为 " + input.type + " 类型");
        receive(part, { ...input, type: field.type }, field.key);
        expose(part.parentIndex, producer, field);
      }
    }
  }
  return parts.map(part => {
    const { parentIndex, relay, nodeIds, labels } = part;
    // End-only destinations represent distinct delivery batches. Retain their
    // incoming value instead of inventing a processing operator.
    if (!nodeIds.length && relay) {
      const upstream = parts[parentIndex!];
      const producer = nodes.get(relay.sourceNodeId);
      const fields = relay.field ? [upstream.outputs.get(relay.field)!] : producer ? outputsOf(producer) : [];
      for (const field of fields) {
        if (producer) expose(parentIndex!, producer, field);
        receive(part, field, field.key);
        part.outputs.set(field.key, field);
      }
    }
    const subgraph: LocalGraph = nodeIds.length ? extractSegment(graph, nodeIds) : {
      revision: 1,
      nodes: [
        { ...start, id: "segment-start", data: { ...start.data, config: {} } },
        { id: "segment-end", type: "phase2", position: { x: 330, y: 180 }, data: {
          operatorId: "control.result", label: labels[0], kind: "result", mappings: {}, config: {}, validationCount: 0,
        } },
      ],
      edges: [{ id: "segment-pass", type: "phase2", source: "segment-start", target: "segment-end" }],
    };
    const entry = subgraph.nodes[0].data;
    const inputs = new Map((JSON.parse(String(entry.config["工作流输入字段"] ?? "[]")) as OperatorField[]).map(field => [field.key, field]));
    part.inputs.forEach((field, key) => inputs.set(key, field));
    entry.config["工作流输入字段"] = JSON.stringify([...inputs.values()]);
    entry.fieldRows = { outputs: [...inputs.values()].map(definition => ({ key: definition.key, definition })) };
    const contract = workflowFieldContract(subgraph);
    const outputs = new Map(contract.outputDefinitions.map(item => [item.name, item]));
    part.outputs.forEach(field => outputs.set(field.key, { name: field.key, type: field.type, required: field.required }));
    return {
      nodeIds, labels, parentIndex, relay, subgraph,
      contract: { inputs: contract.inputs, outputDefinitions: [...outputs.values()] },
      fieldMappings: Object.fromEntries(part.mappings),
    };
  });
}

export type RelayPublication = ReturnType<typeof relayPublication>;
