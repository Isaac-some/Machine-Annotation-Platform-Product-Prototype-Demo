import type { OperatorField } from "@/app/lib/workflow";

const numericTypes = ["Int", "Float", "Number"];
const scalarTypes = ["String", "Boolean", "Any", "Unknown", ...numericTypes];

export function supportsFixedInput(field: OperatorField): boolean {
  return !field.system && field.cardinality === "one" && scalarTypes.includes(field.type);
}

export function fixedInputValue(field: OperatorField, value?: string): string | number | boolean | undefined {
  if (!supportsFixedInput(field) || !value?.trim()) return undefined;
  if (field.type === "Boolean") return value === "true" ? true : value === "false" ? false : undefined;
  if (numericTypes.includes(field.type)) {
    const number = Number(value);
    return Number.isFinite(number) && (field.type !== "Int" || Number.isInteger(number)) ? number : undefined;
  }
  return value;
}
