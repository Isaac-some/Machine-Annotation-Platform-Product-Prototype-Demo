'use client';

import { useState } from 'react';
import { Alert, Button, Input, Modal, Select, Tag } from 'antd';
import { ArrowRightOutlined, BranchesOutlined } from '@ant-design/icons';
import { isRelayType, matchesRoute, normalizeRouteValue } from '../../../../../openhandle/app/lib/route-rules';
import { numberField, ruleIssue } from '../../../../../openhandle/app/lib/relay-ports';
import type { LocalExecutor } from '../data/local-workspace';
import type { RelayRule, WorkflowLink } from '../data/executor-topology';
import type { PipelineDraft } from '../data/mock-pipelines';
import './executor-relay.css';

export function conditionLabel(rule: RelayRule) {
  return rule.field + (rule.mode === 'suffix' ? ' 后缀为 .' : ' = ') + normalizeRouteValue(rule.mode, rule.value);
}

export function ExecutorRelay({ from, flows, links, executor, onClose, onSave, onRetryRoute }: {
  from: string;
  flows: PipelineDraft[];
  links: WorkflowLink[];
  executor?: LocalExecutor;
  onClose: () => void;
  onSave?: (next: WorkflowLink[]) => void | Promise<void>;
  onRetryRoute?: (row: number, cleanedValue?: string) => Promise<boolean>;
}) {
  const source = flows.find(flow => flow.id === from)!;
  const routes = links.filter(link => link.from === from);
  const saved = routes.find(link => link.relay)?.relay;
  const fields = source.outputs.filter(name => {
    const output = source.outputDefinitions?.find(item => item.name === name);
    return !output || isRelayType(output.type);
  });
  const [field, setField] = useState(saved?.field ?? fields[0]);
  const [mode, setMode] = useState<RelayRule['mode']>(saved?.mode ?? 'equals');
  const [values, setValues] = useState(routes.map(link => link.relay?.value ?? ''));
  const [sample, setSample] = useState('');
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [selectedRow, setSelectedRow] = useState<number>();
  const [cleanedValue, setCleanedValue] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  const [retryMessage, setRetryMessage] = useState('');
  const stage = executor?.branchRun?.stages[flows.indexOf(source)];
  const pending = stage?.pendingRoutes ?? [];
  const selected = pending.find(record => record.row === selectedRow);
  const type = source.outputDefinitions?.find(item => item.name === field)?.type;
  const title = saved?.sourceLabel && saved.sourceLabel !== source.name ? source.name + ' · ' + saved.sourceLabel : source.name;
  const target = (to: string) => flows.find(f => f.id === to)?.name ?? '目标已失效';
  const issue = !fields.includes(field) ? '上游没有可用的数字或文本字段，请检查上游批次的「输出字段」。' :
    ruleIssue(routes.map((link, i) => ({ id: link.to, mode, value: values[i] })), type);
  const match = routes.find((_, index) => matchesRoute({ mode, value: values[index] }, sample));
  const matchedStage = match && executor?.branchRun?.stages[flows.findIndex(flow => flow.id === match.to)];
  const matchBlocked = matchedStage && (matchedStage.paused || matchedStage.targetReached || matchedStage.complete);
  const save = async () => {
    if (issue || !onSave) return;
    const updated = links.map(link => {
      if (link.from !== from) return link;
      const relay = { id: saved?.id ?? 'relay-' + from,
        sourceNodeId: source.internalGroup ? saved?.sourceNodeId ?? from : from,
        sourceLabel: source.internalGroup ? saved?.sourceLabel ?? source.name : source.name,
        field, mode, value: normalizeRouteValue(mode, values[routes.indexOf(link)]) };
      return { ...link, relay };
    });
    setSaving(true);
    try { await onSave(updated); onClose(); }
    catch (e) { setSaveError(e instanceof Error ? e.message : '保存失败，请重试'); }
    finally { setSaving(false); }
  };
  const retry = async () => {
    if (!selected || !onRetryRoute) return;
    setRetrying(true);
    try {
      const routed = await onRetryRoute(selected.row, cleanedValue);
      setRetryMessage(routed ? '已重新分流' : '暂时无法分流，记录仍在未处理列表。');
      if (routed) { setSelectedRow(undefined); setCleanedValue(undefined); }
    } catch (e) {
      setRetryMessage(e instanceof Error ? e.message : '重新分流失败');
    } finally { setRetrying(false); }
  };
  const directLink = routes.length === 1 && !saved && !onSave;
  const historical = !saved && !onSave && !directLink;
  return <Modal open title={<><BranchesOutlined /> 分支中继</>} width={570} centered onCancel={onClose}
    className="hawk-relay-dialog" footer={onSave ? <>
      <Button onClick={onClose}>取消</Button><Button type="primary" disabled={!!issue} loading={saving} onClick={save}>保存分支条件</Button>
    </> : <Button onClick={onClose}>关闭</Button>}>
    <div className="hawk-relay-body">
      <div className="hawk-relay-source"><span>上游节点</span><strong>{title}</strong>{!onSave && <Tag>只读</Tag>}</div>
      {directLink ? <p>直接流入 {target(routes[0].to)}。</p> : historical ? <Alert message="此历史批次未记录分支条件，无法还原当时的判断。" showIcon type="info" /> : <>
        <div className="hawk-relay-pair">
          <label>读取字段<Select aria-label="读取字段" value={field} disabled={!onSave} options={fields.map(name => ({value:name,label:name}))}
            onChange={next => {
              setField(next); setPreview(false);
              if (numberField(source.outputDefinitions?.find(item => item.name === next)?.type ?? '')) setMode('equals');
            }} /></label>
          <label>判断方式<Select aria-label="判断方式" value={mode} disabled={!onSave} onChange={value => { setMode(value); setPreview(false); }}
            options={[{value:'equals',label:'等于'},{value:'suffix',label:'文件后缀',disabled:numberField(type ?? '')}]} /></label>
        </div>
        <div className="hawk-relay-destinations">
          {routes.map(({to}, index) => {
            const toStage = executor?.branchRun?.stages[flows.findIndex(flow => flow.id === to)];
            const inactive = toStage && (toStage.paused || toStage.targetReached || toStage.complete);
            return <div key={to}><span>{index+1}</span>
              {onSave ? <Input aria-label={target(to)+' 的判断值'} value={values[index]} placeholder={mode === 'suffix' ? '如 csv' : '判断值'}
                onChange={event => { setValues(values.map((v,i) => i === index ? event.target.value : v)); setPreview(false); }} /> :
                <code>{mode === 'suffix' ? '.' : ''}{normalizeRouteValue(mode, values[index])}</code>}
              <ArrowRightOutlined /><strong>{target(to)}</strong>{toStage && <span>{inactive && '分支失效 · '}流入 {toStage.received} 条</span>}
            </div>;
          })}
        </div>
        <p>每条数据按首个命中的条件确定去向。空值、未命中或目标批次暂停时，记录进入分流未处理。</p>
        {stage && <div className="hawk-relay-unmatched"><b>未命中 {stage.unmatched ?? 0} 条</b>
          {!!stage.unmatchedSamples?.length && <span>样例：{stage.unmatchedSamples.map(item => '第 ' + item.row + ' 条（' + (item.value || item.value === 0 ? item.value : '空值') + '）').join('、')}</span>}</div>}
        {(issue || saveError) && <Alert showIcon type="warning" message={saveError || issue} />}
        <div className="hawk-relay-preview">
          <label>路由预览<Input aria-label="样本字段值" placeholder={mode === 'suffix' ? '例如 样本.pdf' : '输入样本值'} value={sample}
            onChange={event => { setSample(event.target.value); setPreview(false); }} onPressEnter={() => setPreview(true)} /></label>
          <Button disabled={!!issue} onClick={() => setPreview(true)}>预览去向</Button>
        </div>
        {preview && !issue && <div role="status">{matchBlocked ? '分支失效 · 未处理' : match ? '命中 → ' + target(match.to) : '未命中 · 未处理'}</div>}
      </>}
      {(pending.length > 0 || retryMessage) && <section className="hawk-relay-pending" aria-label="分流未处理">
        <strong>分流未处理 {pending.length} 条</strong>
        {pending.length > 0 && <>
          <label>选择未处理记录<Select aria-label="选择未处理记录" value={selectedRow}
            options={pending.map(record => ({
              value: record.row,
              label: (record.fields.source_rowkey ?? record.row) + ' · ' + (record.blockedChild === undefined ? '未命中' : target(flows[record.blockedChild].id) + ' · 分支失效'),
            }))}
            onChange={row => { setSelectedRow(row); setCleanedValue(undefined); setRetryMessage(''); }} /></label>
          {selected && <>
            {saved && <label>清洗后的 {saved.field}<Input value={cleanedValue ?? String(selected.fields[saved.field] ?? '')}
              onChange={event => setCleanedValue(event.target.value)} /></label>}
            <Button disabled={!onRetryRoute} loading={retrying} onClick={retry}>重新分流</Button>
          </>}
        </>}
        {retryMessage && <span role="status">{retryMessage}</span>}
      </section>}
    </div>
  </Modal>;
}
