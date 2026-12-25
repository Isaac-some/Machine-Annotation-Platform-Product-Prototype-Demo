/** A relay is part of the published link. Editing its condition never changes the destination. */
export type RelayRule = {
  id: string;
  sourceNodeId: string;
  sourceLabel: string;
  field: string;
  mode: "equals" | "suffix";
  value: string;
};

export function isRelayType(type: string) {
  return /^(int|integer|long|number|float|double|string|str|text)$/i.test(type);
}

export function normalizeRouteValue(mode: RelayRule["mode"], value: string) {
  const text = value.trim();
  return mode === "suffix" ? text.replace(/^\./, "").toLowerCase() : text;
}

export function matchesRoute(rule: Pick<RelayRule, "mode" | "value">, sample: unknown): boolean {
  if (typeof sample !== "string" && typeof sample !== "number") return false;
  const input = String(sample).trim();
  const target = normalizeRouteValue(rule.mode, rule.value);
  if (!input || !target) return false;
  if (rule.mode === "equals") return input === target;
  // Accept either a file path/URL or an upstream extension field such as “PDF”.
  const name = input.split(/[?#]/, 1)[0].split(/[/\\]/).pop()?.toLowerCase();
  return Boolean(name && (name === target || name.endsWith("." + target)));
}
