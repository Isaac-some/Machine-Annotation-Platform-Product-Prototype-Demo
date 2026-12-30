'use client';

import { useState } from 'react';
import { Alert, Button, Input, Modal, Space, Table, Tag, Typography } from 'antd';
import { ArrowRightOutlined, BranchesOutlined } from '@ant-design/icons';
import { allocationMode, matchesRoute, nextAllocation, normalizeRouteValue, routeModeLabel } from '../../../../../openhandle/app/lib/route-rules';
import { portLabel, ruleIssue } from '../../../../../openhandle/app/lib/relay-ports';
import type { LocalExecutor } from '../data/local-workspace';
import type { BatchRow } from '../data/mock-batches';
import { saveBatchFile } from '../data/batch-artifacts';
import { serializeCsv } from '../data/delivery';
import { relayPendingCid, type PendingRoute } from '../data/executor-branch-run';
import type { RelayRule, WorkflowLink } from '../data/executor-topology';
import type { PipelineDraft } from '../data/mock-pipelines';
import './executor-relay.css';

export function conditionLabel(rule: RelayRule) {
  if (allocationMode(rule.mode)) return rule.mode === 'quota' ? '配额 ' + portLabel(rule) : '均分';
  return rule.field + (rule.mode === 'suffix' ? ' 后缀为 .' : rule.mode === 'equals' ? ' = ' : ' ' + routeModeLabel(rule.mode) + ' ') +
    normalizeRouteValue(rule.mode, rule.value);
}

const reasonLabel = (record: PendingRoute) => record.reason === 'quota-exhausted' ? '配额已用完' :
  record.blockedChild === undefined ? '未命中' : '分支失效';

export function ExecutorRelay({ from, flows, links, executor, batches = [], initialPending, onReuse, onClose }: {
  from: string;
  flows: PipelineDraft[];
  links: WorkflowLink[];
  executor?: LocalExecutor;
  batches?: BatchRow[];
  initialPending?: boolean;
  onReuse?: (cid: string) => void;
  onClose: () => void;
}) {
  const sourceIndex = flows.findIndex(flow => flow.id === from);
  const source = flows[sourceIndex];
  const routes = links.filter(link => link.from === from);
  const saved = routes.find(link => link.relay)?.relay;
  const field = saved?.field ?? '';
  const mode = saved?.mode ?? 'equals';
  const allocation = allocationMode(mode);
  const [sample, setSample] = useState('');
  const [preview, setPreview] = useState('');
  const [showPending, setShowPending] = useState(Boolean(initialPending));
  const stage = executor?.branchRun?.stages[sourceIndex];
  const sourceBatch = batches[sourceIndex];
  const records = stage?.pendingRoutes ?? [];
  const cid = sourceBatch && relayPendingCid(sourceBatch.id);
  const [copyFeedback, setCopyFeedback] = useState('');
  const targets = routes.map(link => {
    const index = flows.findIndex(flow => flow.id === link.to);
    const target = executor?.branchRun?.stages[index];
    return { name: flows[index]?.name ?? '目标已失效', link, count: target?.received ?? 0, blocked: Boolean(target && (target.paused || target.targetReached || target.complete)), inactive: Boolean(target && (target.paused || target.targetReached) && !target.complete) };
  });
  const title = saved?.sourceLabel && saved.sourceLabel !== source.name ? source.name + ' · ' + saved.sourceLabel : source.name;
  const directLink = routes.length === 1 && !saved;
  const issue = !allocation && !source.outputs.includes(field) ? '上游没有可用的判断字段，请检查分支配置。' :
    ruleIssue(routes.flatMap(link => link.relay ? [{ ...link.relay }] : []), source.outputDefinitions?.find(item => item.name === field)?.type);
  const fields = [...new Set(records.flatMap(record => Object.keys(record.fields)))].filter(name => name !== 'source_rowkey');
  const columns = ['rowkey', '分流原因', '目标批次', ...fields];
  const rows = records.map(record => [record.fields.source_rowkey ?? record.row, reasonLabel(record),
    record.blockedChild === undefined ? '' : flows[record.blockedChild]?.name ?? '', ...fields.map(key => record.fields[key] ?? '')]);
  const download = () => saveBatchFile(`batch-${sourceBatch.id}-routing-unprocessed.csv`,
    new Blob([serializeCsv([columns, ...rows])], { type: 'text/csv;charset=utf-8' }));
  const quantity = Number(sample);
  const previewValid = !allocation || Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 100;
  const previewRoute = () => {
    if (!allocation) {
      const match = targets.find(({ link }) => link.relay && matchesRoute(link.relay, sample));
      setPreview(!match ? '未命中 · Else → 未处理' : match.blocked ? '分支失效 · 未处理' : '命中 → ' + match.name);
      return;
    }
    const quotas = targets.map(({ link }) => mode === 'quota' ? Number(link.relay?.value) : Infinity);
    const current = targets.map(target => target.count);
    let cursor = stage?.allocationCursor ?? 0, blocked = 0, exhausted = 0;
    for (let n = 0; n < quantity; n++) {
      const next = nextAllocation(quotas, current, cursor);
      if (next === undefined) { exhausted = quantity - n; break; }
      cursor = (next + 1) % targets.length;
      if (targets[next].blocked) blocked++;
      else current[next]++;
    }
    setPreview(targets.map((target, i) => `${target.name} ${current[i] - target.count} 条`)
      .concat(blocked ? [`分支失效 ${blocked} 条`] : [], exhausted ? [`配额已用完 · 未处理 ${exhausted} 条`] : []).join(' · '));
  };
  return <Modal open title={<><BranchesOutlined aria-hidden="true" /> {showPending ? '分支中继 · 未处理' : '分支中继'}</>}
    width={showPending ? 920 : 610} centered onCancel={onClose} className="hawk-relay-dialog"
    footer={<Space>{showPending && <Button onClick={() => setShowPending(false)}>返回中继</Button>}
      <Button autoInsertSpace={false} onClick={onClose}>关闭</Button></Space>}>
    <div className="hawk-relay-body">
      <div className="hawk-relay-source"><span>上游节点</span><strong>{title}</strong><Tag>只读</Tag></div>
      {showPending ? <>
        <Space wrap><strong>{records.length} 条未处理</strong>
          {records.length > 0 && cid && <><Typography.Text code>{cid}</Typography.Text>
            <Button size="small" onClick={async () => {
              try { await navigator.clipboard.writeText(cid); setCopyFeedback('已复制 CID'); }
              catch { setCopyFeedback('复制失败，可选中文字复制'); }
            }}>复制 CID</Button>
            <Button size="small" onClick={download}>下载 CSV</Button>
            {onReuse && <Button size="small" onClick={() => onReuse(cid)}>{executor?.pmcBridge ? '回传项目中枢' : '新建执行器'}</Button>}</>}
        </Space>
        {copyFeedback && <span role="status">{copyFeedback}</span>}
        <p>{executor?.pmcBridge ? '在项目中枢通过上游缓冲带重新提交。' : '在上游以此 CID 新建执行器，重新提交所选流程。'}</p>
        <Table size="small" locale={{ emptyText: '暂无未处理记录' }} scroll={{ x: 'max-content' }}
          pagination={{ pageSize: 10, hideOnSinglePage: true }} rowKey="row"
          columns={columns.map((name, i) => ({ title: name, key: name, render: (_, record) => record.cells[i] === '' ? '—' : String(record.cells[i]) }))}
          dataSource={rows.map((cells, i) => ({ row: records[i].row, cells }))} />
      </> : directLink ? <p>直接流入 {targets[0].name}。</p> : !saved ? <Alert message="当前没有可回看的分支条件。分支条件在手动编排中配置。" showIcon type="info" /> : <>
        <div className="hawk-relay-pair">
          <p>分流方式 <strong>{allocation ? routeModeLabel(mode) : '按字段条件'}</strong></p>
          {!allocation && <p>判断规则 <strong>{field} · {routeModeLabel(mode)}</strong></p>}
        </div>
        <div className="hawk-relay-destinations">
          {targets.map(({link, name, count, inactive}, index) => <div key={link.to}>
            <span>{index + 1}</span><code>{link.relay && portLabel(link.relay)}</code><ArrowRightOutlined /><strong>{name}</strong>
            {stage && <span>{mode === 'quota' && count >= Number(link.relay?.value) ? '配额已满 · ' : inactive ? '分支失效 · ' : ''}流入 {count} 条</span>}
          </div>)}
        </div>
        <p>{mode === 'quota' ? '按到达顺序轮流分配，跳过已满出口。配额用完后停止分配。'
          : allocation ? '按到达顺序轮流分配。' : '每条记录进入首个命中的出口，空值或未命中进入 Else。'}</p>
        {issue && <Alert showIcon type="warning" message={issue} />}
        <div className="hawk-relay-preview">
          <label>路由预览<Input aria-label={allocation ? '样本条数' : '样本字段值'} placeholder={allocation ? '输入 1–100 条' : '输入样本值'}
            value={sample} onChange={event => { setSample(event.target.value); setPreview(''); }} onPressEnter={() => !issue && previewValid && previewRoute()} /></label>
          <Button disabled={!!issue || !previewValid} onClick={previewRoute}>预览去向</Button>
        </div>
        {preview && !issue && <div role="status">{preview}</div>}
        {stage && <div className="hawk-relay-pending">
          <span>未处理 {records.length} 条{!allocation && ` · 未命中 ${stage?.unmatched ?? 0} 条`}</span>
          <Button onClick={() => setShowPending(true)}>查看未处理</Button>
        </div>}
      </>}
    </div>
  </Modal>;
}
