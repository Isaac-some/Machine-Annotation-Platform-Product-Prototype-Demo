"use client";

import { Tooltip } from 'antd';
import { workflowTopology, type WorkflowLink } from '../data/executor-topology';
import type { PipelineDraft } from '../data/mock-pipelines';
import './executor-branch-map.css';

export function ExecutorBranchMap({ flows, links, active, rowStep = 36, rowOffset = 18, onSelect }: {
  flows: PipelineDraft[];
  links: WorkflowLink[];
  active?: string;
  rowStep?: number;
  rowOffset?: number;
  onSelect: (id: string) => void;
}) {
  const { root, children, parents } = workflowTopology({ flows, links });
  const lanes = Array<number>(flows.length).fill(0);
  let nextLane = 0;
  function assignLane(index: number, lane: number) {
    lanes[index] = lane;
    children[index].forEach((child, i) => assignLane(child, i === 0 ? lane : ++nextLane));
  }
  if (root >= 0) assignLane(root, 0);
  const width = Math.min(134, Math.max(36, (nextLane + 1) * 24 + 12));
  const x = (i: number) => nextLane ? 15 + lanes[i] * (width - 30) / nextLane : width / 2;
  const y = (i: number) => rowOffset + i * rowStep;
  const height = flows.length * rowStep;
  return <div className="hawk-executor-branch-map" aria-label="工作流分支图" style={{ width, height }}>
    <svg aria-hidden="true" width={width} height={height}>
      {parents.map((parent, i) => {
        if (parent === undefined) return null;
        const mid = (y(parent) + y(i)) / 2;
        return <path key={flows[i].id} data-highlight={lanes[i] === lanes[parent] && (lanes[i] === 0 || active === flows[i].id)}
          d={`M ${x(parent)} ${y(parent)} C ${x(parent)} ${mid}, ${x(i)} ${mid}, ${x(i)} ${y(i)}`} />;
      })}
    </svg>
    {flows.map((flow, i) => <Tooltip key={flow.id} title={flow.name} placement="left" trigger={['hover', 'focus']}>
      <button type="button" className="hawk-branch-point" aria-label={`定位 ${flow.name}`} aria-pressed={active === flow.id}
        data-main={lanes[i] === 0} data-terminal={!children[i].length} onClick={() => onSelect(flow.id)} style={{ left: x(i), top: y(i) }} />
    </Tooltip>)}
  </div>;
}
