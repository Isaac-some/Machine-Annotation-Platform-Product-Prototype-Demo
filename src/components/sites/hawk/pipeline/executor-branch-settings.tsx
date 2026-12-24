"use client";

import { Alert, InputNumber, Select, Typography } from 'antd';
import { branchCostLimit } from '../data/executor-branch-run';
import { mappingOptions, outputTargetIssue, terminalTotalIsComparable, workflowLinks, workflowTopology } from '../data/executor-topology';
import type { LocalExecutor } from '../data/local-workspace';

export const money = (cents?: number) => cents === undefined ? '—' : `¥${(cents / 100).toFixed(2)}`;
export type BranchConfiguration = Pick<LocalExecutor, 'fieldMappings' | 'branchTargets' | 'totalTarget' | 'branchUnitLimits'> & { costLimit?: number; inputLimit?: number };
const stepNumber = (value: number | null) => value ?? undefined;
const centsNumber = (value: number | null) => value === null ? undefined : Math.round(value * 100);
const setValue = (values: Record<string, number> | undefined, key: string, value?: number) => {
  const next = { ...values };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
};

export function initialBranchConfiguration(executor: LocalExecutor): BranchConfiguration {
  return {
    fieldMappings: executor.fieldMappings, branchTargets: executor.branchTargets,
    totalTarget: executor.totalTarget, branchUnitLimits: executor.branchUnitLimits,
    costLimit: branchCostLimit(executor), inputLimit: executor.streamPolicy?.inputLimit,
  };
}

export function BranchConfigurationFields({ executor, section, config, setConfig }: {
  executor: LocalExecutor;
  section: 'execution' | 'advanced';
  config: BranchConfiguration;
  setConfig: React.Dispatch<React.SetStateAction<BranchConfiguration>>;
}) {
  const { terminals } = workflowTopology(executor);
  const warning = outputTargetIssue({ ...executor, ...config });
  const comparable = terminalTotalIsComparable(executor);
  const started = Boolean(executor.runtime?.started);
  const inputNumber = (label: string, value: number | undefined, onChange: (value: number | null) => void, cash = false) =>
    <InputNumber aria-label={label} placeholder="选填" min={cash ? .01 : 1} max={cash ? 100000000 : 1000000000}
      precision={cash ? 2 : 0} value={cash && value !== undefined ? value / 100 : value} onChange={onChange} style={{ width: '100%' }} />;

  if (section === 'advanced') return <section className="hawk-settings-section hawk-branch-fields">
      <div className="hawk-settings-section-heading"><h3>字段映射</h3><p>{started ? '本次执行已启动，字段映射已锁定。' : '为每个下游工作流选择对应的上游输出字段。'}</p></div>
      {workflowLinks(executor).map(link => {
        const from = executor.flows.find(flow => flow.id === link.from)!;
        const to = executor.flows.find(flow => flow.id === link.to)!;
        return <section className="hawk-branch-settings-section" key={link.to}>
          <strong>{from.name} → {to.name}</strong>
          {to.inputs?.length ? to.inputs.map(field => <label key={field.name} className="hawk-branch-field"><span>{field.name} · {field.type}{field.required ? ' · 必填' : ''}</span>
            <Select aria-label={`${to.name} ${field.name} 来源`} disabled={started} allowClear value={config.fieldMappings?.[to.id]?.[field.name]}
              placeholder="选择上游兼容字段" options={mappingOptions(from, field).map(output => ({ value: output.name, label: output.name }))}
              onChange={value => setConfig(previous => {
                const mapped = { ...previous.fieldMappings?.[to.id] };
                if (value === undefined) delete mapped[field.name]; else mapped[field.name] = value;
                return { ...previous, fieldMappings: { ...previous.fieldMappings, [to.id]: mapped } };
              })} />
          </label>) : <Typography.Text type="secondary">该版本暂无已声明的可配置输入字段。</Typography.Text>}
        </section>;
      })}
    </section>;

  return <section className="hawk-settings-section hawk-branch-fields">
      <div className="hawk-settings-section-heading"><h3>成品与成本控制</h3><p>设置整个执行器的控制线，或按交付分支单独设置目标。</p></div>
      <div className="hawk-branch-settings-grid">
        <label>合计成品目标{comparable ? inputNumber('合计成品目标', config.totalTarget, value => setConfig(previous => ({ ...previous, totalTarget: stepNumber(value) }))) : <Typography.Text type="secondary">各终点类型或单位待确认</Typography.Text>}</label>
        <label>执行器总成本上限（元）{inputNumber('执行器总成本上限', config.costLimit, value => setConfig(previous => ({ ...previous, costLimit: centsNumber(value) })), true)}</label>
        {executor.runMode === 'stream' && <label>取入上限{inputNumber('取入上限', config.inputLimit, value => setConfig(previous => ({ ...previous, inputLimit: stepNumber(value) })))}</label>}
      </div>
      {terminals.map(i => {
        const flow = executor.flows[i];
        return <section className="hawk-branch-settings-section" key={flow.id}>
          <strong>{flow.name}</strong>
          <div className="hawk-branch-settings-grid">
            <label>分支成品目标{inputNumber(`${flow.name} 成品目标`, config.branchTargets?.[flow.id], value => setConfig(previous => ({ ...previous, branchTargets: setValue(previous.branchTargets, flow.id, stepNumber(value)) })))}</label>
            <label>成功单条成本上限（元）{inputNumber(`${flow.name} 成功单条成本上限`, config.branchUnitLimits?.[flow.id], value => setConfig(previous => ({ ...previous, branchUnitLimits: setValue(previous.branchUnitLimits, flow.id, centsNumber(value)) })), true)}</label>
          </div>
        </section>;
      })}
      {warning && <Alert type="warning" showIcon message={warning} />}
      <Typography.Text type="secondary">成本达到上限的 80% 提醒，100% 停止整个执行器。单条成本至少取得 {executor.minimumCostSamples ?? 20} 份成功样本才判断（演示口径）。</Typography.Text>
    </section>;
}

export function ExecutorBranchOverview({ executor, onLimits }: { executor: LocalExecutor; onLimits: () => void }) {
  const run = executor.branchRun;
  const { terminals } = workflowTopology(executor);
  const total = terminals.reduce((sum, i) => sum + (run?.stages[i].products ?? 0), 0);
  return <div className="hawk-executor-branch-overview">
    {terminalTotalIsComparable(executor) && <div className="hawk-branch-total"><span>已确认可交付成品</span><strong>{total.toLocaleString()}{executor.totalTarget ? ` / ${executor.totalTarget.toLocaleString()}` : ''}</strong></div>}
    {terminals.map(i => {
      const flow = executor.flows[i];
      const count = run?.stages[i].products ?? 0;
      const target = executor.branchTargets?.[flow.id];
      return <div className="hawk-branch-product" key={flow.id}>
        <span title={flow.name}>{flow.name}</span>
        <strong>{count.toLocaleString()}{target ? ` / ${target.toLocaleString()}` : ''}{flow.product?.unit ? ` ${flow.product.unit}` : ''}</strong>
      </div>;
    })}
    <button type="button" className="hawk-executor-cost-summary" onClick={onLimits}>
      <span>实际累计成本</span><strong>{money(run?.cost ?? 0)}</strong><small className="hawk-executor-cost-link">查看执行器成本详情</small>
    </button>
  </div>;
}
