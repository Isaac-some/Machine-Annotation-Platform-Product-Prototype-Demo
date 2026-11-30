'use client';

import { useState } from 'react';
import { Alert, Button, InputNumber, Space, Tag, message } from 'antd';
import { readWorkspace, writeWorkspace, type LocalExecutor } from '../data/local-workspace';
import { waitingReminderSettings } from '../data/executor-waiting';
import { recordStreamSourceEvent, tickStream, type StreamSourceEvent } from '../data/executor-streaming';

/** Explicit simulation controls, never presented as an actual storage connection. */
export function ExecutorSourceControls({ executor: e }: { executor: LocalExecutor }) {
  const [count, setCount] = useState<number | null>(10);
  const [msg, holder] = message.useMessage();
  const source = e.stream?.source;
  if (!source) return null;
  const send = async (signal: StreamSourceEvent) => {
    try {
      if (!await writeWorkspace(recordStreamSourceEvent(readWorkspace(), e.id, signal))) throw new Error('本地保存失败，操作未生效');
    } catch (issue) { msg.error(issue instanceof Error ? issue.message : '源事件保存失败'); }
  };
  const settings = waitingReminderSettings(e);
  const simulateWait = async (minutes: number) => {
    try {
      const current = readWorkspace(), run = current.executors.find(x => x.id === e.id)!;
      if (!run.stream?.waitingEpisode || run.runtime?.state !== 'running') throw new Error('请先等待整个执行器无数据可处理');
      run.stream.waitingEpisode.since = Date.now() - minutes * 60000;
      if (!await writeWorkspace(tickStream(current, e.id))) throw new Error('本地保存失败');
    } catch (issue) { msg.error(issue instanceof Error ? issue.message : '操作失败'); }
  };
  const canAppend = e.cidSourceKind !== 'selection';
  const done = e.stream?.phase === 'completed';
  return <section className="hawk-stream-source" aria-label="输入源状态">
    {holder}<Space wrap><strong>输入源状态</strong><Tag>{e.runtime?.state === 'ended' ? '已结束' : e.runtime?.state === 'paused' ? '取数已暂停' : source.closed ? '供数已结束' : source.error ? '检查失败' : e.stream?.phase === 'review' ? '取数已暂停' : source.waiting ? '等待新数据' : '持续接收'}</Tag></Space>
    <p>{e.cidSourceKind === 'selection' ? '平台圈选 CID：可读取现有数据，不支持持续灌入。' : e.cidSourceKind === 'batch-output' ? '批次输出 CID：支持持续灌入。' : e.cidSourceKind === 'ingestion' ? '入库流程 CID：支持持续灌入。' : 'CID 来源类型未核实，请在启动前核对持续供数能力。'}</p>
    {source.error && <Alert type="error" showIcon message={source.error} />}
    {e.stream?.reason && <p>{e.stream.reason}</p>}
    <p>{settings.enabled ? `持续等待 ${settings.normalMinutes} 分钟普通通知、${settings.urgentMinutes} 分钟加急；不会暂停运行。` : '等待提醒已关闭；新数据到来后自动接续。'}</p>
    {e.stream?.waitNotifications?.slice(-2).map((notice, index) => <Alert key={`${notice.at}-${index}`} type={notice.level === 'urgent' ? 'warning' : 'info'} showIcon message={notice.text} description="本地演示由执行器统一记录本类提醒，所属批次不重复通知；不发送真实消息。" />)}
    <details><summary>本地演示：模拟输入源事件</summary>
      <p>以下按钮仅模拟源消息，未连接真实存储服务。暂停后收到新数据或心跳不会自动继续；请在主界面操作。</p>
      <Space wrap>
        <InputNumber aria-label="模拟新增数据量" min={1} precision={0} value={count} onChange={setCount} disabled={source.closed || done} />
        <Button disabled={!canAppend || source.closed || done || count === null || count < 1} onClick={() => void send({ kind: 'data', count: count! })}>模拟新增数据</Button>
        <Button disabled={source.closed || done} onClick={() => void send({ kind: 'message' })}>源消息</Button>
        <Button disabled={source.closed || done} onClick={() => void send({ kind: 'heartbeat' })}>源心跳</Button>
        <Button disabled={source.closed || done} onClick={() => void send({ kind: 'progress' })}>传输进度</Button>
        <Button disabled={!e.stream?.waitingEpisode || e.runtime?.state !== 'running'} onClick={() => void simulateWait(settings.normalMinutes)}>模拟等待{settings.normalMinutes}分钟</Button>
        <Button disabled={!e.stream?.waitingEpisode || e.runtime?.state !== 'running'} onClick={() => void simulateWait(settings.urgentMinutes)}>模拟等待{settings.urgentMinutes}分钟</Button>
        <Button disabled={source.closed || done} onClick={() => void send({ kind: 'error', message: '输入源检查失败（本地模拟）' })}>模拟检查失败</Button>
        <Button disabled={source.closed || done || !source.error} onClick={() => void send({ kind: 'recovered' })}>检查恢复成功</Button>
        <Button disabled={source.closed || done} onClick={() => void send({ kind: 'end' })}>明确供数结束</Button>
        <Button disabled={source.closed || done || e.runtime?.state !== 'running'} onClick={() => void send({ kind: 'duplicate', rowkey: 'demo-duplicate-key', stage: 0 })}>模拟重复RowKey</Button>
      </Space>
    </details>
  </section>;
}
