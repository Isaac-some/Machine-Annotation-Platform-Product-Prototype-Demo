'use client';

import { Tooltip } from 'antd';
import type { BatchRow } from '../data/mock-batches';
import type { LocalExecutor } from '../data/local-workspace';
import { workflowDisplayOrder, workflowLinks, workflowTopology } from '../data/executor-topology';
import { ExecutorBranchMap } from './executor-branch-map';
import { conditionLabel } from './executor-relay';

export function ExecutorQueue({ executor, batches, viewed, onSelect, onRelay }: {
  executor: LocalExecutor;
  batches: BatchRow[];
  viewed?: BatchRow;
  onSelect: (id: number) => void;
  onRelay: (from: string) => void;
}) {
  const { flows, runtime, branchRun } = executor;
  const links = workflowLinks(executor);
  const topology = workflowTopology(executor);
  const { terminals } = topology;
  const order = workflowDisplayOrder(topology).filter(index => batches[index]);
  const states = batches.map((batch, index) => ({status: batch.status, reached: branchRun?.stages[index]?.targetReached}));
  const completed = states.filter(state => ['已完成', '已导出', '已结束'].includes(state.status) || state.reached).length;
  const closing = states.filter(state => state.status === '收尾中').length;
  return <section className="hawk-executor-queue">
    <div className="hawk-executor-section-heading">
      <strong>运行关联</strong>
      <span>{closing ? closing + ' 个批次收尾中' : completed + ' / ' + batches.length + (states.some(state => state.status === '已结束') ? ' 已结束或完成' : states.some(state => state.reached) ? ' 完成或达标' : ' 已完成')}</span>
    </div>
    <div className="hawk-executor-queue-body">
      {!!batches.length && <ExecutorBranchMap flows={order.map(index => flows[index])} links={links} rowStep={80} rowOffset={38}
        states={order.map(index => states[index])} active={flows[batches.findIndex(batch => batch.id === viewed?.id)]?.id}
        onRelay={onRelay} onSelect={flowId => {
          const batch = batches[flows.findIndex(flow => flow.id === flowId)];
          if (!batch) return;
          onSelect(batch.id);
          document.getElementById('executor-batch-choice-' + batch.id)?.focus({ preventScroll:true });
        }} />}
      <ol>{order.map(index => {
        const batch = batches[index], flow = flows[index], stage = branchRun?.stages[index];
        const target = executor.branchTargets?.[flow.id];
        const relay = links.find(edge => edge.to === flow.id)?.relay;
        const label = states[index].reached ? '分支达标' : batch.status;
        const count = target ? (stage?.products ?? 0) + ' / ' + target : (stage?.products ?? 0);
        const rowDetail = terminals.includes(index) ? '成品 ' + count + ' ' + (flow.product?.unit ?? '份') :
          '已处理 ' + (stage?.processed ?? 0) + ' 条';
        const highlighted = batch.id === viewed?.id;
        return <li key={batch.id} className={highlighted ? 'is-selected' : ''}>
          <Tooltip placement="right" mouseEnterDelay={0.55} title={<>{batch.name} · {label}<br/>{batch.workflow}
            {relay && <><br/>{conditionLabel(relay)}</>}{stage && <><br/>已处理 {stage.processed} 条 · 失败 {batch.failed} 条</>}</>}>
            <button id={'executor-batch-choice-' + batch.id} aria-label={'查看第' + (index + 1) + '步 ' + batch.name}
              aria-describedby={'executor-batch-description-' + batch.id}
              aria-current={highlighted ? 'step' : undefined} onClick={() => onSelect(batch.id)}>
              <span className="hawk-executor-step-content">
                <strong>{batch.name}</strong>
                <small>批次 {batch.id}{!executor.links && index === runtime?.currentIndex && !['completed','ended'].includes(runtime?.state ?? '') ? ' · 当前执行项' : ''}</small>
                {executor.links ? <small className="hawk-queue-count">
                  {rowDetail}{!!stage?.unmatched && <span> · 未命中 {stage.unmatched}</span>}
                </small> : <code>{batch.workflow}</code>}
              </span>
              <span id={'executor-batch-description-' + batch.id} hidden>{label}，批次 {batch.id}{executor.links && '，' + rowDetail}</span>
            </button>
          </Tooltip>
        </li>;
      })}</ol>
    </div>
    {!batches.length && <span>正在准备关联批次…</span>}
  </section>;
}
