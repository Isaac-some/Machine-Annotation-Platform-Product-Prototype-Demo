'use client';

import { useState } from 'react';
import { Alert, Button, Space, Spin, Tag } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import {
  DEFAULT_MAAS_STREAM_QUERY, maasStreamCostResult,
} from '../data/maas-stream-cost-demo';
import { beijingTime } from '../data/delivery';
import { MAAS_PRICE_LABEL, maasMoney } from '../data/maas-cost-demo';
import { ExportDateTimePicker } from './export-date-time-picker';

const count = (value: number) => value.toLocaleString('zh-CN');

export function MaasStreamCost({ tenant }: { tenant: string }) {
  const [from, setFrom] = useState<number | null>(DEFAULT_MAAS_STREAM_QUERY.from);
  const [to, setTo] = useState<number | null>(DEFAULT_MAAS_STREAM_QUERY.to);
  const [querying, setQuerying] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof maasStreamCostResult>>();
  const invalidRange = from !== null && to !== null && to <= from;
  const dirty = result && (result.query.from !== from || result.query.to !== to);

  async function submit() {
    if (querying || from === null || to === null || invalidRange) return;
    const query = { from, to };
    setQuerying(true);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 550));
      setResult(maasStreamCostResult(query));
    } finally {
      setQuerying(false);
    }
  }

  const pending = result ? result.requests - result.billed : 0;
  return <section className="hawk-cost-card hawk-cost-card-maas hawk-stream-cost" aria-label="MAAS 流式费用查询">
    <header className="hawk-cost-card-heading">
      <Space size={[8, 4]} wrap><h3>MAAS 费用查询</h3><Tag color="blue">{MAAS_PRICE_LABEL}</Tag></Space>
      <span>北京时间 · UTC+8</span>
    </header>
    <div className="hawk-stream-cost-tenant"><span>MAAS 租户</span><strong>{tenant}</strong></div>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="hawk-stream-cost-filters">
        <div>
          <span>开始时间（含）</span>
          <ExportDateTimePicker label="开始时间（北京时间）" placeholder="选择开始时间" value={from} onChange={setFrom} disabled={querying} />
        </div>
        <div>
          <span>结束时间（不含）</span>
          <ExportDateTimePicker label="结束时间（北京时间）" placeholder="选择结束时间" value={to} onChange={setTo} disabled={querying} />
        </div>
        <Button type="primary" htmlType="submit" aria-label="查询" icon={<SearchOutlined />} loading={querying}
          disabled={from === null || to === null || invalidRange}>查询</Button>
      </div>
      {invalidRange ? <p className="hawk-stream-cost-error" role="alert">结束时间必须晚于开始时间</p>
        : <p>按已同步的请求查询。调整条件后，点击「查询」获取结果。</p>}
    </form>
    <div className="hawk-stream-cost-result" aria-busy={querying} aria-live="polite">
      {querying ? <div className="hawk-stream-cost-placeholder"><Spin size="small" /><span>正在汇总所选时段的请求费用…</span></div>
        : result ? <>
          <div className="hawk-stream-cost-result-title">
            <strong>{dirty ? '上次查询结果' : '查询结果'}</strong>
            <div className="hawk-stream-cost-coverage">
              <span>数据更新至</span><strong>{beijingTime(result.latestRequest)}</strong>
            </div>
          </div>
          <p className="hawk-stream-cost-result-range">{beijingTime(result.query.from)} 至 {beijingTime(result.query.to)}</p>
          {result.coverage === 'partial' && <Alert type="warning" showIcon className="hawk-stream-cost-delay"
            message="查询时段内还有请求待同步，当前金额只包含已统计的费用。" />}
          {result.coverage === 'none' ? <Alert type="warning" showIcon message="所选时段尚未同步请求记录，暂时无法统计费用。" />
            : result.requests === 0 ? <div className="hawk-stream-cost-placeholder">所选时段内暂无 MAAS 请求。</div>
            : <div className="hawk-cost-card-metrics">
              <div><span>{pending || result.coverage === 'partial' ? '已统计费用' : '费用总额'}</span>
                <strong>{result.billed ? maasMoney(result.amountMicros) : '—'}</strong></div>
              <div><span>已记录请求</span><strong>{count(result.requests)} <small>条</small></strong>
                {pending > 0 && <span>待出账 {count(pending)} 条</span>}
              </div>
            </div>}
        </> : <div className="hawk-stream-cost-placeholder">选择时间范围并查询后，查看费用汇总和最新同步时间。</div>}
    </div>
  </section>;
}
