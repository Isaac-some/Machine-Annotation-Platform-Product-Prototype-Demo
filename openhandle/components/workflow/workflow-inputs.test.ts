import { describe, expect, it } from "vitest";
import { deriveWorkflowInputs, inferGraphInputs, singleTrialInput } from "./workflow-inputs";
import type { OperatorField } from "@/app/lib/workflow";

const vid: OperatorField = { key: "vid", type: "String", semanticType: "media_locator.vod_id", cardinality: "one", required: true };
describe("workflow input boundary", () => {
  it('walks a serial chain backwards and deduplicates the shared external field', () => {
    const path = { ...vid, key: 'tos_path' };
    const result = inferGraphInputs([
      { id: 'start', inputs: [], outputs: [], mappings: {} },
      { id: 'drawing', inputs: [path], outputs: [{ ...path, key: 'drawing_output' }], mappings: {} },
      { id: 'ai', inputs: [path], outputs: [], mappings: {} },
    ], [{ source: 'start', target: 'drawing' }, { source: 'drawing', target: 'ai' }], 'start', []);
    expect(result.fields.map(field => field.key)).toEqual(['tos_path']);
    expect(result.mappings).toEqual([{ nodeId: 'drawing', key: 'tos_path', sourceNodeId: 'start', sourceField: 'tos_path' }, { nodeId: 'ai', key: 'tos_path', sourceNodeId: 'start', sourceField: 'tos_path' }]);
  });
  it('prefers the nearest producer and stops requesting a replaced boundary field', () => {
    const path = { ...vid, key: 'tos_path' };
    const result = inferGraphInputs([
      { id: 'start', inputs: [], outputs: [vid, path], mappings: {} },
      { id: 'first', inputs: [vid], outputs: [path], mappings: { vid: { sourceType: 'upstream', sourceNodeId: 'start', sourceField: 'vid' } } },
      { id: 'near', inputs: [], outputs: [path], mappings: {} },
      { id: 'ai', inputs: [path], outputs: [], mappings: { tos_path: { sourceType: 'upstream', sourceNodeId: 'start', sourceField: 'tos_path' } } },
    ], [{ source: 'start', target: 'first' }, { source: 'first', target: 'near' }, { source: 'near', target: 'ai' }], 'start', [vid, path]);
    expect(result.fields.map(field => field.key)).toEqual(['vid']);
    expect(result.mappings).toContainEqual({ nodeId: 'ai', key: 'tos_path', sourceNodeId: 'near', sourceField: 'tos_path' });
  });
  it("keeps a manually chosen workflow input when an upstream producer has the same field", () => {
    const links = [{ source: "start", target: "producer" }, { source: "producer", target: "consumer" }];
    const upstream = [
      { id: "start", inputs: [], outputs: [vid], mappings: {} },
      { id: "producer", inputs: [], outputs: [vid], mappings: {} },
    ];
    const consumer = { id: "consumer", inputs: [vid], outputs: [] };
    const pending = inferGraphInputs([...upstream, { ...consumer, mappings: { vid: { sourceType: "parameter" } } }], links, "start", [vid]);
    expect(pending.mappings).toEqual([{ nodeId: "consumer", key: "vid", sourceNodeId: "start", sourceField: "vid" }]);
    const validated = inferGraphInputs([...upstream, {
      ...consumer, mappings: { vid: { sourceType: "upstream", sourceNodeId: "start", sourceField: "vid", explicitWorkflowInput: true } },
    }], links, "start", [vid]);
    expect(validated.fields).toEqual([vid]);
    expect(validated.mappings).toEqual([]);
  });
  it("derives only unsupplied inputs and deduplicates identical requirements", () => {
    const result = deriveWorkflowInputs([
      { nodeId: "transfer", field: vid, suppliedUpstream: false },
      { nodeId: "other", field: vid, suppliedUpstream: false },
      { nodeId: "ai", field: { ...vid, key: "tos_path" }, suppliedUpstream: true },
    ], [], "start");
    expect(result.fields.map((field) => field.key)).toEqual(["vid"]);
    expect(result.bindings).toHaveLength(2);
  });
  it("does not turn fixed, optional or system inputs into start fields", () => {
    expect(deriveWorkflowInputs([
      { nodeId: "a", field: vid, binding: { sourceType: "fixed", value: "123" }, suppliedUpstream: false },
      { nodeId: "b", field: { ...vid, required: false }, suppliedUpstream: false },
      { nodeId: "c", field: { ...vid, system: true }, suppliedUpstream: false },
    ], [], "start").fields).toEqual([]);
  });
  it("preserves valid start bindings without repairing broken explicit sources", () => {
    const result = deriveWorkflowInputs([
      { nodeId: "a", field: vid, binding: { sourceType: "upstream", sourceNodeId: "start", sourceField: "vid" }, suppliedUpstream: false },
      { nodeId: "b", field: vid, binding: { sourceType: "upstream", sourceNodeId: "removed", sourceField: "vid" }, suppliedUpstream: false },
    ], [vid], "start");
    expect(result.fields).toEqual([vid]); expect(result.bindings).toEqual([]);
  });
  it("refuses to conflate same-named fields with different contracts", () => {
    const result = deriveWorkflowInputs([
      { nodeId: "a", field: vid, suppliedUpstream: false },
      { nodeId: "b", field: { ...vid, type: "Int" }, suppliedUpstream: false },
    ], [], "start");
    expect(result.conflicts).toEqual(["vid"]); expect(result.bindings).toEqual([]);
  });
  it("retains a start field while an optional consumer still explicitly uses it", () => {
    const result = deriveWorkflowInputs([{ nodeId: "optional", field: { ...vid, required: false }, binding: { sourceType: "upstream", sourceNodeId: "start", sourceField: "vid" }, suppliedUpstream: false }], [vid], "start");
    expect(result.fields).toEqual([vid]);
  });
  it("accepts exactly one trial input and rejects a pasted batch", () => {
    expect(singleTrialInput("  demo  ")).toBe("demo");
    expect(() => singleTrialInput("one\ntwo")).toThrow("一条");
    expect(() => singleTrialInput(" ")).toThrow("一条");
  });
  it("moves a workflow input requirement onto an intermediate output without retaining an unused start field", () => {
    const path = { ...vid, key: "tos_path" };
    const required = deriveWorkflowInputs([{ nodeId: "ai", field: path, binding: { sourceType: "parameter", value: "tos_path" }, suppliedUpstream: false }], [vid], "start");
    expect(required.fields.map((field) => field.key)).toEqual(["tos_path"]);
    const mapped = deriveWorkflowInputs([
      { nodeId: "transfer", field: vid, binding: { sourceType: "upstream", sourceNodeId: "start", sourceField: "vid" }, suppliedUpstream: false },
      { nodeId: "ai", field: path, binding: { sourceType: "upstream", sourceNodeId: "transfer", sourceField: "tos_path" }, suppliedUpstream: true },
    ], [vid, path], "start");
    expect(mapped.fields.map((field) => field.key)).toEqual(["vid"]);
  });
});
