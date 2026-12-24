import { Alert, Select, Typography } from 'antd';
import type { LocalExecutor } from '../data/local-workspace';
import { mappingIssue, mappingOptions, workflowLinks } from '../data/executor-topology';

export function incomingMapping(executor: LocalExecutor | undefined, batchId: number) {
  if (!executor?.links || !executor.runtime) return;
  const target = executor.flows[executor.runtime.batchIds.indexOf(batchId)];
  const link = executor.links.find(item => item.to === target?.id);
  const source = executor.flows.find(item => item.id === link?.from);
  if (!link || !source || !target?.inputs?.length) return;
  const values = executor.fieldMappings?.[target.id] ?? {};
  return { target, source, values, locked: executor.runtime.started, executorId: executor.id };
}

export function firstMissingMapping(executor: LocalExecutor) {
  const link = workflowLinks(executor).find(edge => mappingIssue({ ...executor, links: [edge] }));
  return link && executor.runtime?.batchIds[executor.flows.findIndex(flow => flow.id === link.to)];
}

export type NodeMapping = NonNullable<ReturnType<typeof incomingMapping>>;

export function NodeInputMapping({ mapping, values, onChange }: {
  mapping: NodeMapping;
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  const { source, target, locked } = mapping;
  return <section className="hawk-node-fields hawk-node-mapping" aria-label="字段映射">
    <h4>字段映射</h4>
    <p>{source.name} → {target.name}</p>
    {locked && <Typography.Text type="secondary">本次执行已启动，字段映射已锁定。</Typography.Text>}
    {target.inputs!.map(field => {
      const options = mappingOptions(source, field);
      return <label key={field.name}>
        <span>{field.required && <span aria-hidden="true" className="hawk-required">* </span>}{field.name} · {field.type}</span>
        <Select aria-label={target.name + ' ' + field.name + ' 来源'} aria-required={field.required}
          allowClear disabled={locked || !options.length} value={values[field.name]} placeholder="选择上游输出字段"
          options={options.map(option => ({ value: option.name, label: option.name + ' · ' + option.type }))}
          onChange={value => {
            const next = { ...values };
            if (value === undefined) delete next[field.name]; else next[field.name] = value;
            onChange(next);
          }} />
        {!options.length && <Alert type="warning" message={'上游没有兼容的 ' + field.type + ' 字段，请在上游批次的「输出字段」中恢复，或检查发布版本。'} />}
      </label>;
    })}
  </section>;
}
