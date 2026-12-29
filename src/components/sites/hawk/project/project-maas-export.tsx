'use client';

import { useState } from 'react';
import { Alert, Button, Input, message, Modal, Space, Table, Typography } from 'antd';
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import { saveBatchFile } from '../data/batch-artifacts';
import { MAAS_PROJECT_BATCH_IDS, maasCostDetailsCsv, readMaasCostSnapshot } from '../data/maas-cost-demo';
import type { BatchRow } from '../data/mock-batches';

type ExportBatch = {
  batch: BatchRow;
  costs: ReturnType<typeof readMaasCostSnapshot>;
};

const count = (value: number) => value.toLocaleString('zh-CN');

export function ProjectMaasExport({ projectId, batches }: { projectId: number; batches: BatchRow[] }) {
  const [entries, setEntries] = useState<ExportBatch[] | null>(null);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<React.Key[]>([]);
  const [exporting, setExporting] = useState(false);
  const [msg, holder] = message.useMessage();
  const term = search.trim().toLowerCase();
  const filtered = entries?.filter(({ batch }) => batch.name.toLowerCase().includes(term) || String(batch.id).includes(term)) ?? [];
  const selected = entries?.filter(({ batch }) => selectedIds.includes(batch.id)) ?? [];
  const total = selected.reduce((sum, { costs }) => sum + costs.status.total, 0);
  const pending = selected.reduce((sum, { costs }) => sum + costs.status.total - costs.status.completed, 0);

  function openExport() {
    setSearch('');
    setSelectedIds([]);
    setEntries(batches.filter(batch => MAAS_PROJECT_BATCH_IDS.includes(batch.id))
      .map(batch => ({ batch, costs: readMaasCostSnapshot(batch.id) }))
      .filter(({ costs }) => costs.status.total > 0));
  }

  async function exportSelection() {
    if (!selected.length || exporting) return;
    setExporting(true);
    try {
      const file = await maasCostDetailsCsv(selected, true);
      saveBatchFile(`project-${projectId}-maas-cost-details.csv`, file);
      setEntries(null);
      msg.success(`已开始下载 ${count(total)} 条请求明细`);
    } catch {
      msg.error('导出失败，请重试');
    } finally {
      setExporting(false);
    }
  }

  return <>
    {holder}
    <Button icon={<DownloadOutlined />} onClick={openExport}>导出 MAAS 费用</Button>
    <Modal title="导出项目 MAAS 费用" open={entries !== null} width={680} centered onCancel={() => setEntries(null)}
      okText="导出 CSV" cancelText="取消" onOk={() => { void exportSelection(); }} confirmLoading={exporting}
      okButtonProps={{ disabled: !selected.length }} cancelButtonProps={{ disabled: exporting }}
      closable={!exporting} keyboard={!exporting} maskClosable={!exporting}>
      <Space direction="vertical" size={14} style={{ display: 'flex', marginTop: 16 }}>
        <Input prefix={<SearchOutlined />} allowClear aria-label="搜索批次" placeholder="输入批次名称或 ID"
          value={search} onChange={event => setSearch(event.target.value)} disabled={exporting} />
        <Table<ExportBatch> size="small" rowKey={row => row.batch.id} dataSource={filtered}
          pagination={filtered.length > 8 ? { pageSize: 8, hideOnSinglePage: true } : false}
          locale={{ emptyText: term ? '未找到匹配批次' : '项目暂无 MAAS 请求记录' }}
          rowSelection={{ selectedRowKeys: selectedIds, preserveSelectedRowKeys: true, onChange: setSelectedIds,
            getCheckboxProps: ({ batch }) => ({ disabled: exporting, 'aria-label': `选择 ${batch.name}（${batch.id}）` }) }}
          columns={[
            { title: '批次名称', render: (_, { batch }) => batch.name },
            { title: '批次 ID', width: 88, render: (_, { batch }) => batch.id },
            { title: '请求总数', align: 'right', width: 100, render: (_, { costs }) => count(costs.status.total) },
            { title: '待出账', align: 'right', width: 94, render: (_, { costs }) => count(costs.status.total - costs.status.completed) },
          ]} />
        <Typography.Text type="secondary">已选 {count(selected.length)} 个批次，将导出全部 {count(total)} 条请求明细。</Typography.Text>
        {pending > 0 && <Alert type="warning" showIcon message={`所选批次有 ${count(pending)} 条请求待出账，这些记录会一并导出，费用留空。`} />}
      </Space>
    </Modal>
  </>;
}
