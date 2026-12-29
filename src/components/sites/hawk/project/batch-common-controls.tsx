'use client';
import { useState } from 'react';
import { Alert, Button, InputNumber, Modal, Progress, Select, Space, Switch, Table, Tabs, Typography } from 'antd';
import { batchIssueDiagnosis, failureDiagnosis, showDiagnosis } from '../diagnoser';
import type { BatchRow } from '../data/mock-batches';
import { canRetryBatch, evaluateAlarm, newAlarm, prepareBatchRetry } from '../data/batch-common';
import { readWorkspace, writeWorkspace } from '../data/local-workspace';

type Failure = NonNullable<BatchRow['failureDetails']>[number];
const failureKey = (row: Failure) => JSON.stringify([row.nodeSeq, row.rowkey, row.errorCode, row.message]);

export function BatchCommonControls({ batch, onUpdate, alarmOpen, onAlarmOpenChange, detailsOpen, onDetailsOpenChange, onLocateNode, allowFailureRetry = true }: {
  batch: BatchRow;
  onUpdate: (p: Partial<BatchRow>) => void;
  alarmOpen: boolean;
  onAlarmOpenChange: (open: boolean) => void;
  detailsOpen: boolean;
  onLocateNode?: (seq: number) => void;
  onDetailsOpenChange: (open: boolean) => void;
  allowFailureRetry?: boolean;
}) {
  const [retry, setRetry] = useState(false), [node, setNode] = useState(batch.nodes[0]?.seq), [error, setError] = useState('');
  const [ratio, setRatio] = useState<number | null>(20), [clock, setClock] = useState(0);
  const failureGroups = Array.from((batch.failureDetails ?? []).reduce((groups, row) => {
    const key = JSON.stringify([row.nodeSeq, row.errorCode, row.message]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
    return groups;
  }, new Map<string, NonNullable<BatchRow['failureDetails']>>()).values()).sort((a,b) => b.length - a.length);
  const diagnose = (rows: NonNullable<BatchRow['failureDetails']>, grouped: boolean) => {
    onDetailsOpenChange(false);
    showDiagnosis(failureDiagnosis(batch, rows, grouped));
  };
  const alarm = batch.alarmDemo ?? newAlarm();
  const updateAlarm = (delta: number) => {
    const now = Math.max(clock, Date.now(), (alarm.windowUntil ?? 0) - 60_000) + delta;
    setClock(now);
    onUpdate({ alarmDemo: evaluateAlarm(alarm, ratio ?? 0, true, now) });
  };
  const canPrioritizeRetry = allowFailureRetry && canRetryBatch(batch);
  return <>
    {batch.retryTask && <div className="hawk-batch-retry-status" aria-live="polite">
      {batch.retryTask.phase === 'preparing' ? <>
        <strong>重试准备 · 扫描中</strong>
        <Progress percent={batch.retryTask.preparation} size="small" status="active"
          aria-label={`扫描进度 ${batch.retryTask.preparation}%`} />
        {batch.total > 0 && <span>{Math.floor(batch.total * batch.retryTask.preparation / 100).toLocaleString()} / {batch.total.toLocaleString()} 条</span>}
        <Button type="link" size="small" onClick={() => {
          const current = readWorkspace().batches.find(row => row.id === batch.id);
          if (current?.retryTask?.phase === 'preparing') onUpdate({ retryTask: undefined });
        }}>取消扫描</Button>
      </> : batch.retryTask.phase === 'retrying' ? <strong>扫描完成，重试中</strong> :
        <strong>失败补救完成 · 恢复 {batch.retryTask.recovered} 条</strong>}
    </div>}
    <Modal title="梯度告警规则与窗口演示" width={680} open={alarmOpen} onCancel={() => onAlarmOpenChange(false)} footer={<Button onClick={() => onAlarmOpenChange(false)}>关闭</Button>}>
      <Space wrap><span>失败率梯度告警</span><Switch checked={batch.alarmEnabled !== false} onChange={alarmEnabled => onUpdate({ alarmEnabled })} /><Typography.Text type="secondary">与开始 / 结束通知独立</Typography.Text></Space>
      <Typography.Paragraph style={{ marginTop: 16 }}>默认处理量达到总量 10% 后起报；可改条数或百分比。失败率 20% 为飞书消息，50% / 80% 为飞书加急；默认不短信或电话。同批每档最多一次，最多三次。</Typography.Paragraph>
      <Space wrap><span>起报方式</span><Select aria-label="告警起报方式" value={batch.alarmGate?.kind ?? 'percent'} style={{ width: 150 }} options={[{ value: 'percent', label: '已处理占总量' }, { value: 'count', label: '已处理条数' }]} onChange={kind => onUpdate({ alarmGate: { kind, value: batch.alarmGate?.value ?? 10 } })} /><InputNumber aria-label="告警起报门槛" min={0} value={batch.alarmGate?.value ?? 10} onChange={value => onUpdate({ alarmGate: { kind: batch.alarmGate?.kind ?? 'percent', value: value ?? 10 } })} /></Space>
      <div style={{ marginTop: 16 }}>{[20,50,80].map(n => <Space key={n} style={{ marginRight: 12 }}><span>{n}%</span><Select aria-label={`${n}%档提醒方式`} value={batch.alarmChannels?.[n] ?? (n===20?'飞书消息':'飞书加急')} options={['飞书消息','飞书加急','短信','电话'].map(value=>({value,label:value}))} onChange={value=>onUpdate({alarmChannels:{...batch.alarmChannels,[n]:value}})} /></Space>)}</div>
      <Alert style={{ margin: '16px 0' }} type="info" showIcon message="下面使用合成失败率演示：首命中开启 1 分钟窗口，窗口内只保留最高档，升档不重计时。" description="生产过滤 / 重试的分母、运行结束时窗口发送等口径待研发评审。流式下游总量未知时，不计算虚构百分比。当前不发送真实通知。" />
      <Space wrap><span>演示失败率</span><InputNumber aria-label="演示失败率" min={0} max={100} value={ratio} onChange={setRatio} suffix="%" /><Button disabled={batch.alarmEnabled === false} onClick={() => updateAlarm(0)}>命中档位</Button><Button disabled={batch.alarmEnabled === false} onClick={() => updateAlarm(60_000)}>推进 1 分钟</Button></Space>
      <p>已发送最高档 {alarm.highestSent}% · 窗口内最高档 {alarm.pending}% · {alarm.windowUntil === undefined ? '无待发窗口' : '窗口倒计时中'}</p>
      <Table size="small" pagination={false} rowKey="level" dataSource={alarm.sent} columns={[{ title: '失败率档位', dataIndex: 'level', render: n => `${n}%` }, { title: '通知方式', dataIndex: 'level', key: 'channel', render: n => `${batch.alarmChannels?.[n] ?? (n === 20 ? '飞书消息' : '飞书加急')}（模拟）` }]} />
      {alarm.sent.length > 0 && <section style={{marginTop:16,padding:14,border:'1px solid #e3e8ef',borderRadius:8}}>
        <Typography.Title level={5} style={{marginTop:0}}>Diagnoser 告警卡片预览（模拟）</Typography.Title>
        <Typography.Paragraph>接收方：项目经理、交付研发（原通知渠道）<br/>批次：{batch.name} · {batch.id}<br/>最高已提醒档位：{alarm.highestSent}%</Typography.Paragraph>
        <Typography.Paragraph>从错误数量最高的前三类各取一条记录。没有原始附件与执行证据时，如实标明未能取证。</Typography.Paragraph>
        {failureGroups.slice(0,3).map(rows => <Typography.Paragraph key={JSON.stringify([rows[0].nodeSeq,rows[0].errorCode,rows[0].message])}>{batch.nodes.find(n=>n.seq===rows[0].nodeSeq)?.name ?? '未知节点'} · {rows[0].errorCode} · 记录 {rows.length} 条<br/>示例记录：{rows[0].message}。需要核对实际输入和产物。</Typography.Paragraph>)}
        {!failureGroups.length && <Typography.Paragraph type="secondary">暂无可抽样的逐条失败记录，保留原告警；需要核对当次中断或运行记录。</Typography.Paragraph>}
        <Typography.Paragraph type="secondary" style={{marginBottom:0}}>原告警按原渠道发送，不等待诊断。这里只演示卡片内容及取样范围。</Typography.Paragraph>
      </section>}
    </Modal>
    <Modal title="失败&被过滤记录" open={detailsOpen} destroyOnHidden width={1080} onCancel={() => onDetailsOpenChange(false)} footer={<Space>
      {canPrioritizeRetry && <Button onClick={() => { onDetailsOpenChange(false); setRetry(true); setError(''); }}>{batch.status === '已完成' ? '重试失败数据' : '暂停后优先重试失败数据'}</Button>}
      <Button onClick={() => onDetailsOpenChange(false)}>关闭</Button>
    </Space>}>
      <div className="hawk-batch-failure-detail" style={{ marginBottom: 16 }}>
        <section aria-labelledby="batch-issues-title">
          <div className="hawk-batch-failure-heading">
            <strong id="batch-issues-title">批次总体问题</strong><span>{batch.batchIssues?.length ?? 0} 项</span>
          </div>
          {batch.batchIssues?.length ? <div className="hawk-batch-issue-list">
            {batch.batchIssues.map((issue, index) => <Alert key={`${issue.code}-${index}`}
              type={issue.blocking === false ? 'warning' : 'error'} showIcon message={issue.title} description={issue.message}
              action={<Button size="small" onClick={() => {
                onDetailsOpenChange(false);
                showDiagnosis(batchIssueDiagnosis(batch, issue));
              }}>诊断</Button>} />)}
          </div> : <div className="hawk-batch-failure-empty">当前没有批次级问题</div>}
          <Typography.Paragraph type="secondary">批次总体问题独立显示。阻断项会阻止开始或启动；有明确报错时，可直接诊断该问题。</Typography.Paragraph>
        </section>
      </div>
      <Tabs
        defaultActiveKey="summary"
        items={[
          {
            key: 'summary',
            label: `分类汇总（${failureGroups.length} 类）`,
            children: <div className="hawk-batch-failure-detail">
              <section aria-labelledby="failure-summary-title">
                <div className="hawk-batch-failure-heading"><strong id="failure-summary-title">报错分类</strong><span>{failureGroups.length} 类 · {batch.failureDetails?.length ?? 0} 条已登记记录</span></div>
                <Typography.Paragraph type="secondary">按同一节点及报错归类，按数量从多到少排列。仅诊断指定类别中的记录。</Typography.Paragraph>
                {failureGroups.length > 0 && <Table size="small" pagination={false} rowKey={rows => JSON.stringify([rows[0].nodeSeq, rows[0].errorCode, rows[0].message])} dataSource={failureGroups} columns={[
            {title:'节点',render:(_, rows)=>batch.nodes.find(n=>n.seq===rows[0].nodeSeq)?.name ?? '无法定位'},
            {title:'错误类别',render:(_, rows)=>rows[0].errorCode+' · '+rows[0].message},
            {title:'条数',render:(_, rows)=>rows.length},
            {title:'操作',render:(_, rows)=><Button type="link" onClick={()=>diagnose(rows,true)}>诊断本类</Button>}
          ]} />}
                {!failureGroups.length && <div className="hawk-batch-failure-empty">{batch.failed > 0 ? '失败记录整理中' : '当前没有逐条节点失败记录'}</div>}
              </section>
            </div>,
          },
          {
            key: 'detail',
            label: `原始明细（${batch.failureDetails?.length ?? 0} 条）`,
            children: <div className="hawk-batch-failure-detail">
              <section aria-labelledby="row-failures-title">
                <div className="hawk-batch-failure-heading"><strong id="row-failures-title">逐条节点失败</strong><span>{batch.failureDetails?.length ?? 0} 条</span></div>
                <Typography.Paragraph type="secondary">按原始记录逐条展示，保留原有顺序。选择具体节点与数据行进行诊断或定位。</Typography.Paragraph>
                <Table size="small" pagination={false} scroll={{x:700}} rowKey={failureKey} dataSource={batch.failureDetails ?? []}
                  columns={[{title:'节点',dataIndex:'nodeSeq',render:n=>{const node=batch.nodes.find(x=>x.seq===n);return node?`${n} · ${node.name}`:'无法定位';}},{title:'rowkey',dataIndex:'rowkey'},{title:'错误类别',dataIndex:'errorCode'},{title:'说明',dataIndex:'message'},{title:'操作',render:(_, row)=><Space size={0}><Button type="link" onClick={()=>diagnose([row],false)}>诊断</Button><Button type="link" disabled={!batch.nodes.some(n=>n.seq===row.nodeSeq)} onClick={()=>{onDetailsOpenChange(false);onLocateNode?.(row.nodeSeq)}}>定位问题</Button></Space>}]}/>
                {!batch.failureDetails?.length && <div className="hawk-batch-failure-empty">{batch.failed > 0 ? '失败记录整理中' : '当前没有逐条节点失败记录'}</div>}
              </section>
            </div>,
          },
        ]}
      />
    </Modal>
    <Modal title="选择重试起始节点" open={retry} okText="准备失败输入" onCancel={() => setRetry(false)} onOk={() => { try { const w = readWorkspace(), b = w.batches.find(b => b.id === batch.id)!; const changed = prepareBatchRetry(b, node!); writeWorkspace({ ...w, batches: w.batches.map(x => x.id === b.id ? changed : x) }); setRetry(false); } catch (e) { setError(e instanceof Error ? e.message : '准备失败'); } }}>
      <Typography.Paragraph>按整个工作流最终失败记录确定范围，从所选算子重跑。排除全流程成功和正常过滤记录；失败优先，完成后可继续尚未开始的数据。</Typography.Paragraph><Select aria-label="重试起始节点" value={node} style={{ width: '100%' }} options={batch.nodes.map(n => ({ value: n.seq, label: `${n.seq} · ${n.name}` }))} onChange={setNode} />
      <Alert style={{ marginTop: 16 }} type="warning" message="输入可能需要全量扫描；本地仅模拟准备与数量恢复，不承诺生产即时恢复。" />{error && <Alert type="error" message={error} />}
    </Modal>
  </>;
}
