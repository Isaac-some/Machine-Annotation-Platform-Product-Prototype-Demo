'use client';

import { useState } from 'react';
import { useRouter } from "@/lib/demo-navigation";
import { Button, Input, Popconfirm, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { readWorkspace, useWorkspace, writeWorkspace, type LocalExecutor } from '../data/local-workspace';
import { isExecutorTemplateSaved, removeExecutorTemplate, saveExecutorTemplate, workflowDescription } from '../data/executor-topology';
import { executorSettings } from '../data/executor-settings';
import { ExecutorCloneButton } from '../pipeline/executor-stream-panel';

const states = { ready: '待执行', running: '运行中', paused: '已暂停', waiting: '待人工确认', completed: '已完成', ended: '已结束' };

export function ProjectExecutors({ projectId }: { projectId: number }) {
  const router = useRouter();
  const workspace = useWorkspace();
  const [keyword, setKeyword] = useState('');
  const [msg, messageHolder] = message.useMessage();
  const rows = workspace.executors.filter(executor => executor.purpose !== 'trial' && executor.projectId === projectId && `${executor.name} ${executor.id}`.toLowerCase().includes(keyword.trim().toLowerCase()));
  const columns: ColumnsType<LocalExecutor> = [
    { title: '执行器名称', width: 220, render: (_, executor) => <><Typography.Text strong>{executor.name}</Typography.Text><div><Typography.Text type="secondary" style={{ fontSize: 11 }}>{executor.id}</Typography.Text></div></> },
    { title: '工作流关系', width: 320, render: (_, executor) => <span title={workflowDescription(executor)}>{workflowDescription(executor)}</span> },
    { title: '状态', width: 120, render: (_, executor) => <Tag color={executor.runtime?.state === 'running' ? 'processing' : executor.runtime?.state === 'completed' ? 'success' : executor.runtime?.state === 'waiting' ? 'warning' : 'default'}>{states[executor.runtime?.state ?? 'ready']}</Tag> },
    { title: '执行模式', width: 100, render: (_, executor) => executor.runMode === 'stream' ? '流式' : ({ default: '默认', rigorous: '严谨', target: '目标' })[executorSettings(executor.settings).mode] },
    { title: '运行进度', width: 170, render: (_, executor) => {
      const completed = workspace.batches.filter(batch => batch.executorId === executor.id && (batch.status === '已导出' || batch.status === '已完成')).length;
      return <Space direction="vertical" size={0}><span>{completed} / {executor.flows.length} 已完成</span>{executor.runtime?.started && !['completed', 'ended'].includes(executor.runtime.state) && <Typography.Text type="secondary" style={{ fontSize: 11 }}>{executor.links ? `${workspace.batches.filter(batch => batch.executorId === executor.id && batch.status === '运行中').length} 个工作流运行中` : `当前第 ${executor.runtime.currentIndex + 1} 步`}</Typography.Text>}</Space>;
    } },
    { title: '更新时间', width: 170, render: (_, executor) => {
      const times = [executor.updatedAt, ...workspace.batches.filter(batch => batch.executorId === executor.id).map(batch => batch.updatedAt)].filter((time): time is string => Boolean(time)).map(time => new Date(time).getTime()).filter(Number.isFinite);
      return times.length ? new Date(Math.max(...times)).toLocaleString('zh-CN', { hour12: false }) : '-';
    } },
    { title: '操作', fixed: 'right', width: 230, render: (_, executor) => {
      const saved = isExecutorTemplateSaved(workspace, executor.id);
      const toggleTemplate = async () => {
        try {
          const current = readWorkspace();
          const source = current.executors.find(item => item.id === executor.id && item.projectId === projectId);
          if (!source) throw new Error('执行器已不可用');
          const next = saved ? removeExecutorTemplate(current, source.id) : saveExecutorTemplate(current, source);
          if (!await writeWorkspace(next)) throw new Error(saved ? '取消模板失败，请重试' : '模板保存失败，请重试');
          msg.success(saved ? '已取消模板' : '已保存为模板');
        } catch (error) { msg.error(error instanceof Error ? error.message : '模板操作失败'); }
      };
      return <Space size={0}>
        <Button type="link" size="small" style={{ paddingInline: 3 }} onClick={() => router.push('/hawk/pipeline/executor?id=' + encodeURIComponent(executor.id))}>进入执行器</Button>
        <Popconfirm
          title={saved ? '确认取消此模板？' : '确认将此执行器保存为模板？'}
          okText={saved ? '确认取消' : '确认保存'}
          cancelText="取消"
          onConfirm={toggleTemplate}
        >
          <Button type="link" size="small" style={{ paddingInline: 3 }}>{saved ? '取消此模板' : '保存为模板'}</Button>
        </Popconfirm>
        <ExecutorCloneButton executor={executor} compact />
      </Space>;
    } },
  ];
  return <section aria-label="项目执行器列表">{messageHolder}<Input.Search allowClear aria-label="搜索项目执行器" placeholder="搜索执行器名称或 ID" value={keyword} onChange={event => setKeyword(event.target.value)} style={{ width: 300, maxWidth: '100%', marginBottom: 16 }} /><Table<LocalExecutor> rowKey="id" dataSource={rows} columns={columns} scroll={{ x: 1320 }} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: '当前项目还没有执行器' }} /></section>;
}
