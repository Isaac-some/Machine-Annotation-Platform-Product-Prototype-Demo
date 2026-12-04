type WorkflowGraph = {
  nodes?: Array<{
    type?: string;
    data?: { operatorId?: string; op?: string; kind?: string; label?: string; config?: Record<string, unknown> };
  }>;
};

/** Undefined means the publication has no readable input declaration. */
export function declaredWorkflowInputs(graph?: WorkflowGraph | null): string[] | undefined {
  const start = graph?.nodes?.find(node => node.data?.operatorId === 'control.start' ||
    node.data?.op === 'control.start' || node.type === 'start' ||
    node.data?.kind === 'start' || node.data?.label === '开始');
  const value = start?.data?.config?.['工作流输入字段'];
  try {
    const declaration: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(declaration)) return undefined;
    return [...new Set(declaration.flatMap(field => typeof field?.key === 'string' && field.key.trim() ? [field.key] : []))];
  } catch {
    return undefined;
  }
}
