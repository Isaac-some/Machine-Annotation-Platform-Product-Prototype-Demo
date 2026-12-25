import { useState } from 'react';
import { Alert, Button, Input, Modal, Space, Tag, Typography } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';
import { operatorCallRestriction, PREVIEW_OPERATOR } from '@/lib/operator-publication';
import { useDemoAccount } from '../message-center';
import { DEMO_ACCOUNTS } from '../data/message-center';

/** Single-record local runner for the text-normalization operator and its V1 workflow. */
export function SampleInvocation({ title, flow, available, online }: {
  title: string;
  flow: boolean;
  available: boolean;
  online: boolean;
}) {
  const account = useDemoAccount();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('   第三批交付样本   ');
  const [result, setResult] = useState<string>();
  const [error, setError] = useState<string>();
  const denied = operatorCallRestriction(PREVIEW_OPERATOR, account);
  const reason = denied ?? (!available ? '当前版本或依赖不可用' : undefined);
  function run() {
    const issue = operatorCallRestriction(PREVIEW_OPERATOR) ?? reason;
    if (issue || !input.trim()) {
      setResult(undefined);
      setError(issue || '请输入需要处理的文本');
      return;
    }
    setError(undefined);
    setResult(input.trim());
  }
  return <>
    <Button type="primary" icon={<PlayCircleOutlined />} disabled={!!reason}
      onClick={() => { setResult(undefined); setError(undefined); setOpen(true); }}>直接调用</Button>
    <Modal title={'直接调用' + (flow ? '工作流' : '算子')} open={open} width={520} centered
      onCancel={() => setOpen(false)} onOk={run} okText="调用一次" cancelText="关闭" okButtonProps={{ disabled: !!reason }}>
      <Space direction="vertical" size={14} style={{ width: '100%', padding: '10px 0' }}>
        <div>
          <Typography.Title level={5}>{title} · V1</Typography.Title>
          <Tag color={online ? 'green' : 'default'}>{online ? '已上线' : '未上线'}</Tag>
          <Tag color={reason ? 'red' : 'green'}>{DEMO_ACCOUNTS.find(user => user.account === account)?.name} · {reason || '已获调用授权'}</Tag>
        </div>
        <div>
          <label htmlFor="normalization-input">输入文本 · text</label>
          <Input id="normalization-input" style={{ marginTop: 6 }} value={input} onPressEnter={run}
            onChange={event => { setInput(event.target.value); setResult(undefined); setError(undefined); }} />
        </div>
        {error && <Alert showIcon type="warning" message={error} />}
        {result !== undefined && !reason && <Alert showIcon type="success" message={(flow ? '工作流' : '算子') + '调用成功'}
          description={<div>已去除首尾空格<pre style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>normalized_text = {JSON.stringify(result)}</pre></div>} />}
        <Typography.Text type="secondary">本地单条样例，仅处理当前输入，调用后不改变上线状态。</Typography.Text>
      </Space>
    </Modal>
  </>;
}
