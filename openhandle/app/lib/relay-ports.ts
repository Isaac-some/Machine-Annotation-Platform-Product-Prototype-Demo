import { allocationMode, fieldModes, isRelayType, normalizeRouteValue, type RelayRule, type RouteMode } from "./route-rules";
import type { OperatorField, WorkflowNodeData } from "./workflow";

// A port's stable key belongs to the wire. Its editable condition must never identify the wire.
export type RelayPort = Pick<RelayRule, "mode" | "value"> & { id: string };
export type RelaySource = { nodeId: string; nodeName: string; field: string; type: string };
export const portLimit = 5;
export const numberField = (type: string) => /^(int|integer|long|number|float|double)$/i.test(type);
export const relaySupportsField = (field: OperatorField) =>
  field.cardinality === "one" && isRelayType(field.type);

export function relayPorts(data: WorkflowNodeData): RelayPort[] {
  return data.relayPorts ?? ["0", "1"].map(id => ({ id, mode: "equals", value: id }));
}

export function newRelayPorts(ports: RelayPort[], source?: RelaySource): RelayPort[] {
  if (source && numberField(source.type)) return ports;
  const file = source && /path|filename|file_name|file_ext|suffix|extension|文件名|后缀|路径/i.test(source.field);
  return ports.map(port => ({ ...port, value: "", mode: file ? "suffix" : "equals" }));
}

export function portLabel(port: RelayPort) {
  if (port.mode === "round-robin") return "均分";
  if (port.mode === "quota") return port.value + " 条";
  return port.mode === "suffix" ? "." + port.value.trim().replace(/^\./, "") : port.value.trim();
}

export function supportsMode(mode: RouteMode, type: string) {
  if (allocationMode(mode) || mode === "equals") return true;
  return numberField(type) ? mode === "greater" || mode === "less" : mode !== "greater" && mode !== "less";
}

export function ruleIssue(ports: RelayPort[], type?: string) {
  if (ports.length < 2 || ports.length > portLimit) return "一个分支中继需要 2 至 5 个出口";
  const mode = ports[0].mode;
  if (ports.some(port => port.mode !== mode)) return "请为所有分支使用同一种判断方式";
  if (mode === "round-robin") return;
  if (mode === "quota") {
    if (ports.some(port => !/^\d+$/.test(port.value.trim()) || !Number.isSafeInteger(Number(port.value)) || Number(port.value) < 1)) {
      return "请为每个出口填写正整数配额";
    }
    return;
  }
  if (!fieldModes.some(item => item.value === mode)) return "请选择判断方式";
  if (type && !supportsMode(mode, type)) return numberField(type) ? "数字字段支持等于、大于和小于" : "大于和小于需要数字字段";
  const values = new Set<string>();
  for (const [index, port] of ports.entries()) {
    const value = port.value.trim();
    if (!value) return "请填写第 " + (index + 1) + " 条分支的条件";
    if (type && numberField(type) && !Number.isFinite(Number(value))) return "数字字段只能与数字比较";
    if (mode === "suffix" && !/^\.?[^.\s/\\?#]+$/.test(value)) return "请填写有效的文件后缀，例如 csv 或 .pdf";
    const key = normalizeRouteValue(port.mode, value);
    if (values.has(key)) return "分支条件重复，请填写不同的值";
    values.add(key);
  }
}
