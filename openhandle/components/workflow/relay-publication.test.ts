import { describe, expect, it } from "vitest";
import { createNode, getOperator, routeRelayId, routeRelayInput, type OperatorField } from "@/app/lib/workflow";
import { matchesRoute } from "@/app/lib/route-rules";
import { newRelayPorts, relayPorts, ruleIssue } from "@/app/lib/relay-ports";
import { relayPublication } from "./relay-publication";
import { configuredFields } from "./field-rows";
import { type LocalGraph } from "./local-publish-model";

const field: OperatorField = { key: "file_name", type: "String", semanticType: "file.name", cardinality: "one" };
const node = (code: string, id: string) => createNode(getOperator(code)!, id, { x: 0, y: 0 });
const edge = (from: string, to: string, sourceHandle?: string) => ({ id: from + to, source: from, target: to, sourceHandle });
const outputs = (node: LocalGraph["nodes"][0]) => node.id === "start" ? [field] : configuredFields(node.data, "outputs");
function example() {
  const start = node("control.start", "start");
  const relay = node(routeRelayId, "relay");
  relay.data.mappings[routeRelayInput] = { sourceType: "upstream", sourceNodeId: "start", sourceField: "file_name" };
  relay.data.relayPorts = ["csv", "pdf", "txt"].map((value, index) => ({ id: String(index), mode: "suffix", value }));
  const ends = ["table", "document", "text"].map(id => node("control.result", id));
  ends.forEach(item => { item.data.label = item.id; });
  return { start, relay, ends, graph: {
    nodes: [relay, start, ...ends],
    edges: [edge("start", "relay"), ...ends.map((end, index) => edge("relay", end.id, String(index))).reverse()],
  } };
}

describe("branch routing", () => {
  it("reads historical numeric ports, including zero and empty samples", () => {
    const ports = relayPorts(node(routeRelayId, "old").data);
    expect(ports.map(port => port.id)).toEqual(["0", "1"]);
    expect(ports.find(port => matchesRoute(port, 0))?.id).toBe("0");
    expect(ports.find(port => matchesRoute(port, ""))).toBeUndefined();
    expect(ruleIssue(ports, "Int")).toBeUndefined();
  });
  it("requires explicit text predicates on new forks and suggests suffixes for file paths", () => {
    const ports = relayPorts(node(routeRelayId, "new").data);
    const source = { nodeId: "up", nodeName: "转存", field: "tos_path", type: "String" };
    const paths = newRelayPorts(ports, source);
    expect(paths.map(port => [port.mode, port.value])).toEqual([["suffix", ""], ["suffix", ""]]);
    expect(ruleIssue(paths, "String")).toContain("请填写");
    expect(newRelayPorts(ports, { ...source, field: "country" })[0]).toMatchObject({ mode: "equals", value: "" });
    expect(newRelayPorts(ports, { ...source, field: "code", type: "Int" })[0].value).toBe("0");
  });
  it("validates equivalent extensions and rejects suffixes on numeric fields", () => {
    const ports = relayPorts(example().relay.data);
    expect(matchesRoute(ports[1], "tos://folder/my.PDF?raw=1")).toBe(true);
    expect(matchesRoute(ports[1], "my.pdf.txt")).toBe(false);
    expect(ruleIssue([...ports, { id: "4", mode: "suffix", value: ".CSV" }])).toContain("重复");
    expect(ruleIssue(ports, "Int")).toContain("数字");
    expect(ruleIssue(ports.slice(0, 1))).toContain("2 至 5");
  });
  it("keeps rule order, snapshots field names and gives each destination its own batch", () => {
    const { graph, relay } = example();
    const before = JSON.stringify(graph);
    const plan = relayPublication(graph, outputs);
    expect(JSON.stringify(graph)).toBe(before);
    expect(plan.map(part => part.labels)).toEqual([["输入分流"], ["table"], ["document"], ["text"]]);
    expect(plan.map(part => part.parentIndex)).toEqual([undefined, 0, 0, 0]);
    expect(plan[0].contract.outputDefinitions[0].name).toBe("file_name");
    expect(plan[1].fieldMappings).toEqual({ file_name: "file_name" });
    expect(plan[1].relay).toMatchObject({ field: "file_name", value: "csv", mode: "suffix" });
    relay.data.relayPorts![0].value = "epub";
    expect(plan[1].relay?.value).toBe("csv");
    expect(relayPublication(graph, outputs)[1].labels).toEqual(["table"]);
  });
  it("splits processing nodes, rebases their actual input mappings and retains nested forks", () => {
    const { graph } = example();
    const task = node("control.rowkey", "task");
    task.data.mappings.tos_path = { sourceType: "upstream", sourceNodeId: "start", sourceField: "file_name" };
    const second = node(routeRelayId, "second");
    second.data.mappings[routeRelayInput] = { sourceType: "upstream", sourceNodeId: "task", sourceField: "tos_path" };
    graph.nodes.push(task, second, node("control.result", "other"));
    graph.edges = [...graph.edges.filter(link => link.target !== "table"), edge("relay", "task", "0"),
      edge("task", "second"), edge("second", "table", "0"), edge("second", "other", "1")];
    const plan = relayPublication(graph, outputs);
    expect(plan.map(part => part.parentIndex)).toEqual([undefined, 0, 0, 0, 1, 1]);
    expect(plan[1].fieldMappings).toEqual({ tos_path: "file_name" });
    expect(plan[1].contract.inputs[0].name).toBe("tos_path");
    expect(plan[1].subgraph.nodes[1].data.mappings.tos_path.sourceNodeId).toBe("segment-start");
    expect(plan[4].relay?.sourceNodeId).toBe("task");
  });
  it("rejects unconnected outlets and branch merges instead of serializing them", () => {
    const { graph } = example();
    const missing = { ...graph, edges: graph.edges.slice(0, -1) };
    expect(() => relayPublication(missing, outputs)).toThrow("所有分支");
    const merged = node("control.rowkey", "merged");
    graph.nodes.push(merged);
    graph.edges = graph.edges.map(link => ["table", "document"].includes(link.target) ? { ...link, target: merged.id } : link);
    expect(() => relayPublication(graph, outputs)).toThrow("合并");
  });
  it("publishes allocation rules without reading a field and passes records to independent terminal batches", () => {
    const { graph, relay } = example();
    delete relay.data.mappings[routeRelayInput];
    for (const mode of ["round-robin", "quota"] as const) {
      relay.data.relayPorts = [2, 1, 1].map((quota, index) => ({ id: String(index), mode, value: mode === "quota" ? String(quota) : "" }));
      const plan = relayPublication(graph, outputs);
      expect(plan.slice(1).map(part => part.relay?.mode)).toEqual([mode, mode, mode]);
      expect(plan[1].relay).toMatchObject({ field: "", sourceNodeId: "start" });
      expect(plan[1].fieldMappings).toEqual({ file_name: "file_name" });
    }
  });

});
