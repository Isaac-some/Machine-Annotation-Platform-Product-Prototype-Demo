/** A relay belongs to the published link and keeps its outlet identity when edited. */
export const fieldModes = [
  { value: "equals", label: "等于" },
  { value: "greater", label: "大于" },
  { value: "less", label: "小于" },
  { value: "contains", label: "包含" },
  { value: "not-contains", label: "不包含" },
  { value: "suffix", label: "文件后缀" },
] as const;

export type FieldMode = typeof fieldModes[number]["value"];
export type AllocationMode = "round-robin" | "quota";
export type RouteMode = FieldMode | AllocationMode;
export type RelayRule = {
  id: string;
  sourceNodeId: string;
  sourceLabel: string;
  field: string;
  mode: RouteMode;
  value: string;
};

export const allocationMode = (mode: RouteMode): mode is AllocationMode => mode === "round-robin" || mode === "quota";
export const routeModeLabel = (mode: RouteMode) => mode === "round-robin" ? "均分" : mode === "quota" ? "按数量分配" :
  fieldModes.find(item => item.value === mode)?.label ?? mode;

export function isRelayType(type: string) {
  return /^(int|integer|long|number|float|double|string|str|text)$/i.test(type);
}

export function normalizeRouteValue(mode: RouteMode, value: string) {
  const text = value.trim();
  return mode === "suffix" ? text.replace(/^\./, "").toLowerCase() : text;
}

export function matchesRoute(rule: Pick<RelayRule, "mode" | "value">, sample: unknown): boolean {
  if (typeof sample !== "string" && typeof sample !== "number") return false;
  const input = String(sample).trim();
  const target = normalizeRouteValue(rule.mode, rule.value);
  if (!input || !target) return false;
  switch (rule.mode) {
    case "equals": return input === target;
    case "greater":
    case "less": {
      const a = Number(input), b = Number(target);
      return Number.isFinite(a) && Number.isFinite(b) && (rule.mode === "greater" ? a > b : a < b);
    }
    case "contains": return input.includes(target);
    case "not-contains": return !input.includes(target);
    case "suffix": {
      const name = input.split(/[?#]/, 1)[0].split(/[/\\]/).pop()?.toLowerCase();
      return Boolean(name && (name === target || name.endsWith("." + target)));
    }
    default: return false;
  }
}

export function nextAllocation(quotas: readonly number[], received: readonly number[], cursor: number) {
  for (let offset = 0; offset < quotas.length; offset++) {
    const index = (cursor + offset) % quotas.length;
    if ((received[index] ?? 0) < quotas[index]) return index;
  }
}

export const maxRelayLayers = 3;
export const relayLayerIssue = "每条路径最多 3 层分流，纯串联节点不计层级";

export function exceedsRelayLayers(edges: readonly { source: string; target: string }[], relaySources: ReadonlySet<string>) {
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const { source, target } of edges) {
    if (!incoming.has(source)) incoming.set(source, 0);
    incoming.set(target, (incoming.get(target) ?? 0) + 1);
    const children = outgoing.get(source) ?? [];
    children.push(target);
    outgoing.set(source, children);
  }
  const queue = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
  const depth = new Map<string, number>();
  for (let position = 0; position < queue.length; position++) {
    const source = queue[position];
    const layers = (depth.get(source) ?? 0) + Number(relaySources.has(source));
    if (layers > maxRelayLayers) return true;
    for (const target of outgoing.get(source) ?? []) {
      depth.set(target, Math.max(layers, depth.get(target) ?? 0));
      const remaining = incoming.get(target)! - 1;
      incoming.set(target, remaining);
      if (!remaining) queue.push(target);
    }
  }
  return false;
}
