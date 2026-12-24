"use client";

import { Tooltip } from 'antd';
import { BranchesOutlined, CheckOutlined, PauseOutlined, FlagFilled, CloseOutlined } from '@ant-design/icons';
import { workflowTopology, type WorkflowLink } from '../data/executor-topology';
import type { PipelineDraft } from '../data/mock-pipelines';
import { STATUS_PILL, type BatchRow } from '../data/mock-batches';
import './executor-branch-map.css';

type PointState = { status: BatchRow['status']; reached?: boolean };

function pointIcon({ status, reached }: PointState) {
  if (reached) return <FlagFilled />;
  if (status === '已完成' || status === '已导出') return <CheckOutlined />;
  if (status === '已暂停') return <PauseOutlined />;
  if (status === '部分失败') return <CloseOutlined />;
}

export function ExecutorBranchMap({ flows, links, active, rowStep = 36, rowOffset = 18, onSelect, states, onRelay }: {
  flows: PipelineDraft[];
  links: WorkflowLink[];
  active?: string;
  rowStep?: number;
  rowOffset?: number;
  onSelect: (id: string) => void;
  states?: PointState[];
  onRelay?: (id: string) => void;
}) {
  const { root, children, parents } = workflowTopology({ flows, links });
  const lanes = Array<number>(flows.length).fill(0);
  let nextLane = 0;
  function assignLane(index: number, lane: number) {
    lanes[index] = lane;
    nextLane = Math.max(nextLane, lane);
    children[index].forEach(child => assignLane(child, lane + (children[index].length > 1 ? 1 : 0)));
  }
  if (root >= 0) assignLane(root, 0);
  // Leave room beside each relay for the line leading to its parent's next branch.
  const laneWidth = nextLane > 2 ? 18 : 23;
  const width = 34 + nextLane * laneWidth;
  const x = (i: number) => 17 + lanes[i] * laneWidth;
  const y = (i: number) => rowOffset + i * rowStep;
  const height = flows.length * rowStep;
  const fork = (i: number) => children[i].length > 1 && Boolean(onRelay);
  const splitY = (i: number) => y(i) + (children[i].every(child => child < i) ? -1 : 1) * rowStep * 0.48;
  return <div className="hawk-executor-branch-map" aria-label="工作流分支图" style={{ width, height }}>
    <svg aria-hidden="true" width={width} height={height}>
      {parents.map((parent, i) => {
        if (parent === undefined) return null;
        const bend = fork(parent) ? splitY(parent) : y(parent);
        const corner = Math.min(10, x(i) - x(parent));
        const turn = y(i) - Math.sign(y(i) - bend) * corner;
        const path = `M ${x(parent)} ${y(parent)} V ${turn} Q ${x(parent)} ${y(i)} ${x(parent) + corner} ${y(i)} H ${x(i)}`;
        return <path key={flows[i].id} data-highlight={active === flows[i].id || active === flows[parent].id} d={path} />;
      })}
    </svg>
    {flows.map((flow, i) => {
      const state = states?.[i];
      const label = state ? flow.name + ' · ' + (state.reached ? '分支达标' : state.status) : flow.name;
      const color = state && STATUS_PILL[state.reached ? '已暂停' : state.status].color;
      return <Tooltip key={flow.id} title={label} placement="right" trigger={['hover', 'focus']}>
        <button type="button" className="hawk-branch-point" aria-label={`定位 ${flow.name}`} aria-pressed={active === flow.id}
          data-state={state?.status} data-terminal={!children[i].length} onClick={() => onSelect(flow.id)}
          style={{ left: x(i), top: y(i), backgroundColor:color, borderColor:color }}>{state && pointIcon(state)}</button>
      </Tooltip>;
    })}
    {flows.map((flow, i) => fork(i) && <Tooltip key={flow.id} title="查看分支中继" placement="right" trigger={['hover', 'focus']}>
      <button type="button" className="hawk-branch-relay" aria-label={'分支中继 ' + flow.name}
        style={{ left:x(i), top:splitY(i) }} onClick={() => onRelay?.(flow.id)}><BranchesOutlined /></button>
    </Tooltip>)}
  </div>;
}
