"use client";

import { Alert, InputNumber, Typography } from 'antd';
import { branchCostLimit } from '../data/executor-branch-run';
import { outputTargetIssue, terminalTotalIsComparable, workflowLinks, workflowTopology } from '../data/executor-topology';
import type { LocalExecutor } from '../data/local-workspace';

export const money = (cents?: number) => cents === undefined ? '—' : `¥${(cents / 100).toFixed(2)}`;
export type BranchConfiguration = Pick<LocalExecutor, 'branchTargets' | 'totalTarget' | 'branchUnitLimits'> & { costLimit?: number; inputLimit?: number };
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
    branchTargets: executor.branchTargets,
    totalTarget: executor.totalTarget, branchUnitLimits: executor.branchUnitLimits,
    costLimit: branchCostLimit(executor), inputLimit: executor.streamPolicy?.inputLimit,
  };
}

export function BranchConfigurationFields({ executor, config, setConfig }: {
  executor: LocalExecutor;
  config: BranchConfiguration;
  setConfig: React.Dispatch<React.SetStateAction<BranchConfiguration>>;
}) {
  const { root, children } = workflowTopology(executor);
  const linksByTarget = new Map(workflowLinks(executor).map(link => [link.to, link]));
  const warning = outputTargetIssue({ ...executor, ...config });
  const comparable = terminalTotalIsComparable(executor);
  const inputNumber = (label: string, value: number | undefined, onChange: (value: number | null) => void, cash = false) =>
    <InputNumber aria-label={label} placeholder="选填" min={cash ? .01 : 1} max={cash ? 100000000 : 1000000000}
      precision={cash ? 2 : 0} value={value === undefined ? null : cash ? value / 100 : value} onChange={onChange} style={{ width: '100%' }} />;

  const renderFlow = (index: number): React.ReactNode => {
    const flow = executor.flows[index];
    const relay = linksByTarget.get(flow.id)?.relay;
    const condition = relay?.value && [relay.field, relay.mode === 'suffix' ? '后缀为' : '等于', relay.value].join(' ');
    const next = children[index];
    return <li key={flow.id}>
      <div className="hawk-config-flow-row">
        <div className="hawk-config-flow-name">
          <strong>{flow.name}</strong>
          {condition && <small>{condition}</small>}
        </div>
        {!next.length && <>
          <label><span>成品目标{flow.product?.unit && '（' + flow.product.unit + '）'}</span>
            {inputNumber(flow.name + ' 成品目标', config.branchTargets?.[flow.id], value => setConfig(previous => ({
              ...previous, branchTargets: setValue(previous.branchTargets, flow.id, stepNumber(value)),
            })))}
          </label>
          <label><span>成功单条成本上限（元）</span>
            {inputNumber(flow.name + ' 成功单条成本上限', config.branchUnitLimits?.[flow.id], value => setConfig(previous => ({
              ...previous, branchUnitLimits: setValue(previous.branchUnitLimits, flow.id, centsNumber(value)),
            })), true)}
          </label>
        </>}
      </div>
      {next.length > 0 && <ul className={next.length === 1 ? 'is-serial' : undefined}>{next.map(renderFlow)}</ul>}
    </li>;
  };

  return <section className="hawk-settings-section hawk-branch-fields">
    <div className="hawk-settings-section-heading">
      <h3>成品与成本控制</h3>
      <p>以下均为选填项，留空表示不设上限。</p>
    </div>
    <div className="hawk-config-limits">
      <label>合计成品目标{comparable
        ? inputNumber('合计成品目标', config.totalTarget, value => setConfig(previous => ({ ...previous, totalTarget: stepNumber(value) })))
        : <Typography.Text type="secondary">各终点的成品类型和单位须一致</Typography.Text>}
      </label>
      <label>执行器总成本上限（元）{inputNumber('执行器总成本上限', config.costLimit, value => setConfig(previous => ({ ...previous, costLimit: centsNumber(value) })), true)}</label>
      {executor.runMode === 'stream' && <label>取入上限（条）{inputNumber('取入上限', config.inputLimit, value => setConfig(previous => ({ ...previous, inputLimit: stepNumber(value) })))}</label>}
    </div>
    {root >= 0 && <div className="hawk-config-flow">
      <div className="hawk-config-flow-heading"><strong>按交付终点设置</strong><span>分支达标后单独停跑，达到总目标则全部暂停。</span></div>
      <ul aria-label="工作流与分支目标">{renderFlow(root)}</ul>
    </div>}
    {warning && <Alert type="warning" showIcon message={warning} />}
    <Typography.Text type="secondary">成本达到上限的 80% 时提醒，达到 100% 时暂停整个执行器。成功单条成本在累计 {executor.minimumCostSamples ?? 20} 份成品后开始判断。</Typography.Text>
  </section>;
}
