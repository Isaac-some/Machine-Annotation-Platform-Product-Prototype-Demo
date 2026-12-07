import { getOperator, type FieldDirection, type FieldMapping, type FieldRow, type OperatorField, type WorkflowNodeData } from "@/app/lib/workflow";

export function declaredFieldRows(fields: OperatorField[]): FieldRow[] {
  return fields.map((field) => ({ key: field.key, definition: field }));
}

export function fieldsFromRows(rows: FieldRow[], direction: FieldDirection = "outputs"): OperatorField[] {
  return rows.filter((row) => row.key.trim()).map(({ key, definition }) => definition
    ? { ...definition, key }
    : { key, type: "Unknown", semanticType: "field.generic", cardinality: "one", required: direction === "inputs" });
}

export function fieldRowError(rows: FieldRow[]): string | undefined {
  const keys = new Set<string>();
  for (const { key } of rows) {
    if (!key || key.trim() !== key || /[.{}|\r\n]/.test(key)) return "请填写有效的字段名，字段名不能包含点号、花括号、竖线或首尾空格";
    if (keys.has(key)) return `字段名重复：${key}`;
    keys.add(key);
  }
}

export function draftInputRows(rows: FieldRow[], mappings: Record<string, FieldMapping>): FieldRow[] {
  return rows.map((row) => ({ ...row, draftBinding: row.draftBinding === undefined ? mappings[row.key] ?? null : row.draftBinding }));
}

export function fieldListConfigKey(direction: FieldDirection) {
  return direction === "inputs" ? "输入字段" : "输出字段";
}

export function nodeFieldRows(data: WorkflowNodeData, direction: FieldDirection, operatorId = data.operatorId): FieldRow[] {
  if (data.fieldRows?.[direction]) return data.fieldRows[direction];
  const definitions = getOperator(operatorId)?.[direction] ?? [];
  const configured = data.config[fieldListConfigKey(direction)];
  let saved: unknown = configured;
  if (typeof saved === "string" && saved.trim().startsWith("[")) {
    try { saved = JSON.parse(saved); } catch { /* Keep legacy plain-text lists readable. */ }
  }
  const keys = Array.isArray(saved) && saved.every((key) => typeof key === "string")
    ? saved
    : typeof saved === "string" ? saved.split(/[,，\r\n]+/).map((key) => key.trim()).filter(Boolean) : [];
  if (!keys.length) return declaredFieldRows(definitions);
  return [...new Set([...definitions.filter((field) => field.system).map((field) => field.key), ...keys])]
    .map((key) => ({ key, definition: definitions.find((field) => field.key === key) }));
}

export function configuredFields(data: WorkflowNodeData, direction: FieldDirection, operatorId = data.operatorId): OperatorField[] {
  return fieldsFromRows(nodeFieldRows(data, direction, operatorId), direction);
}
